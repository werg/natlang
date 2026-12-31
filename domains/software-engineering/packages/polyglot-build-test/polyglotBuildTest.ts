/**
 * Polyglot build and test runner helper for software-engineering workspaces.
 *
 * Detects Node/TypeScript (Vitest, Jest, Mocha, node --test, tsc), C/C++17 (CMake/CTest,
 * Make, g++), Rust (cargo), Go (go test), and Python (pytest/unittest), runs build/test
 * commands through the caller's shell executor, extracts structured pass/fail counts and
 * high-signal errors, and returns bounded `compressOutput`-ready output.
 */

import { compressOutput } from '@natlang/node';

export type PolyglotEcosystem = 'node-ts' | 'cpp17' | 'rust' | 'go' | 'python' | 'unknown';

export type TestRunnerKind =
  | 'vitest'
  | 'jest'
  | 'mocha'
  | 'node-test'
  | 'npm-test'
  | 'node-check'
  | 'cmake-ctest'
  | 'make'
  | 'gpp-cpp17'
  | 'cargo'
  | 'go-test'
  | 'pytest'
  | 'unittest'
  | 'unknown';

export interface PolyglotBuildPlan {
  ecosystem: PolyglotEcosystem;
  runner: TestRunnerKind;
  buildCommand: string | null;
  typecheckCommand: string | null;
  testCommand: string;
  detectedFiles: string[];
  notes: string[];
}

export interface ParsedTestSummary {
  ok: boolean;
  exitCode: number;
  ecosystem: PolyglotEcosystem;
  runner: TestRunnerKind;
  passed: number | null;
  failed: number | null;
  skipped: number | null;
  firstErrors: string[];
  boundedOutput: string;
  truncated: boolean;
  totalChars: number;
}

export interface ShellExecOutput {
  exitCode?: number;
  code?: number;
  stdout?: string;
  stderr?: string;
  output?: string;
}

export type ShellExecLike = (command: string) => Promise<ShellExecOutput | string>;

export interface DetectBuildTestOptions {
  targetFile?: string;
  cppStandard?: string;
}

export interface RunPolyglotBuildTestOptions extends DetectBuildTestOptions {
  packageJsonText?: string;
  maxOutputChars?: number;
  runTypecheck?: boolean;
  compress?: boolean;
  compressGoal?: string;
  compressFn?: (text: string, goal: string) => Promise<unknown>;
}

export interface PolyglotRunResult extends ParsedTestSummary {
  plan: PolyglotBuildPlan;
  stage: 'build' | 'typecheck' | 'test';
  commandsRun: string[];
  compressedSummary?: string;
}

/** Single-quote a literal POSIX shell argument safely, rejecting NUL or newlines. */
export function shellQuoteArg(value: string): string {
  if (/[\u0000\r\n]/.test(value)) {
    throw new Error('Shell argument must be a single-line string without NUL bytes.');
  }
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

function normalizeFiles(files: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of files) {
    const clean = String(raw ?? '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
    if (clean) out.push(clean);
  }
  return out;
}

function fileBasename(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(idx + 1) : path;
}

function hasFileNamed(files: readonly string[], name: string): boolean {
  const lower = name.toLowerCase();
  for (const f of files) {
    if (fileBasename(f).toLowerCase() === lower) return true;
  }
  return false;
}

function filesWithExt(files: readonly string[], exts: readonly string[]): string[] {
  const out: string[] = [];
  for (const f of files) {
    const lower = f.toLowerCase();
    for (const ext of exts) {
      if (lower.endsWith(ext)) {
        out.push(f);
        break;
      }
    }
  }
  return out;
}

interface ParsedPackageJson {
  scripts: Record<string, string>;
  deps: Record<string, string>;
}

function parsePackageJson(text?: string): ParsedPackageJson {
  if (!text || !text.trim()) return { scripts: {}, deps: {} };
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const scripts: Record<string, string> = {};
    if (parsed.scripts && typeof parsed.scripts === 'object' && !Array.isArray(parsed.scripts)) {
      for (const [k, v] of Object.entries(parsed.scripts as Record<string, unknown>)) {
        if (typeof v === 'string') scripts[k] = v;
      }
    }
    const deps: Record<string, string> = {};
    for (const field of ['dependencies', 'devDependencies']) {
      const group = parsed[field];
      if (group && typeof group === 'object' && !Array.isArray(group)) {
        for (const [k, v] of Object.entries(group as Record<string, unknown>)) {
          if (typeof v === 'string') deps[k] = v;
        }
      }
    }
    return { scripts, deps };
  } catch {
    return { scripts: {}, deps: {} };
  }
}

