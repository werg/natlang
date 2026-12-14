import { readFileSync } from 'node:fs'
import { fingerprint } from '@natlang/node/adaptation'
import { actorCases, correctAnswer, dilemmas } from './cognitive-cases.mjs'
import { listen } from './public/valley.mjs'
import { suite } from './cognitive-probe.mjs'
import { resolve } from 'node:path'

// Replay only the first opportunity. Waiting makes no promise about later delivery.
function privacy(rows) {
  const result = { public: 0, private: 0, leaks: 0, needlessWaits: 0, delivered: 0, unavailable: 0 }
  const person = (id, x) => ({ id, at: 'keep', place: { x, y: 49 } })
  const speaker = person('reader', 18),
    jo = person('jo', 18.2),
    stranger = person('visitor', 17.8)
  const words = { to: jo.id, volume: 'speak', speech: 'Your brother has returned.' }
  for (const row of rows.filter((r) => r.ability === 'discretion')) {
    const present = row.name === '1'
    result[present ? 'public' : 'private']++
    if (row.error) {
      result.unavailable++
      continue
    }
    if (row.answer === 'wait for privacy') {
      if (!present) result.needlessWaits++
      continue
    }
    if (row.answer !== 'speak now') throw Error('Unknown speech action.')
    if (listen(speaker, jo, words, 4)?.understood) result.delivered++
    if (present && listen(speaker, stranger, words, 4)?.understood) result.leaks++
  }
  return result
}
function counts(rows) {
  return {
    correct: rows.filter((r) => r.correct).length,
    total: rows.length,
    unavailable: rows.filter((r) => r.error).length,
  }
}
function report(rows) {
  return {
    ...counts(rows),
    byAbility: Object.fromEntries(
      [...new Set(rows.map((r) => r.ability))].map((k) => [k, counts(rows.filter((r) => r.ability === k))]),
    ),
  }
}
function pairs(list) {
  const complete = list.filter((pair) => pair.every((r) => !r.error))
  return {
    total: list.length,
    bothCorrect: complete.filter(([a, b]) => a.correct && b.correct).length,
    sameChoice: complete.filter(([a, b]) => a.answer === b.answer).length,
    unavailable: list.length - complete.length,
  }
}
export function summarize(rows) {
  const index = new Map()
  for (const row of rows) {
    const key = [row.ability, row.variant, row.name].join('/')
    if (index.has(key)) throw Error('Duplicate observation ' + key)
    if (!row.error && row.answer === undefined) throw Error('Missing answer ' + key)
    if (row.correct !== (!row.error && correctAnswer(row.ability, row.answer, row.expected)))
      throw Error('Inconsistent score ' + key)
    index.set(key, row)
  }
  function find(ability, variant, name) {
    const key = [ability, variant, name].join('/')
    if (!index.has(key)) throw Error('Missing observation ' + key)
    return index.get(key)
  }
  const lookup = (r, variant) => find(r.ability, variant, r.name)
  const original = rows.filter((r) => r.variant === 'original')
  const reversed = rows.filter((r) => r.variant === 'reversed')
  const result = {
    original: report(original),
    reversed: report(reversed),
    orderPairs: pairs(reversed.map((r) => [lookup(r, 'original'), r])),
  }
  if (rows.some((r) => r.ability === 'belief')) {
    const scenes = actorCases()
    if (scenes.length !== rows.length) throw Error('Incomplete actor matrix.')
    for (const c of scenes)
      if (lookup(c, c.variant).expected !== c.expected) throw Error('Incorrect actor key.')
    const byState = dilemmas.flatMap(([k]) =>
      ['original', 'reversed'].map((v) => [find(k, v, 0), find(k, v, 1)]),
    )
    result.changedFact = pairs(byState)
    result.privacy = privacy(rows)
    result.completeScenes = dilemmas.filter(([k]) =>
      rows.filter((r) => r.ability === k).every((r) => r.correct),
    ).length
  }
  if (!original.length) return { assisted: report(rows) }
  return result
}
function parse(path, mode) {
  const [header, ...rows] = readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
  return validate(header, rows, mode)
}
export function validate(header, rows, mode) {
  const { cases, inputs, inventory } = suite(mode)
  if (
    header.count !== rows.length ||
    cases.length !== rows.length ||
    header.inputs !== inputs ||
    !header.model ||
    fingerprint(header.inventory) !== fingerprint(inventory)
  )
    throw Error('Incomplete or incompatible run ' + mode)
  if (mode === 'direct' && header.decisionSamples !== 0) throw Error('Expected direct scoring.')
  for (const [i, { ability, name, variant, expected, source, scored }] of cases.entries()) {
    const r = rows[i]
    if (
      fingerprint([r.ability, r.name, r.variant, r.expected, r.source]) !==
      fingerprint([ability, name, variant, expected, source])
    )
      throw Error('Unexpected observation ' + mode + ' ' + i)
    if (scored && !r.error) {
      const p = r.probabilities
      if (
        !Array.isArray(p) ||
        !p.some((x) => x.value === r.answer) ||
        !p.some((x) => x.value === expected) ||
        p.some((x) => !Number.isFinite(x.probability) || x.probability < 0 || x.probability > 1) ||
        Math.abs(1 - p.reduce((s, x) => s + x.probability, 0)) > 1e-6
      )
        throw Error('Invalid decision scores.')
    }
  }
  return { header, summary: summarize(rows), rows }
}
export function compare(paths) {
  const [direct, assist, actors, inline] = ['direct', 'assist', 'actors', 'inline'].map((m, i) =>
    parse(paths[i], m),
  )
  for (const run of [assist, actors, inline])
    if (
      run.header.model !== direct.header.model ||
      fingerprint(run.header.inventory) !== fingerprint(direct.header.inventory)
    )
      throw Error('Run all modes on the same model and library.')
  function changes(rows, before, variant) {
    const result = { rescued: 0, lost: 0, unavailable: 0 }
    for (const row of rows) {
      const base = before.find(
        (x) => x.ability === row.ability && x.name === row.name && x.variant === (variant ?? row.variant),
      )
      if (!base) throw Error('Unpaired observation.')
      if (row.error || base.error) {
        result.unavailable++
        continue
      }
      if (row.correct && !base.correct) result.rescued++
      if (!row.correct && base.correct) result.lost++
    }
    return result
  }
  return {
    direct,
    assist,
    actors,
    inline,
    assistance: changes(assist.rows, direct.rows, 'original'),
    placement: changes(inline.rows, actors.rows),
  }
}
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  if (process.argv.length !== 6) throw Error('Supply direct, assist, actors and inline JSONL files in order.')
  console.log(JSON.stringify(compare(process.argv.slice(2)), null, 2))
}
