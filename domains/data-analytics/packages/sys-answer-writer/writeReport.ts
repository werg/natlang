/**
 * Deterministic report file writer for financial/reconciliation tasks.
 *
 * Writes a structured report.json and verifies it by reading it back and
 * checking the expected shape.
 */

/** Result of a report write-and-verify operation. */
export interface ReportWriteResult {
  path: string;
  verified: boolean;
  bytesWritten: number;
}

/** Build the exact write-then-verify steps for a report file. */
export function buildWriteReportSteps(reportPath: string): string[] {
  if (!reportPath || /[\u0000\r\n]/.test(reportPath)) {
    throw new Error('Report path must be a non-empty single-line string');
  }
  return [
    "Write the structured report to " + reportPath + " (JSON).",
    "Read " + reportPath + " back and confirm it parses as valid JSON with the expected keys.",
  ];
}

/** Validate that a report path is relative and does not escape the workspace. */
export function isSafeReportPath(path: string): boolean {
  if (!path || /[\u0000\r\n]/.test(path)) return false;
  if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) return false;
  if (path.includes('..')) return false;
  return true;
}

/** Validate that report content is valid JSON with a non-empty object shape. */
export function isValidReportContent(content: string): boolean {
  if (!content || typeof content !== 'string') return false;
  try {
    const parsed = JSON.parse(content);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}
