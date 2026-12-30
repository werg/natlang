import { detectBuildTestPlan } from './polyglotBuildTest.js';

export interface PolyglotPreFlightContext {
  sh: (cmd: string, opts?: { timeoutMs?: number }) => Promise<{ exitCode: number; stdout: string; stderr: string }>;
  read: (relPath: string) => Promise<string>;
  listFiles: (relDir?: string) => Promise<string[]>;
  workspaceFiles: string[];
  taskPrompt: string;
  domainId: string;
}

/**
 * Deterministic pre-flight hook for multi-language coding workspaces.
 * Detects the workspace ecosystem, key source/test files, and exact local build/test commands
 * before Turn 1 so the executor can focus directly on implementation and real test execution.
 */
export async function preFlight(ctx: PolyglotPreFlightContext): Promise<string | null> {
  if (ctx.workspaceFiles.length === 0) return null;

  let pkgJsonText: string | undefined;
  const hasPkgJson = ctx.workspaceFiles.some((f) => f === 'package.json' || f.endsWith('/package.json'));
  if (hasPkgJson) {
    try {
      pkgJsonText = await ctx.read('package.json');
    } catch {
      pkgJsonText = undefined;
    }
  }

  const plan = detectBuildTestPlan(ctx.workspaceFiles, pkgJsonText);
  if (plan.ecosystem === 'unknown' && plan.detectedFiles.length === 0) return null;

  const lines: string[] = [
    `[polyglot-build-test pre-flight] Ecosystem: ${plan.ecosystem} | Runner: ${plan.runner}`,
  ];
  if (plan.buildCommand) lines.push(`- Build command: ${plan.buildCommand}`);
  if (plan.typecheckCommand) lines.push(`- Typecheck command: ${plan.typecheckCommand}`);
  if (plan.testCommand) lines.push(`- Test command: ${plan.testCommand}`);
  if (plan.detectedFiles.length > 0) {
    lines.push(`- Key files: ${plan.detectedFiles.slice(0, 14).join(', ')}`);
  }
  lines.push(
    `Next step: inspect target files, implement the minimal fix, and run \`polyglotBuildTest.runPolyglotBuildTest(sh, workspaceFiles)\` in \`eval\` (or run the exact test command above) before calling return_result.`,
  );
  const out = lines.join('\n');
  return out.length > 1500 ? `${out.slice(0, 1460)}\n... [truncated]` : out;
}
