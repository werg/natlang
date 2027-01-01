import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildSoftPromptBank, parseDomainPackageAdapterConfig } from '../dist/calls/moe-routing.js';
import { discoverMountedPackageMoERoutes } from '../dist/evolution/agent-runner.js';
import { hexDigest } from '../dist/native/hash.js';
import { softenMessages } from '../dist/native/system-prompts.js';

test('rank-0 pure continuous soft-skill package release is discovered by MoE routing and softens SKILL.md into Neuralese', () => {
  const root = mkdtempSync(join(tmpdir(), 'natlang-soft-skill-moe-'));
  try {
    const pkgDir = join(root, 'packages', 'demo-pkg');
    const weightsDir = join(pkgDir, '.natlang', 'weights');
    mkdirSync(join(weightsDir, 'states'), { recursive: true });
    const skillText = '# Demo\nPlaybook text.';
    const stateId = 'nzs1_' + 'a'.repeat(52);
    writeFileSync(join(pkgDir, 'SKILL.md'), skillText + '\n');
    writeFileSync(join(weightsDir, 'states', `${stateId}.nzs`), 'stub');
    const resultManifest = {
      schema: 'natlang.tune.build-result/1',
      program: { id: 'pkg:demo/demo-pkg', buildHash: 'a'.repeat(64) },
      artifacts: [],
      softStates: [
        {
          binding: 'pkg:demo/demo-pkg',
          kind: 'skill',
          target: 'packages/demo-pkg/SKILL.md',
          state: stateId,
          textSha256: hexDigest(skillText),
        },
      ],
      softStateFiles: { [stateId]: `states/${stateId}.nzs` },
    };
    writeFileSync(join(weightsDir, 'result.json'), JSON.stringify(resultManifest, null, 2));

    const parsed = parseDomainPackageAdapterConfig(resultManifest, 'demo-pkg');
    assert.ok(parsed, 'rank-0 soft-skill release must parse as a valid MoE route');
    assert.equal(parsed.adapters.length, 0);
    assert.equal(parsed.softPrompts?.softStates?.length, 1);
    assert.equal(parsed.softPrompts?.softStates?.[0]?.kind, 'skill');
    assert.equal(parsed.softPrompts?.softStates?.[0]?.target, 'packages/demo-pkg/SKILL.md');

    const discovered = discoverMountedPackageMoERoutes(root, ['demo-pkg']);
    assert.equal(discovered.routes.length, 1);
    assert.equal(discovered.routes[0]?.packageId, 'demo-pkg');
    assert.equal(discovered.routes[0]?.softPrompts?.softStates?.[0]?.state, stateId);
    assert.equal(discovered.routes[0]?.softPrompts?.softStates?.[0]?.text, skillText);
    assert.equal(discovered.weightDirs.length, 1);

    const bank = buildSoftPromptBank(discovered.routes[0]?.softPrompts);
    assert.ok(bank && bank.size === 1, 'buildSoftPromptBank must include hydrated pkg SKILL.md soft states');
    const softened = softenMessages([{ role: 'tool', content: skillText }], bank);
    assert.ok(softened[0]?.content.includes(stateId), 'SKILL.md disclosure must soften to its Neuralese sentinel');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
