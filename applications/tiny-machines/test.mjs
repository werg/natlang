import test from 'node:test'
import assert from 'node:assert/strict'
import { start, manifest, cargo, delay, launch, total, over } from './public/flight.js'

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
