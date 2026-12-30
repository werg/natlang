export interface LegalPreFlightContext {
  sh: (cmd: string, opts?: { timeoutMs?: number }) => Promise<{ exitCode: number; stdout: string; stderr: string }>;
  read: (relPath: string) => Promise<string>;
  listFiles: (relDir?: string) => Promise<string[]>;
  workspaceFiles: string[];
  taskPrompt: string;
  domainId: string;
}

/**
 * Deterministic pre-flight hook for legal/evidence audit workspaces.
 * Summarizes structured workspace inputs (document files, hypothesis/claim counts, span/sentence
 * counts, and JSON keys) before Turn 1 so the executor verifies every required ID and citation
 * boundary instead of returning prematurely or dumping huge documents into raw shell output.
 */
export async function preFlight(ctx: LegalPreFlightContext): Promise<string | null> {
  const interesting = ctx.workspaceFiles.filter((f) => /\.(?:json|txt|md)$/i.test(f));
  if (interesting.length === 0) return null;

  const lines: string[] = [];
  let foundStructured = false;

  for (const rel of interesting.slice(0, 12)) {
    if (rel.endsWith('.json')) {
      try {
        const raw = await ctx.read(rel);
        const parsed = JSON.parse(raw) as unknown;
        foundStructured = true;
        if (Array.isArray(parsed)) {
          const sampleKeys =
            parsed.length > 0 && parsed[0] && typeof parsed[0] === 'object' && !Array.isArray(parsed[0])
              ? Object.keys(parsed[0] as Record<string, unknown>).slice(0, 8).join(', ')
              : typeof parsed[0];
          lines.push(`- ${rel}: JSON array (${parsed.length} items; item keys/type: ${sampleKeys || 'empty'})`);
        } else if (parsed && typeof parsed === 'object') {
          const rec = parsed as Record<string, unknown>;
          const keys = Object.keys(rec);
          const summaryParts = keys.slice(0, 8).map((k) => {
            const v = rec[k];
            if (Array.isArray(v)) return `${k}[${v.length}]`;
            if (v && typeof v === 'object') return `${k}{${Object.keys(v as Record<string, unknown>).length}}`;
            return k;
          });
          lines.push(`- ${rel}: JSON object (${keys.length} keys: ${summaryParts.join(', ')})`);
        }
      } catch {
        // ignore non-parseable json
      }
    } else if (rel.endsWith('.txt') || rel.endsWith('.md')) {
      try {
        const raw = await ctx.read(rel);
        if (raw.length >= 2000) {
          const lineCount = raw.split('\n').length;
          lines.push(`- ${rel}: text document (${(raw.length / 1024).toFixed(1)} KB, ${lineCount} lines)`);
        }
      } catch {
        // ignore unreadable text
      }
    }
  }

  if (!foundStructured || lines.length === 0) return null;

  const header = `[legal-contract-nda pre-flight] Workspace evidence inventory (${interesting.length} text/JSON files):`;
  const footer =
    'Next step: check every required hypothesis/claim ID and exact valid span/sentence index bounds programmatically inside `eval` (using `await read(...)` and `askBatch` for long documents) before writing and verifying the final deliverable.';
  const out = [header, ...lines.slice(0, 10), footer].join('\n');
  return out.length > 1600 ? `${out.slice(0, 1560)}\n... [truncated]` : out;
}
