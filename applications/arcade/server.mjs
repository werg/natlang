// NatLang Arcade Hub server: unified portal, live Tinker health monitor, and one-click game process manager.
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { probeTinkerHealth } from '../routines/tinker.mjs'
import { summarizeContractApi } from '../routines/typecheck.mjs'
import { GAMES } from './catalog.mjs'

let cachedContracts = null
export function getContractInventory() {
  if (cachedContracts) return cachedContracts
  cachedContracts = GAMES.map((g) => {
    const files = (g.contracts || []).map((file) => {
      const full = join(g.dir, file)
      if (!existsSync(full)) return { file, missing: true, anyCount: 0, strictTyped: false, methods: [], text: '' }
      const summary = summarizeContractApi(readFileSync(full, 'utf8'), { maxChars: 1200 })
      return {
        file,
        anyCount: summary.anyCount,
        strictTyped: summary.strictTyped,
        ctxInterfaces: summary.ctxInterfaces,
        actionTypes: summary.actionTypes,
        apiInterfaces: summary.apiInterfaces,
        methodCount: summary.methods.length,
        text: summary.text,
      }
    })
    return {
      id: g.id,
      title: g.title,
      strictTyped: files.length > 0 && files.every((f) => f.strictTyped),
      anyCount: files.reduce((s, f) => s + (f.anyCount || 0), 0),
      methodCount: files.reduce((s, f) => s + (f.methodCount || 0), 0),
      files,
    }
  })
  return cachedContracts
}

const root = import.meta.dirname
const port = Number(process.env.PORT || process.env.ARCADE_PORT || 4170)

// Managed child processes by game id
const procs = new Map()
const logs = new Map()

function pushLog(id, line) {
  let list = logs.get(id)
  if (!list) {
    list = []
    logs.set(id, list)
  }
  const clean = String(line || '').trim()
  if (!clean) return
  list.push({ at: Date.now(), text: clean.slice(0, 400) })
  if (list.length > 60) list.splice(0, list.length - 60)
}

async function probeGame(game, timeoutMs = 1200) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const base = `http://127.0.0.1:${game.port}`
  try {
    const res = await fetch(base + '/api/health', { signal: controller.signal })
    if (res.ok) {
      const data = await res.json().catch(() => ({ ok: true }))
      return { running: true, healthy: true, url: base, detail: data }
    }
    // Some servers might respond on / even if /api/health isn't present
    const rootRes = await fetch(base + '/', { signal: controller.signal })
    if (rootRes.ok) return { running: true, healthy: true, url: base, detail: { ok: true } }
    return { running: false, healthy: false, url: base }
  } catch {
    return { running: false, healthy: false, url: base }
  } finally {
    clearTimeout(timer)
  }
}

export async function launchGame(id) {
  const game = GAMES.find((g) => g.id === id)
  if (!game) throw Object.assign(new Error(`Unknown game: ${id}`), { status: 404 })

  const already = await probeGame(game, 600)
  if (already.running) return { ok: true, id, status: 'running', url: already.url }

  const existing = procs.get(id)
  if (existing && !existing.killed && existing.exitCode === null) {
    return { ok: true, id, status: 'starting', url: `http://127.0.0.1:${game.port}` }
  }

  const entryPath = join(game.dir, game.entry)
  if (!existsSync(entryPath)) {
    throw Object.assign(new Error(`Game entry missing: ${entryPath}`), { status: 503 })
  }

  const env = {
    ...process.env,
    PORT: String(game.port),
    TINY_PORT: String(game.port),
  }

  pushLog(id, `Starting ${game.title} on http://127.0.0.1:${game.port} ...`)
  const child = spawn(process.execPath, [entryPath], {
    cwd: game.dir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  procs.set(id, child)

  child.stdout?.on('data', (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) pushLog(id, line)
  })
  child.stderr?.on('data', (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) pushLog(id, '[err] ' + line)
  })
  child.on('exit', (code, signal) => {
    pushLog(id, `Process exited (code=${code}, signal=${signal})`)
    if (procs.get(id) === child) procs.delete(id)
  })

  // Wait up to 8 seconds for the server to become healthy
  const deadline = Date.now() + 8000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      return {
        ok: false,
        id,
        status: 'crashed',
        url: `http://127.0.0.1:${game.port}`,
        logs: (logs.get(id) || []).slice(-12),
      }
    }
    const check = await probeGame(game, 500)
    if (check.running) return { ok: true, id, status: 'running', url: check.url }
    await new Promise((r) => setTimeout(r, 250))
  }
  return { ok: true, id, status: 'starting', url: `http://127.0.0.1:${game.port}` }
}

