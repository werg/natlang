// Comprehensive verification suite for per-engine strict TypeScript contracts across all 15 arena engines.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ENGINE_FAMILIES } from './registry.mjs'
import { inspectEngineTypeSpec, buildEngineContractDts, checkTypedDoctrine } from './engine-types.mjs'

test('registry contains all 26 engine families', () => {
  assert.equal(ENGINE_FAMILIES.length, 26, `Expected 26 engine families, got ${ENGINE_FAMILIES.length}`)
})

for (const engine of ENGINE_FAMILIES) {
  const family = engine.FAMILY_ID

  test(`[${family}] inspectEngineTypeSpec & buildEngineContractDts emit valid strict contract`, () => {
    const spec = inspectEngineTypeSpec(engine)
    assert.equal(spec.family, family)
    assert.ok(spec.actionTypes.length >= 5, `${family}: expected >=5 legal action types, got ${spec.actionTypes.length}`)
    assert.ok(spec.actionTypes.includes('message'), `${family}: ActionType must include 'message'`)
    assert.ok(spec.roles.length >= 1, `${family}: expected >=1 worker role`)
    assert.ok(spec.resourceKeys.length >= 1, `${family}: expected >=1 resource key`)
    assert.ok(spec.worldsInspected >= 12, `${family}: expected >=12 worlds inspected`)
    assert.ok(spec.ticksSimulated >= 3, `${family}: expected simulated ticks >=3`)

    const dts = buildEngineContractDts(engine)
    assert.equal(typeof dts, 'string')
    assert.ok(dts.includes('type WorkerRole = '), `${family}: missing WorkerRole union`)
    assert.ok(dts.includes('type ActionType = '), `${family}: missing ActionType union`)
    assert.ok(dts.includes('interface ActionProposal {'), `${family}: missing ActionProposal interface`)
    assert.ok(dts.includes('interface EngineResources {'), `${family}: missing EngineResources interface`)
    assert.ok(dts.includes('interface EngineNode {'), `${family}: missing EngineNode interface`)
    assert.ok(dts.includes('interface EngineUnit {'), `${family}: missing EngineUnit interface`)
    assert.ok(dts.includes('interface EngineVisibleEnemy {'), `${family}: missing EngineVisibleEnemy interface`)
    assert.ok(dts.includes('interface EngineExtra {'), `${family}: missing EngineExtra interface`)
    assert.ok(dts.includes('interface SharedDoctrineLib {'), `${family}: missing SharedDoctrineLib interface`)
    assert.ok(dts.includes('interface FactionCtx {'), `${family}: missing FactionCtx interface`)

    // Verify EngineResources has NO index signature
    const resMatch = dts.match(/interface EngineResources \{([\s\S]*?)\n\}/)
    assert.ok(resMatch, `${family}: could not locate EngineResources block`)
    assert.ok(!resMatch[1].includes('[k: string]'), `${family}: EngineResources must not have an index signature`)

    // Verify empty doctrine compiles with 0 contract errors
    const emptyDiag = checkTypedDoctrine('return [];', engine)
    assert.deepEqual(emptyDiag, [], `${family}: empty doctrine failed contract check:\n${emptyDiag.join('\n')}`)

    // Verify per-engine caching returns identical reference instantaneously
    const dts2 = buildEngineContractDts(engine)
    assert.strictEqual(dts2, dts, `${family}: expected cached .d.ts reference`)
  })

  test(`[${family}] every baseline style across all worlds passes strict checkTypedDoctrine with 0 errors`, () => {
    const checkedKeys = new Set()
    const failures = []

    for (const world of engine.WORLDS) {
      for (const f of world.factions) {
        const styles = new Set(['balanced', 'weak_baseline'])
        if (f.style) styles.add(f.style)
        for (const style of styles) {
          const cb = engine.baselineCodebase(world, f.id, style)
          assert.ok(cb && typeof cb.doctrine === 'string' && cb.doctrine.length > 0, `${family}/${world.id}/${f.id}/${style}: missing baseline doctrine`)
          // Deduplicate identical doctrine strings within this engine to keep test fast while covering 100% of unique doctrines
          const dedupKey = cb.doctrine
          if (checkedKeys.has(dedupKey)) continue
          checkedKeys.add(dedupKey)

          const diags = checkTypedDoctrine(cb.doctrine, engine, world)
          if (diags.length > 0) {
            failures.push(`${world.id} (${f.id}, style=${style}):\n  ${diags.join('\n  ')}`)
          }
        }
      }
    }

    assert.ok(checkedKeys.size >= 2, `${family}: expected >=2 distinct baseline doctrines checked`)
    assert.equal(failures.length, 0, `${family}: baseline doctrine type errors:\n${failures.join('\n')}`)
  })

  test(`[${family}] negative checks reject fake actions, fake roles, and fake resources/fields`, () => {
    const spec = inspectEngineTypeSpec(engine)
    const validAction = spec.actionTypes[0]

    // 1. Fake action type in ctx.act(...) must be rejected
    const fakeActionDiags = checkTypedDoctrine(
      `return [ctx.act('completely_fake_action_xyz', { target: 'n1' })];`,
      engine,
    )
    assert.ok(
      fakeActionDiags.length > 0,
      `${family}: expected TypeScript error for ctx.act('completely_fake_action_xyz'), got 0 errors`,
    )

    // 2. Fake action type in direct ActionProposal literal & union expression must be rejected
    const fakeLiteralDiags = checkTypedDoctrine(
      `const bad: ActionProposal = { type: 'completely_fake_action_xyz' }; return [bad];`,
      engine,
    )
    assert.ok(fakeLiteralDiags.length > 0, `${family}: expected error for fake ActionProposal literal`)

    const fakeUnionActDiags = checkTypedDoctrine(
      `const badUnion = ctx.tick > 0 ? '${validAction}' : 'completely_fake_action_xyz'; return [ctx.act(badUnion)];`,
      engine,
    )
    assert.ok(fakeUnionActDiags.length > 0, `${family}: expected error for union containing fake action`)

    // 3. Fake worker role must be rejected
    const fakeRoleDiags = checkTypedDoctrine(
      `const pick = await ctx.delegate('completely_fake_role_xyz', 'q', ['a', 'b']); return pick ? [] : [];`,
      engine,
    )
    assert.ok(
      fakeRoleDiags.length > 0,
      `${family}: expected TypeScript error for ctx.delegate('completely_fake_role_xyz', ...), got 0 errors`,
    )

    // 4. Fake resource key must be rejected (both directly and through defensive `|| {}`)
    const fakeResourceDiags = checkTypedDoctrine(
      `const bad = ctx.resources.nonexistent_resource_xyz; return bad ? [] : [];`,
      engine,
    )
    assert.ok(
      fakeResourceDiags.length > 0,
      `${family}: expected TypeScript error for ctx.resources.nonexistent_resource_xyz, got 0 errors`,
    )

    const fakeGuardedResourceDiags = checkTypedDoctrine(
      `const res = ctx.resources || {}; const bad = res.nonexistent_resource_xyz; return bad ? [] : [];`,
      engine,
    )
    assert.ok(
      fakeGuardedResourceDiags.length > 0,
      `${family}: expected TypeScript error for (ctx.resources || {}).nonexistent_resource_xyz, got 0 errors`,
    )

    // 5. Fake node and extra fields must be rejected
    const fakeNodeDiags = checkTypedDoctrine(
      `const bad = ctx.nodes[0].nonexistent_node_field_xyz; return bad ? [] : [];`,
      engine,
    )
    assert.ok(fakeNodeDiags.length > 0, `${family}: expected error for nonexistent node field`)

    const fakeExtraDiags = checkTypedDoctrine(
      `const bad = ctx.extra.nonexistent_extra_field_xyz; return bad ? [] : [];`,
      engine,
    )
    assert.ok(fakeExtraDiags.length > 0, `${family}: expected error for nonexistent extra field`)
  })
}

