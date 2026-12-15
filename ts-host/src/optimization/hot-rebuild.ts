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
import { fingerprint } from '../adaptation/identity.js';
import type { ProgramDescriptor } from '../adaptation/types.js';
import { buildProject } from '../compiler/node-project.js';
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
  if (!options.calibrationSamples.length) {
    throw new Error('compileAndPersistDecisionArtifact requires at least one visible dev calibration sample.');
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
  report: CrispVerificationReport;
  digest: string;
};

/**
 * Verify a candidate guarded crisp fast-path over strictly visible `devFit` and `devCanary`
 * partitions (never held-out confirmation!) and persist both the TypeScript fast-path module
 * and its 0-FP verification manifest into the committed project folder.
 */
export async function verifyAndPersistCrispFastPath<A extends unknown[], R>(
  folder: WritableFolderTarget,
  options: {
    siteId: string;
    sourceCode: string;
    crispFn: CrispFastPathFn<A, R>;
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
  const report = await verifyCrispCandidate(
    options.crispFn,
    { dev: options.devFit, confirmation: options.devCanary },
    { minCoverage: options.minCoverage, ensures: options.ensures },
  );
  const digest = fingerprint({ siteId: options.siteId, sourceCode: options.sourceCode, report });
  if (!report.promoted) {
    return { promoted: false, report, digest };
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
        digest,
        partitionScope: 'visible-dev-fit-and-canary',
        verification: report,
      },
      null,
      2,
    )}\n`,
  );
  return {
    promoted: true,
    manifestPath,
    modulePath,
    report,
    digest,
  };
}
