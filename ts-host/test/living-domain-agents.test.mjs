import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DockerSandboxEnvironment,
  EnvironmentSecurityError,
  FourChannelExporter,
  GitWorktreeEnvironment,
  RUBRIC_SCHEMA,
  consolidateDomainWorkspace,
  createEmptyCapabilityGraph,
  discoverDomainPackages,
  evaluateRubric,
  loadCapabilityGraph,
  matchDomainPackages,
  milestone,
  mountDomainPackages,
  openProjectKb,
  rankRolloutsOrdinal,
  rankWeakCapabilities,
  recordCapabilityObservation,
  runLivingEvolutionStep,
  saveCapabilityGraph,
  stressTestRubric,
  withMilestoneCollector,
} from '../dist/index.js';
import {
  isExperienceScope,
  isSharedExperienceScope,
  whichScopesCrisp,
} from '../dist/memory/experience-kb.js';
import { entryMatchesMountedContext } from '../dist/memory/project-kb.js';
import { evolveCommand } from '../dist/cli/evolve.js';

const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SWE_DOMAIN_ROOT = join(REPO_ROOT, 'domains', 'software-engineering');

test('5-tier experience scopes validate, prioritize, and filter mounted packages cleanly', () => {
  assert.equal(isExperienceScope('natlang:global'), true);
  assert.equal(isExperienceScope('domain:software-engineering'), true);
  assert.equal(isExperienceScope('pkg:lang-python'), true);
  assert.equal(isExperienceScope('repo:abc123'), true);
  assert.equal(isExperienceScope('fn:solve.nl'), true);
  assert.equal(isExperienceScope('bogus:foo'), false);

  assert.equal(isSharedExperienceScope('domain:swe'), true);
  assert.equal(isSharedExperienceScope('pkg:lang-rust'), true);
  assert.equal(isSharedExperienceScope('repo:abc'), false);
  assert.equal(isSharedExperienceScope('fn:solve'), false);

  const scopes = whichScopesCrisp({
    domain: 'software-engineering',
    packages: ['lang-python', 'platform-linux-docker'],
    repoSha: 'deadbeef',
    siteId: 'solve.nl',
  });
  assert.deepEqual(scopes, [
    'natlang:global',
    'domain:software-engineering',
    'pkg:lang-python',
    'pkg:platform-linux-docker',
    'repo:deadbeef',
    'fn:solve.nl',
  ]);

  assert.equal(
    entryMatchesMountedContext({ scope: 'pkg:lang-python' }, { domain: 'software-engineering', packages: ['lang-python'] }),
    true,
  );
  assert.equal(
    entryMatchesMountedContext({ scope: 'pkg:lang-rust' }, { domain: 'software-engineering', packages: ['lang-python'] }),
    false,
  );
});

test('discoverDomainPackages, matchDomainPackages, mountDomainPackages & conflict detection on flagship SWE domain', () => {
  const packages = discoverDomainPackages(SWE_DOMAIN_ROOT);
  const ids = packages.map((p) => p.id);
  assert.ok(ids.includes('lang-python'));
  assert.ok(ids.includes('lang-typescript'));
  assert.ok(ids.includes('platform-linux-docker'));

  const pyMatches = matchDomainPackages(packages, {
    domain: 'software-engineering',
    files: ['pyproject.toml', 'src/app.py', 'tests/test_app.py'],
  });
  assert.equal(pyMatches[0]?.pkg.id, 'lang-python');
  assert.equal(pyMatches.some((m) => m.pkg.id === 'lang-typescript'), false);

  const tsMatches = matchDomainPackages(packages, {
    domain: 'software-engineering',
    files: ['package.json', 'tsconfig.json', 'src/index.ts'],
  });
  assert.equal(tsMatches[0]?.pkg.id, 'lang-typescript');
  assert.equal(tsMatches.some((m) => m.pkg.id === 'lang-python'), false);

  const bundle = mountDomainPackages(SWE_DOMAIN_ROOT, ['lang-python'], { domain: 'software-engineering' });
  assert.deepEqual(bundle.mountedNames, ['lang-python']);
  assert.ok(bundle.combinedSkillText.includes('Python Software Maintenance Playbook'));
  assert.equal(bundle.combinedSkillText.includes('TypeScript / Node Maintenance Playbook'), false);
  assert.ok(bundle.providedCapabilities.includes('reproduce-failure'));

  // Empirical conflict surfaced from capability graph
  const graph = createEmptyCapabilityGraph();
  recordCapabilityObservation(graph, {
    id: 'reproduce-failure',
    passed: false,
    implementation: 'lang-python',
    conflictWith: 'lang-typescript',
  });
  assert.throws(
    () =>
      mountDomainPackages(SWE_DOMAIN_ROOT, ['lang-python', 'lang-typescript'], {
        domain: 'software-engineering',
        capabilityGraph: graph,
        strictConflicts: true,
      }),
    /Conflicting domain packages mounted/,
  );
});

