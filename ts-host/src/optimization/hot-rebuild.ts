/**
 * Hot-rebuild `PreparedSuite` across directory-reducer edits, plus artifact-persisting wrappers
 * for calibrated decision compilation and 0-FP guarded crisp fast-path promotion.
 *
 * Bridges authoring (directory reducers) with sample-efficient local adaptation (`adapt()`),
 * preserving the shared UsageGateway budget and 3-axis Pareto ledger across structural refactors.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';
import { fingerprint } from '../adaptation/identity.js';
import type { ProgramDescriptor } from '../adaptation/types.js';
import { buildProject } from '../compiler/node-project.js';
import { checkConstrainedSource } from '../compiler/policy.js';
import { formatDiagnostics } from '../compiler/project.js';
import { evaluationProjectFiles } from '../evaluation/project-files.js';
import type { PreparedSuite } from '../evaluation/types.js';
import { sourceFiles } from '../improvement/host.js';
import type { Folder, FolderHandle, FolderSnapshot } from '../native/scoped-fs.js';

export type WritableFolderTarget = Folder | FolderHandle;

function writeToFolderTarget(target: WritableFolderTarget, path: string, content: string): void {
  const asFolder = target as { writeText?: (p: string, c: string) => void; folder?: Folder };
  if (typeof asFolder.writeText === 'function') {
    asFolder.writeText(path, content);
    return;
  }
  if (asFolder.folder && typeof asFolder.folder.writeText === 'function') {
    asFolder.folder.writeText(path, content);
    return;
  }
  throw new TypeError('compile target must be a writable Folder or FolderHandle');
}
import {
  verifyCrispCandidate,
  type CrispFastPathFn,
  type CrispTraceCase,
  type CrispVerificationReport,
} from '../tune/crisp-promote.js';
import {
  calibrateTemperature,
  COMPILED_DECISION_SCHEMA,
  type CompiledDecisionArtifact,
  type DecisionCalibrationSample,
} from '../tune/decision-compile.js';

export type HotRebuildDiagnostic = {
  file: string;
  line: number;
  column: number;
  code: string;
  message: string;
  severity: 'error' | 'warning';
};

export type HotRebuildResult =
  | {
      ok: true;
      prepared: PreparedSuite;
      sourceDigest: string;
      diagnostics: readonly HotRebuildDiagnostic[];
    }
  | {
      ok: false;
      sourceDigest: string;
      diagnostics: readonly HotRebuildDiagnostic[];
      formatted: string;
    };

function selectComponentsForSuite(
  program: ProgramDescriptor,
  selection: PreparedSuite['suite']['components'],
): string[] {
  if (Array.isArray(selection)) {
    const valid = new Set(program.components.map((c) => c.key));
    return selection.filter((key) => valid.has(key));
  }
  if (selection === 'guidance-only') {
    return program.components.filter((c) => c.kind === 'program.guidance').map((c) => c.key);
  }
  if (selection === 'lambda-only') {
    return program.components.filter((c) => c.kind === 'lambda.instructions').map((c) => c.key);
  }
  return program.components.map((c) => c.key);
}

/**
 * Recompile a valid edited `FolderSnapshot` into a refreshed `PreparedSuite` while keeping
 * the caller's existing cases, `UsageGateway`, and `ParetoLedger` intact.
 */