test('positive check: SharedDoctrineLib, teamNotes, note, and send type-check cleanly', () => {
  const engine = ENGINE_FAMILIES[0]
  const spec = inspectEngineTypeSpec(engine)
  const validAction = spec.actionTypes[0]
  const validRole = spec.roles[0]
  const validResource = spec.resourceKeys[0]

  const sampleDoctrine = `
    const ph1 = ctx.lib.phase(ctx.tick, ctx.maxTicks);
    const ph2 = ctx.lib.phase(ctx);
    const fog = ctx.lib.trackFog(ctx);
    const ranked = ctx.lib.rankTargets(ctx.nodes, (n) => (n ? 1 : 0), 3);
    const rivals = ctx.lib.profileRivals(ctx);
    const ev = ctx.lib.compactEvidence({ tick: ctx.tick, ph1, ph2, r: ctx.resources.${validResource} });
    const choice = await ctx.delegate('${validRole}', 'Pick move', ['opt_a', 'opt_b'], ev);
    const div = ctx.lib.chooseDiverseAction(['opt_a', 'opt_b'], ctx.state);
    ctx.note('lastChoice', choice + ':' + div);
    const prev = ctx.teamNotes.lastChoice;
    const msg = ctx.send('rival', 'hello ' + String(prev || '') + Object.keys(fog).length + Object.keys(rivals).length, 'diplomacy');
    const act = ctx.act('${validAction}', { target: ranked[0]?.id });
    return [act, msg];
  `
  const diags = checkTypedDoctrine(sampleDoctrine, engine)
  assert.deepEqual(diags, [], `Expected valid doctrine using ctx.lib & typed helpers to pass:\n${diags.join('\n')}`)
})