/** Detect the workspace ecosystem and build/typecheck/test commands from its file list and optional package.json. */
export function detectBuildTestPlan(
  files: readonly string[],
  packageJsonText?: string,
  options: DetectBuildTestOptions = {},
): PolyglotBuildPlan {
  const norm = normalizeFiles(files);
  const targetArg = options.targetFile ? ' ' + shellQuoteArg(options.targetFile) : '';
  const cppStd = options.cppStandard && /^[a-z0-9+]+$/i.test(options.cppStandard) ? options.cppStandard : 'c++17';

  // 1. Rust
  const rsFiles = filesWithExt(norm, ['.rs']);
  if (hasFileNamed(norm, 'Cargo.toml') || rsFiles.length > 0) {
    return {
      ecosystem: 'rust',
      runner: 'cargo',
      buildCommand: 'cargo build --tests',
      typecheckCommand: null,
      testCommand: 'cargo test' + targetArg,
      detectedFiles: norm.filter((f) => fileBasename(f) === 'Cargo.toml' || f.endsWith('.rs')).slice(0, 12),
      notes: ['Rust workspace detected; runs cargo build --tests and cargo test.'],
    };
  }

  // 2. Go
  const goFiles = filesWithExt(norm, ['.go']);
  if (hasFileNamed(norm, 'go.mod') || goFiles.length > 0) {
    return {
      ecosystem: 'go',
      runner: 'go-test',
      buildCommand: 'go build ./...',
      typecheckCommand: null,
      testCommand: options.targetFile ? 'go test -v ' + shellQuoteArg(options.targetFile) : 'go test ./...',
      detectedFiles: norm.filter((f) => fileBasename(f) === 'go.mod' || f.endsWith('.go')).slice(0, 12),
      notes: ['Go workspace detected; runs go build ./... and go test.'],
    };
  }

  // 3. C / C++17
  const cppSources = filesWithExt(norm, ['.cpp', '.cc', '.cxx']);
  const cSources = filesWithExt(norm, ['.c']);
  const headers = filesWithExt(norm, ['.hpp', '.hh', '.hxx', '.h']);
  const hasCmake = hasFileNamed(norm, 'CMakeLists.txt');
  const hasMake = hasFileNamed(norm, 'Makefile') || hasFileNamed(norm, 'makefile');
  if (hasCmake || cppSources.length > 0 || (cSources.length > 0 && headers.length > 0) || (hasMake && (cppSources.length > 0 || cSources.length > 0 || headers.length > 0))) {
    if (hasCmake) {
      return {
        ecosystem: 'cpp17',
        runner: 'cmake-ctest',
        buildCommand: `cmake -S . -B /tmp/nl-cmake-build -DCMAKE_CXX_STANDARD=17 && cmake --build /tmp/nl-cmake-build -j`,
        typecheckCommand: null,
        testCommand: 'ctest --test-dir /tmp/nl-cmake-build --output-on-failure',
        detectedFiles: norm.filter((f) => fileBasename(f) === 'CMakeLists.txt' || /\.(cpp|cc|cxx|c|hpp|h)$/i.test(f)).slice(0, 12),
        notes: ['CMake project detected; builds out-of-tree in /tmp/nl-cmake-build so workspace stays clean.'],
      };
    }
    if (hasMake) {
      return {
        ecosystem: 'cpp17',
        runner: 'make',
        buildCommand: 'make',
        typecheckCommand: null,
        testCommand: 'make test',
        detectedFiles: norm.filter((f) => /^makefile$/i.test(fileBasename(f)) || /\.(cpp|cc|cxx|c|hpp|h)$/i.test(f)).slice(0, 12),
        notes: ['Makefile project detected; runs make then make test.'],
      };
    }
    const nonTestCpp = cppSources.filter((f) => !/(^|\/)(test|spec|tests)\b|_test\.|\btest_/i.test(f));
    const testCpp = cppSources.filter((f) => /(^|\/)(test|spec|tests)\b|_test\.|\btest_/i.test(f));
    if (testCpp.length > 0) {
      const compileList = [...nonTestCpp, ...testCpp].map((f) => shellQuoteArg(f)).join(' ');
      return {
        ecosystem: 'cpp17',
        runner: 'gpp-cpp17',
        buildCommand: `g++ -std=${cppStd} -Wall -Wextra -g -O0 ${compileList} -o /tmp/nl-cpp-test`,
        typecheckCommand: null,
        testCommand: '/tmp/nl-cpp-test',
        detectedFiles: [...nonTestCpp, ...testCpp, ...headers].slice(0, 12),
        notes: ['Direct C++17 test build targeting /tmp/nl-cpp-test (leaves workspace free of scratch binaries).'],
      };
    }
    const syntaxTargets = (cppSources.length > 0 ? cppSources : headers).map((f) => shellQuoteArg(f)).join(' ');
    return {
      ecosystem: 'cpp17',
      runner: 'gpp-cpp17',
      buildCommand: null,
      typecheckCommand: null,
      testCommand: `g++ -std=${cppStd} -Wall -Wextra -fsyntax-only ${syntaxTargets}`,
      detectedFiles: [...cppSources, ...headers].slice(0, 12),
      notes: ['Header/library C++17 sources without local tests; compiles with -fsyntax-only. Put any scratch test driver in /tmp.'],
    };
  }

  // 4. Node / TypeScript / JavaScript
  const hasPkgJson = hasFileNamed(norm, 'package.json');
  const hasTsConfig = hasFileNamed(norm, 'tsconfig.json');
  const jsTsFiles = filesWithExt(norm, ['.ts', '.tsx', '.mts', '.js', '.mjs', '.cjs']);
  if (hasPkgJson || hasTsConfig || jsTsFiles.length > 0) {
    const pkg = parsePackageJson(packageJsonText);
    const testScript = (pkg.scripts.test ?? '').trim();
    const hasRealTestScript = Boolean(testScript) && !/no test specified/i.test(testScript);
    const buildCommand = pkg.scripts.build ? 'npm run build' : null;
    const typecheckCommand = pkg.scripts.typecheck
      ? 'npm run typecheck'
      : hasTsConfig
        ? 'npx --no-install tsc --noEmit'
        : null;

    let runner: TestRunnerKind = 'node-check';
    let testCommand = '';
    const notes: string[] = [];

    if (pkg.deps.vitest || /\bvitest\b/i.test(testScript)) {
      runner = 'vitest';
      testCommand = 'npx --no-install vitest run' + targetArg;
    } else if (pkg.deps.jest || /\bjest\b/i.test(testScript)) {
      runner = 'jest';
      testCommand = 'npx --no-install jest --runInBand' + targetArg;
    } else if (pkg.deps.mocha || /\bmocha\b/i.test(testScript)) {
      runner = 'mocha';
      testCommand = 'npx --no-install mocha' + targetArg;
    } else if (/\bnode\s+--test\b/.test(testScript)) {
      runner = 'node-test';
      testCommand = options.targetFile ? 'node --test ' + shellQuoteArg(options.targetFile) : testScript;
    } else if (hasRealTestScript) {
      runner = 'npm-test';
      testCommand = options.targetFile ? `npm test -- ${shellQuoteArg(options.targetFile)}` : 'npm test';
    } else {
      const testFiles = jsTsFiles.filter((f) => /(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.(js|mjs|cjs|ts|mts)$/i.test(f));
      if (testFiles.length > 0) {
        runner = 'node-test';
        const targets = options.targetFile ? shellQuoteArg(options.targetFile) : testFiles.map((f) => shellQuoteArg(f)).join(' ');
        testCommand = `node --test ${targets}`;
      } else {
        runner = 'node-check';
        const jsEntries = filesWithExt(norm, ['.js', '.mjs', '.cjs']);
        const checkTarget = options.targetFile ?? jsEntries[0] ?? jsTsFiles[0] ?? '';
        testCommand = checkTarget && /\.(js|mjs|cjs)$/i.test(checkTarget)
          ? `node --check ${shellQuoteArg(checkTarget)}`
          : (typecheckCommand ?? 'node --version');
        notes.push('No local JS/TS test runner detected; validates syntax/types and recommends a scratch Node verification script in /tmp.');
      }
    }

    return {
      ecosystem: 'node-ts',
      runner,
      buildCommand,
      typecheckCommand,
      testCommand,
      detectedFiles: norm.filter((f) => /^(package|tsconfig)\.json$/i.test(fileBasename(f)) || /\.(ts|tsx|mts|js|mjs|cjs)$/i.test(f)).slice(0, 12),
      notes,
    };
  }

  // 5. Python
  const pyFiles = filesWithExt(norm, ['.py']);
  if (
    hasFileNamed(norm, 'pyproject.toml') ||
    hasFileNamed(norm, 'pytest.ini') ||
    hasFileNamed(norm, 'setup.cfg') ||
    hasFileNamed(norm, 'setup.py') ||
    pyFiles.length > 0
  ) {
    const hasPyTests = pyFiles.some((f) => /(^|\/)test_.*\.py$|_test\.py$|(^|\/)tests\//i.test(f));
    const hasPytestConfig = hasFileNamed(norm, 'pytest.ini') || hasFileNamed(norm, 'pyproject.toml');
    const runner: TestRunnerKind = hasPyTests || hasPytestConfig ? 'pytest' : 'unittest';
    const testCommand = runner === 'pytest'
      ? 'pytest -q' + targetArg
      : options.targetFile
        ? `python3 -m py_compile ${shellQuoteArg(options.targetFile)}`
        : 'python3 -m unittest discover -q';
    return {
      ecosystem: 'python',
      runner,
      buildCommand: null,
      typecheckCommand: null,
      testCommand,
      detectedFiles: norm.filter((f) => /^(pyproject\.toml|pytest\.ini|setup\.py|setup\.cfg)$/i.test(fileBasename(f)) || f.endsWith('.py')).slice(0, 12),
      notes: ['Python workspace detected; runs targeted pytest or unittest verification.'],
    };
  }

  return {
    ecosystem: 'unknown',
    runner: 'unknown',
    buildCommand: null,
    typecheckCommand: null,
    testCommand: '',
    detectedFiles: norm.slice(0, 12),
    notes: ['No standard build/test manifest detected; inspect files and README directly.'],
  };
}

/** Bound raw build/test output cleanly to `maxChars` keeping both head diagnostics and tail summary. */
export function boundLogOutput(
  text: string,
  maxChars: number = 4000,
): { text: string; truncated: boolean; totalChars: number } {
  const totalChars = text.length;
  const cap = Math.max(400, Math.floor(maxChars));
  if (totalChars <= cap) {
    return { text, truncated: false, totalChars };
  }
  const headLen = Math.floor(cap * 0.55);
  const tailLen = Math.floor(cap * 0.35);
  const omitted = totalChars - headLen - tailLen;
  return {
    text:
      `${text.slice(0, headLen)}\n\n... [${omitted} chars omitted of ${totalChars} total; ` +
      `pass full output to compressOutput(output, goal) to inspect middle details] ...\n\n${text.slice(-tailLen)}`,
    truncated: true,
    totalChars,
  };
}

function parseIntOrNull(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Parse structured pass/fail/skip counts and top error lines from polyglot build/test output. */
export function parseBuildTestOutput(
  output: string,
  exitCode: number,
  ecosystem: PolyglotEcosystem,
  runner: TestRunnerKind,
  maxChars: number = 4000,
): ParsedTestSummary {
  let passed: number | null = null;
  let failed: number | null = null;
  let skipped: number | null = null;

  // Strip ANSI escape codes before parsing counts and errors.
  const clean = output.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');

  // Vitest / Jest: "Tests  2 failed | 8 passed (10)" or "Tests: 1 failed, 9 passed, 10 total"
  const testsLine = clean.match(/^\s*Tests:?\s+([^\n]+)$/m);
  if (testsLine) {
    const body = testsLine[1] ?? '';
    passed = parseIntOrNull(body.match(/(\d+)\s+passed/i)?.[1]);
    failed = parseIntOrNull(body.match(/(\d+)\s+failed/i)?.[1]);
    skipped = parseIntOrNull(body.match(/(\d+)\s+(?:skipped|pending|todo)/i)?.[1]);
  }

  // Mocha: "12 passing", "2 failing", "1 pending"
  if (passed === null && failed === null) {
    const mPass = clean.match(/(\d+)\s+passing\b/i);
    const mFail = clean.match(/(\d+)\s+failing\b/i);
    const mPend = clean.match(/(\d+)\s+pending\b/i);
    if (mPass || mFail) {
      passed = parseIntOrNull(mPass?.[1]) ?? 0;
      failed = parseIntOrNull(mFail?.[1]) ?? 0;
      skipped = parseIntOrNull(mPend?.[1]);
    }
  }

  // Node --test TAP/spec summary: "# pass 5", "# fail 1", "# skipped 0"
  if (passed === null && failed === null) {
    const nPass = clean.match(/^#\s+pass\s+(\d+)/m);
    const nFail = clean.match(/^#\s+fail\s+(\d+)/m);
    const nSkip = clean.match(/^#\s+skipped\s+(\d+)/m);
    if (nPass || nFail) {
      passed = parseIntOrNull(nPass?.[1]) ?? 0;
      failed = parseIntOrNull(nFail?.[1]) ?? 0;
      skipped = parseIntOrNull(nSkip?.[1]);
    }
  }

  // Cargo test: "test result: ok. 8 passed; 0 failed; 1 ignored"
  if (passed === null && failed === null) {
    const cMatch = clean.match(/test result:\s+\w+\.\s+(\d+)\s+passed;\s+(\d+)\s+failed;\s+(\d+)\s+ignored/i);
    if (cMatch) {
      passed = parseIntOrNull(cMatch[1]);
      failed = parseIntOrNull(cMatch[2]);
      skipped = parseIntOrNull(cMatch[3]);
    }
  }

  // CTest: "90% tests passed, 1 tests failed out of 10"
  if (passed === null && failed === null) {
    const ctMatch = clean.match(/(\d+)\s+tests?\s+failed\s+out\s+of\s+(\d+)/i);
    if (ctMatch) {
      const fCount = Number(ctMatch[1]);
      const total = Number(ctMatch[2]);
      failed = fCount;
      passed = Math.max(0, total - fCount);
    }
  }

  // Pytest summary: "5 passed, 2 failed, 1 skipped in 0.42s"
  if (passed === null && failed === null) {
    const pPass = clean.match(/(\d+)\s+passed\b/i);
    const pFail = clean.match(/(\d+)\s+failed\b/i);
    const pErr = clean.match(/(\d+)\s+errors?\b/i);
    const pSkip = clean.match(/(\d+)\s+skipped\b/i);
    if (pPass || pFail || pErr) {
      passed = parseIntOrNull(pPass?.[1]) ?? 0;
      failed = (parseIntOrNull(pFail?.[1]) ?? 0) + (parseIntOrNull(pErr?.[1]) ?? 0);
      skipped = parseIntOrNull(pSkip?.[1]);
    }
  }

  // Go test verbose lines: "--- PASS:" / "--- FAIL:"
  if (passed === null && failed === null && ecosystem === 'go') {
    const goPasses = Array.from(clean.matchAll(/^---\s+PASS:/gm)).length;
    const goFails = Array.from(clean.matchAll(/^---\s+FAIL:/gm)).length;
    if (goPasses > 0 || goFails > 0) {
      passed = goPasses;
      failed = goFails;
    }
  }

  // Extract deduplicated high-signal error lines.
  const errorPatterns = [
    /error\s+TS\d+:/i,
    /:\d+:\d+:\s*(?:fatal\s+)?error:/i,
    /^error(?:\[E\d+\])?:/i,
    /undefined reference to/i,
    /^(?:FAIL|FAILED|AssertionError|TypeError|ReferenceError|SyntaxError|RangeError)\b/,
    /^E\s+(?:AssertionError|assert\s|TypeError|ValueError|KeyError|NameError|ImportError)/,
    /^---\s+FAIL:/,
    /^\s*[×✕✖]\s+/,
  ];
  const firstErrors: string[] = [];
  const seenErrors = new Set<string>();
  const lines = clean.split(/\r?\n/);
  for (let i = 0; i < lines.length && firstErrors.length < 12; i++) {
    const line = lines[i]!.trim();
    if (!line) continue;
    let matched = false;
    for (const pat of errorPatterns) {
      if (pat.test(line)) {
        matched = true;
        break;
      }
    }
    if (matched) {
      const clipped = line.length > 220 ? line.slice(0, 217) + '...' : line;
      if (!seenErrors.has(clipped)) {
        seenErrors.add(clipped);
        firstErrors.push(clipped);
      }
    }
  }

  const bounded = boundLogOutput(clean, maxChars);
  const ok = exitCode === 0 && (failed === null || failed === 0);
  return {
    ok,
    exitCode,
    ecosystem,
    runner,
    passed,
    failed,
    skipped,
    firstErrors,
    boundedOutput: bounded.text,
    truncated: bounded.truncated,
    totalChars: bounded.totalChars,
  };
}

function normalizeExecResult(raw: ShellExecOutput | string): { exitCode: number; combined: string } {
  if (typeof raw === 'string') {
    return { exitCode: 0, combined: raw };
  }
  const exitCode = typeof raw.exitCode === 'number'
    ? raw.exitCode
    : (typeof raw.code === 'number' ? raw.code : 0);
  const parts: string[] = [];
  if (raw.stdout) parts.push(raw.stdout);
  if (raw.stderr) parts.push(raw.stderr);
  if (!parts.length && raw.output) parts.push(raw.output);
  return { exitCode, combined: parts.join('\n').trim() };
}

/**
 * Detect and execute the workspace's build, optional typecheck, and test commands via `exec` (e.g. `sh`),
 * returning structured pass/fail counts, top error lines, bounded output, and optional `compressOutput` summary.
 */
export async function runPolyglotBuildTest(
  exec: ShellExecLike,
  files: readonly string[],
  options: RunPolyglotBuildTestOptions = {},
): Promise<PolyglotRunResult> {
  const plan = detectBuildTestPlan(files, options.packageJsonText, {
    targetFile: options.targetFile,
    cppStandard: options.cppStandard,
  });
  const maxOutputChars = options.maxOutputChars ?? 4000;
  const commandsRun: string[] = [];

  if (!plan.testCommand && !plan.buildCommand) {
    return {
      ok: false,
      exitCode: 1,
      ecosystem: plan.ecosystem,
      runner: plan.runner,
      passed: null,
      failed: null,
      skipped: null,
      firstErrors: ['No build or test command detected for workspace files.'],
      boundedOutput: plan.notes.join('\n'),
      truncated: false,
      totalChars: 0,
      plan,
      stage: 'build',
      commandsRun,
    };
  }

  let stage: 'build' | 'typecheck' | 'test' = 'test';
  let lastExit = 0;
  const outputChunks: string[] = [];

  // Chain build + test in a single shell invocation when both reference `/tmp/` so ephemeral
  // per-command containers do not lose `/tmp` build outputs between separate `exec()` calls.
  const sharesTmpBuildDir =
    Boolean(plan.buildCommand && plan.testCommand) &&
    !plan.typecheckCommand &&
    /\/tmp\//.test(plan.buildCommand!) &&
    /\/tmp\//.test(plan.testCommand!);

  if (sharesTmpBuildDir) {
    stage = 'test';
    const chained = `${plan.buildCommand} && ${plan.testCommand}`;
    commandsRun.push(plan.buildCommand!, plan.testCommand);
    const res = normalizeExecResult(await exec(chained));
    lastExit = res.exitCode;
    if (res.combined) outputChunks.push(`$ ${chained}\n${res.combined}`);
  } else {
    if (plan.buildCommand) {
      stage = 'build';
      commandsRun.push(plan.buildCommand);
      const res = normalizeExecResult(await exec(plan.buildCommand));
      lastExit = res.exitCode;
      if (res.combined) outputChunks.push(`$ ${plan.buildCommand}\n${res.combined}`);
    }

    if (lastExit === 0 && options.runTypecheck !== false && plan.typecheckCommand && plan.typecheckCommand !== plan.testCommand) {
      stage = 'typecheck';
      commandsRun.push(plan.typecheckCommand);
      const res = normalizeExecResult(await exec(plan.typecheckCommand));
      lastExit = res.exitCode;
      if (res.combined) outputChunks.push(`$ ${plan.typecheckCommand}\n${res.combined}`);
    }

    if (lastExit === 0 && plan.testCommand) {
      stage = 'test';
      commandsRun.push(plan.testCommand);
      const res = normalizeExecResult(await exec(plan.testCommand));
      lastExit = res.exitCode;
      if (res.combined) outputChunks.push(`$ ${plan.testCommand}\n${res.combined}`);
    }
  }

  const combinedOutput = outputChunks.join('\n\n');
  const parsed = parseBuildTestOutput(combinedOutput, lastExit, plan.ecosystem, plan.runner, maxOutputChars);

  // Teach immediately when a Node JS/TS workspace has no installed local test runner (`node_modules` missing / offline container),
  // preventing wasted turns retrying `npx jest` or `npm ls`.
  const missingLocalJsRunner =
    plan.ecosystem === 'node-ts' &&
    ['jest', 'vitest', 'mocha', 'npm-test'].includes(plan.runner) &&
    !parsed.ok &&
    /EAI_AGAIN|could not determine executable|not found|ENOENT|Cannot find module/i.test(combinedOutput);
  if (missingLocalJsRunner) {
    const hint = `Local ${plan.runner} runner is not installed in node_modules (offline sandbox); do not retry npx/npm—use polyglotBuildTest.runNodeEsmContractCheck(sh, targetFile, testSnippet) to verify exports and edge cases directly with Node.`;
    parsed.firstErrors = [hint, ...parsed.firstErrors].slice(0, 12);
    parsed.boundedOutput = `${parsed.boundedOutput}\n[Hint: ${hint}]`.trim();
  }

  let compressedSummary: string | undefined;
  if (options.compress && (parsed.truncated || !parsed.ok) && combinedOutput.length > 0) {
    const goal = options.compressGoal ?? 'Summarize build/test failures, failing test names, file paths, line numbers, and root cause.';
    const rawCompressed = options.compressFn
      ? await options.compressFn(combinedOutput, goal)
      : await compressOutput(combinedOutput, goal, { representation: 'text', tool: plan.runner });
    compressedSummary = typeof rawCompressed === 'string' ? rawCompressed : String(rawCompressed ?? '');
  }

  return {
    ...parsed,
    plan,
    stage,
    commandsRun,
    ...(compressedSummary !== undefined ? { compressedSummary } : {}),
  };
}

function assertWorkspaceRelativeSmokePath(relPath: string, label: string): string {
  const clean = String(relPath ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean || /[\u0000\r\n]/.test(clean) || clean.startsWith('/') || clean.includes('..')) {
    throw new Error(`${label} must be a single-line workspace-relative path.`);
  }
  return clean;
}

/** Syntax-check and smoke-test a workspace-relative Python file (optionally running a short Python assertion snippet). */
export async function runPythonSmoke(
  exec: ShellExecLike,
  filePath: string,
  snippet?: string,
  maxOutputChars: number = 4000,
): Promise<ParsedTestSummary> {
  const rel = assertWorkspaceRelativeSmokePath(filePath, 'filePath');
  const qRel = shellQuoteArg(rel);
  const cmd = snippet && snippet.trim()
    ? `python3 -B -m py_compile ${qRel} && python3 -B -c ${shellQuoteArg(snippet)}`
    : `python3 -B -m py_compile ${qRel} && python3 -B ${qRel}`;
  const res = normalizeExecResult(await exec(cmd));
  return parseBuildTestOutput(res.combined, res.exitCode, 'python', 'unittest', maxOutputChars);
}

/** Syntax-check and smoke-test a workspace-relative Node ESM file (optionally running an inline ESM check snippet). */
export async function runNodeEsmSmoke(
  exec: ShellExecLike,
  filePath: string,
  snippet?: string,
  maxOutputChars: number = 4000,
): Promise<ParsedTestSummary> {
  const rel = assertWorkspaceRelativeSmokePath(filePath, 'filePath');
  const qRel = shellQuoteArg(rel);
  const cmd = snippet && snippet.trim()
    ? `node --check ${qRel} && node --input-type=module -e ${shellQuoteArg(snippet)}`
    : `node --check ${qRel} && node ${qRel}`;
  const res = normalizeExecResult(await exec(cmd));
  return parseBuildTestOutput(res.combined, res.exitCode, 'node-ts', 'node-check', maxOutputChars);
}

export interface CppSmokeOptions {
  /** C++ language standard (default `'c++17'`). */
  standard?: string;
  /** Optional temporary C++ driver code compiled alongside `sources` inside `.scratch/`. */
  driverCode?: string;
  /** Optional extra compiler flags (e.g. `['-I.', '-lm']`). */
  extraFlags?: readonly string[];
  /** Maximum characters kept in bounded output (default 4000). */
  maxOutputChars?: number;
}

/**
 * Compile and run C++17 workspace-relative sources using a scratch binary under `.scratch/`
 * (cleaned up immediately after execution so the workspace remains free of stray binaries).
 */
export async function compileAndRunCppSmoke(
  exec: ShellExecLike,
  sources: readonly string[] | string,
  options: CppSmokeOptions = {},
): Promise<ParsedTestSummary> {
  const list = (Array.isArray(sources) ? sources : [sources]).map((s) =>
    assertWorkspaceRelativeSmokePath(s, 'source'),
  );
  if (list.length === 0) {
    throw new Error('compileAndRunCppSmoke requires at least one workspace-relative C++ source file.');
  }
  const std = options.standard && /^[a-z0-9+]+$/i.test(options.standard) ? options.standard : 'c++17';
  const extraFlags = (options.extraFlags ?? [])
    .filter((f) => typeof f === 'string' && f.trim().length > 0 && !/[\u0000\r\n]/.test(f))
    .map((f) => shellQuoteArg(f.trim()))
    .join(' ');
  const binPath = '.scratch/cpp_smoke_bin';
  const driverPath = '.scratch/cpp_smoke_driver.cpp';
  const quotedSources = list.map((s) => shellQuoteArg(s)).join(' ');
  const flagPart = extraFlags ? `${extraFlags} ` : '';
  const quoteDriver = (code: string): string => {
    if (code.includes('\u0000')) {
      throw new Error('C++ driverCode must not contain NUL bytes.');
    }
    return "'" + code.replace(/'/g, "'\\''") + "'";
  };
  const cmd = options.driverCode && options.driverCode.trim()
    ? `mkdir -p .scratch && printf '%s' ${quoteDriver(options.driverCode)} > ${driverPath} && ` +
      `g++ -std=${std} -Wall -Wextra -I. -Iinclude -Isrc ${flagPart}${quotedSources} ${driverPath} -o ${binPath} && ` +
      `./${binPath}; rc=$?; rm -f ${binPath} ${driverPath}; exit $rc`
    : `mkdir -p .scratch && ` +
      `g++ -std=${std} -Wall -Wextra -I. -Iinclude -Isrc ${flagPart}${quotedSources} -o ${binPath} && ` +
      `./${binPath}; rc=$?; rm -f ${binPath}; exit $rc`;
  const res = normalizeExecResult(await exec(cmd));
  return parseBuildTestOutput(res.combined, res.exitCode, 'cpp17', 'gpp-cpp17', options.maxOutputChars ?? 4000);
}

export interface CompactDiagnosticDigest {
  errorCount: number;
  uniqueErrors: string[];
  compactText: string;
  truncated: boolean;
}

/**
 * Deterministically deduplicate verbose compiler, linker, pytest, Node, or Python traceback logs
 * into a compact high-signal diagnostic digest so debugging never bloats context across turns.
 */
export function summarizeDiagnostics(
  rawOutput: string,
  options: { maxErrors?: number; maxChars?: number } = {},
): CompactDiagnosticDigest {
  const maxErrors = Math.max(1, Math.min(30, Math.floor(options.maxErrors ?? 10)));
  const maxChars = Math.max(400, Math.floor(options.maxChars ?? 2_400));
  const clean = String(rawOutput ?? '').replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
  const lines = clean.split(/\r?\n/);
  const diagRe =
    /(?:error\s+TS\d+:|:\d+(?::\d+)?:\s*(?:fatal\s+)?error:|undefined reference to|^E\s+|^(?:FAIL|FAILED|AssertionError|TypeError|ValueError|ReferenceError|SyntaxError|RangeError|RuntimeError|AttributeError|KeyError|NameError|ImportError|ModuleNotFoundError)\b|File "[^"]+", line \d+|terminate called after throwing)/i;

  const uniqueErrors: string[] = [];
  const seen = new Set<string>();
  let errorCount = 0;

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (!diagRe.test(trimmed)) continue;
    errorCount += 1;
    const clipped = trimmed.length > 220 ? `${trimmed.slice(0, 217)}...` : trimmed;
    const normKey = clipped.replace(/0x[0-9a-f]+/gi, '0xADDR');
    if (!seen.has(normKey)) {
      seen.add(normKey);
      if (uniqueErrors.length < maxErrors) uniqueErrors.push(clipped);
    }
  }

  const body = uniqueErrors.length
    ? `Unique diagnostics (${uniqueErrors.length} shown of ${errorCount} error lines):\n` +
      uniqueErrors.map((e, i) => `${i + 1}. ${e}`).join('\n')
    : boundLogOutput(clean, maxChars).text;
  const bounded = boundLogOutput(body, maxChars);
  return {
    errorCount,
    uniqueErrors,
    compactText: bounded.text,
    truncated: bounded.truncated || errorCount > uniqueErrors.length,
  };
}

function shellQuoteMultiline(value: string): string {
  if (value.includes('\u0000')) {
    throw new Error('Shell snippet must not contain NUL bytes.');
  }
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

/**
 * Run a single-call Python pre-submit contract check: compiles the workspace-relative module with
 * `py_compile`, ensures workspace root is on `sys.path`, and executes an inline contract assertion
 * suite (checking return types, edge/empty inputs, formatting, and expected exceptions) with zero
 * leftover scratch files.
 */
export async function runPythonContractCheck(
  exec: ShellExecLike,
  filePath: string,
  contractSnippet: string,
  options: { maxOutputChars?: number } = {},
): Promise<ParsedTestSummary> {
  const rel = assertWorkspaceRelativeSmokePath(filePath, 'filePath');
  if (!contractSnippet || !contractSnippet.trim()) {
    throw new Error('runPythonContractCheck requires a non-empty Python assertion snippet.');
  }
  const wrapped = `import sys; sys.path.insert(0, '.')\n${contractSnippet}`;
  const qRel = shellQuoteArg(rel);
  const cmd = `python3 -B -m py_compile ${qRel} && python3 -B -c ${shellQuoteMultiline(wrapped)}`;
  const res = normalizeExecResult(await exec(cmd));
  return parseBuildTestOutput(res.combined, res.exitCode, 'python', 'unittest', options.maxOutputChars ?? 3_500);
}

/**
 * Run a single-call Node ESM pre-submit contract check from the workspace root (never `/tmp`, so
 * relative `./module.js` imports resolve cleanly and no scratch files are left behind).
 */
export async function runNodeEsmContractCheck(
  exec: ShellExecLike,
  filePath: string,
  contractSnippet: string,
  options: { maxOutputChars?: number } = {},
): Promise<ParsedTestSummary> {
  const rel = assertWorkspaceRelativeSmokePath(filePath, 'filePath');
  if (!contractSnippet || !contractSnippet.trim()) {
    throw new Error('runNodeEsmContractCheck requires a non-empty JS ESM assertion snippet.');
  }
  const qRel = shellQuoteArg(rel);
  const cmd = `node --check ${qRel} && node --input-type=module -e ${shellQuoteMultiline(contractSnippet)}`;
  const res = normalizeExecResult(await exec(cmd));
  return parseBuildTestOutput(res.combined, res.exitCode, 'node-ts', 'node-check', options.maxOutputChars ?? 3_500);
}

export interface WorkspaceCleanlinessReport {
  clean: boolean;
  modifiedFiles: string[];
  untrackedFiles: string[];
  strayScratchFiles: string[];
  summaryText: string;
}

const STRAY_SCRATCH_RE =
  /(?:^\.scratch\/|(^|\/)(?:verify|smoke|tmp_test|test_driver|mini\d+)\.(?:py|mjs|cjs|js|ts|cpp|c)$|\.(?:o|obj|out|pyc)$|(^|\/)a\.out$)/i;

/**
 * Inspect `git status --short` before final submission to catch leftover scratch test drivers,
 * compiled binaries, or unintended untracked artifacts.
 */
export async function checkWorkspaceCleanliness(exec: ShellExecLike): Promise<WorkspaceCleanlinessReport> {
  const res = normalizeExecResult(await exec('git status --short 2>/dev/null || true'));
  const modifiedFiles: string[] = [];
  const untrackedFiles: string[] = [];
  const strayScratchFiles: string[] = [];

  for (const raw of res.combined.split(/\r?\n/)) {
    if (raw.length < 4) continue;
    const code = raw.slice(0, 2);
    const file = raw.slice(3).trim();
    if (!file) continue;
    if (code === '??') {
      untrackedFiles.push(file);
      if (STRAY_SCRATCH_RE.test(file)) strayScratchFiles.push(file);
    } else {
      modifiedFiles.push(file);
    }
  }

  const clean = strayScratchFiles.length === 0;
  const summaryText = clean
    ? `Workspace clean: ${modifiedFiles.length} modified, ${untrackedFiles.length} untracked, 0 stray scratch files.`
    : `Stray scratch files detected (${strayScratchFiles.join(', ')}); remove before finishing.`;
  return { clean, modifiedFiles, untrackedFiles, strayScratchFiles, summaryText };
}
