// Real TypeScript verification and AST API-contract introspection for agent-written routines.
// Library files are parsed once per process and shared by every check.
import ts from 'typescript'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const libDir = dirname(createRequire(import.meta.url).resolve('typescript/lib/lib.d.ts'))
const baseOptions = {
  target: ts.ScriptTarget.ES2022,
  lib: ['lib.es2022.d.ts'],
  noEmit: true,
  strict: false,
  alwaysStrict: true,
  noImplicitAny: true,
  strictFunctionTypes: true,
  strictBindCallApply: true,
  noImplicitThis: true,
  strictNullChecks: false,
  types: [],
  skipLibCheck: true,
}
const libs = new Map()
function libFile(name) {
  let file = libs.get(name)
  if (!file) {
    const path = join(libDir, name)
    file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.ES2022, true)
    libs.set(name, file)
  }
  return file
}

/**
 * Problems with `body` as the body of `async function NAME(ctx: CTX): Promise<RESULT>`, one sentence each,
 * with line numbers counted in the body. An empty list means the body checks.
 */
export function typecheck(
  body,
  contract,
  {
    ctx = 'Ctx',
    result = 'unknown',
    name = 'routine',
    prefix = '',
    limit = 6,
    strict = false,
    noImplicitAny = true,
    strictNullChecks = false,
  } = {},
) {
  const options = {
    ...baseOptions,
    strict,
    noImplicitAny: strict ? true : noImplicitAny,
    strictNullChecks: strict ? true : strictNullChecks,
  }
  const head = `async function ${name}(ctx: ${ctx}): Promise<${result}> {${prefix}\n`
  const files = {
    '/contract.d.ts': contract,
    '/routine.ts': head + body + '\n}\nexport {}\n',
  }
  const host = {
    getSourceFile: (path) =>
      Object.hasOwn(files, path)
        ? ts.createSourceFile(path, files[path], ts.ScriptTarget.ES2022, true)
        : path.startsWith(libDir) || path.startsWith('lib.')
          ? libFile(path.split('/').at(-1))
          : undefined,
    getDefaultLibFileName: () => join(libDir, 'lib.es2022.d.ts'),
    writeFile: () => {},
    getCurrentDirectory: () => '/',
    getDirectories: () => [],
    fileExists: (path) =>
      Object.hasOwn(files, path) || (path.startsWith(libDir) && /\/lib\.[\w.]+\.d\.ts$/.test(path) && existsSync(path)),
    readFile: (path) => files[path] ?? (path.startsWith(libDir) ? readFileSync(path, 'utf8') : undefined),
    getCanonicalFileName: (f) => f,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
  }
  const program = ts.createProgram(['/contract.d.ts', '/routine.ts'], options, host)
  const diagnostics = [...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics()]
  const problems = []
  for (const d of diagnostics) {
    const message = ts.flattenDiagnosticMessageText(d.messageText, ' ')
    if (d.file?.fileName === '/routine.ts' && d.start !== undefined) {
      const line = d.file.getLineAndCharacterOfPosition(d.start).line
      const text = files['/routine.ts'].split('\n')[line]?.trim() ?? ''
      problems.push(`Line ${Math.max(1, line)}: ${message}${text ? ` (in \`${text.slice(0, 80)}\`)` : ''}`)
    } else problems.push(message)
    if (problems.length >= limit) break
  }
  return problems
}

/**
 * Parse a game's `.d.ts` contract via the TypeScript compiler AST and return a structured API summary
 * plus a compact prompt-ready digest (`text`) for live UIs and agent rewrite prompts.
 * Also counts any remaining `any` keyword nodes (`anyCount`) so contracts can enforce zero-`any` strictness.
 */
export function summarizeContractApi(contractDts, { maxChars = 1400 } = {}) {
  const src = String(contractDts ?? '')
  const sf = ts.createSourceFile('/contract.d.ts', src, ts.ScriptTarget.ES2022, true)
  const clean = (text) => text.replace(/\s+/g, ' ').trim()

  let anyCount = 0
  const walkAny = (node) => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) anyCount++
    ts.forEachChild(node, walkAny)
  }
  walkAny(sf)

  const types = []
  const interfaces = []
  const ctxInterfaces = []
  const actionTypes = []
  const apiInterfaces = []
  const methods = []

  const isCtxName = (n) => n === 'Ctx' || n.endsWith('Ctx') || n === 'Me' || n === 'Scene' || n === 'Workshop'
  const isApiName = (n) => /Api$/i.test(n)
  const isActionName = (n) => /Action$|Order$|^Done$|^Job$/.test(n)

  for (const stmt of sf.statements) {
    if (ts.isTypeAliasDeclaration(stmt)) {
      const name = stmt.name.text
      const def = clean(stmt.type.getText(sf))
      types.push({ name, definition: def })
      if (isActionName(name)) actionTypes.push(name)
    } else if (ts.isInterfaceDeclaration(stmt)) {
      const name = stmt.name.text
      const props = []
      const ifaceMethods = []
      for (const m of stmt.members) {
        if (ts.isMethodSignature(m) && m.name) {
          const mName = clean(m.name.getText(sf))
          const params = m.parameters.map((p) => clean(p.getText(sf))).join(', ')
          const ret = m.type ? clean(m.type.getText(sf)) : 'void'
          const sig = `${mName}(${params}): ${ret}`
          ifaceMethods.push(sig)
          if (isCtxName(name) || isApiName(name)) methods.push({ owner: name, name: mName, signature: sig })
        } else if (ts.isPropertySignature(m) && m.name) {
          const pName = clean(m.name.getText(sf))
          const opt = m.questionToken ? '?' : ''
          const pType = m.type ? clean(m.type.getText(sf)) : 'unknown'
          props.push(`${pName}${opt}: ${pType}`)
        }
      }
      interfaces.push({ name, properties: props, methods: ifaceMethods })
      if (isCtxName(name)) ctxInterfaces.push(name)
      if (isApiName(name)) apiInterfaces.push(name)
      if (isActionName(name)) actionTypes.push(name)
    }
  }

  const lines = []
  if (ctxInterfaces.length) lines.push(`Contexts: ${ctxInterfaces.join(', ')}`)
  if (actionTypes.length) lines.push(`Actions: ${[...new Set(actionTypes)].join(', ')}`)
  if (apiInterfaces.length) lines.push(`Sub-APIs: ${apiInterfaces.join(', ')}`)
  const keyTypes = types.filter((t) => !isActionName(t.name) && t.definition.length <= 160).slice(0, 10)
  if (keyTypes.length) {
    lines.push('Literals: ' + keyTypes.map((t) => `${t.name} = ${t.definition}`).join(' | '))
  }
  if (methods.length) {
    lines.push('Methods:')
    for (const m of methods) {
      lines.push(`- ${m.owner}.${m.signature}`)
    }
  }
  let text = lines.join('\n')
  if (text.length > maxChars) text = text.slice(0, Math.max(0, maxChars - 1)).trimEnd() + '…'

  return {
    anyCount,
    strictTyped: anyCount === 0,
    ctxInterfaces,
    actionTypes: [...new Set(actionTypes)],
    apiInterfaces,
    types,
    interfaces,
    methods,
    text,
  }
}
