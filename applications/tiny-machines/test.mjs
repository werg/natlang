import test from 'node:test'
import assert from 'node:assert/strict'
import { start, manifest, cargo, delay, launch, total, over } from './public/flight.js'
import { suggest } from './server.mjs'

test('radio removes a reserved passenger and offers remaining seats', () => {
  const s = start(0)
  assert.equal(
    manifest(s, 0, 0).some((a) => a.name === 'Pine Peak'),
    false,
  )
  assert.equal(manifest(s, 1, 0).find((a) => a.name === 'Pine Peak').load, 1)
  assert.deepEqual(cargo(s, [0, 0]), [1, 1])
  assert.deepEqual(cargo(s, [2, 2]), [1, 0])
  assert.deepEqual(cargo(s, [null, 0]), [0, 2])
})
test('pickup precedes storm loss and the original snapshot stays intact', () => {
  const s = start(0)
  const next = launch(s, [0, 3])
  assert.equal(next.saved, 3)
  assert.equal(next.lost, 1)
  assert.ok(over(next))
  assert.throws(() => launch(next, [1, 2]))
  assert.throws(() => launch(s, [null, null]))
  assert.deepEqual(s, start(0))
})
test('shield buys exactly one flight, gusts affect the big carrier', () => {
  const s = delay(start(2), 0)
  assert.deepEqual(cargo(s, [1, 0]), [1, 1])
  assert.throws(() => delay(s, 1))
  const next = launch(s, [3, 3])
  assert.equal(next.lost, 0)
  assert.equal(next.islands[0].end, next.turn)
  assert.deepEqual(cargo(next, [1, 0]), [1, 2])
})
test('every mission can be won with full passenger accounting', () => {
  const plans = [
    [
      [2, 0],
      [null, 1],
      [null, 3],
    ],
    [
      [1, 3],
      [1, 0],
      [0, 2],
      [2, null],
    ],
    [
      [3, 3],
      [1, 0],
      [2, 1],
      [2, 2],
    ],
  ]
  for (const [level, plan] of plans.entries()) {
    let s = start(level)
    if (level === 2) s = delay(s, 0)
    for (const orders of plan) {
      s = launch(s, orders)
      assert.equal(s.saved + s.lost + s.islands.reduce((n, a) => n + a.left, 0), total(s))
      assert.equal(s.lost, 0)
    }
    assert.equal(s.saved, total(s))
  }
})

test('suggest validates manifests strictly and handles manual, empty, and single-choice cases', async () => {
  const prev = process.env.TINY_MODEL
  try {
    process.env.TINY_MODEL = 'off'
    assert.deepEqual(await suggest({ state: start(0), pilot: 1, partner: null }), { manual: true })

    delete process.env.TINY_MODEL
    const s = start(0)
    await assert.rejects(suggest({ state: s, pilot: 2, partner: null }), /Invalid manifest/)
    await assert.rejects(suggest({ state: s, pilot: 0, partner: undefined }), /Invalid manifest/)
    await assert.rejects(suggest({ state: s, pilot: 0, partner: 4 }), /Invalid manifest/)
    await assert.rejects(suggest({ state: { ...s, level: 99 }, pilot: 0, partner: null }), /Invalid manifest/)
    await assert.rejects(suggest({ state: { ...s, turn: 0 }, pilot: 0, partner: null }), /Invalid manifest/)
    const neg = structuredClone(s)
    neg.islands[0].left = -1
    await assert.rejects(suggest({ state: neg, pilot: 0, partner: null }), /Invalid manifest/)

    // Single remaining island resolves directly without invoking a model.
    const oneLeft = structuredClone(s)
    for (const a of oneLeft.islands) a.left = 0
    oneLeft.islands[2].left = 1
    assert.deepEqual(await suggest({ state: oneLeft, pilot: 1, partner: null }), { target: 2 })
    // When partner claims the only puff left, target is null.
    assert.deepEqual(await suggest({ state: oneLeft, pilot: 0, partner: 2 }), { target: null })
  } finally {
    if (prev === undefined) delete process.env.TINY_MODEL
    else process.env.TINY_MODEL = prev
  }
})
