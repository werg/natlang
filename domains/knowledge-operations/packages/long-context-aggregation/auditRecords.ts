/**
 * Crisp helpers for pipe-delimited audit/log records with "#" comment headers and a
 * "--- END" footer (the format used by long-context structured-aggregation tasks).
 *
 * These are deterministic, zero-model-call helpers: parse the raw text, filter by field
 * criteria, group by a key, and return the top-ranked label. Use them inside eval instead of
 * shelling out to python/bash or writing temp scripts.
 */

export interface AuditRecord {
  readonly RecordID: string;
  readonly fields: Record<string, string>;
}

/**
 * Parse pipe-delimited records ("RecordID | Date | Repo | ...") from raw text.
 * Skips "#" comment lines (title/schema) and stops at a "--- END" footer line.
 * The first pipe-delimited segment is treated as the RecordID; the remaining segments are
 * parsed as "Key: Value" pairs when present, otherwise kept as positional fields.
 */
export function parseAuditRecords(rawText: string): AuditRecord[] {
  const out: AuditRecord[] = [];
  const lines = rawText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#')) continue;
    if (/^---\s*END/i.test(line)) break;
    const parts = line.split('|').map((p) => p.trim()).filter((p) => p.length > 0);
    if (parts.length < 2) continue;
    const recordId = parts[0]!;
    const fields: Record<string, string> = {};
    for (let i = 1; i < parts.length; i++) {
      const seg = parts[i]!;
      const idx = seg.indexOf(':');
      if (idx > 0) {
        const key = seg.slice(0, idx).trim();
        const val = seg.slice(idx + 1).trim();
        if (key) fields[key] = val;
      } else {
        fields['_pos' + i] = seg;
      }
    }
    out.push({ RecordID: recordId, fields });
  }
  return out;
}

/**
 * Filter records by field criteria. A criterion value may be a string (exact, case-insensitive),
 * a RegExp (tested against the field value), or a predicate (value, record) => boolean.
 */
export function filterAuditRecords(
  records: readonly AuditRecord[],
  criteria: Readonly<Record<string, string | RegExp | ((value: string, record: AuditRecord) => boolean)>>,
): AuditRecord[] {
  const entries = Object.entries(criteria);
  if (entries.length === 0) return [...records];
  return records.filter((rec) => {
    for (const [key, matcher] of entries) {
      const rawVal = key === 'RecordID' ? rec.RecordID : (rec.fields[key] ?? '');
      if (typeof matcher === 'function') {
        if (!matcher(rawVal, rec)) return false;
      } else if (matcher instanceof RegExp) {
        if (!matcher.test(rawVal)) return false;
      } else {
        if (rawVal.toLowerCase() !== matcher.toLowerCase()) return false;
      }
    }
    return true;
  });
}

/** Tally the number of records per group key (trimmed, non-empty keys only). */
export function tallyAuditGroups(records: readonly AuditRecord[], key: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const rec of records) {
    const raw = key === 'RecordID' ? rec.RecordID : (rec.fields[key] ?? '');
    const k = String(raw ?? '').trim();
    if (!k) continue;
    counts[k] = (counts[k] ?? 0) + 1;
  }
  return counts;
}

/**
 * Group records by a key and return the top-ranked label (highest count, alphabetical tie-break).
 * Returns null when there are no matching records.
 */
export function groupArgmax(
  records: readonly AuditRecord[],
  key: string,
  criteria?: Readonly<Record<string, string | RegExp | ((value: string, record: AuditRecord) => boolean)>>,
): { label: string; count: number } | null {
  const filtered = criteria ? filterAuditRecords(records, criteria) : records;
  const counts = tallyAuditGroups(filtered, key);
  const ranked = Object.entries(counts)
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.label.localeCompare(b.label)));
  return ranked[0] ?? null;
}
