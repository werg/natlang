/**
 * Structural chunked map-reduce helper built natively on NatLang's `askBatch` and `compressOutput`.
 *
 * Splits large 16k-100k+ char documents or logs cleanly along structural boundaries (headings,
 * document dividers, paragraphs, lines, or sentences), maps a natural-language extraction predicate
 * in parallel via `askBatch`, and reduces non-empty findings hierarchically via `compressOutput`
 * without context rot or middle-dropping.
 */
import { askBatch, compressOutput } from '@natlang/node';

export interface DocumentChunk {
  index: number;
  total: number;
  startOffset: number;
  endOffset: number;
  heading: string | null;
  text: string;
  charCount: number;
}

export interface ChunkSplitOptions {
  /** Maximum characters per chunk (default 12000, min 512). */
  maxChunkChars?: number;
  /** Optional trailing character overlap carried into the next chunk (default 0, capped at maxChunkChars / 4). */
  overlapChars?: number;
  /** Optional soft upper bound on chunk count; widens chunk size slightly if needed to keep fan-out bounded. */
  maxChunks?: number;
}

export interface ChunkMapResult {
  index: number;
  heading: string | null;
  startOffset: number;
  endOffset: number;
  finding: unknown;
  empty: boolean;
}

export type BatchRunnerFn = (
  prompts: readonly unknown[],
  options?: { concurrency?: number; instruction?: unknown; representation?: 'auto' | 'text' | 'crisp' | 'neuralese' },
) => Promise<unknown[]>;

export type CompressRunnerFn = (
  input: unknown,
  query?: unknown,
  options?: { mode?: 'auto' | 'native' | 'nl'; representation?: 'auto' | 'text' | 'crisp' | 'neuralese'; tool?: string },
) => Promise<unknown>;

export interface MapReduceDocumentOptions extends ChunkSplitOptions {
  /** Parallel concurrency for `askBatch` map calls (default 4). */
  concurrency?: number;
  /** Output representation for `askBatch` / `compressOutput` (default `'text'`). */
  representation?: 'auto' | 'text' | 'crisp' | 'neuralese';
  /** Number of non-empty chunk findings grouped per hierarchical reduce batch (default 6). */
  reduceBatchSize?: number;
  /** Sentinel token indicating a chunk contains no relevant evidence (default `'NONE'`). */
  skipEmptyMarker?: string;
  /** Optional custom `askBatch` runner (defaults to NatLang's built-in `askBatch`). */
  runBatch?: BatchRunnerFn;
  /** Optional custom `compressOutput` runner (defaults to NatLang's built-in `compressOutput`). */
  runCompress?: CompressRunnerFn;
}

export interface MapReduceDocumentResult {
  chunkCount: number;
  nonEmptyCount: number;
  chunks: ChunkMapResult[];
  reduced: unknown;
}

interface Segment {
  startOffset: number;
  endOffset: number;
  heading: string | null;
  text: string;
}

function detectHeading(line: string): string | null {
  const trimmed = line.trim();
  if (/^#{1,6}\s+\S/.test(trimmed)) return trimmed.slice(0, 120);
  if (/^\[doc_id=[^\]]+\]/i.test(trimmed)) return trimmed.slice(0, 120);
  if (/^(?:SECTION|ARTICLE|CHAPTER|PART)\s+[A-Z0-9IVX]+/i.test(trimmed)) return trimmed.slice(0, 120);
  return null;
}

function splitOversizedLine(line: string, baseOffset: number, maxLen: number, heading: string | null): Segment[] {
  const pieces: Segment[] = [];
  const limit = Math.max(256, maxLen);
  const totalParts = Math.ceil(line.length / limit);
  let cursor = 0;

  for (let step = 0; step < totalParts * 2 && cursor < line.length; step++) {
    const remaining = line.length - cursor;
    if (remaining <= limit) {
      pieces.push({
        startOffset: baseOffset + cursor,
        endOffset: baseOffset + line.length,
        heading,
        text: line.slice(cursor),
      });
      cursor = line.length;
      break;
    }
    const window = line.slice(cursor, cursor + limit);
    const minCut = Math.floor(limit * 0.5);
    let cut = -1;
    for (const sep of ['. ', '? ', '! ', '; ', ' ']) {
      const idx = window.lastIndexOf(sep);
      if (idx >= minCut) {
        cut = idx + sep.length;
        break;
      }
    }
    if (cut <= 0) cut = limit;
    pieces.push({
      startOffset: baseOffset + cursor,
      endOffset: baseOffset + cursor + cut,
      heading,
      text: line.slice(cursor, cursor + cut),
    });
    cursor += cut;
  }

  return pieces;
}

