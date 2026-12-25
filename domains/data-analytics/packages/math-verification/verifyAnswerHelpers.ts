/**
 * Deterministic math-verification answer-file writer.
 *
 * Wraps the recurring math/quantitative reasoning contract: read problem.md,
 * verify the derivation with a quick Python script (plain integer arithmetic,
 * no sympy/numpy unless installed), then write ONLY the final simplified answer
 * to answer.txt. The verifier fails with "missing answer.txt" if the file is
 * never written, so the answer must be persisted as the last step.
 */

export interface MathAnswerPlan {
  answerFile: string;
  answerText: string;
  steps: string[];
}

/**
 * Build the deterministic math-answer write plan.
 *
 * @param answer - The final simplified answer (number, fraction, or exact expression).
 * @param answerFile - The exact filename named in the task prompt (default "answer.txt").
 * @returns The answer file path, the exact text to write, and the ordered write steps.
 */
export function buildMathAnswerPlan(answer: string, answerFile: string = 'answer.txt'): MathAnswerPlan {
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

/**
 * Build the verification-script instructions for the math-verification flow.
 *
 * @returns The ordered verification steps (read problem.md, verify with Python, write answer.txt).
 */
export function buildVerificationSteps(): string[] {
  return [
    'Read problem.md to understand the exact question and required output format.',
    'Write a SHORT python3 verification script (plain integer arithmetic; no sympy/numpy unless installed) to double-check the derivation and edge cases.',
    'If a command fails, fix the command once and move on; never loop on a failing script.',
    'Write ONLY the final simplified answer to answer.txt via python open("answer.txt","w").write(str(ans)).',
    'Never stop after printing to stdout — the verifier fails with "missing answer.txt" if the file is never written.',
  ];
}
