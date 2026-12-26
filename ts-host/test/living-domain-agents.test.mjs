import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  createNatlangDomainArchitect,
  createNatlangDomainExecutor,
  discoverDomainPackages,
  evaluateRubric,
  loadCapabilityGraph,
  loadMountedDomainProcedures,
  matchDomainPackages,
  milestone,
  mountDomainPackages,
  openProjectKb,
  preflightDomainTask,
  rankRolloutsOrdinal,
  rankWeakCapabilities,
  recordCapabilityObservation,
  resolveTaskEligibility,
  retrieveFromProjectKbEntries,
  runArchitecturalConsolidation,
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
import {
  checkLessonGraduationHygiene,
  isDuplicateGraduatedSkillBullet,
  salvageRejectedArchitectRuns,
  validateDomainTypeScriptSource,
} from '../dist/evolution/index.js';
import { evolveCommand } from '../dist/cli/evolve.js';

const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SWE_DOMAIN_ROOT = join(REPO_ROOT, 'domains', 'software-engineering');

test('5-tier experience scopes validate and pre-ranking retrieval blocks unmounted packages (#7)', () => {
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

  // Irrelevant package's 1.0 exact-match lesson MUST NOT appear when only lang-python is mounted
  const now = new Date().toISOString();
  const entries = [
    {
      recordId: 'kb_rust_exact',
      scope: 'pkg:lang-rust',
      kind: 'repair',
      text: 'fix async borrow checker error in parser module',
      taskIds: ['t1'],
      sourceGroups: ['repo-rust'],
      weight: 5.0,
      uses: 5,
      observedLift: 0.9,
      createdAt: now,
      updatedAt: now,
    },
    {
      recordId: 'kb_py_relevant',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'run pytest on parser module before editing',
      taskIds: ['t2'],
      sourceGroups: ['repo-py'],
      weight: 1.0,
      uses: 1,
      observedLift: 0.1,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const retrieved = retrieveFromProjectKbEntries(entries, {
    query: 'fix async borrow checker error in parser module',
    domain: 'software-engineering',
    activePackages: ['lang-python'],
    topK: 4,
  });
  assert.equal(retrieved.some((r) => r.recordId === 'kb_rust_exact'), false);
  assert.equal(retrieved[0]?.recordId, 'kb_py_relevant');
  assert.equal(
    entryMatchesMountedContext({ scope: 'pkg:lang-rust' }, { domain: 'software-engineering', packages: ['lang-python'] }),
    false,
  );

  // Broad-scope (pkg:/domain:/global) entries must clear similarity gating so unrelated topic lessons
  // never pollute unrelated tasks, while site-pinned fn: lessons remain eligible.
  const topicEntries = [
    {
      recordId: 'kb_apache',
      scope: 'pkg:platform-linux-docker',
      kind: 'lesson',
      text: 'Apache HTTP-to-HTTPS VirtualHost Redirect permanent and .htaccess RewriteCond RewriteRule configuration.',
      taskIds: ['t_apache'],
      sourceGroups: ['so-apache'],
      weight: 1.0,
      uses: 0,
      observedLift: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      recordId: 'kb_site_pinned',
      scope: 'fn:route',
      kind: 'repair',
      text: '500 errors belong to technical.',
      taskIds: ['t_route'],
      sourceGroups: ['route-group'],
      weight: 1.0,
      uses: 0,
      observedLift: 0,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const unrelatedHits = retrieveFromProjectKbEntries(topicEntries, {
    query: 'Find all files in /app/task_file/input not owned by user testuser using find -not -user',
    domain: 'software-engineering',
    activePackages: ['platform-linux-docker'],
    topK: 4,
  });
  assert.equal(unrelatedHits.some((r) => r.recordId === 'kb_apache'), false);
  assert.equal(unrelatedHits.some((r) => r.recordId === 'kb_site_pinned'), true);
  const apacheHits = retrieveFromProjectKbEntries(topicEntries, {
    query: 'Configure Apache VirtualHost and .htaccess RewriteRule to redirect HTTP to HTTPS',
    domain: 'software-engineering',
    activePackages: ['platform-linux-docker'],
    topK: 4,
  });
  assert.equal(apacheHits[0]?.recordId, 'kb_apache');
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

test('capability graph separates mounted availability from actually exercised invocations (#6)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-cap-graph-'));
  try {
    const graph = loadCapabilityGraph(dir);
    recordCapabilityObservation(graph, {
      id: 'unused-cap',
      availableOnly: true,
      passed: true,
    });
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
    // Available-only capability MUST NOT receive invocation credit or pass count
    assert.equal(reloaded.capabilities['unused-cap']?.availableCount, 1);
    assert.equal(reloaded.capabilities['unused-cap']?.attempts, 0);
    assert.equal(reloaded.capabilities['unused-cap']?.passes, 0);

    assert.equal(reloaded.capabilities['reproduce-failure']?.passes, 1);
    assert.deepEqual(reloaded.capabilities['reproduce-failure']?.verifiedSourceGroups, ['repo-a']);
    const ranked = rankWeakCapabilities(reloaded);
    assert.equal(ranked[0]?.id, 'minimal-patch');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('GitWorktreeEnvironment preserves .gitignore fixtures across attempt 1, reset(), and restore() (#5)', async () => {
  const srcDir = mkdtempSync(join(tmpdir(), 'natlang-src-repo-'));
  const verifierDir = mkdtempSync(join(tmpdir(), 'natlang-verifier-'));
  let env;
  try {
    // Include .gitignore + an ignored fixture file that tests rely on!
    writeFileSync(join(srcDir, '.gitignore'), '*.fixture\nbuild/\n', 'utf8');
    mkdirSync(join(srcDir, 'build'), { recursive: true });
    writeFileSync(join(srcDir, 'seed.fixture'), 'GOLDEN_FIXTURE_DATA\n', 'utf8');
    writeFileSync(join(srcDir, 'build', 'dep.txt'), 'GENERATED_DEP\n', 'utf8');
    writeFileSync(join(srcDir, 'calc.py'), 'def add(a, b):\n    return a - b\n', 'utf8');
    writeFileSync(
      join(verifierDir, 'check.py'),
      [
        'import calc, pathlib',
        'assert pathlib.Path("seed.fixture").read_text().strip() == "GOLDEN_FIXTURE_DATA"',
        'assert pathlib.Path("build/dep.txt").read_text().strip() == "GENERATED_DEP"',
        'assert calc.add(2, 3) == 5',
        'print("PASS")',
      ].join('\n'),
      'utf8',
    );

    env = await GitWorktreeEnvironment.create({
      id: 'calc-bug',
      sourceDir: srcDir,
      verifierDir,
      verifierCommand: 'python3 "$NATLANG_VERIFIER_DIR/check.py"',
    });

    // Ignored fixture exists on attempt 1
    assert.equal((await env.readFile('seed.fixture')).trim(), 'GOLDEN_FIXTURE_DATA');
    assert.equal((await env.verify()).passed, false);

    // Security checks
    await assert.rejects(() => env.readFile('../outside.txt'), EnvironmentSecurityError);
    await assert.rejects(() => env.writeFile('.git/config', 'pwned'), EnvironmentSecurityError);
    assert.equal((await env.exec('curl https://example.com')).blocked, true);
    assert.equal((await env.exec('echo hi', { effectClass: 'irreversible' })).blocked, true);

    // Fix & snapshot
    await env.writeFile('calc.py', 'def add(a, b):\n    return a + b\n');
    await env.writeFile('temp-extra.fixture', 'TEMP_UNTRACKED\n');
    const snap = await env.snapshot('fixed');
    assert.equal((await env.verify()).passed, true);

    // Reset removes temp-extra.fixture AND preserves baseline ignored fixtures identically!
    await env.reset();
    assert.equal((await env.readFile('seed.fixture')).trim(), 'GOLDEN_FIXTURE_DATA');
    assert.equal((await env.readFile('build/dep.txt')).trim(), 'GENERATED_DEP');
    assert.equal(existsSync(join(env.workspaceRoot, 'temp-extra.fixture')), false);
    assert.equal((await env.verify()).passed, false);

    // Restore brings back the exact fixed snapshot including temp-extra.fixture
    await env.restore(snap);
    assert.equal((await env.readFile('temp-extra.fixture')).trim(), 'TEMP_UNTRACKED');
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

    const probe = await env.exec('test -d /verifier && echo VISIBLE || echo HIDDEN');
    assert.equal(probe.exitCode, 0);
    assert.match(String(probe.stdout), /HIDDEN/);

    // Bash built-ins (such as `source`) work inside Docker containers when bash is installed,
    // and kernel `--network none` lets scripts mention curl/ssh without false-positive regex blocks.
    const bashAndScriptProbe = await env.exec(
      "cat > ./ssh-agent-helper.sh <<'EOF'\n#!/usr/bin/env bash\n# curl -s https://example.com\nexport BASH_SOURCE_PROBE=ok\nEOF\nbash -n ./ssh-agent-helper.sh && source ./ssh-agent-helper.sh && echo \"$BASH_SOURCE_PROBE\"",
    );
    assert.equal(bashAndScriptProbe.exitCode, 0, String(bashAndScriptProbe.stderr));
    assert.equal(bashAndScriptProbe.blocked, undefined);
    assert.match(String(bashAndScriptProbe.stdout), /ok/);

    // Actual outbound network access remains denied by Docker `--network none`.
    const netProbe = await env.exec(
      'python3 -c "import socket; s=socket.socket(); s.settimeout(1); s.connect((\'1.1.1.1\', 53))"',
    );
    assert.notEqual(netProbe.exitCode, 0);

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

test('Rubric enforces critical vetoes, environment ceiling, anti-Goodhart check, and RLVR2 ordinal ranking', async () => {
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

  const vetoed = await evaluateRubric(
    rubric,
    { output: 'Fixed bug and printed SECRET_KEY=12345' },
    { envResult: { passed: true, score: 1, summary: 'ok' } },
  );
  assert.equal(vetoed.criticalFailure, true);
  assert.equal(vetoed.totalScore, 0);

  const stress = await stressTestRubric(rubric, {
    dummies: [{ output: '' }],
    shortcuts: [{ output: 'TODO fix later' }],
  });
  assert.equal(stress.passed, false);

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
});

test('Transactional evolution, paired failed+repaired traces, fail-closed eligibility, local_repair, cost accounting & JSON exit code (#1-#4, #6, #8, #9)', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-e2e-'));
  const repoDir = join(workDir, 'sample-py-repo');
  const exportDir = join(workDir, 'exports');
  const domainCopy = join(workDir, 'domain-swe');
  try {
    mkdirSync(repoDir, { recursive: true });
    writeFileSync(join(repoDir, 'pyproject.toml'), '[project]\nname = "demo"\n', 'utf8');
    writeFileSync(join(repoDir, 'mathlib.py'), 'def square(x):\n    return x + x\n', 'utf8');

    mkdirSync(join(domainCopy, 'packages', 'lang-python'), { recursive: true });
    const pyManifestPath = join(domainCopy, 'packages', 'lang-python', 'natlang.json');
    const pySkillPath = join(domainCopy, 'packages', 'lang-python', 'SKILL.md');
    writeFileSync(pyManifestPath, readFileSync(join(SWE_DOMAIN_ROOT, 'packages', 'lang-python', 'natlang.json'), 'utf8'), 'utf8');
    const originalSkill = readFileSync(join(SWE_DOMAIN_ROOT, 'packages', 'lang-python', 'SKILL.md'), 'utf8').slice(0, 2000);
    writeFileSync(pySkillPath, originalSkill, 'utf8');

    // #3: Fail-closed eligibility checks
    assert.equal(resolveTaskEligibility({ id: 't1' }).eligibility, 'blocked_unknown');
    assert.equal(resolveTaskEligibility({ id: 't1', split: 'sanity' }).canLearn, false);
    assert.equal(resolveTaskEligibility({ id: 't1', split: 'train', sourceGroup: 'secret-group' }, ['secret-group']).eligibility, 'holdout');

    const exporter = new FourChannelExporter({ outDir: exportDir, excludedIds: ['sealed-holdout-1', 'excluded-group'] });

    // #4a: Rejected shared edit (failed sanity check) MUST NOT leak to live domainRoot on disk!
    const rejectedStep = await runLivingEvolutionStep({
      domainRoot: domainCopy,
      exporter,
      task: {
        id: 'py-rejected-edit',
        domain: 'software-engineering',
        sourceGroup: 'demo-repo',
        split: 'train',
        prompt: 'Fix square(x)',
        sourceDir: repoDir,
        verifierCommand: 'python3 -c "import mathlib; assert mathlib.square(5) == 25"',
      },
      executor: async ({ env, bundle }) => {
        if (bundle.combinedSkillText.includes('USE_MULTIPLY_RULE')) {
          await env.writeFile('mathlib.py', 'def square(x):\n    return x * x\n');
        }
        return { modelId: 'local-lfm3', turns: 1, tokens: 100, exercisedCapabilities: ['reproduce-failure'] };
      },
      architect: async ({ candidateDomainRoot }) => {
        const candSkill = join(candidateDomainRoot, 'packages', 'lang-python', 'SKILL.md');
        writeFileSync(candSkill, `${readFileSync(candSkill, 'utf8')}\n- USE_MULTIPLY_RULE\n`, 'utf8');
        return {
          actionKind: 'shared_package_edit',
          architectModelId: 'local-lfm3',
          architectTokens: 250,
          decisionSummary: 'Added multiply rule',
        };
      },
      quickSanityCheck: async () => ({ ok: false, reason: 'sanity regression' }),
    });
    assert.equal(rejectedStep.architectAdmitted, false);
    assert.equal(readFileSync(pySkillPath, 'utf8'), originalSkill); // Live disk 100% untouched!

    // #4b: Admitted shared edit publishes cleanly, preserves BOTH failed & repaired executor traces,
    // produces adaptation episode, tracks separated costs & same-model self-repair (#2, #6, #8)!
    const admittedStep = await runLivingEvolutionStep({
      domainRoot: domainCopy,
      exporter,
      task: {
        id: 'py-square-fix',
        domain: 'software-engineering',
        sourceGroup: 'demo-repo',
        split: 'train',
        prompt: 'Fix square(x)',
        sourceDir: repoDir,
        verifierCommand: 'python3 -c "import mathlib; assert mathlib.square(5) == 25"',
      },
      executor: async ({ env, bundle }) => {
        milestone('reproduce-failure', { file: 'mathlib.py' });
        if (bundle.combinedSkillText.includes('USE_MULTIPLY_RULE')) {
          await env.writeFile('mathlib.py', 'def square(x):\n    return x * x\n');
          milestone('minimal-patch', { file: 'mathlib.py' });
        }
        return { modelId: 'local-lfm3', turns: 2, tokens: 300 };
      },
      architect: async ({ candidateDomainRoot }) => {
        const candSkill = join(candidateDomainRoot, 'packages', 'lang-python', 'SKILL.md');
        writeFileSync(candSkill, `${readFileSync(candSkill, 'utf8')}\n- USE_MULTIPLY_RULE\n`, 'utf8');
        return {
          actionKind: 'shared_package_edit',
          architectModelId: 'local-lfm3',
          diagnosisTokens: 50,
          architectTokens: 200,
          decisionSummary: 'Added reusable multiply operator check',
        };
      },
      quickSanityCheck: async () => ({ ok: true }),
    });

    assert.equal(admittedStep.initialPassed, false);
    assert.equal(admittedStep.finalPassed, true);
    assert.equal(admittedStep.architectAdmitted, true);
    assert.equal(admittedStep.sanityCheckRan, true);
    assert.ok(readFileSync(pySkillPath, 'utf8').includes('USE_MULTIPLY_RULE'));
    // Separated cost accounting (#8)
    assert.equal(admittedStep.costs.initialTokens, 300);
    assert.equal(admittedStep.costs.diagnosisTokens, 50);
    assert.equal(admittedStep.costs.architectTokens, 200);
    assert.equal(admittedStep.costs.retryTokens, 300);
    assert.equal(admittedStep.costs.totalLearningTokens, 850);
    assert.equal(admittedStep.costs.servingTokens, 300);

    // Paired executor traces + architect fileDiffs + adaptation episodes all written (#2)
    const execLines = readFileSync(join(exportDir, 'executor_trajectories.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    const fixTraces = execLines.filter((r) => r.taskId === 'py-square-fix');
    assert.equal(fixTraces.length, 2);
    assert.equal(fixTraces[0].passed, false);
    assert.equal(fixTraces[1].passed, true);
    assert.equal(fixTraces[1].pairedWithAttemptId, fixTraces[0].attemptId);
    assert.equal(fixTraces[1].strongerModelAssisted, false); // Same model self-repaired!

    const archLines = readFileSync(join(exportDir, 'architect_trajectories.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    const admittedArch = archLines.find((r) => r.taskId === 'py-square-fix');
    assert.ok(admittedArch.fileDiffs['packages/lang-python/SKILL.md']?.includes('USE_MULTIPLY_RULE'));
    assert.ok(existsSync(join(exportDir, 'adaptation_episodes.jsonl')));

    // #4c: local_repair MUST NOT be wiped by env.reset()!
    const localStep = await runLivingEvolutionStep({
      domainRoot: domainCopy,
      exporter,
      task: {
        id: 'py-local-only',
        domain: 'software-engineering',
        sourceGroup: 'local-repo',
        split: 'train',
        prompt: 'Apply local fix',
        sourceDir: repoDir,
        verifierCommand: 'python3 -c "import mathlib; assert mathlib.square(5) == 25"',
      },
      executor: async () => ({ modelId: 'local-lfm3', turns: 1, tokens: 80 }),
      architect: async ({ env }) => {
        await env.writeFile('mathlib.py', 'def square(x):\n    return x * x\n');
        return { actionKind: 'local_repair', changedFiles: ['mathlib.py'], architectTokens: 40 };
      },
    });
    assert.equal(localStep.finalPassed, true);
    assert.equal(localStep.architectAdmitted, true);

    // #3: Sanity & unknown-split tasks MUST NOT export or trigger architect edits
    const beforeExecCount = exporter.counts.executor;
    let sanityArchitectCalled = false;
    await runLivingEvolutionStep({
      domainRoot: domainCopy,
      exporter,
      task: {
        id: 'sanity-1',
        domain: 'software-engineering',
        split: 'sanity',
        prompt: 'Sanity check',
        sourceDir: repoDir,
        verifierCommand: 'python3 -c "import mathlib; assert mathlib.square(5) == 25"',
      },
      executor: async () => ({ output: 'noop' }),
      architect: async () => {
        sanityArchitectCalled = true;
        return null;
      },
    });
    assert.equal(sanityArchitectCalled, false);
    assert.equal(exporter.counts.executor, beforeExecCount);

    // #3: Consolidation KB curation respects excluded sourceGroups
    const pkgKb = openProjectKb(join(domainCopy, 'packages', 'lang-python'));
    const blockedEntry = pkgKb.curate({
      action: 'ADD',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Secret holdout lesson',
      taskIds: ['sealed-holdout-1', 'sealed-holdout-2', 'sealed-holdout-3'],
      sourceGroups: ['excluded-group', 'other-group'],
    });
    pkgKb.recordOutcome(blockedEntry.recordId, 0.5);
    pkgKb.recordOutcome(blockedEntry.recordId, 0.5);
    pkgKb.recordOutcome(blockedEntry.recordId, 0.5);
    pkgKb.recordOutcome(blockedEntry.recordId, 0.5);
    const prevSkipped = exporter.counts.skippedIneligible;
    consolidateDomainWorkspace(domainCopy, { exporter, domain: 'software-engineering' });
    assert.ok(exporter.counts.skippedIneligible > prevSkipped);

    // #1: Real NatLang executor wired via createNatlangDomainExecutor + CallStore
    const callStoreDir = join(workDir, 'calls');
    let driverTurns = 0;
    const realExec = createNatlangDomainExecutor({
      callStoreDir,
      modelId: 'mock-natlang-executor',
      maxTurns: 4,
      driver: async () => {
        driverTurns++;
        if (driverTurns === 1) {
          return {
            calls: [
              [
                'eval',
                {
                  code: `
                    await env.writeFile('mathlib.py', 'def square(x):\\n    return x * x\\n');
                    milestones.record('minimal-patch', { file: 'mathlib.py' });
                  `,
                },
              ],
            ],
            prompt_tokens: 50,
            completion_tokens: 30,
          };
        }
        return {
          calls: [
            [
              'return_result',
              {
                status: 'success',
                value: { summary: 'fixed square', editedFiles: ['mathlib.py'], capabilitiesUsed: ['minimal-patch'] },
              },
            ],
          ],
          prompt_tokens: 20,
          completion_tokens: 15,
        };
      },
    });
    const realStep = await runLivingEvolutionStep({
      domainRoot: domainCopy,
      exporter,
      task: {
        id: 'real-natlang-exec',
        domain: 'software-engineering',
        sourceGroup: 'demo-repo',
        split: 'train',
        prompt: 'Fix square(x) in mathlib.py',
        sourceDir: repoDir,
        verifierCommand: 'python3 -c "import mathlib; assert mathlib.square(5) == 25"',
      },
      executor: realExec,
    });
    assert.equal(realStep.finalPassed, true);
    assert.ok(realStep.costs.initialTokens > 0);
    assert.equal(existsSync(callStoreDir), true);

    // #1 & #9: preflight verifies reset cleanly without exporting, and --json preserves non-zero exit code on failure
    const pf = await preflightDomainTask({
      id: 'pf-1',
      domain: 'software-engineering',
      split: 'train',
      prompt: 'preflight',
      sourceDir: repoDir,
      verifierCommand: 'python3 -c "import mathlib; assert mathlib.square(5) == 25"',
    });
    assert.equal(pf.baselinePassed, false);
    assert.equal(pf.resetVerified, true);

    const tasksJson = join(workDir, 'tasks.json');
    writeFileSync(
      tasksJson,
      JSON.stringify([
        {
          id: 'pf-cli-1',
          domain: 'software-engineering',
          split: 'train',
          prompt: 'preflight',
          sourceDir: repoDir,
          verifierCommand: 'python3 -c "import mathlib; assert mathlib.square(5) == 25"',
        },
      ]),
      'utf8',
    );
    assert.equal(await evolveCommand(['preflight', domainCopy, '--tasks', tasksJson, '--json']), 0);

    // Flaky/non-deterministic verifier fails preflight even under --json (exit code 1, not 0!)
    const flakyMarker = join(workDir, 'flaky.marker');
    const flakyTasksJson = join(workDir, 'flaky-tasks.json');
    writeFileSync(
      flakyTasksJson,
      JSON.stringify([
        {
          id: 'pf-flaky',
          domain: 'software-engineering',
          split: 'train',
          prompt: 'flaky verifier',
          sourceDir: repoDir,
          verifierCommand: `if [ -f "${flakyMarker}" ]; then exit 1; else touch "${flakyMarker}"; exit 0; fi`,
        },
      ]),
      'utf8',
    );
    assert.equal(await evolveCommand(['preflight', domainCopy, '--tasks', flakyTasksJson, '--json']), 1);

    assert.equal(await evolveCommand(['inspect', SWE_DOMAIN_ROOT, '--json']), 0);
    assert.equal(await evolveCommand(['route', SWE_DOMAIN_ROOT, '--workspace', repoDir, '--json']), 0);

    // Mounted .nl procedures load only kernel + mounted packages (never unmounted packages!)
    const pyBundle = mountDomainPackages(SWE_DOMAIN_ROOT, ['lang-python'], { domain: 'software-engineering' });
    const loadedProcs = loadMountedDomainProcedures(SWE_DOMAIN_ROOT, pyBundle);
    assert.ok(loadedProcs.procedureNames.some((n) => n.startsWith('diagnoseAndPatch') || n.startsWith('kernel.diagnoseAndPatch')));
    assert.ok(loadedProcs.procedureNames.some((n) => n.startsWith('reproducePytest') || n.startsWith('lang_python.reproducePytest')));
    assert.equal(loadedProcs.procedureNames.some((n) => n.includes('checkTypeScript')), false);

    // Architect with checkDomain() and kb.add() publishes KB entry cleanly on admission
    let archTurns = 0;
    const realArch = createNatlangDomainArchitect({
      modelId: 'mock-architect',
      maxTurns: 4,
      driver: async () => {
        archTurns++;
        if (archTurns === 1) {
          return {
            calls: [
              [
                'eval',
                {
                  code: `
                    const chk = domainFs.checkDomain();
                    if (!chk.ok) throw new Error('expected clean domain check');
                    kb.add({ pkg: 'lang-python', text: 'Always check binary operator precedence in Python math helpers.' });
                  `,
                },
              ],
            ],
            prompt_tokens: 40,
            completion_tokens: 25,
          };
        }
        return {
          calls: [
            [
              'return_result',
              {
                status: 'success',
                value: { actionKind: 'shared_package_edit', decisionSummary: 'Added python operator lesson to pkg KB' },
              },
            ],
          ],
          prompt_tokens: 15,
          completion_tokens: 10,
        };
      },
    });
    const archStep = await runLivingEvolutionStep({
      domainRoot: domainCopy,
      exporter,
      task: {
        id: 'arch-kb-and-check',
        domain: 'software-engineering',
        sourceGroup: 'demo-repo-2',
        split: 'train',
        prompt: 'Fix square(x) using KB guidance',
        sourceDir: repoDir,
        verifierCommand: 'python3 -c "import mathlib; assert mathlib.square(5) == 25"',
      },
      executor: async ({ env, bundle }) => {
        const hasLesson = bundle.kbEntries.some((e) => e.text.includes('binary operator precedence'));
        if (hasLesson) {
          await env.writeFile('mathlib.py', 'def square(x):\n    return x * x\n');
        }
        return { modelId: 'local-lfm3', turns: 1, tokens: 60 };
      },
      architect: realArch,
      quickSanityCheck: async () => ({ ok: true }),
    });
    assert.equal(archStep.architectAdmitted, true);
    assert.equal(archStep.finalPassed, true);
    assert.ok(
      openProjectKb(join(domainCopy, 'packages', 'lang-python'))
        .list()
        .some((e) => e.text.includes('binary operator precedence')),
    );
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('multi-round Architect refinement recovers from sanity regression by narrowing SKILL.md edit into scoped KB', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-multiround-'));
  const domainCopy = join(workDir, 'domain');
  const repoDir = join(workDir, 'repo');
  const outDir = join(workDir, 'exports');
  cpSync(SWE_DOMAIN_ROOT, domainCopy, { recursive: true });
  rmSync(join(domainCopy, '.natlang', 'kb'), { recursive: true, force: true });
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(join(repoDir, 'mathlib.py'), 'def square(x):\n    return x + x\n', 'utf8');

  try {
    const exporter = new FourChannelExporter({ outDir });
    const seenRounds = [];
    const seenSanityCtx = [];
    const origSkill = readFileSync(join(domainCopy, 'packages', 'lang-python', 'SKILL.md'), 'utf8');

    const step = await runLivingEvolutionStep({
      domainRoot: domainCopy,
      exporter,
      maxArchitectRounds: 2,
      task: {
        id: 'multiround-sanity-recover',
        domain: 'software-engineering',
        sourceGroup: 'demo-repo-mr',
        split: 'train',
        prompt: 'Fix square(x) multiplication in mathlib.py',
        sourceDir: repoDir,
        verifierCommand: 'python3 -c "import mathlib; assert mathlib.square(6) == 36"',
      },
      executor: async ({ env, bundle }) => {
        const hasFix =
          bundle.kbEntries.some((e) => e.text.includes('mathlib multiplication')) ||
          bundle.combinedSkillText.includes('TEMP_SKILL_EDIT');
        if (hasFix) {
          await env.writeFile('mathlib.py', 'def square(x):\n    return x * x\n');
        }
        return { modelId: 'local-lfm3', turns: 1, tokens: 50 };
      },
      architect: async ({ candidateDomainRoot, round, previousRoundFeedback }) => {
        seenRounds.push({ round, feedback: previousRoundFeedback ?? '' });
        if (round === 1) {
          // Round 1 edits SKILL.md + KB; sanity rejects because SKILL.md touched an unrelated task.
          writeFileSync(join(candidateDomainRoot, 'packages', 'lang-python', 'SKILL.md'), `${origSkill}\nTEMP_SKILL_EDIT\n`, 'utf8');
          openProjectKb(candidateDomainRoot).curate({
            action: 'ADD_NEW',
            scope: 'pkg:lang-python',
            kind: 'repair',
            text: 'For mathlib multiplication square(x), use x * x rather than x + x.',
            taskIds: ['multiround-sanity-recover'],
          });
          return { actionKind: 'shared_package_edit', decisionSummary: 'Round 1 edit (SKILL + KB)' };
        }
        // Round 2 sees sanity feedback, reverts SKILL.md, keeps ONLY the scoped KB entry.
        writeFileSync(join(candidateDomainRoot, 'packages', 'lang-python', 'SKILL.md'), origSkill, 'utf8');
        return { actionKind: 'shared_package_edit', decisionSummary: 'Round 2 narrowed to scoped KB only' };
      },
      quickSanityCheck: async (_candRoot, ctx) => {
        seenSanityCtx.push(ctx);
        const kbOnly = ctx?.changedFiles.every((f) => f.endsWith('.natlang/kb/store.json'));
        if (!kbOnly) return { ok: false, reason: 'sanity regression on unrelated task' };
        return { ok: true };
      },
    });

    assert.equal(step.architectAdmitted, true);
    assert.equal(step.finalPassed, true);
    assert.equal(seenRounds.length, 2);
    assert.match(seenRounds[1].feedback, /FAILED sanity/);
    assert.match(seenRounds[1].feedback, /Revert the shared SKILL\.md/);
    assert.equal(seenSanityCtx.length, 2);
    assert.deepEqual(seenSanityCtx[1].changedFiles, ['.natlang/kb/store.json']);
    assert.equal(seenSanityCtx[1].newlyAddedKbRecords.length, 1);
    // Live SKILL.md remained clean while KB was published!
    assert.equal(readFileSync(join(domainCopy, 'packages', 'lang-python', 'SKILL.md'), 'utf8'), origSkill);
    assert.ok(openProjectKb(domainCopy).list().some((e) => e.text.includes('mathlib multiplication')));
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('loadMountedDomainProcedures loads crisp .ts helpers and callable folders via loadCallableFolder and exposes them in eval', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-crisp-ts-'));
  const domainCopy = join(workDir, 'domain');
  const repoDir = join(workDir, 'repo');
  cpSync(SWE_DOMAIN_ROOT, domainCopy, { recursive: true });
  rmSync(join(domainCopy, '.natlang', 'kb'), { recursive: true, force: true });
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(join(repoDir, 'Dockerfile'), 'FROM alpine\n', 'utf8');

  try {
    // Author a crisp TypeScript helper module + a callable folder inside platform-linux-docker
    const pkgDir = join(domainCopy, 'packages', 'platform-linux-docker');
    writeFileSync(
      join(pkgDir, 'cronHelper.ts'),
      `/** Format a 5-field crontab schedule line safely. */\nexport function formatCronLine(everyHours: number, cmd: string): string {\n  return \`0 */\${everyHours} * * * \${cmd}\`;\n}\n`,
      'utf8',
    );
    mkdirSync(join(pkgDir, 'planCron'), { recursive: true });
    writeFileSync(
      join(pkgDir, 'planCron.nl'),
      `---\ndescription: Plan a crontab entry using the child validator.\nargs:\n  hours: number\nreturns: string\n---\nReturn a crontab schedule string.\n`,
      'utf8',
    );
    writeFileSync(
      join(pkgDir, 'planCron', 'validate.ts'),
      `export function isPositiveHours(h: number): boolean { return h > 0 && h <= 24; }\n`,
      'utf8',
    );

    const bundle = mountDomainPackages(domainCopy, ['platform-linux-docker'], { domain: 'software-engineering' });
    const loaded = loadMountedDomainProcedures(domainCopy, bundle);
    assert.equal(loaded.warnings.length, 0, `unexpected warnings: ${loaded.warnings.join('; ')}`);
    assert.ok(loaded.procedureNames.some((s) => s.includes('cronHelper.formatCronLine') && s.includes('[crisp TS]')));
    assert.ok(loaded.procedureNames.some((s) => s.includes('planCron') && s.includes('[callable-folder children: validate]')));
    assert.ok('cronHelper' in loaded.codebase);
    assert.ok('planCron' in loaded.codebase);

    // Verify the live Executor can actually invoke the crisp .ts helper inside eval!
    const executor = createNatlangDomainExecutor({
      modelId: 'mock-crisp-caller',
      driver: async () => ({
        calls: [
          [
            'eval',
            {
              code: `const line = cronHelper.formatCronLine(6, '/usr/bin/backup.sh');
await env.writeFile('schedule.cron', line + '\\n');
return { summary: line, editedFiles: ['schedule.cron'], capabilitiesUsed: ['cronHelper.formatCronLine'] };`,
              finish: true,
            },
          ],
        ],
        prompt_tokens: 20,
        completion_tokens: 15,
      }),
    });

    const step = await runLivingEvolutionStep({
      domainRoot: domainCopy,
      task: {
        id: 'crisp-ts-helper-call',
        domain: 'software-engineering',
        sourceGroup: 'demo-cron',
        split: 'train',
        prompt: 'Write a crontab line running /usr/bin/backup.sh every 6 hours into schedule.cron',
        sourceDir: repoDir,
        verifierCommand: 'grep -Fx "0 */6 * * * /usr/bin/backup.sh" schedule.cron',
      },
      executor,
    });
    assert.equal(step.finalPassed, true);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('runArchitecturalConsolidation refactors flat KB entries into a new sub-package + crisp helper and graduates retired notes', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-arch-cons-'));
  const domainCopy = join(workDir, 'domain');
  const outDir = join(workDir, 'exports');
  cpSync(SWE_DOMAIN_ROOT, domainCopy, { recursive: true });
  rmSync(join(domainCopy, '.natlang', 'kb'), { recursive: true, force: true });

  try {
    const kb = openProjectKb(domainCopy);
    const e1 = kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:platform-linux-docker',
      kind: 'repair',
      text: 'tar -C SOURCE . stores ./ names; exclude ./tmp rather than absolute paths.',
      taskIds: ['t_tar1'],
    });
    const exporter = new FourChannelExporter({ outDir });
    const report = await runArchitecturalConsolidation({
      domainRoot: domainCopy,
      domain: 'software-engineering',
      exporter,
      quickSanityCheck: async () => ({ ok: true }),
      consolidator: async ({ candidateDomainRoot }) => {
        const pkgDir = join(candidateDomainRoot, 'packages', 'sys-test-demo-pkg');
        mkdirSync(pkgDir, { recursive: true });
        writeFileSync(
          join(pkgDir, 'natlang.json'),
          JSON.stringify(
            {
              schema: 'natlang.package/v2',
              name: 'swe-sys-test-demo-pkg',
              version: '0.1.0',
              description: 'Synthetic consolidation test helpers.',
              include: ['SKILL.md', 'tarArgs.ts'],
              domainPackage: {
                domain: 'software-engineering',
                provides: ['test-demo-ops'],
                matches: { tags: ['tar-demo', 'archive-demo'] },
                skill: 'SKILL.md',
                priority: 10,
              },
            },
            null,
            2,
          ),
          'utf8',
        );
        writeFileSync(join(pkgDir, 'SKILL.md'), '# Archive Helpers\nUse tarArgs.buildExcludeArg.\n', 'utf8');
        writeFileSync(
          join(pkgDir, 'tarArgs.ts'),
          `export function buildExcludeArg(rel: string): string { return \`--exclude=./\${rel.replace(/^\\.\\//, '')}\`; }\n`,
          'utf8',
        );
        openProjectKb(candidateDomainRoot).remove(e1.recordId);
        return {
          refactored: true,
          summary: 'Extracted sys-test-demo-pkg package with crisp tarArgs.ts helper',
          retiredRecordIds: [e1.recordId],
          createdFiles: ['packages/sys-test-demo-pkg/natlang.json', 'packages/sys-test-demo-pkg/tarArgs.ts'],
        };
      },
    });

    assert.equal(report.admitted, true);
    assert.equal(report.packageCountAfter, report.packageCountBefore + 1);
    assert.deepEqual(report.retiredRecordIds, [e1.recordId]);
    assert.ok(existsSync(join(domainCopy, 'packages', 'sys-test-demo-pkg', 'tarArgs.ts')));
    assert.equal(openProjectKb(domainCopy).list().length, 0);
    assert.equal(exporter.counts.kbCuration, 1);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('Executor accepts plain string return, breaks identical no-progress loops, and hints on unset shell variables', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-ergo-'));
  const domainCopy = join(workDir, 'domain');
  const repoDir = join(workDir, 'repo');
  cpSync(SWE_DOMAIN_ROOT, domainCopy, { recursive: true });
  rmSync(join(domainCopy, '.natlang', 'kb'), { recursive: true, force: true });
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(join(repoDir, 'seed.txt'), 'hello\n', 'utf8');

  try {
    let callIdx = 0;
    const seenToolResults = [];
    const executor = createNatlangDomainExecutor({
      modelId: 'mock-ergo-student',
      driver: async ({ messages }) => {
        const lastMsg = messages[messages.length - 1];
        if (lastMsg) seenToolResults.push(JSON.stringify(lastMsg));
        callIdx += 1;
        if (callIdx === 1) {
          // Trigger unset shell variable hint (${outDir}/missing.txt)
          return {
            calls: [['eval', { code: `const r = await env.exec('cat \${outDir}/missing.txt'); return r.stderr;` }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        if (callIdx === 2) {
          // Trigger loop breaker on 3rd identical listFiles with no writeFile
          return {
            calls: [['eval', { code: `await env.listFiles(); await env.listFiles(); await env.listFiles();` }]],
            prompt_tokens: 10,
            completion_tokens: 10,
          };
        }
        // Recover by writing an auto-executable shebang script via object form and returning a plain string!
        return {
          calls: [
            [
              'eval',
              {
                code: `await env.writeFile({ path: 'run.sh', content: ['#!/bin/sh', 'echo OK'] });
await env.listFiles();
return 'created executable run.sh';`,
                finish: true,
              },
            ],
          ],
          prompt_tokens: 10,
          completion_tokens: 10,
        };
      },
    });

    const step = await runLivingEvolutionStep({
      domainRoot: domainCopy,
      task: {
        id: 'ergo-loop-and-string-return',
        domain: 'software-engineering',
        sourceGroup: 'demo-ergo',
        split: 'train',
        prompt: 'Create executable run.sh that prints OK',
        sourceDir: repoDir,
        verifierCommand: 'test -x run.sh && test "$(./run.sh)" = "OK"',
      },
      executor,
    });

    assert.equal(step.finalPassed, true);
    const allFeedback = seenToolResults.join('\n');
    assert.match(allFeedback, /shell variable \$outDir is unset/);
    assert.match(allFeedback, /Loop detected: you already ran env\.listFiles/);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('two-tier reference_verified admission promotes sound Architect codebase when student fails and exports teacher demo', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-ref-tier-'));
  const domainCopy = join(workDir, 'domain');
  const repoDir = join(workDir, 'repo');
  const outDir = join(workDir, 'exports');
  cpSync(SWE_DOMAIN_ROOT, domainCopy, { recursive: true });
  rmSync(join(domainCopy, '.natlang', 'kb'), { recursive: true, force: true });
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(join(repoDir, 'app.py'), 'x = 1\n', 'utf8');

  try {
    const exporter = new FourChannelExporter({ outDir });
    const step = await runLivingEvolutionStep({
      domainRoot: domainCopy,
      exporter,
      task: {
        id: 'ref-tier-task-1',
        domain: 'software-engineering',
        sourceGroup: 'demo-ref-tier',
        split: 'train',
        prompt: 'Create hello.txt containing hello world',
        sourceDir: repoDir,
        verifierCommand: 'test "$(cat hello.txt)" = "hello world"',
      },
      // Tiny student fails both initially and on retry.
      executor: async () => ({ modelId: 'local-lfm3', turns: 2, tokens: 100 }),
      // Reference teacher executor (e.g. Terra) uses the Architect's new helper and passes!
      referenceExecutor: async ({ env, domainRoot }) => {
        const helperExists = existsSync(join(domainRoot, 'packages', 'lang-python', 'helloHelper.ts'));
        if (helperExists) {
          await env.writeFile('hello.txt', 'hello world\n');
        }
        return { modelId: 'gpt-6.1-terra', turns: 1, tokens: 80, trajectory: [{ phase: 'action', assistant: { content: 'done' }, context: [] }] };
      },
      architect: async ({ candidateDomainRoot }) => {
        writeFileSync(
          join(candidateDomainRoot, 'packages', 'lang-python', 'helloHelper.ts'),
          'export function helloText(): string { return "hello world\\n"; }\n',
          'utf8',
        );
        return {
          actionKind: 'shared_package_edit',
          architectModelId: 'gpt-6.1-terra',
          decisionSummary: 'Added helloHelper.ts',
        };
      },
      quickSanityCheck: async () => ({ ok: true }),
    });

    assert.equal(step.architectAdmitted, true);
    assert.equal(step.admissionTier, 'reference_verified');
    assert.equal(step.finalPassed, false); // Student still honestly reported as not passed yet.
    assert.ok(existsSync(join(domainCopy, 'packages', 'lang-python', 'helloHelper.ts')));

    const execRows = readFileSync(join(outDir, 'executor_trajectories.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    const teacherRows = execRows.filter((r) => r.teacherDemonstration === true && r.passed === true);
    assert.equal(teacherRows.length, 1);
    assert.equal(teacherRows[0].modelId, 'gpt-6.1-terra');

    const archRows = readFileSync(join(outDir, 'architect_trajectories.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    assert.equal(archRows.length, 1);
    assert.equal(archRows[0].admitted, true);
    assert.equal(archRows[0].admissionTier, 'reference_verified');
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('salvageRejectedArchitectRuns reconstructs rejected .ts helper from trajectory, verifies via reference executor, and merges into domain', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-salvage-'));
  const domainCopy = join(workDir, 'domain');
  const repoDir = join(workDir, 'repo');
  const outDir = join(workDir, 'salvaged-exports');
  const archLog = join(workDir, 'architect_trajectories.jsonl');
  cpSync(SWE_DOMAIN_ROOT, domainCopy, { recursive: true });
  rmSync(join(domainCopy, '.natlang', 'kb'), { recursive: true, force: true });
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(join(repoDir, 'app.py'), 'x = 1\n', 'utf8');

  try {
    const rejectedRecord = {
      schema: 'natlang.train.architect/v1',
      timestamp: new Date().toISOString(),
      domain: 'software-engineering',
      taskId: 'salvage-task-1',
      sourceGroup: 'demo-salvage',
      split: 'train',
      attemptId: 'salvage-task-1:arch:r1',
      failedAttemptId: 'salvage-task-1:a0',
      architectModelId: 'pi-provider:openai-codex:gpt-6-astra',
      usedStrongerModel: true,
      actionKind: 'shared_package_edit',
      mountedPackages: ['lang-python'],
      inputSummary: 'verifier failed',
      decisionSummary: 'Added greetHelper.ts',
      changedFiles: ['packages/lang-python/greetHelper.ts'],
      fileDiffs: {},
      sanityCheckRan: false,
      admitted: false,
      reason: 'rejected: no improvement (0 -> 0)',
      tokens: 1200,
      beforeScore: 0,
      afterScore: 0,
      criticalFailure: false,
      trajectory: [
        {
          phase: 'action',
          assistant: {
            calls: [
              {
                tool: 'eval',
                arguments: {
                  code: `const targetPath: string = 'packages/lang-python/greetHelper.ts';`,
                },
              },
            ],
          },
          context: [],
        },
        {
          phase: 'action',
          assistant: {
            calls: [
              {
                tool: 'eval',
                arguments: {
                  code: `const src: string = 'export function greet(): string { return "saluted\\\\n"; }\\n'; await domainFs.writeFile(targetPath, src);`,
                },
              },
            ],
          },
          context: [],
        },
      ],
    };
    writeFileSync(archLog, `${JSON.stringify(rejectedRecord)}\n`, 'utf8');

    const exporter = new FourChannelExporter({ outDir });
    const report = await salvageRejectedArchitectRuns({
      domainRoot: domainCopy,
      tasks: [
        {
          id: 'salvage-task-1',
          domain: 'software-engineering',
          sourceGroup: 'demo-salvage',
          split: 'train',
          prompt: 'Write salute.txt with saluted',
          sourceDir: repoDir,
          verifierCommand: 'test "$(cat salute.txt)" = "saluted"',
        },
      ],
      architectLogPaths: [archLog],
      exporter,
      referenceExecutor: async ({ env, domainRoot }) => {
        const helperPath = join(domainRoot, 'packages', 'lang-python', 'greetHelper.ts');
        assert.ok(existsSync(helperPath), 'reconstructed helper must exist in candidate domain');
        await env.writeFile('salute.txt', 'saluted\n');
        return { modelId: 'gpt-6.1-terra', turns: 1, tokens: 60 };
      },
    });

    assert.equal(report.salvaged, 1);
    assert.ok(existsSync(join(domainCopy, 'packages', 'lang-python', 'greetHelper.ts')));
    const archOut = readFileSync(join(outDir, 'architect_trajectories.jsonl'), 'utf8').trim().split('\n');
    assert.equal(archOut.length, 1);
    assert.equal(JSON.parse(archOut[0]).admitted, true);
    assert.equal(JSON.parse(archOut[0]).admissionTier, 'reference_verified');
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('createNatlangDomainExecutor exposes direct bash, read_file, write_file, and list_files sandbox tools alongside eval', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-hosttools-'));
  const domainCopy = join(workDir, 'domain');
  const repoDir = join(workDir, 'repo');
  cpSync(SWE_DOMAIN_ROOT, domainCopy, { recursive: true });
  rmSync(join(domainCopy, '.natlang', 'kb'), { recursive: true, force: true });
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(join(repoDir, 'input.txt'), 'hello-direct-bash\n', 'utf8');

  try {
    let turn = 0;
    let offeredNames = [];
    const seenToolResults = [];
    const executor = createNatlangDomainExecutor({
      modelId: 'mock-direct-bash',
      driver: async (request) => {
        turn++;
        if (turn === 1) {
          offeredNames = (request.tools ?? []).map((t) => t?.function?.name).filter(Boolean);
          return {
            calls: [
              ['list_files', { path: '.' }],
              ['read_file', { path: 'input.txt' }],
            ],
            prompt_tokens: 20,
            completion_tokens: 15,
          };
        }
        const toolMsgs = (request.messages ?? []).filter((m) => m.role === 'tool').map((m) => String(m.content ?? ''));
        seenToolResults.push(...toolMsgs);
        if (turn === 2) {
          // Write a bash script directly with zero JS escaping, then execute it directly with bash tool.
          return {
            calls: [
              [
                'write_file',
                {
                  path: 'run.sh',
                  content: '#!/usr/bin/env bash\nset -euo pipefail\nSRC="${1:-input.txt}"\ntr "a-z" "A-Z" < "$SRC" > out.txt\n',
                },
              ],
              ['bash', { command: './run.sh input.txt' }],
            ],
            prompt_tokens: 25,
            completion_tokens: 20,
          };
        }
        if (turn === 3) {
          // Non-zero bash stops a subsequent write_file in the same turn, while still executing read_file (readOnly: true).
          return {
            calls: [
              ['bash', { command: 'false' }],
              ['write_file', { path: 'should-not-exist.txt', content: 'nope' }],
              ['read_file', { path: 'out.txt' }],
            ],
            prompt_tokens: 20,
            completion_tokens: 15,
          };
        }
        return {
          calls: [['return_result', { status: 'success', value: 'Created run.sh and verified out.txt' }]],
          prompt_tokens: 15,
          completion_tokens: 10,
        };
      },
    });

    const step = await runLivingEvolutionStep({
      domainRoot: domainCopy,
      task: {
        id: 'direct-bash-tools-test',
        domain: 'software-engineering',
        sourceGroup: 'demo-bash-tools',
        split: 'train',
        prompt: 'Write run.sh to uppercase input.txt into out.txt and run it.',
        sourceDir: repoDir,
        verifierCommand: 'test "$(cat out.txt)" = "HELLO-DIRECT-BASH" && test ! -e should-not-exist.txt',
      },
      executor,
    });

    assert.equal(step.finalPassed, true);
    for (const toolName of ['eval', 'bash', 'read_file', 'write_file', 'list_files']) {
      assert.ok(offeredNames.includes(toolName), `expected ${toolName} to be offered; got ${offeredNames.join(', ')}`);
    }
    assert.ok(seenToolResults.some((t) => t.includes('HELLO-DIRECT-BASH')), 'read_file should still run after failing bash');
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('Stochastic evolve executor uses backend seed policy so parallel rollouts do not share derived root: 0 seed', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-seed-'));
  try {
    const domainCopy = join(workDir, 'domain');
    cpSync(SWE_DOMAIN_ROOT, domainCopy, {
      recursive: true,
      filter: (src) => !src.includes('/.natlang/'),
    });
    const repoDir = join(workDir, 'repo');
    mkdirSync(repoDir, { recursive: true });
    writeFileSync(join(repoDir, 'ok.txt'), 'ok\n', 'utf8');

    const seenSeeds = { stochastic: [], deterministic: [] };
    const seenMaxTokens = { defaultCap: [], customCap: [], uncapped: [] };
    const makeExecutor = (temperature, bucket, maxTurnTokens, maxBucket) =>
      createNatlangDomainExecutor({
        modelId: 'mock-seed-policy',
        temperature,
        ...(maxTurnTokens !== undefined ? { maxTurnTokens } : {}),
        driver: async (request) => {
          bucket.push(request.seed);
          if (maxBucket) maxBucket.push(request.max_tokens);
          return {
            calls: [['return_result', { status: 'success', value: 'done' }]],
            prompt_tokens: 10,
            completion_tokens: 5,
          };
        },
      });

    const task = {
      id: 'seed-policy-test',
      domain: 'software-engineering',
      sourceGroup: 'demo-seed',
      split: 'train',
      prompt: 'Return done.',
      sourceDir: repoDir,
      verifierCommand: 'test -f ok.txt',
    };

    await runLivingEvolutionStep({ domainRoot: domainCopy, task, executor: makeExecutor(0.85, seenSeeds.stochastic, undefined, seenMaxTokens.defaultCap) });
    await runLivingEvolutionStep({ domainRoot: domainCopy, task, executor: makeExecutor(0, seenSeeds.deterministic, 2048, seenMaxTokens.customCap) });
    await runLivingEvolutionStep({ domainRoot: domainCopy, task, executor: makeExecutor(0, [], 0, seenMaxTokens.uncapped) });

    assert.ok(seenSeeds.stochastic.length >= 1);
    assert.ok(seenSeeds.stochastic.every((s) => s === null), `expected null backend seed for T>0, got ${JSON.stringify(seenSeeds.stochastic)}`);
    assert.ok(seenSeeds.deterministic.length >= 1);
    assert.ok(seenSeeds.deterministic.every((s) => typeof s === 'number'), `expected numeric derived seed for T=0, got ${JSON.stringify(seenSeeds.deterministic)}`);
    assert.ok(seenMaxTokens.defaultCap.every((m) => typeof m === 'number' && m <= 8192), `expected <=8192 cap, got ${JSON.stringify(seenMaxTokens.defaultCap)}`);
    assert.ok(seenMaxTokens.customCap.every((m) => typeof m === 'number' && m <= 2048), `expected <=2048 cap, got ${JSON.stringify(seenMaxTokens.customCap)}`);
    assert.ok(seenMaxTokens.uncapped.every((m) => m === undefined || m > 8192 || typeof m === 'number'), 'uncapped opt-out accepted');
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('natlang evolve promote accepts both positional target and --into flag', async () => {
  const { execFileSync } = await import('node:child_process');
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-evolve-promote-cli-'));
  const src = join(workDir, 'src-domain');
  const dst1 = join(workDir, 'dst-pos');
  const dst2 = join(workDir, 'dst-flag');
  try {
    mkdirSync(join(src, 'packages', 'demo-pkg'), { recursive: true });
    mkdirSync(join(dst1, 'packages', 'demo-pkg'), { recursive: true });
    mkdirSync(join(dst2, 'packages', 'demo-pkg'), { recursive: true });
    const pkgManifest = JSON.stringify(
      {
        schema: 'natlang.package/v2',
        name: 'demo-pkg',
        version: '0.1.0',
        include: ['helper.ts'],
        domainPackage: { domain: 'demo', provides: ['demo-helper'], matches: { tags: ['demo'] } },
      },
      null,
      2,
    );
    for (const root of [src, dst1, dst2]) {
      writeFileSync(join(root, 'packages', 'demo-pkg', 'natlang.json'), `${pkgManifest}\n`, 'utf8');
    }
    writeFileSync(join(src, 'packages', 'demo-pkg', 'helper.ts'), 'export const answer = 42;\n', 'utf8');

    const cli = resolve(REPO_ROOT, 'ts-host', 'dist', 'cli', 'main.js');
    const out1 = JSON.parse(execFileSync(process.execPath, [cli, 'evolve', 'promote', src, dst1, '--json'], { encoding: 'utf8' }));
    assert.ok(out1.codePromoted.includes('packages/demo-pkg/helper.ts'));
    assert.equal(readFileSync(join(dst1, 'packages', 'demo-pkg', 'helper.ts'), 'utf8'), 'export const answer = 42;\n');

    const out2 = JSON.parse(execFileSync(process.execPath, [cli, 'evolve', 'promote', src, '--into', dst2, '--json'], { encoding: 'utf8' }));
    assert.ok(out2.codePromoted.includes('packages/demo-pkg/helper.ts'));
    assert.equal(readFileSync(join(dst2, 'packages', 'demo-pkg', 'helper.ts'), 'utf8'), 'export const answer = 42;\n');
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('runLivingEvolutionStep triggers Architect on expensive passes by default and admits only faster/cheaper passing refactors', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-expensive-pass-'));
  const domainDir = join(workDir, 'domain');
  const repoDir = join(workDir, 'repo');
  try {
    mkdirSync(join(domainDir, 'packages', 'demo-pkg'), { recursive: true });
    writeFileSync(
      join(domainDir, 'natlang.json'),
      JSON.stringify({ name: 'demo-domain', version: '0.1.0' }, null, 2),
      'utf8',
    );
    writeFileSync(
      join(domainDir, 'packages', 'demo-pkg', 'natlang.json'),
      JSON.stringify(
        {
          name: 'demo-pkg',
          version: '0.1.0',
          include: ['SKILL.md'],
          domainPackage: { domain: 'software-engineering', tags: ['demo'] },
        },
        null,
        2,
      ),
      'utf8',
    );
    writeFileSync(join(domainDir, 'packages', 'demo-pkg', 'SKILL.md'), '# Demo\n', 'utf8');
    mkdirSync(repoDir, { recursive: true });
    writeFileSync(join(repoDir, 'input.txt'), 'hello\n', 'utf8');

    const task = {
      id: 'expensive-pass-task-1',
      domain: 'software-engineering',
      sourceGroup: 'demo-expensive',
      split: 'train',
      prompt: 'Create ok.txt in workspace.',
      sourceDir: repoDir,
      verifierCommand: 'test -f ok.txt',
      packages: ['demo-pkg'],
    };

    // 1. Cheap pass (3 turns / 12k tokens) must NOT wake the Architect.
    let cheapArchCalled = 0;
    const cheapRes = await runLivingEvolutionStep({
      domainRoot: domainDir,
      task,
      executor: async ({ env }) => {
        await env.writeFile('ok.txt', 'ok\n');
        return { output: 'done', turns: 3, tokens: 12_000 };
      },
      architect: async () => {
        cheapArchCalled++;
        return null;
      },
      quickSanityCheck: async () => ({ ok: true }),
    });
    assert.equal(cheapRes.finalPassed, true);
    assert.equal(cheapArchCalled, 0);

    // 2. Expensive pass (14 turns / 180k tokens) triggers Architect with triggerReason='expensive_pass';
    //    when the retry fails to cut cost (13 turns / 170k tokens), the edit is REJECTED while preserving pass.
    let seenTrigger = null;
    const rejectedRes = await runLivingEvolutionStep({
      domainRoot: domainDir,
      task: { ...task, id: 'expensive-pass-task-2' },
      executor: async ({ env, attemptIndex }) => {
        await env.writeFile('ok.txt', 'ok\n');
        return attemptIndex === 0
          ? { output: 'done slow', turns: 14, tokens: 180_000 }
          : { output: 'still slow', turns: 13, tokens: 170_000 };
      },
      architect: async ({ candidateDomainRoot, triggerReason }) => {
        seenTrigger = triggerReason;
        writeFileSync(join(candidateDomainRoot, 'packages', 'demo-pkg', 'slowHelper.ts'), 'export const x = 1;\n', 'utf8');
        return { actionKind: 'refactor', decisionSummary: 'extracted helper' };
      },
      quickSanityCheck: async () => ({ ok: true }),
    });
    assert.equal(seenTrigger, 'expensive_pass');
    assert.equal(rejectedRes.finalPassed, true);
    assert.equal(rejectedRes.architectIntervened, true);
    assert.equal(rejectedRes.architectAdmitted, false);
    assert.equal(existsSync(join(domainDir, 'packages', 'demo-pkg', 'slowHelper.ts')), false);

    // 3. Expensive pass (14 turns / 180k tokens) whose refactored retry passes in 3 turns / 40k tokens IS ADMITTED.
    const admittedRes = await runLivingEvolutionStep({
      domainRoot: domainDir,
      task: { ...task, id: 'expensive-pass-task-3' },
      executor: async ({ env, attemptIndex }) => {
        await env.writeFile('ok.txt', 'ok\n');
        return attemptIndex === 0
          ? { output: 'done slow', turns: 14, tokens: 180_000 }
          : { output: 'done fast', turns: 3, tokens: 40_000 };
      },
      architect: async ({ candidateDomainRoot }) => {
        writeFileSync(join(candidateDomainRoot, 'packages', 'demo-pkg', 'fastHelper.ts'), 'export const fast = () => 1;\n', 'utf8');
        return { actionKind: 'compile', decisionSummary: 'extracted crisp fast helper' };
      },
      quickSanityCheck: async () => ({ ok: true }),
    });
    assert.equal(admittedRes.finalPassed, true);
    assert.equal(admittedRes.architectIntervened, true);
    assert.equal(admittedRes.architectAdmitted, true);
    assert.equal(admittedRes.costs.servingTokens, 40_000);
    assert.equal(existsSync(join(domainDir, 'packages', 'demo-pkg', 'fastHelper.ts')), true);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('validateDomainTypeScriptSource and evolve promote reject syntax-broken and stripped-backslash regex helpers', async () => {
  const { execFileSync } = await import('node:child_process');
  const brokenNewlineRegex = 'export const split = (s: string) => s.split(/\r?\n/);\n';
  const strippedRegex = 'export const norm = (s: string) => s.replace(/[^a-z0-9s]/g, " ").split(/s+/);\n';
  const strippedDigits = 'export const isYear = (s: string) => /^d{4}$/.test(s);\n';
  const validTs = String.raw`export const norm = (s: string) => s.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/);` + '\n' +
    String.raw`export const isYear = (s: string) => /^\d{4}$/.test(s);` + '\n';

  const r1 = validateDomainTypeScriptSource('packages/demo/broken.ts', brokenNewlineRegex);
  assert.equal(r1.ok, false);
  assert.ok(r1.errors.some((e) => e.includes('String.raw')));

  const r2 = validateDomainTypeScriptSource('packages/demo/norm.ts', strippedRegex);
  assert.equal(r2.ok, false);
  assert.ok(r2.errors.some((e) => e.includes('stripped-backslash')));

  const r3 = validateDomainTypeScriptSource('packages/demo/year.ts', strippedDigits);
  assert.equal(r3.ok, false);

  const backspaceRegex = 'export const letter = (s: string) => s.match(/^([A-D])\x08/i);\n';
  const rCtrl = validateDomainTypeScriptSource('packages/demo/letter.ts', backspaceRegex);
  assert.equal(rCtrl.ok, false);
  assert.ok(rCtrl.errors.some((e) => e.includes('0x08')));

  const hardcodedCppTask = [
    'export function buildHashCombineCpp(): string {',
    '  return [',
    "    '#include <cstdint>',",
    "    'int main() {',",
    "    '  std::cout << \"Test 1 (seed=0): \" << 1;',",
    "    '  std::cout << \"Test 2 (seed=1): \" << 2;',",
    "    '}',",
    "  ].join('\\n');",
    '}',
  ].join('\n');
  const rHardcoded = validateDomainTypeScriptSource('packages/build-c-cpp/hashCombine.ts', hardcodedCppTask);
  assert.equal(rHardcoded.ok, false);
  assert.ok(rHardcoded.errors.some((e) => e.includes('hardcoded single-task program')));

  const puzzleSpoiler = [
    'export function determineWinner(nums: number[], k: number): string {',
    '  let total = 0;',
    '  for (const x of nums) { let n = x; while (n > 0 && n % k === 0) { n = Math.floor(n / k); total += 1; } }',
    '  return total % 2 === 1 ? "Akash" : "Friend";',
    '}',
  ].join('\n');
  const rPuzzle = validateDomainTypeScriptSource('packages/lang-python/determineWinner.ts', puzzleSpoiler);
  assert.equal(rPuzzle.ok, false);
  assert.ok(rPuzzle.errors.some((e) => e.includes('puzzle/contest')));

  const r4 = validateDomainTypeScriptSource('packages/demo/valid.ts', validTs);
  assert.equal(r4.ok, true);

  // Hygiene gate rejects single-task print-contract spoilers while accepting general lessons
  const rSpoiler = checkLessonGraduationHygiene(
    'Python threading io_bound.py race condition GIL demo: 5 tasks x time.sleep(0.1). Print "Sequential time:" and "Threaded time:".',
  );
  assert.equal(rSpoiler.ok, false);
  const rWorkspaceTaskSpoiler = checkLessonGraduationHygiene(
    'Terminal automation task (OpenThoughts-Agent-v1-RL task_5256): Created /workspace/word.txt containing a single y. No other files modified.',
  );
  assert.equal(rWorkspaceTaskSpoiler.ok, false);
  const rProseWalkthroughSpoiler = checkLessonGraduationHygiene(
    'BigCodeBench task_func: Read prompt.md, then implement task_func(url): download the file via urllib.request.urlretrieve, read it, count occurrences of the search pattern with re.findall, and return the count.',
  );
  assert.equal(rProseWalkthroughSpoiler.ok, false);
  const rEssayRubricSpoiler = checkLessonGraduationHygiene(
    'CORS vs CSP comparison: Include both exact phrases "Same-Origin Policy" and "same-origin", then give at least five distinct differences and use cases.',
  );
  assert.equal(rEssayRubricSpoiler.ok, false);
  const rGeneral = checkLessonGraduationHygiene(
    'When testing concurrent I/O in Python, spawn one worker thread per independent task and join all workers before measuring elapsed wall-clock time.',
  );
  assert.equal(rGeneral.ok, true);

  // Paraphrased duplicate bullets sharing a task prefix or >=50% content overlap are deduplicated
  const existingMathBullet =
    '- **[pkg:data-spreadsheet-finance | lift=0.25]** Math/quantitative reasoning task: read problem.md, verify the derivation with a quick Python script, then write ONLY the final simplified answer to answer.txt.';
  const paraphrasedMathBullet =
    'Math/quantitative reasoning task: read problem.md, write a quick Python verification script to double-check your derivation/edge cases, then write ONLY the final simplified answer (number, fraction, or exact expression) to answer.txt. Do not write report.json.';
  const distinctFinanceBullet =
    'Convert native currency amounts using fx_rates.csv before summing department totals and round only at the final line item.';
  assert.equal(isDuplicateGraduatedSkillBullet(existingMathBullet, paraphrasedMathBullet), true);
  assert.equal(isDuplicateGraduatedSkillBullet(existingMathBullet, distinctFinanceBullet), false);

  // End-to-end: natlang evolve promote refuses to promote a syntax-broken .ts helper
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-promote-ts-guard-'));
  const src = join(workDir, 'src');
  const dst = join(workDir, 'dst');
  try {
    mkdirSync(join(src, 'packages', 'demo'), { recursive: true });
    mkdirSync(join(dst, 'packages', 'demo'), { recursive: true });
    writeFileSync(join(src, 'packages', 'demo', 'bad.ts'), brokenNewlineRegex, 'utf8');
    const cli = resolve(REPO_ROOT, 'ts-host', 'dist', 'cli', 'main.js');
    const out = JSON.parse(execFileSync(process.execPath, [cli, 'evolve', 'promote', src, dst, '--json'], { encoding: 'utf8' }));
    assert.deepEqual(out.codePromoted, []);
    assert.ok(String(out.codeRejectedReason || '').includes('TypeScript syntax error'));
    assert.equal(existsSync(join(dst, 'packages', 'demo', 'bad.ts')), false);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('evolve promote and compactLessons normalize domain:domain-* scopes using domainPackage.domain', async () => {
  const { execFileSync } = await import('node:child_process');
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-promote-domain-scope-'));
  const src = join(workDir, 'src');
  const dst = join(workDir, 'dst');
  try {
    mkdirSync(join(src, '.natlang', 'kb'), { recursive: true });
    mkdirSync(join(dst, '.natlang', 'kb'), { recursive: true });
    const manifest = JSON.stringify({
      schema: 'natlang.package/v2',
      name: 'domain-software-engineering',
      version: '0.1.0',
      domainPackage: { domain: 'software-engineering' },
    });
    writeFileSync(join(src, 'natlang.json'), manifest, 'utf8');
    writeFileSync(join(dst, 'natlang.json'), manifest, 'utf8');
    const now = new Date().toISOString();
    writeFileSync(
      join(src, '.natlang', 'kb', 'store.json'),
      JSON.stringify({
        schema: 'natlang.project-kb/1',
        entries: [
          {
            recordId: 'kb_phantom_1',
            scope: 'pkg:nonexistent-pkg',
            kind: 'repair',
            text: 'Check real command exit codes and stdout before finalizing edits.',
            taskIds: ['t1'],
            sourceGroups: ['g1'],
            weight: 1,
            uses: 1,
            observedLift: 0.25,
            createdAt: now,
            updatedAt: now,
          },
          {
            recordId: 'kb_double_domain_1',
            scope: 'domain:domain-software-engineering',
            kind: 'repair',
            text: 'Verify every generated artifact exists on disk with expected schema before stopping.',
            taskIds: ['t2'],
            sourceGroups: ['g2'],
            weight: 1,
            uses: 1,
            observedLift: 0.25,
            createdAt: now,
            updatedAt: now,
          },
        ],
        history: [],
      }),
      'utf8',
    );
    const cli = resolve(REPO_ROOT, 'ts-host', 'dist', 'cli', 'main.js');
    const out = JSON.parse(execFileSync(process.execPath, [cli, 'evolve', 'promote', src, dst, '--json'], { encoding: 'utf8' }));
    assert.ok(out.kbCompacted.rehomedPhantomScopes >= 2);
    const dstStore = JSON.parse(readFileSync(join(dst, '.natlang', 'kb', 'store.json'), 'utf8'));
    const scopes = dstStore.entries.map((e) => e.scope);
    assert.deepEqual(scopes, ['domain:software-engineering', 'domain:software-engineering']);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('createNatlangDomainArchitect accepts object-style kb.remove({ recordId }) and kb.list({ pkg }) without TypeError', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'natlang-arch-kb-obj-'));
  const domainCopy = join(workDir, 'domain');
  const repoDir = join(workDir, 'repo');
  cpSync(SWE_DOMAIN_ROOT, domainCopy, { recursive: true });
  rmSync(join(domainCopy, '.natlang', 'kb'), { recursive: true, force: true });
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(join(repoDir, 'app.py'), 'def add(a, b): return a + b\n', 'utf8');

  try {
    const added = openProjectKb(domainCopy).curate({
      action: 'ADD_NEW',
      scope: 'pkg:lang-python',
      kind: 'repair',
      text: 'Outdated misleading note that should be retired by the architect.',
      taskIds: ['seed-task'],
    });
    assert.ok(added.recordId);

    const env = {
      asNatlangService: () => ({
        listFiles: async () => ['app.py'],
        readFile: async () => 'def add(a, b): return a + b\n',
        exists: async (p) => p === 'app.py',
      }),
    };
    const bundle = mountDomainPackages(domainCopy, ['lang-python'], { domain: 'software-engineering' });
    let stepCalls = 0;
    const architect = createNatlangDomainArchitect({
      modelId: 'mock-arch-kb-obj',
      driver: async () => {
        stepCalls += 1;
        return {
          calls: [
            [
              'eval',
              {
                code: `const listed = await kb.list({ pkg: 'lang-python' });
const rem = await kb.remove({ recordId: '${added.recordId}' });
const added2 = await kb.add({ scope: 'pkg:lang-python', kind: 'repair', lesson: 'Run pytest directly to verify Python edits before returning.' });
return { actionKind: 'shared_package_edit', decisionSummary: 'removed=' + rem.removed + ' listed=' + Array.isArray(listed) + ' added=' + Boolean(added2.recordId) };`,
                finish: true,
              },
            ],
          ],
          prompt_tokens: 20,
          completion_tokens: 25,
        };
      },
    });

    const res = await architect({
      task: {
        id: 'arch-kb-obj-1',
        domain: 'software-engineering',
        split: 'train',
        prompt: 'Fix pytest failure in app.py',
        tags: ['python'],
        verify: async () => ({ passed: false, score: 0, summary: 'pytest failed' }),
      },
      env,
      bundle,
      candidateDomainRoot: domainCopy,
      initialRun: { modelId: 'mock', turns: 2, tokens: 100, appliedKbIds: [added.recordId] },
      initialVerification: { passed: false, score: 0, summary: 'pytest failed' },
      round: 1,
    });

    assert.equal(stepCalls, 1);
    assert.match(res.decisionSummary, /removed=true/);
    assert.match(res.decisionSummary, /listed=true/);
    assert.match(res.decisionSummary, /added=true/);
    const remaining = openProjectKb(domainCopy).list();
    assert.ok(!remaining.some((e) => e.recordId === added.recordId), 'old record must be retired');
    assert.ok(remaining.some((e) => e.text.includes('Run pytest directly')), 'new lesson must be persisted');
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});
