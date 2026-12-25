/**
 * Deterministic math-verification script builder.
 *
 * The recurring math/quantitative reasoning failure mode is writing the
 * verification script to an absolute path that escapes the workspace root,
 * then trying to run it and getting "Permission denied" / "No such file".
 * The fix is to write the script INSIDE the workspace (e.g. verify.py) and
 * run it with python3.
 */

export interface VerifyScriptPlan {
  scriptPath: string;
  runCommand: string;
  steps: string[];
}

/**
 * Build the in-workspace verification script plan.
 *
 * @param scriptPath - Relative path inside the workspace (default "verify.py").
 * @returns The relative script path, the python3 run command, and ordered steps.
 */
export function buildVerifyScriptPlan(scriptPath: string = 'verify.py'): VerifyScriptPlan {
  const trimmed = scriptPath.trim();
  if (!trimmed) {
    throw new Error('scriptPath must be a non-empty relative path inside the workspace.');
  }
  if (trimmed.startsWith('/') || trimmed.includes('..')) {
    throw new Error('scriptPath must be a relative path inside the workspace, not an absolute path.');
  }
  return {
    scriptPath: trimmed,
    runCommand: 'python3 ' + trimmed,
    steps: [
      'Write the verification script to ' + trimmed + ' (a RELATIVE path inside the workspace).',
      'Run it with: ' + 'python3 ' + trimmed + '.',
      'Fix the command once if it fails; never loop on a failing script.',
    ],
  };
}
