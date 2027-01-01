import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { evolveCommand } from '../dist/cli/evolve.js';
import { openProjectKb } from '../dist/memory/project-kb.js';

function makeMinimalDomain(root) {
  mkdirSync(join(root, 'packages', 'alpha'), { recursive: true });
  mkdirSync(join(root, 'packages', 'beta'), { recursive: true });
  writeFileSync(
    join(root, 'natlang.json'),
    JSON.stringify({ name: 'test-domain', domain: 'software-engineering' }, null, 2),
  );
  writeFileSync(
    join(root, 'packages', 'alpha', 'natlang.json'),
    JSON.stringify(
      {
        schema: 'natlang.package/v2',
        name: 'alpha',
        version: '0.1.0',
        description: 'Alpha package',
        include: ['SKILL.md', 'plan.nl'],
        domainPackage: { domain: 'software-engineering', tags: ['alpha'] },
      },
      null,
      2,
    ),
  );
  writeFileSync(
    join(root, 'packages', 'alpha', 'SKILL.md'),
    '# Alpha\n\nGeneral alpha workflow.\n',
  );
  writeFileSync(
    join(root, 'packages', 'alpha', 'plan.nl'),
    '---\ndescription: Plan alpha task\nargs:\n  prompt: string\nreturns: string\n---\nSummarize `prompt` cleanly.\n',
  );
  writeFileSync(
    join(root, 'packages', 'beta', 'natlang.json'),
    JSON.stringify(
      {
        schema: 'natlang.package/v2',
        name: 'beta',
        version: '0.1.0',
        description: 'Beta package',
        include: ['SKILL.md', 'check.nl'],
        domainPackage: { domain: 'software-engineering', tags: ['beta'] },
      },
      null,
      2,
    ),
  );
  writeFileSync(
    join(root, 'packages', 'beta', 'SKILL.md'),
    '# Beta\n\nGeneral beta workflow.\n',
  );
  writeFileSync(
    join(root, 'packages', 'beta', 'check.nl'),
    '---\ndescription: Check beta task\nargs:\n  prompt: string\nreturns: string\n---\nCheck `prompt` cleanly.\n',
  );
}

test('evolve promote accepts newly graduated SKILL.md bullets matching consolidate defaults (uses>=2, lift>=0.15, tasks>=2, groups>=2)', async () => {
  const base = mkdtempSync(join(tmpdir(), 'natlang-promote-thresh-'));
  const src = join(base, 'src');
  const dst = join(base, 'dst');
  try {
    makeMinimalDomain(src);
    makeMinimalDomain(dst);
    const kb = openProjectKb(src);
    const entry = kb.curate({
      action: 'ADD_NEW',
      scope: 'pkg:alpha',
      kind: 'playbook',
      text: 'Call plan before writing deliverables to verify output schema.',
      taskIds: ['t1', 't2'],
      sourceGroups: ['g1', 'g2'],
    });
    kb.recordOutcome(entry.recordId, 0.2);
    kb.recordOutcome(entry.recordId, 0.2);

    writeFileSync(
      join(src, 'packages', 'alpha', 'SKILL.md'),
      `# Alpha\n\nGeneral alpha workflow.\n\n## Graduated Experience\n\n<!-- kb:${entry.recordId} -->\n- Call plan before writing deliverables to verify output schema.\n`,
    );

    const rc = await evolveCommand(['promote', src, '--into', dst, '--json']);
    assert.equal(rc, 0);
    const promotedSkill = readFileSync(join(dst, 'packages', 'alpha', 'SKILL.md'), 'utf8');
    assert.ok(promotedSkill.includes(entry.recordId), 'graduated bullet with uses=2, lift=0.20, tasks=2, groups=2 should promote');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('evolve promote clean-subset salvage excludes ALL failing files (even when >3 fail) without false-positive leaf-name drops', async () => {
  const base = mkdtempSync(join(tmpdir(), 'natlang-promote-salvage-'));
  const src = join(base, 'src');
  const dst = join(base, 'dst');
  try {
    makeMinimalDomain(src);
    makeMinimalDomain(dst);

    // Add 4 invalid .ts files (exceeding the 3-item display slice!) that violate TS helper hygiene (no exports / empty stub).
    for (let i = 1; i <= 4; i++) {
      writeFileSync(
        join(src, 'packages', 'alpha', `badHelper${i}.ts`),
        `// invalid helper ${i}: no exports, trivial stub\nconst x${i} = ${i};\n`,
      );
    }
    // Add 1 clean .nl procedure in beta AND update beta/SKILL.md cleanly while alpha/SKILL.md has an unproven kb marker.
    writeFileSync(
      join(src, 'packages', 'beta', 'verify.nl'),
      '---\ndescription: Verify beta deliverable cleanly\nargs:\n  summary: string\nreturns: string\n---\nVerify `summary` against requirements.\n',
    );
    writeFileSync(
      join(src, 'packages', 'alpha', 'SKILL.md'),
      '# Alpha\n\n## Graduated Experience\n\n<!-- kb:kb-unproven-missing -->\n- Unproven bullet that must be rejected.\n',
    );
    writeFileSync(
      join(src, 'packages', 'beta', 'SKILL.md'),
      '# Beta\n\nGeneral beta workflow with clean verify procedure.\n',
    );

    const rc = await evolveCommand(['promote', src, '--into', dst, '--json']);
    assert.equal(rc, 0);

    // ALL 4 invalid .ts helpers must be blocked (especially #4 which used to slip past .slice(0, 3)!).
    for (let i = 1; i <= 4; i++) {
      assert.equal(
        existsSync(join(dst, 'packages', 'alpha', `badHelper${i}.ts`)),
        false,
        `badHelper${i}.ts must NOT be promoted`,
      );
    }
    // alpha/SKILL.md must be blocked, while clean beta/SKILL.md and beta/verify.nl MUST be salvaged!
    assert.ok(!readFileSync(join(dst, 'packages', 'alpha', 'SKILL.md'), 'utf8').includes('kb-unproven-missing'));
    assert.ok(readFileSync(join(dst, 'packages', 'beta', 'SKILL.md'), 'utf8').includes('clean verify procedure'));
    assert.equal(existsSync(join(dst, 'packages', 'beta', 'verify.nl')), true);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