/**
 * Split a large document or log along structural boundaries (headings, blank-line paragraphs,
 * lines, and sentences) into offset-tracked chunks suitable for parallel `askBatch` mapping.
 */
export function splitDocumentChunks(text: string, options: ChunkSplitOptions = {}): DocumentChunk[] {
  if (!text) return [];
  const requestedMax = Math.max(512, Math.floor(options.maxChunkChars ?? 12_000));
  const maxChunks = options.maxChunks && options.maxChunks > 0 ? Math.floor(options.maxChunks) : undefined;
  const maxChunkChars = maxChunks && Math.ceil(text.length / requestedMax) > maxChunks
    ? Math.max(requestedMax, Math.ceil(text.length / maxChunks))
    : requestedMax;
  const overlapChars = Math.max(0, Math.min(Math.floor(options.overlapChars ?? 0), Math.floor(maxChunkChars / 4)));

  if (text.length <= maxChunkChars) {
    const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
    return [{
      index: 0,
      total: 1,
      startOffset: 0,
      endOffset: text.length,
      heading: detectHeading(firstLine),
      text,
      charCount: text.length,
    }];
  }

  // Build line-preserving structural segments with exact character offsets.
  const rawLines = text.split(/(?<=\n)/);
  const segments: Segment[] = [];
  let offset = 0;
  let activeHeading: string | null = null;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i]!;
    const maybeHeading = detectHeading(line);
    if (maybeHeading) activeHeading = maybeHeading;
    if (line.length <= maxChunkChars) {
      segments.push({
        startOffset: offset,
        endOffset: offset + line.length,
        heading: activeHeading,
        text: line,
      });
    } else {
      const sub = splitOversizedLine(line, offset, maxChunkChars, activeHeading);
      for (const s of sub) segments.push(s);
    }
    offset += line.length;
  }

  // Greedily pack segments into chunks, preferring breaks right before a new heading or after a blank line.
  const rawChunks: Array<{ startOffset: number; endOffset: number; heading: string | null; text: string }> = [];
  let curText = '';
  let curStart = 0;
  let curEnd = 0;
  let curHeading: string | null = null;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    const startsNewSection = detectHeading(seg.text) !== null;
    const wouldOverflow = curText.length > 0 && curText.length + seg.text.length > maxChunkChars;
    const preferHeadingSplit = startsNewSection && curText.length >= Math.floor(maxChunkChars * 0.6);

    if (wouldOverflow || preferHeadingSplit) {
      rawChunks.push({
        startOffset: curStart,
        endOffset: curEnd,
        heading: curHeading,
        text: curText,
      });
      if (overlapChars > 0 && curText.length > 0) {
        const tail = curText.slice(-overlapChars);
        curStart = Math.max(curStart, curEnd - tail.length);
        curText = tail + seg.text;
      } else {
        curStart = seg.startOffset;
        curText = seg.text;
      }
      curEnd = seg.endOffset;
      curHeading = seg.heading;
    } else {
      if (curText.length === 0) {
        curStart = seg.startOffset;
        curHeading = seg.heading;
      }
      curText += seg.text;
      curEnd = seg.endOffset;
    }
  }

  if (curText.length > 0) {
    rawChunks.push({
      startOffset: curStart,
      endOffset: curEnd,
      heading: curHeading,
      text: curText,
    });
  }

  const total = rawChunks.length;
  return rawChunks.map((chunk, idx) => ({
    index: idx,
    total,
    startOffset: chunk.startOffset,
    endOffset: chunk.endOffset,
    heading: chunk.heading,
    text: chunk.text,
    charCount: chunk.text.length,
  }));
}

