import { convene } from './school.mjs'
import { customJudgements } from './language.mjs'
import { decisionSource } from './books.mjs'
import { contract } from './charter.mjs'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { loadVirtualNatlang, createNatlangRuntime, chatCompletionModelTurn } from '@natlang/node'
import ts from 'typescript'

const source = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')
const watch = source('watch.nl')
export const model = 'gpt-6.3-astra'
export const devices = ['tower', 'stag', 'moon', 'sun', 'pine', 'raven', 'star', 'leaf', 'crown', 'wave']
export const syntax = `Each hook is ONE TypeScript expression returning a quoted string. Use literals, parentheses, comparisons (< <= > >= === !==), && || and ternaries. Only fields food, morale, people, fatigue, skill, watch, foes (numbers), here (location id string). Example advice: food < 3 ? "Seek bread" : "Trust the abbey". Example device: foes > 0 ? "moon" : "sun". Device must return one of ${devices.join(',')}. Return expressions as source strings, without declarations.`
export const program = (a) => ({
  'question.nl': source('question.nl'),
  ...Object.fromEntries(Object.entries(a.judgments ?? {}).map(([name, page]) => [name + '.nl', page])),
  ...Object.fromEntries(
    Object.values(a.learned ?? {}).flatMap((book) => [
      ['library/' + book.id + '/' + (book.hook ?? 'moves') + '.ts', book.body],
      ['library/' + book.id + '/verse.nl', book.verse],
    ]),
  ),
  ...(a.verse ? { 'verse.nl': a.verse } : {}),
  ...Object.fromEntries(
    Object.entries(a.methods ?? {}).map(([name, body]) => [
      name + '.ts',
      'export async function ' + name + '(this:Actor,ctx:Turn){\nconst event=ctx.event\n' + body + '\n}',
    ]),
  ),
  'turn.d.ts': contract,
  'moves.ts': 'export async function moves(this:Actor,ctx:Turn){\n' + a.tactics + '\n}',
  [a.frontier ? 'watch.nl' : 'choose.nl']: a.frontier ? watch : source('choose.nl'),
  'hooks.ts': `export function hooks(food:number, morale:number, people:number, fatigue:number, skill:number, watch:number, foes:number, here:string) {
  const advice = (${a.advice})
  const device = (${a.device})
  return { advice, device }
}`,
})

// Interpret only the pure expression subset. Walk both paths, including dormant branches.
export function hook(code, env, heraldry = false) {
  const tree = ts.createSourceFile('hook.ts', '(' + code + ')', ts.ScriptTarget.Latest, true)
  const fail = () => {
    throw Error('Use a quoted string or a conditional expression with the listed fields and devices.')
  }
  if (
    tree.parseDiagnostics.length ||
    tree.statements.length !== 1 ||
    !ts.isParenthesizedExpression(tree.statements[0].expression ?? {})
  )
    fail()
  function read(n, output) {
    if (ts.isParenthesizedExpression(n)) return read(n.expression, output)
    if (ts.isConditionalExpression(n)) {
      const v = read(n.condition, false),
        y = read(n.whenTrue, output),
        z = read(n.whenFalse, output)
      if (typeof v !== 'boolean') fail()
      return v ? y : z
    }
    if (ts.isStringLiteral(n)) {
      if (output && heraldry && !devices.includes(n.text)) fail()
      return n.text
    }
    if (output) fail()
    if (ts.isNumericLiteral(n)) return Number(n.text)
    if (ts.isIdentifier(n) && Object.hasOwn(env, n.text)) return env[n.text]
    if (ts.isBinaryExpression(n)) {
      const l = read(n.left, false),
        r = read(n.right, false)
      if (typeof l !== typeof r) fail()
      switch (n.operatorToken.getText(tree)) {
        case '===':
          return l === r
        case '!==':
          return l !== r
        case '<':
          return l < r
        case '>':
          return l > r
        case '<=':
          return l <= r
        case '>=':
          return l >= r
        case '&&':
          return l && r
        case '||':
          return l || r
      }
    }
    fail()
  }
  return read(tree.statements[0].expression, true)
}

export async function astra(body) {
  const cwd = await mkdtemp(join(tmpdir(), 'greyvale-'))
  try {
    const content = await new Promise((resolve, reject) => {
      const child = spawn(
        'codex',
        [
          'exec',
          '--ignore-user-config',
          '--disable',
          'shell_tool',
          '--ephemeral',
          '--skip-git-repo-check',
          '--sandbox',
          'read-only',
          '-m',
          model,
          '-c',
          'model_reasoning_effort="low"',
          '-',
        ],
        {
          cwd,
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            ...(process.env.CODEX_HOME ? { CODEX_HOME: process.env.CODEX_HOME } : {}),
          },
        },
      )
      let out = '',
        err = ''
      child.stdout.on('data', (d) => (out += d))
      child.stderr.on('data', (d) => (err = (err + d).slice(-1800)))
      child.on('error', reject)
      child.stdin.on('error', () => {})
      child.on('close', (code) => {
        if (code || !out.trim()) {
          console.error(
            'Astra exit',
            code,
            err
              .split('\n')
              .filter((l) => /error/i.test(l))
              .slice(-2),
          )
          reject(Error('Astra did not answer. Check Codex sign-in and model access, then retry.'))
        } else resolve(out.trim())
      })
      child.stdin.end(
        (body.tools?.length
          ? 'Act as the Natlang model. Write a complete experiment as one self-contained eval with all local variables declared in it. The host executes your tool calls and supplies results on the next turn. Respond with raw JSON {"calls":[["eval",{"code":"..."}]]} using the appropriate listed tools and arguments. Tools: ' +
            JSON.stringify(body.tools) +
            '\n'
          : 'Execute this NatLang JSON readout for a fictional board game. Use only the supplied messages. Reply with raw JSON.\n') +
          JSON.stringify(body.messages),
      )
    })
    return { choices: [{ finish_reason: 'stop', message: { content } }] }
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}
export function brain(transport = astra) {
  const runtime = createNatlangRuntime({
    model: { driver: chatCompletionModelTurn(transport) },
    calls: false,
  })
  const custom = customJudgements()
  const counsel = loadVirtualNatlang({ 'answer.nl': source('answer.nl') }, 'answer.nl')
  return async (a, input) => {
    if (a && input.inquiry) {
      const fn = await custom('decision', decisionSource(input))
      return runtime.run(
        async () => (await fn(JSON.parse(JSON.stringify({ ...input, oath: a.oath })))).choice,
      )
    }
    const fn = a ? await custom('marshal', watch) : counsel
    return runtime.run(() =>
      fn(JSON.parse(JSON.stringify(a ? { ...input, oath: a.oath, lessons: a.lessons } : input))),
    )
  }
}

export function adventureMind(transport = astra) {
  const runtime = createNatlangRuntime({
    model: { driver: chatCompletionModelTurn(transport) },
    calls: false,
  })
  const load = (file) => loadVirtualNatlang({ [file]: source(file) }, file)
  const guide = load('animus.nl'),
    answer = load('behaviors/company/reply.nl')
  return (input) =>
    runtime.run(() =>
      (input.words !== undefined ? guide : input.terms ? convene : answer)(JSON.parse(JSON.stringify(input))),
    )
}