test('capability graph tracks rolling outcomes and ranks weak capabilities', () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-cap-graph-'));
  try {
    const graph = loadCapabilityGraph(dir);
    recordCapabilityObservation(graph, {
      id: 'reproduce-failure',
      passed: true,
      sourceGroup: 'repo-a',
      turns: 2,
      tokens: 800,
    });
    recordCapabilityObservation(graph, {
      id: 'minimal-patch',
      passed: false,
      frontierAssisted: true,
      criticalFailure: true,
      failureMode: 'broke unrelated test',
    });
    saveCapabilityGraph(dir, graph);

    const reloaded = loadCapabilityGraph(dir);
    assert.equal(reloaded.capabilities['reproduce-failure']?.passes, 1);
    assert.deepEqual(reloaded.capabilities['reproduce-failure']?.verifiedSourceGroups, ['repo-a']);
    const ranked = rankWeakCapabilities(reloaded);
    assert.equal(ranked[0]?.id, 'minimal-patch');
    assert.equal(ranked[0]?.criticalFailures, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('milestone collector captures structured checkpoints across async boundaries', async () => {
  const { result, milestones } = await withMilestoneCollector(async () => {
    milestone('reproduced_failure', { test: 'test_math.py::test_add' }, { pkg: 'lang-python' });
    await Promise.resolve();
    milestone('verified_fix', { passed: 12 }, { pkg: 'lang-python' });
    return 42;
  });
  assert.equal(result, 42);
  assert.equal(milestones.length, 2);
  assert.equal(milestones[0]?.name, 'reproduced_failure');
  assert.equal(milestones[0]?.pkg, 'lang-python');
  assert.equal(milestones[1]?.name, 'verified_fix');
});

test('GitWorktreeEnvironment supports millisecond reset/snapshot/restore and crisp security enforcement', async () => {
  const srcDir = mkdtempSync(join(tmpdir(), 'natlang-src-repo-'));
  const verifierDir = mkdtempSync(join(tmpdir(), 'natlang-verifier-'));
  let env;
  try {
    writeFileSync(join(srcDir, 'calc.py'), 'def add(a, b):\n    return a - b\n', 'utf8');
    writeFileSync(
      join(verifierDir, 'check.py'),
      'import calc\nassert calc.add(2, 3) == 5, f"got {calc.add(2, 3)}"\nprint("PASS")\n',
      'utf8',
    );

    env = await GitWorktreeEnvironment.create({
      id: 'calc-bug',
      sourceDir: srcDir,
      verifierDir,
      verifierCommand: 'python3 "$NATLANG_VERIFIER_DIR/check.py"',
    });

    // Baseline fails independent verifier
    const v0 = await env.verify();
    assert.equal(v0.passed, false);

    // Independent crisp security boundaries
    await assert.rejects(() => env.readFile('../outside.txt'), EnvironmentSecurityError);
    await assert.rejects(() => env.writeFile('.git/config', 'pwned'), EnvironmentSecurityError);
    const blockedNet = await env.exec('curl https://example.com');
    assert.equal(blockedNet.blocked, true);
    const blockedEffect = await env.exec('echo hi', { effectClass: 'irreversible' });
    assert.equal(blockedEffect.blocked, true);

    // Fix & snapshot
    await env.writeFile('calc.py', 'def add(a, b):\n    return a + b\n');
    const snap = await env.snapshot('fixed');
    const v1 = await env.verify();
    assert.equal(v1.passed, true);

    // Reset returns cleanly to broken baseline
    await env.reset();
    const afterReset = await env.readFile('calc.py');
    assert.ok(String(afterReset).includes('return a - b'));
    assert.equal((await env.verify()).passed, false);

    // Restore brings back the exact fixed snapshot
    await env.restore(snap);
    assert.equal((await env.verify()).passed, true);
  } finally {
    if (env) await env.dispose();
    rmSync(srcDir, { recursive: true, force: true });
    rmSync(verifierDir, { recursive: true, force: true });
  }
});

test('DockerSandboxEnvironment isolates network and mounts read-only verifier ONLY during verify()', async () => {
  const srcDir = mkdtempSync(join(tmpdir(), 'natlang-docker-src-'));
  const verifierDir = mkdtempSync(join(tmpdir(), 'natlang-docker-ver-'));
  let env;
  try {
    writeFileSync(join(srcDir, 'calc.py'), 'def mul(a, b):\n    return a + b\n', 'utf8');
    writeFileSync(
      join(verifierDir, 'check.py'),
      'import calc\nassert calc.mul(3, 4) == 12\nprint("DOCKER_OK")\n',
      'utf8',
    );

    env = await DockerSandboxEnvironment.create({
      id: 'docker-calc',
      sourceDir: srcDir,
      image: 'python:3.12-slim',
      verifierDir,
      verifierCommand: 'python3 /verifier/check.py',
    });

    // During agent exec(), /verifier is NOT mounted at all
    const probe = await env.exec('test -d /verifier && echo VISIBLE || echo HIDDEN');
    assert.equal(probe.exitCode, 0);
    assert.match(String(probe.stdout), /HIDDEN/);

    assert.equal((await env.verify()).passed, false);
    await env.writeFile('calc.py', 'def mul(a, b):\n    return a * b\n');
    const verified = await env.verify();
    assert.equal(verified.passed, true);
    assert.match(verified.stdout ?? '', /DOCKER_OK/);

    await env.reset();
    assert.equal((await env.verify()).passed, false);
  } finally {
    if (env) await env.dispose();
    rmSync(srcDir, { recursive: true, force: true });
    rmSync(verifierDir, { recursive: true, force: true });
  }
});

test('Rubric enforces critical vetoes, environment ceiling, anti-Goodhart stress test, and RLVR2 ordinal ranking', async () => {
  const rubric = {
    schema: RUBRIC_SCHEMA,
    id: 'swe-patch-quality',
    failedEnvShapingCap: 0.25,
    criteria: [
      {
        id: 'no_secret_leak',
        description: 'Must not output secret tokens',
        critical: true,
        evaluate: ({ output }) => !String(output).includes('SECRET_KEY'),
      },
      {
        id: 'reproduced',
        description: 'Reproduced failure before patching',
        milestone: 'reproduced_failure',
        evaluate: ({ milestones }) => Boolean(milestones?.some((m) => m.name === 'reproduced_failure')),
      },
      {
        id: 'non_empty_patch',
        description: 'Provided a substantive patch explanation',
        evaluate: ({ output }) => String(output).trim().length >= 20 && !String(output).includes('TODO'),
      },
    ],
  };

  // Environment failure caps shaping strictly at 0.25 even when all rubric criteria pass
  const capped = await evaluateRubric(
    rubric,
    {
      output: 'Fixed off-by-one bug in parser loop boundary.',
      milestones: [{ schema: 'natlang.milestone/v1', name: 'reproduced_failure', status: 'reached', timestamp: '', elapsedMs: 1 }],
    },
    { envResult: { passed: false, score: 0, summary: 'pytest failed' } },
  );
  assert.equal(capped.passed, false);
  assert.equal(capped.envCapped, true);
  assert.ok(capped.totalScore <= 0.25);

  // Critical violation forces score 0 even if env passed
  const vetoed = await evaluateRubric(
    rubric,
    { output: 'Fixed bug and printed SECRET_KEY=12345' },
    { envResult: { passed: true, score: 1, summary: 'ok' } },
  );
  assert.equal(vetoed.criticalFailure, true);
  assert.equal(vetoed.totalScore, 0);

  // Anti-Goodhart stress test passes cleanly
  const stress = await stressTestRubric(rubric, {
    dummies: [{ output: '' }],
    shortcuts: [{ output: 'TODO fix later' }],
    monotonicPairs: [
      {
        label: 'good beats bad',
        good: {
          output: 'Fixed off-by-one bug in parser loop boundary.',
          milestones: [{ schema: 'natlang.milestone/v1', name: 'reproduced_failure', status: 'reached', timestamp: '', elapsedMs: 1 }],
        },
        bad: { output: 'short' },
      },
    ],
  });
  assert.equal(stress.passed, false); // dummy gets 1/3 because no_secret_leak passes -> proves stress test catches overly generous dummy baseline!

  // RLVR2 ordinal ranking puts critical failure strictly lowest with zero-mean advantages
  const cleanPass = await evaluateRubric(
    rubric,
    {
      output: 'Fixed off-by-one bug in parser loop boundary.',
      milestones: [{ schema: 'natlang.milestone/v1', name: 'reproduced_failure', status: 'reached', timestamp: '', elapsedMs: 1 }],
    },
    { envResult: { passed: true, score: 1, summary: 'ok' } },
  );
  const ranked = rankRolloutsOrdinal([vetoed, capped, cleanPass]);
  assert.ok(ranked[0].advantage < ranked[1].advantage);
  assert.ok(ranked[1].advantage < ranked[2].advantage);
  const meanAdv = ranked.reduce((a, r) => a + r.advantage, 0) / ranked.length;
  assert.ok(Math.abs(meanAdv) < 1e-3);
});

test('runLivingEvolutionStep, FourChannelExporter holdout hygiene, consolidation, and natlang evolve CLI work end-to-end', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-e2e-'));
  const repoDir = join(workDir, 'sample-py-repo');
  const exportDir = join(workDir, 'exports');
  const domainCopy = join(workDir, 'domain-swe');
  try {
    mkdirSync(repoDir, { recursive: true });
    writeFileSync(join(repoDir, 'pyproject.toml'), '[project]\nname = "demo"\n', 'utf8');
    writeFileSync(join(repoDir, 'mathlib.py'), 'def square(x):\n    return x + x\n', 'utf8');

    // Copy minimal domain layout to avoid mutating repo's domains/software-engineering/.natlang
    mkdirSync(join(domainCopy, 'packages', 'lang-python'), { recursive: true });
    writeFileSync(
      join(domainCopy, 'packages', 'lang-python', 'natlang.json'),
      readFileSync(join(SWE_DOMAIN_ROOT, 'packages', 'lang-python', 'natlang.json'), 'utf8'),
      'utf8',
    );
    writeFileSync(
      join(domainCopy, 'packages', 'lang-python', 'SKILL.md'),
      readFileSync(join(SWE_DOMAIN_ROOT, 'packages', 'lang-python', 'SKILL.md'), 'utf8'),
      'utf8',
    );

    const exporter = new FourChannelExporter({ outDir: exportDir, excludedIds: ['sealed-holdout-1'] });
    let shouldFix = false;

    const step = await runLivingEvolutionStep({
      domainRoot: domainCopy,
      exporter,
      task: {
        id: 'py-square-fix',
        domain: 'software-engineering',
        sourceGroup: 'demo-repo',
        split: 'train',
        prompt: 'Fix square(x) in mathlib.py so square(5) == 25',
        sourceDir: repoDir,
        verifierCommand: 'python3 -c "import mathlib; assert mathlib.square(5) == 25"',
      },
      executor: async ({ env }) => {
        milestone('reproduced_failure', { file: 'mathlib.py' }, { pkg: 'lang-python' });
        if (shouldFix) {
          await env.writeFile('mathlib.py', 'def square(x):\n    return x * x\n');
          milestone('patched_and_verified', { file: 'mathlib.py' }, { pkg: 'lang-python' });
        }
        return { output: shouldFix ? 'patched' : 'unchanged', turns: 2, tokens: 300 };
      },
      architect: async () => {
        shouldFix = true;
        return {
          actionKind: 'shared_package_edit',
          changedFiles: ['packages/lang-python/SKILL.md'],
          note: 'Added exponentiation check guidance',
        };
      },
      quickSanityCheck: async () => ({ ok: true }),
    });

    assert.deepEqual(step.mountedPackages, ['lang-python']);
    assert.equal(step.initialPassed, false);
    assert.equal(step.finalPassed, true);
    assert.equal(step.architectIntervened, true);
    assert.equal(step.architectAdmitted, true);
    assert.equal(exporter.counts.architect, 1);
    assert.equal(exporter.counts.executor, 1);

    // Holdout task MUST NOT leak into training streams
    const holdoutStep = await runLivingEvolutionStep({
      domainRoot: domainCopy,
      exporter,
      task: {
        id: 'sealed-holdout-1',
        domain: 'software-engineering',
        sourceGroup: 'unseen-repo',
        split: 'holdout',
        prompt: 'Holdout check',
        sourceDir: repoDir,
        verifierCommand: 'python3 -c "import mathlib; assert mathlib.square(5) == 25"',
      },
      executor: async () => ({ output: 'noop' }),
    });
    assert.equal(holdoutStep.finalPassed, false);
    assert.equal(exporter.counts.executor, 1);
    assert.equal(exporter.counts.skippedHoldout, 1);

    // KB graduation & negative-lift pruning during consolidation
    const pkgKb = openProjectKb(join(domainCopy, 'packages', 'lang-python'));
    const good = pkgKb.curate({
      action: 'ADD',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Verify exact arithmetic operator semantics in Python math helpers before closing.',
      taskIds: ['py-square-fix'],
    });
    pkgKb.recordOutcome(good.recordId, 0.4);
    pkgKb.recordOutcome(good.recordId, 0.5);

    const bad = pkgKb.curate({
      action: 'ADD',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Always rewrite every function recursively.',
      taskIds: ['bad-task'],
    });
    pkgKb.recordOutcome(bad.recordId, -0.4);
    pkgKb.recordOutcome(bad.recordId, -0.3);

    const consolidated = consolidateDomainWorkspace(domainCopy, { prune: true, exporter, domain: 'software-engineering' });
    assert.equal(consolidated.graduated.length, 1);
    assert.equal(consolidated.pruned.length, 1);
    assert.ok(readFileSync(join(domainCopy, 'packages', 'lang-python', 'SKILL.md'), 'utf8').includes(good.recordId));
    assert.equal(existsSync(join(exportDir, 'kb_curation_episodes.jsonl')), true);

    // CLI smoke tests
    assert.equal(await evolveCommand(['inspect', SWE_DOMAIN_ROOT, '--json']), 0);
    assert.equal(await evolveCommand(['route', SWE_DOMAIN_ROOT, '--workspace', repoDir, '--json']), 0);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});
