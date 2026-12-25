/**
 * Deterministic final-answer file writer.
 *
 * Writes the final answer to a file and verifies the write succeeded by
 * reading the file back. Never writes report.json or other auxiliary files
 * for math/quantitative tasks.
 */

/** Result of a write-and-verify operation. */
export interface WriteResult {
  path: string;
  content: string;
  verified: boolean;
  bytesWritten: number;
}

/**
 * Build the exact write-then-verify steps for a final answer file.
 * Returns the steps as a list of deterministic instructions.
 */
export function buildWriteAnswerSteps(answerPath: string, answerContent: string): string[] {
  if (!answerPath || /[\u0000\r\n]/.test(answerPath)) {
    throw new Error('Answer path must be a non-empty single-line string');
  }
  if (answerContent === undefined || answerContent === null) {
    throw new Error('Answer content must not be null or undefined');
  }
  return [
    "Write the final answer to " + answerPath + " (e.g. via python open().write() or heredoc).",
    "Read " + answerPath + " back and confirm the content matches the computed answer.",
  ];
}

/** Validate that an answer file path is relative and does not escape the workspace. */
export function isSafeAnswerPath(path: string): boolean {
  if (!path || /[\u0000\r\n]/.test(path)) return false;
  if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)) return false;
  if (path.includes('..')) return false;
  return true;
}

/** Validate that answer content is non-empty and single-line (no embedded newlines). */
export function isValidAnswerContent(content: string): boolean {
  if (!content || typeof content !== 'string') return false;
  if (/[\r\n]/.test(content)) return false;
  if (content.trim().length === 0) return false;
  return true;
}
