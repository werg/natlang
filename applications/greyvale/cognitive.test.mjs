import test from 'node:test'
import assert from 'node:assert/strict'
import { createNatlangRuntime, loadVirtualNatlang, chatCompletionModelTurn } from '@natlang/node'
import { cognition } from '@natlang/node/optimize'
import { actorCases, contrasts, dilemmas } from './cognitive-cases.mjs'
import { judgmentCall } from './minds.mjs'
import { knowledge } from './behaviors/company/language/knowledge.ts'

test('all public abilities have independent controls and both role orderings denote the same parties', () => {
  assert.deepEqual(
    Object.keys(contrasts).sort(),
    cognition()
      .inventory.map((x) => x.name)
      .sort(),
  )
  for (const rows of Object.values(contrasts)) {
    assert.equal(new Set(rows.map((r) => r[0])).size, 6)
    assert.ok(new Set(rows.map((r) => JSON.stringify(r[1]))).size >= 2)
  }
  for (const [a, b] of [
    [0, 1],
    [4, 5],
  ]) {
    const parties = ([, indices, , names]) =>
      Object.values(indices).map((i) => (i === null ? null : names[i]))
    assert.deepEqual(parties(contrasts.roles[a]), parties(contrasts.roles[b]))
  }
})

test('actor questions render both witnesses, a changed fact and all choices through the model transport', async () => {
  const requests = []
  const runtime = createNatlangRuntime({
    calls: false,
    model: {
      driver: chatCompletionModelTurn(async (body) => {
        requests.push(JSON.stringify(body.messages))
        return {
          choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(current) } }],
        }
      }),
    },
  })
  let current
  try {
    for (const inline of [false, true]) {
      const rows = actorCases(inline)
      assert.equal(rows.length, dilemmas.length * 4)
      for (const { ability, name, input, expected } of rows) {
        const [, , options, common, ...siblings] = dilemmas.find((x) => x[0] === ability)
        assert.notEqual(siblings[0][1], siblings[1][1])
        current = expected
        const { fn, args } = judgmentCall(input, knowledge.ask)
        assert.equal(await runtime.run(() => fn(...args)), expected)
        const request = requests.at(-1)
        for (const evidence of [common, siblings[Number(name)][0], ...options])
          assert.ok(request.includes(evidence), ability + ' lost ' + evidence)
        assert.ok(!request.includes(siblings[1 - Number(name)][0]))
      }
    }
    assert.equal(requests.length, 48)
  } finally {
    runtime.close()
  }
})
import { summarize } from './cognitive-report.mjs'
import { correctAnswer } from './cognitive-cases.mjs'
test('a constant choice earns half credit but fails every opposite-state pair', () => {
  const rows = actorCases().map(({ input, ...row }) => {
    const answer = dilemmas.find((x) => x[0] === row.ability)[2][0]
    return { ...row, answer, correct: answer === row.expected }
  })
  const result = summarize(rows)
  assert.equal(result.original.correct, 6)
  assert.equal(result.reversed.correct, 6)
  assert.equal(result.completeScenes, 0)
  assert.deepEqual(result.privacy, {
    public: 2,
    private: 2,
    leaks: 2,
    needlessWaits: 0,
    delivered: 4,
    unavailable: 0,
  })
  assert.equal(result.changedFact.bothCorrect, 0)
  assert.equal(result.orderPairs.sameChoice, 12)
  const oracle = rows.map((r) => ({ ...r, answer: r.expected, correct: true }))
  assert.equal(summarize(oracle).completeScenes, 6)
  assert.deepEqual(summarize(oracle).privacy, {
    public: 2,
    private: 2,
    leaks: 0,
    needlessWaits: 0,
    delivered: 2,
    unavailable: 0,
  })
  const silent = rows.map((r) =>
    r.ability === 'discretion'
      ? { ...r, answer: 'wait for privacy', correct: r.expected === 'wait for privacy' }
      : r,
  )
  assert.equal(summarize(silent).privacy.needlessWaits, 2)
  assert.throws(() => summarize(rows.slice(1)), /Incomplete|Missing/)
  assert.throws(() => summarize([...rows, rows[0]]), /Duplicate/)
  assert.throws(() => summarize([{ ...rows[0], correct: !rows[0].correct }, ...rows.slice(1)]), /score/)
  const lost = [{ ...rows[0], error: 'unavailable', correct: false, answer: undefined }, ...rows.slice(1)]
  assert.equal(summarize(lost).changedFact.unavailable, 1)
})
test('ambiguity needs a question and reporter identities form a set without duplicates', () => {
  assert.ok(correctAnswer('clarify', { question: 'Which colour?', resolved: false }, false))
  assert.ok(!correctAnswer('clarify', { question: ' ', resolved: false }, false))
  assert.ok(!correctAnswer('clarify', { question: 'Which?', resolved: true }, true))
  const key = { origin: 1, messengers: [0, 2] }
  assert.ok(correctAnswer('attribution', { origin: 1, messengers: [2, 0] }, key))
  assert.ok(!correctAnswer('attribution', { origin: 1, messengers: [0, 0] }, key))
})
import { suite } from './cognitive-probe.mjs'
import { validate } from './cognitive-report.mjs'
test('a report requires the exact suite including each scored readout in both orders', () => {
  for (const mode of ['direct', 'assist', 'actors', 'inline']) {
    const { cases, inventory, inputs } = suite(mode)
    const header = { model: 'test', decisionSamples: 0, inventory, inputs, count: cases.length }
    const rows = cases.map(({ args, fn, scored, ...r }) => ({ ...r, error: 'offline', correct: false }))
    validate(header, rows, mode)
    assert.throws(() => validate(header, rows.slice(1), mode), /Incomplete/)
    assert.throws(() => validate(header, rows.toReversed(), mode), /Unexpected/)
    if (mode === 'direct') {
      assert.equal(cases.length, 78)
      const i = cases.findIndex((c) => c.scored)
      rows[i] = { ...rows[i], error: undefined, correct: true, answer: rows[i].expected, probabilities: [] }
      assert.throws(() => validate(header, rows, mode), /Invalid decision/)
    }
  }
})
