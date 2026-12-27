import test from 'node:test'
import assert from 'node:assert/strict'
import { GAMES } from './catalog.mjs'
import { createArcadeServer, getStatus } from './server.mjs'

test('catalog defines ten unique showcase games on distinct ports', () => {
  assert.equal(GAMES.length, 10)
  const ids = new Set(GAMES.map((g) => g.id))
  const ports = new Set(GAMES.map((g) => g.port))
  assert.equal(ids.size, 10)
  assert.equal(ports.size, 10)
  for (const g of GAMES) {
    assert.ok(g.title && g.pitch && g.entry)
    assert.ok(g.highlights.length >= 3)
  }
})

test('arcade server serves health, status, and static UI', async () => {
  const server = createArcadeServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`
  try {
    const health = await (await fetch(base + '/api/health')).json()
    assert.equal(health.ok, true)
    assert.equal(health.game, 'arcade')
    assert.equal(health.games, 10)

    const status = await (await fetch(base + '/api/status')).json()
    assert.equal(status.ok, true)
    assert.equal(status.games.length, 10)
    assert.equal(status.tinker.provider, 'tinker')
    for (const g of status.games) {
      assert.equal(g.contract?.strictTyped, true, `${g.id} contract must be strictly typed with 0 any`)
      assert.equal(g.contract?.anyCount, 0)
      assert.ok(g.contract?.methodCount > 0, `${g.id} contract should expose typed methods`)
    }

    const contracts = await (await fetch(base + '/api/contracts')).json()
    assert.equal(contracts.ok, true)
    assert.equal(contracts.games.length, 10)
    assert.ok(contracts.games.every((g) => g.strictTyped && g.anyCount === 0))

    const html = await (await fetch(base + '/')).text()
    assert.match(html, /NatLang Arcade/)
  } finally {
    server.close()
  }
})
