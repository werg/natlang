// A real TypeScript check of an agent-written method body against the game's contract (a global .d.ts),
// before it ever runs. Library files are parsed once per process and shared by every check.
import ts from 'typescript'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const libDir = dirname(createRequire(import.meta.url).resolve('typescript/lib/lib.d.ts'))
const options = {
  target: ts.ScriptTarget.ES2022,
  lib: ['lib.es2022.d.ts'],
  noEmit: true,
  strict: false,
  noImplicitAny: false,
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
export function typecheck(body, contract, { ctx = 'Ctx', result = 'unknown', name = 'routine', prefix = '', limit = 6 } = {}) {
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
    fileExists: (path) => Object.hasOwn(files, path) || (path.startsWith(libDir) && /\/lib\.[\w.]+\.d\.ts$/.test(path) && existsSync(path)),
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
