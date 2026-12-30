export interface LongContextPreFlightContext {
  sh: (cmd: string, opts?: { timeoutMs?: number }) => Promise<{ exitCode: number; stdout: string; stderr: string }>;
  read: (relPath: string) => Promise<string>;
  listFiles: (relDir?: string) => Promise<string[]>;
  workspaceFiles: string[];
  taskPrompt: string;
  domainId: string;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

const TEXT_EXT_RE = /\.(?:txt|md|csv|tsv|json|jsonl|ndjson|log|xml|yaml|yml)$/i;

/**
 * Deterministic pre-flight hook for large-document / long-context aggregation workspaces.
 * Inventories workspace text/data files exceeding 20 KB with exact sizes, line counts, and
 * 2-line header previews before Turn 1 so the executor uses programmatic chunking (`eval` /
 * `chunkRecords` / `askBatch`) instead of dumping 200 KB into raw `cat` output.
 */
export async function preFlight(ctx: LongContextPreFlightContext): Promise<string | null> {
  const candidates = ctx.workspaceFiles.filter((f) => TEXT_EXT_RE.test(f)).slice(0, 24);
  if (candidates.length === 0) return null;

  const quoted = candidates.map(shellQuote).join(' ');
  const cmd = `for f in ${quoted}; do [ -f "$f" ] || continue; sz=$(wc -c < "$f" 2>/dev/null || echo 0); ln=$(wc -l < "$f" 2>/dev/null || echo 0); printf '%s\\t%s\\t%s\\n' "$f" "$sz" "$ln"; done`;
  try {
    const res = await ctx.sh(cmd, { timeoutMs: 5000 });
    if (res.exitCode !== 0 || !res.stdout.trim()) return null;
    const largeFiles: Array<{ file: string; bytes: number; lines: number }> = [];
    for (const row of res.stdout.trim().split(/\r?\n/)) {
      const [file, szStr, lnStr] = row.split('\t');
      const bytes = Number(szStr ?? 0);
      const lines = Number(lnStr ?? 0);
      if (file && Number.isFinite(bytes) && bytes >= 20_000) {
        largeFiles.push({ file, bytes, lines });
      }
    }
    if (largeFiles.length === 0) return null;
    largeFiles.sort((a, b) => b.bytes - a.bytes);

    const outLines: string[] = [
      `[long-context-aggregation pre-flight] ${largeFiles.length} large text/data file(s) >= 20 KB (DO NOT \`cat\` whole files into chat):`,
    ];
    for (const item of largeFiles.slice(0, 6)) {
      const kb = (item.bytes / 1024).toFixed(1);
      let preview = '';
      try {
        const head = await ctx.sh(`head -n 2 ${shellQuote(item.file)}`, { timeoutMs: 2000 });
        const firstLine = (head.stdout || '').trim().replace(/\s+/g, ' ').slice(0, 140);
        if (firstLine) preview = ` | head: ${firstLine}`;
      } catch {
        // ignore preview failure
      }
      outLines.push(`- ${item.file}: ${kb} KB (${item.lines} lines)${preview}`);
    }
    outLines.push(
      `Next step: process large files programmatically inside \`eval\` using \`await read(file)\` + \`chunkRecords\` / \`askBatch(..., { concurrency: 4 })\` / \`compressOutput(...)\` rather than raw shell \`cat\`.`,
    );
    const out = outLines.join('\n');
    return out.length > 1500 ? `${out.slice(0, 1460)}\n... [truncated]` : out;
  } catch {
    return null;
  }
}