/** Build self-contained parallel extraction prompts for each structural chunk. */
export function buildChunkMapPrompts(
  chunks: readonly DocumentChunk[],
  extractionGoal: string,
  skipEmptyMarker: string = 'NONE',
): string[] {
  return chunks.map((chunk) => {
    const headingPart = chunk.heading ? ` | section: ${chunk.heading}` : '';
    return [
      `[Chunk ${chunk.index + 1}/${chunk.total} | chars ${chunk.startOffset}..${chunk.endOffset}${headingPart}]`,
      `Goal: ${extractionGoal}`,
      `Extract only concrete grounded facts, entities, numbers, or quotes relevant to the goal. If this chunk has no relevant evidence, reply exactly: ${skipEmptyMarker}`,
      '',
      chunk.text,
    ].join('\n');
  });
}

function isEmptyFinding(value: unknown, skipEmptyMarker: string): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  return trimmed.toUpperCase() === skipEmptyMarker.trim().toUpperCase();
}

function formatFindingLine(item: ChunkMapResult): string {
  const head = item.heading ? ` (${item.heading})` : '';
  const body = typeof item.finding === 'string' ? item.finding.trim() : JSON.stringify(item.finding);
  return `[Chunk ${item.index + 1}${head}]: ${body}`;
}

/**
 * Deterministically deduplicate and budget-cap extracted evidence strings before synthesis or
 * console logging so long-context aggregation never bloats chat history with repeated lines.
 */
export function compactEvidenceLines(
  lines: readonly string[],
  options: { maxChars?: number; maxLines?: number } = {},
): { text: string; keptCount: number; droppedCount: number; truncated: boolean } {
  const maxChars = Math.max(256, Math.floor(options.maxChars ?? 6_000));
  const maxLines = Math.max(1, Math.floor(options.maxLines ?? 120));
  const seen = new Set<string>();
  const kept: string[] = [];
  let charTotal = 0;
  let truncated = false;

  for (const raw of lines) {
    const clean = String(raw ?? '').trim();
    if (!clean) continue;
    const normKey = clean.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(normKey)) continue;
    seen.add(normKey);
    if (kept.length >= maxLines || charTotal + clean.length + 1 > maxChars) {
      truncated = true;
      break;
    }
    kept.push(clean);
    charTotal += clean.length + 1;
  }
  const droppedCount = Math.max(0, lines.filter((l) => String(l ?? '').trim().length > 0).length - kept.length);
  const text = truncated
    ? `${kept.join('\n')}\n... [${droppedCount} additional/duplicate line(s) omitted]`
    : kept.join('\n');
  return { text, keptCount: kept.length, droppedCount, truncated };
}

/**
 * Reduce non-empty mapped chunk findings hierarchically via `askBatch` + `compressOutput`
 * so large multi-chunk extractions synthesize cleanly without context rot.
 */
