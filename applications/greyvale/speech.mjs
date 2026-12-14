import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'

const presets = [
  'Eleanor',
  'Martha',
  'Serena',
  'Iris',
  'Grace',
  'Edith',
  'Diana',
  'Otis',
  'Vincent',
  'Max',
  'Danny',
]
export function delivery(s, b, d) {
  const seed = Array.from(b.id).reduce((n, c) => n * 31 + c.charCodeAt(0), 0)
  return {
    id: (s.voiceNumber = (s.voiceNumber ?? 0) + 1),
    preset: b === s.mira ? 'Serena' : presets[seed % presets.length],
    tone: d.tone,
    emphasis: d.emphasis,
  }
}
let service
function open() {
  const child = spawn(
    join(import.meta.dirname, '.save/speech/bin/python'),
    ['-u', join(import.meta.dirname, 'speech.py')],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  )
  const waiting = []
  function close() {
    if (service?.child === child) service = null
    for (const finish of waiting.splice(0)) finish('')
  }
  child.once('error', close)
  child.once('close', close)
  child.stdin.on('error', close)
  createInterface({ input: child.stdout }).on('line', (line) => waiting.shift()?.(line))
  return { child, waiting }
}
export async function synthesize(v) {
  const { child, waiting } = (service ??= open())
  const line = await new Promise((resolve) => {
    waiting.push(resolve)
    child.stdin.write(JSON.stringify({ ...v.audio, text: v.text }) + '\n')
  })
  return Buffer.from(line, 'base64')
}
export function closeSpeech() {
  service?.child.stdin.end()
}
