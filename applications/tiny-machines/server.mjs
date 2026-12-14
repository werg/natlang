import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { loadVirtualNatlang } from '@natlang/node'
import { localTier, decided } from '../routines/tiers.mjs'
import { manifest, pilots, sites } from './public/flight.js'

const file = (path) => readFileSync(new URL(path, import.meta.url))
const dispatch = loadVirtualNatlang(
  Object.fromEntries(['types.ts', 'dispatch.nl'].map((n) => [n, file('mind/' + n).toString()])),
  'dispatch.nl',
)
let tier
async function suggest({ state, pilot, partner }) {
  if (process.env.TINY_MODEL === 'off') return { manual: true }
  if (
    ![0, 1].includes(pilot) ||
    state.islands.length !== 4 ||
    state.islands.some((a, i) => a.name !== sites[i] || ![a.end, a.left].every(Number.isInteger))
  )
    throw Error('Invalid manifest')
  const choices = manifest(state, pilot, partner)
  if (!choices.length) return { target: null }
  const radio = partner === null ? 'You have first pick.' : pilots[1 - pilot] + ' is going to ' + sites[partner] + '.'
  const options = choices.map((a) => a.name)
  if (options.length === 1) return { target: sites.indexOf(options[0]) }
  tier ??= localTier({
    configDir: new URL('.save/config', import.meta.url).pathname,
    profile: process.env.TINY_PROFILE,
  })
  const { value } = await decided(await tier, dispatch.among(options), [pilots[pilot], radio, choices])
  if (!options.includes(value)) throw Error('No matching route')
  return { target: sites.indexOf(value) }
}
const assets = { '/': 'public/index.html' }
for (const n of ['app.js', 'flight.js', 'sky.js', 'style.css']) assets['/' + n] = 'public/' + n
for (const n of ['module', 'core'])
  assets['/three.' + n + '.min.js'] = 'node_modules/three/build/three.' + n + '.min.js'
for (const n of ['nunito', 'fredoka'])
  assets['/' + n + '.woff2'] = 'node_modules/@fontsource-variable/' + n + '/files/' + n + '-latin-wght-normal.woff2'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' }
const server = createServer(async (req, res) => {
  try {
    if (req.url === '/dispatch' && req.method === 'POST') {
      let body = ''
      for await (const chunk of req) body += chunk
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(await suggest(JSON.parse(body))))
      return
    }
    const path = assets[new URL(req.url, 'http://localhost').pathname]
    if (!path) {
      res.writeHead(404).end()
      return
    }
    res.setHeader('content-type', types[extname(path)])
    res.setHeader('cache-control', 'no-cache')
    res.end(file(path))
  } catch (e) {
    console.error(e.message)
    res.writeHead(503).end()
  }
})
server.listen(Number(process.env.TINY_PORT || 4175), '127.0.0.1', () => console.log('Cloudlift ready'))
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, async () => {
    server.close()
    await (await tier)?.close()
  })