export async function reduceChunkFindings(
  findings: readonly ChunkMapResult[],
  reduceGoal: string,
  options: {
    reduceBatchSize?: number;
    concurrency?: number;
    representation?: 'auto' | 'text' | 'crisp' | 'neuralese';
    skipEmptyMarker?: string;
    runBatch?: BatchRunnerFn;
    runCompress?: CompressRunnerFn;
  } = {},
): Promise<unknown> {
  const skipMarker = options.skipEmptyMarker ?? 'NONE';
  const nonEmpty = findings.filter((f) => !f.empty && !isEmptyFinding(f.finding, skipMarker));
  if (nonEmpty.length === 0) return skipMarker;

  const representation = options.representation ?? 'text';
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 4));
  const batchSize = Math.max(2, Math.floor(options.reduceBatchSize ?? 6));
  const runBatch: BatchRunnerFn = options.runBatch ?? ((prompts, opts) => askBatch(prompts, opts));
  const runCompress: CompressRunnerFn = options.runCompress ?? ((input, query, opts) => compressOutput(input, query, opts));

  let current = nonEmpty.map((item) => formatFindingLine(item));

  // Bounded hierarchical tree-reduction (max 4 levels guarantees structural termination).
  for (let level = 0; level < 4 && current.length > batchSize; level++) {
    const groups: string[] = [];
    const groupCount = Math.ceil(current.length / batchSize);
    for (let g = 0; g < groupCount; g++) {
      groups.push(current.slice(g * batchSize, (g + 1) * batchSize).join('\n\n'));
    }
    const groupPrompts = groups.map(
      (groupText, idx) =>
        `[Reduce Group ${idx + 1}/${groups.length}]\nGoal: ${reduceGoal}\nMerge and deduplicate all grounded evidence below without dropping exact values, dates, names, or citations:\n\n${groupText}`,
    );
    const merged = await runBatch(groupPrompts, {
      concurrency,
      representation: 'text',
      instruction: `Merge chunk findings for goal: ${reduceGoal}`,
    });
    current = merged.map((m, idx) => `[Group ${idx + 1}]: ${typeof m === 'string' ? m.trim() : JSON.stringify(m)}`);
  }

  const combined = current.join('\n\n');
  return runCompress(combined, reduceGoal, {
    representation,
    tool: 'chunkedMapReduce',
  });
}

/**
 * Run a complete structural chunked map-reduce over a large document or log using NatLang's
 * built-in `askBatch` (parallel map) and `compressOutput` (query-conditioned reduction).
 */
export async function mapReduceDocument(
  text: string,
  extractionGoal: string,
  reduceGoal?: string,
  options: MapReduceDocumentOptions = {},
): Promise<MapReduceDocumentResult> {
  const finalReduceGoal = reduceGoal && reduceGoal.trim() ? reduceGoal.trim() : extractionGoal;
  const skipMarker = options.skipEmptyMarker ?? 'NONE';
  const representation = options.representation ?? 'text';
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 4));
  const runBatch: BatchRunnerFn = options.runBatch ?? ((prompts, opts) => askBatch(prompts, opts));
  const runCompress: CompressRunnerFn = options.runCompress ?? ((input, query, opts) => compressOutput(input, query, opts));

  const chunks = splitDocumentChunks(text, {
    maxChunkChars: options.maxChunkChars,
    overlapChars: options.overlapChars,
    maxChunks: options.maxChunks,
  });

  if (chunks.length === 0) {
    return { chunkCount: 0, nonEmptyCount: 0, chunks: [], reduced: skipMarker };
  }

  if (chunks.length === 1) {
    const only = chunks[0]!;
    const reduced = await runCompress(only.text, finalReduceGoal, {
      representation,
      tool: 'chunkedMapReduce',
    });
    const empty = isEmptyFinding(reduced, skipMarker);
    return {
      chunkCount: 1,
      nonEmptyCount: empty ? 0 : 1,
      chunks: [{
        index: 0,
        heading: only.heading,
        startOffset: only.startOffset,
        endOffset: only.endOffset,
        finding: reduced,
        empty,
      }],
      reduced,
    };
  }

  const prompts = buildChunkMapPrompts(chunks, extractionGoal, skipMarker);
  const rawFindings = await runBatch(prompts, {
    concurrency,
    representation: 'text',
    instruction: `Extract evidence for: ${extractionGoal}. Return ${skipMarker} if absent.`,
  });

  const mapped: ChunkMapResult[] = chunks.map((chunk, idx) => {
    const finding = rawFindings[idx];
    return {
      index: chunk.index,
      heading: chunk.heading,
      startOffset: chunk.startOffset,
      endOffset: chunk.endOffset,
      finding,
      empty: isEmptyFinding(finding, skipMarker),
    };
  });

  const nonEmptyCount = mapped.filter((m) => !m.empty).length;
  const reduced = await reduceChunkFindings(mapped, finalReduceGoal, {
    reduceBatchSize: options.reduceBatchSize,
    concurrency,
    representation,
    skipEmptyMarker: skipMarker,
    runBatch,
    runCompress,
  });

  return {
    chunkCount: chunks.length,
    nonEmptyCount,
    chunks: mapped,
    reduced,
  };
}