export function rebuildPreparedSuiteFromFolder(
  prepared: PreparedSuite,
  folder: FolderSnapshot,
  buildRoot: string,
  options: { constrained?: boolean } = {},
): HotRebuildResult {
  const files = sourceFiles(folder);
  const sourceDigest = folder.digest;
  const projectDir = join(buildRoot, sourceDigest.slice(0, 24));
  const outDir = join(projectDir, 'build');
  mkdirSync(projectDir, { recursive: true });
  for (const [relPath, text] of Object.entries(files)) {
    const dest = join(projectDir, relPath);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, text);
  }
  if (!files['package.json']) {
    writeFileSync(join(projectDir, 'package.json'), JSON.stringify({ type: 'module' }));
  }

  const targetRuntimeUrl = new URL('../improvement/target-runtime.js', import.meta.url).href;
  const targetRuntimeTypes = fileURLToPath(new URL('../improvement/target-runtime.d.ts', import.meta.url));
  const result = buildProject({
    project: projectDir,
    files: evaluationProjectFiles,
    programId: prepared.program.id,
    guidance: prepared.suite.program.guidance,
    services: prepared.suite.services,
    outDir,
    write: true,
    writeDeclarations: false,
    constrained: options.constrained ?? true,
    runtimeModule: {
      specifiers: ['@natlang/node', '@natlang/browser'],
      url: targetRuntimeUrl,
      types: targetRuntimeTypes,
    },
  });

  const diagnostics: HotRebuildDiagnostic[] = result.diagnostics.map((d) => ({
    file: d.file ?? '',
    line: d.line ?? 0,
    column: d.column ?? 0,
    code: d.code ?? 'compile-error',
    message: d.message,
    severity: d.severity === 'warning' ? 'warning' : 'error',
  }));

  if (!result.ok || !result.manifest.adaptation) {
    return {
      ok: false,
      sourceDigest,
      diagnostics,
      formatted: formatDiagnostics(result.diagnostics),
    };
  }

  const nextProgram = result.manifest.adaptation;
  const compiledEntry = pathToFileURL(
    join(outDir, prepared.suite.program.entry.replace(/\.m?ts$/, '.js')),
  ).href;
  const nextComponents = selectComponentsForSuite(nextProgram, prepared.suite.components);
  const nextSuiteHash = fingerprint({
    baseSuiteHash: prepared.suiteHash,
    sourceDigest,
    program: nextProgram,
    components: nextComponents,
  });

  return {
    ok: true,
    sourceDigest,
    diagnostics,
    prepared: {
      ...prepared,
      program: nextProgram,
      components: nextComponents,
      compiledEntry,
      suiteHash: nextSuiteHash,
    },
  };
}

export type PersistedDecisionCompileResult = {
  artifactPath: string;
  artifact: CompiledDecisionArtifact;
  digest: string;
};

/**
 * Calibrate temperature on visible `dev` samples and persist the `CompiledDecisionArtifact`
 * directly into the project folder under `.natlang/compiled/decisions/<site>.json`.
 */
export function compileAndPersistDecisionArtifact(
  folder: WritableFolderTarget,
  options: {
    siteId: string;
    labels: readonly string[];
    calibrationSamples: readonly DecisionCalibrationSample[];
    fastThreshold?: number;
    riskThresholds?: Readonly<Record<string, number>>;
  },
): PersistedDecisionCompileResult {
  if (!options.labels || options.labels.length < 2) {
    throw new Error('compileAndPersistDecisionArtifact requires at least two decision labels.');
  }
  if (!options.calibrationSamples.length) {
    throw new Error('compileAndPersistDecisionArtifact requires at least one visible dev calibration sample.');
  }
  for (let i = 0; i < options.calibrationSamples.length; i++) {
    const sample = options.calibrationSamples[i]!;
    if (!Array.isArray(sample.logits) || sample.logits.length !== options.labels.length) {
      throw new Error(
        `Calibration sample ${i} logits length (${sample.logits?.length ?? 0}) must match labels length (${options.labels.length}).`,
      );
    }
    if (sample.logits.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
      throw new Error(`Calibration sample ${i} contains non-finite logits.`);
    }
    if (!Number.isInteger(sample.targetIndex) || sample.targetIndex < 0 || sample.targetIndex >= options.labels.length) {
      throw new Error(`Calibration sample ${i} targetIndex ${sample.targetIndex} is out of range.`);
    }
  }
  const cal = calibrateTemperature(options.calibrationSamples);
  const artifact: CompiledDecisionArtifact = {
    schema: COMPILED_DECISION_SCHEMA,
    siteId: options.siteId,
    labels: [...options.labels],
    temperature: cal.temperature,
    fastThreshold: options.fastThreshold ?? 0.85,
    ...(options.riskThresholds ? { riskThresholds: options.riskThresholds } : {}),
    devMetrics: {
      nllBefore: cal.nllBefore,
      nllAfter: cal.nllAfter,
      eceBefore: cal.eceBefore,
      eceAfter: cal.eceAfter,
      sampleCount: options.calibrationSamples.length,
    },
  };
  const safeSite = options.siteId.replace(/[^A-Za-z0-9_.-]/g, '_');
  const artifactPath = `.natlang/compiled/decisions/${safeSite}.json`;
  writeToFolderTarget(folder, artifactPath, `${JSON.stringify(artifact, null, 2)}\n`);
  return {
    artifactPath,
    artifact,
    digest: fingerprint(artifact),
  };
}