export function stopGame(id) {
  const game = GAMES.find((g) => g.id === id)
  if (!game) throw Object.assign(new Error(`Unknown game: ${id}`), { status: 404 })
  const child = procs.get(id)
  if (child && child.exitCode === null) {
    pushLog(id, `Stopping ${game.title}...`)
    child.kill('SIGTERM')
    procs.delete(id)
    return { ok: true, id, stopped: true }
  }
  return { ok: true, id, stopped: false, note: 'Not managed by Arcade Hub' }
}

export async function getStatus() {
  const [tinker, statuses] = await Promise.all([
    probeTinkerHealth(),
    Promise.all(
      GAMES.map(async (g) => {
        const probe = await probeGame(g, 800)
        const managed = procs.has(g.id)
        const installed = existsSync(join(g.dir, g.entry))
        const contractInfo = getContractInventory().find((c) => c.id === g.id) || null
        return {
          ...g,
          installed,
          managed,
          running: probe.running,
          status: probe.running ? 'running' : managed ? 'starting' : installed ? 'stopped' : 'building',
          url: probe.url,
          health: probe.detail || null,
          contract: contractInfo
            ? { strictTyped: contractInfo.strictTyped, anyCount: contractInfo.anyCount, methodCount: contractInfo.methodCount }
            : null,
          logs: (logs.get(g.id) || []).slice(-12),
        }
      }),
    ),
  ])
  return { ok: true, port, tinker, games: statuses, updatedAt: Date.now() }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
}

function sendJson(res, data, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(data))
}

export function createArcadeServer() {
  return createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    try {
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return sendJson(res, { ok: true, game: 'arcade', port, games: GAMES.length })
      }
      if (req.method === 'GET' && url.pathname === '/api/status') {
        return sendJson(res, await getStatus())
      }
      if (req.method === 'GET' && url.pathname === '/api/contracts') {
        return sendJson(res, { ok: true, games: getContractInventory() })
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/launch/')) {
        const id = url.pathname.slice('/api/launch/'.length)
        return sendJson(res, await launchGame(id))
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/stop/')) {
        const id = url.pathname.slice('/api/stop/'.length)
        return sendJson(res, stopGame(id))
      }
      if (req.method === 'POST' && url.pathname === '/api/stop-all') {
        const stopped = GAMES.map((g) => stopGame(g.id))
        return sendJson(res, { ok: true, stopped })
      }
      if (req.method === 'GET') {
        const file = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '')
        if (!/^[a-z0-9._-]+$/i.test(file)) return res.writeHead(404).end('Not found')
        const full = join(root, 'public', file)
        if (!existsSync(full)) return res.writeHead(404).end('Not found')
        res.writeHead(200, { 'content-type': MIME[extname(full)] || 'application/octet-stream', 'cache-control': 'no-cache' })
        res.end(readFileSync(full))
        return
      }
      res.writeHead(405).end('Method not allowed')
    } catch (err) {
      sendJson(res, { ok: false, error: String(err?.message || err) }, err?.status || 500)
    }
  })
}

export function shutdownAll() {
  for (const [, child] of procs) {
    try {
      child.kill('SIGTERM')
    } catch {
      // ignore
    }
  }
  procs.clear()
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createArcadeServer()
  server.listen(port, '127.0.0.1', () => {
    console.log(`NatLang Arcade ready at http://127.0.0.1:${port}`)
  })
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      shutdownAll()
      server.close(() => process.exit(0))
      setTimeout(() => process.exit(0), 1500).unref()
    })
  }
}