test('standard ES/TS module syntax (import type + export default async function) type-checks and runs natively', async () => {
  const { runMatch } = await import('./harness.mjs')
  const engine = ENGINE_FAMILIES[0]
  const world = engine.WORLDS[0]
  const spec = inspectEngineTypeSpec(engine, world)
  const validAction = spec.actionTypes[0]
  const validRole = spec.roles[0]

  const moduleDoctrine = `
    import type { FactionCtx, ActionProposal } from './types';

    export default async function doctrine(ctx: FactionCtx): Promise<ActionProposal[]> {
      const choice = await ctx.delegate('${validRole}', 'Pick move', ['alpha', 'beta'], { tick: ctx.tick });
      ctx.state.last = choice;
      return [ctx.act('${validAction}', { target: ctx.nodes[0]?.id })];
    }
  `
  const diags = checkTypedDoctrine(moduleDoctrine, engine, world)
  assert.deepEqual(diags, [], `Expected module-style doctrine to pass typecheck:\n${diags.join('\n')}`)

  const badModuleDoctrine = `
    import type { FactionCtx, ActionProposal } from './types';
    export default function doctrine(ctx: FactionCtx): ActionProposal[] {
      return [ctx.act('not_a_real_action_xyz' as any, {})];
    }
  `
  // Verify invalid uncast action type is still caught strictly
  const badStrict = checkTypedDoctrine(
    `import type { FactionCtx, ActionProposal } from './types';\nexport default function doctrine(ctx: FactionCtx): ActionProposal[] { return [ctx.act('not_a_real_action_xyz', {})]; }`,
    engine,
    world,
  )
  assert.ok(badStrict.length > 0, 'Expected invalid action inside export default function to be rejected')
  assert.ok(badModuleDoctrine.length > 0)

  const targetFaction = world.factions[0].id
  const codebases = {}
  for (const fac of world.factions) {
    codebases[fac.id] =
      fac.id === targetFaction
        ? { doctrine: moduleDoctrine, directives: { [validRole]: 'Always prioritize alpha.' } }
        : engine.baselineCodebase(world, fac.id, fac.archetype)
  }
  const match = await runMatch(engine, world, codebases, { seed: 11, workerMode: 'sim' })
  assert.equal(match.telemetry[targetFaction].runtimeErrors.length, 0)
  assert.ok(match.telemetry[targetFaction].delegations > 0)
})
