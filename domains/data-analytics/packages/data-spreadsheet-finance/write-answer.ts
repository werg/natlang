/**
 * Deterministic answer-file writer.
 *
 * Wraps the final-answer contract: the verifier fails with "missing
 * answer.txt" if the file is never written, so the final simplified answer
 * must be written to answer.txt as the last step (never left as stdout-only).
 */

export interface AnswerWritePlan {
  answerFile: string;
  answerText: string;
  steps: string[];
}

/**
 * Build the deterministic answer-file write plan.
 *
 * @param answer - The final simplified answer to persist.
 * @param answerFile - The exact filename named in the task prompt (default "answer.txt").
 * @returns The answer file path, the exact text to write, and the ordered write steps.
 */
export function buildAnswerWritePlan(answer: string, answerFile = 'answer.txt'): AnswerWritePlan {
  const trimmed = answer.trim();
  if (!trimmed) {
    throw new Error('Answer must be a non-empty string before writing the answer file.');
  }
  return {
    answerFile,
    answerText: trimmed,
    steps: [
      'Write ONLY the final simplified answer to ' + answerFile + ' (never leave it as stdout-only).',
      'Confirm ' + answerFile + ' exists and contains the exact answer before finishing.',
    ],
  };
}
