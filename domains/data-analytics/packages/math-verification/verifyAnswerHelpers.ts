/**
 * Answer path resolution and validation for the math-verification package.
 *
 * Mirrors the shared answer-path contract from the sys-answer-writer package.
 */
/**
 * Resolve the answer file path from the environment.
 *
 * @param env - The execution environment.
 * @returns The answer file path (defaults to "answer.txt").
 */
export function resolveAnswerPath(env: any): string {
  return env.answerPath || "answer.txt";
}

/**
 * Validate that a file path is safe (no traversal, no absolute paths).
 *
 * @param filePath - The file path to validate.
 * @returns true if the path is safe, false otherwise.
 */
export function isSafeAnswerPath(filePath: string): boolean {
  if (!filePath) return false;
  const normalized = filePath.replace(/\\/g, "/");
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) return false;
  return !normalized.split("/").includes("..");
}

/**
 * Resolve the answer file path and validate it.
 *
 * @param env - The execution environment.
 * @param filePath - The file path to validate.
 * @returns The validated answer file path.
 * @throws Error if the path is unsafe.
 */
export function resolveAndValidateAnswerPath(env: any, filePath: string): string {
  const resolved = resolveAnswerPath(env);
  if (!isSafeAnswerPath(resolved)) {
    throw new Error("Unsafe answer path: " + resolved);
  }
  return resolved;
}