export type PersistedCrispPromoteResult = {
  promoted: boolean;
  manifestPath?: string;
  modulePath?: string;
  sourceDigest?: string;
  report: CrispVerificationReport;
  digest: string;
};

function compileAndLoadCrispModule<A extends unknown[], R>(
  siteId: string,
  sourceCode: string,
): { ok: true; fn: CrispFastPathFn<A, R>; exportName: string } | { ok: false; reason: string } {
  if (typeof sourceCode !== 'string' || !sourceCode.trim()) {
    return { ok: false, reason: 'crisp fast-path sourceCode must be non-empty' };
  }
  const safeSite = siteId.replace(/[^A-Za-z0-9_.-]/g, '_');
  const sf = ts.createSourceFile(`${safeSite}.ts`, sourceCode, ts.ScriptTarget.ES2022, true);
  const constrainedIssues = checkConstrainedSource(sf);
  if (constrainedIssues.length) {
    return {
      ok: false,
      reason: `written crisp module violates constrained source policy: ${constrainedIssues.map((i) => i.message).join('; ')}`,
    };
  }
  const transpiled = ts.transpileModule(sourceCode, {
    fileName: `${safeSite}.ts`,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      strict: true,
    },
  });
  const errors = (transpiled.diagnostics ?? []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (errors.length) {
    const msgs = errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' ')).join('; ');
    return { ok: false, reason: `written crisp module failed TypeScript compilation: ${msgs}` };
  }
  const moduleObj: { exports: Record<string, unknown> } = { exports: {} };
  const sandbox = vm.createContext({
    exports: moduleObj.exports,
    module: moduleObj,
  });
  try {
    const script = new vm.Script(transpiled.outputText, { filename: `${safeSite}.js` });
    script.runInContext(sandbox, { timeout: 500 });
  } catch (err) {
    return {
      ok: false,
      reason: `written crisp module failed to initialize: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  const exp = moduleObj.exports as Record<string, unknown>;
  const candidates = [siteId, 'default', 'fastPath'];
  for (const name of candidates) {
    if (typeof exp[name] === 'function') {
      return { ok: true, fn: exp[name] as CrispFastPathFn<A, R>, exportName: name };
    }
  }
  const exportedFns = Object.entries(exp).filter(([, v]) => typeof v === 'function');
  if (exportedFns.length === 1) {
    return { ok: true, fn: exportedFns[0]![1] as CrispFastPathFn<A, R>, exportName: exportedFns[0]![0] };
  }
  return {
    ok: false,
    reason: `written crisp module must export a callable function named "${siteId}" (or default/unique export)`,
  };
}

/**
 * Verify a candidate guarded crisp fast-path over strictly visible `devFit` and `devCanary`
 * partitions (never held-out confirmation!) by compiling and executing the written TypeScript
 * module itself, and persist both the module and its 0-FP verification manifest into the folder.
 */
export async function verifyAndPersistCrispFastPath<A extends unknown[], R>(
  folder: WritableFolderTarget,
  options: {
    siteId: string;
    sourceCode: string;
    crispFn?: CrispFastPathFn<A, R>;
    devFit: readonly CrispTraceCase<A, R>[];
    devCanary: readonly CrispTraceCase<A, R>[];
    minCoverage?: number;
    ensures?: (value: R, args: A) => boolean | Promise<boolean>;
  },
): Promise<PersistedCrispPromoteResult> {
  const fitIds = new Set(options.devFit.map((c) => c.id));
  const overlap = options.devCanary.filter((c) => fitIds.has(c.id));
  if (overlap.length) {
    throw new Error(
      `crisp-promote requires disjoint devFit and devCanary partitions; overlapping caseIds: ${overlap.map((c) => c.id).join(', ')}`,
    );
  }
  const sourceDigest = fingerprint(options.sourceCode ?? '');
  const emptyStats = (n: number) => ({ total: n, hits: 0, correctHits: 0, falsePositives: 0, errors: 0, coverage: 0 });
  const loaded = compileAndLoadCrispModule<A, R>(options.siteId, options.sourceCode);
  if (!loaded.ok) {
    const report: CrispVerificationReport = {
      promoted: false,
      reason: loaded.reason,
      dev: emptyStats(options.devFit.length),
      confirmation: emptyStats(options.devCanary.length),
    };
    return {
      promoted: false,
      sourceDigest,
      report,
      digest: fingerprint({ siteId: options.siteId, sourceDigest, report }),
    };
  }

  // If caller also provided an in-memory crispFn, verify that the written module agrees on every case.
  if (options.crispFn) {
    for (const item of [...options.devFit, ...options.devCanary]) {
      let modRes: unknown;
      let fnRes: unknown;
      try {
        modRes = await loaded.fn(...item.args);
        fnRes = await options.crispFn(...item.args);
      } catch (err) {
        const report: CrispVerificationReport = {
          promoted: false,
          reason: `written module source threw while cross-checking case "${item.id}": ${err instanceof Error ? err.message : String(err)}`,
          dev: emptyStats(options.devFit.length),
          confirmation: emptyStats(options.devCanary.length),
        };
        return {
          promoted: false,
          sourceDigest,
          report,
          digest: fingerprint({ siteId: options.siteId, sourceDigest, report }),
        };
      }
      if (JSON.stringify(modRes) !== JSON.stringify(fnRes)) {
        const report: CrispVerificationReport = {
          promoted: false,
          reason: `written module source does not match supplied crispFn on case "${item.id}"`,
          dev: emptyStats(options.devFit.length),
          confirmation: emptyStats(options.devCanary.length),
        };
        return {
          promoted: false,
          sourceDigest,
          report,
          digest: fingerprint({ siteId: options.siteId, sourceDigest, report }),
        };
      }
    }
  }

  const effectiveMinCoverage = Math.max(options.minCoverage ?? 0.15, Number.EPSILON);
  const rawReport = await verifyCrispCandidate(
    loaded.fn,
    { dev: options.devFit, confirmation: options.devCanary },
    { minCoverage: effectiveMinCoverage, ensures: options.ensures },
  );
  const report: CrispVerificationReport =
    rawReport.promoted && (rawReport.dev.hits === 0 || rawReport.confirmation.hits === 0)
      ? {
          ...rawReport,
          promoted: false,
          reason: `crisp fast-path requires nonzero verified hits on both devFit (${rawReport.dev.hits}) and devCanary (${rawReport.confirmation.hits})`,
        }
      : rawReport;
  const digest = fingerprint({ siteId: options.siteId, sourceDigest, report });
  if (!report.promoted) {
    return { promoted: false, sourceDigest, report, digest };
  }
  const safeSite = options.siteId.replace(/[^A-Za-z0-9_.-]/g, '_');
  const modulePath = `.natlang/compiled/crisp/${safeSite}.ts`;
  const manifestPath = `.natlang/compiled/crisp/${safeSite}.json`;
  writeToFolderTarget(folder, modulePath, options.sourceCode);
  writeToFolderTarget(
    folder,
    manifestPath,
    `${JSON.stringify(
      {
        schema: 'natlang.crisp-fast-path/1',
        siteId: options.siteId,
        modulePath,
        exportName: loaded.exportName,
        sourceDigest,
        digest,
        partitionScope: 'visible-dev-fit-and-canary',
        devFit: report.dev,
        devCanary: report.confirmation,
        verification: {
          promoted: report.promoted,
          reason: report.reason,
          devFit: report.dev,
          devCanary: report.confirmation,
        },
      },
      null,
      2,
    )}\n`,
  );
  return {
    promoted: true,
    manifestPath,
    modulePath,
    sourceDigest,
    report,
    digest,
  };
}
