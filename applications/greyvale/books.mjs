import { actorEvents } from './actors.mjs'
import { readFileSync } from 'node:fs'
import { compile } from './charter.mjs'
import { start } from './motion.mjs'

const page = (file) => readFileSync(new URL('./behaviors/' + file, import.meta.url), 'utf8')
function method(file) {
  const code = page(file).trim()
  return code.slice(code.indexOf('{') + 1, -1).trim()
}
const covers = {
  company: 'The Thread Between Us',
  rounds: 'The Long Way Home',
  echo: 'A Little Book of Quiet',
}
const template = page('company/verse.nl').split('\n---\n')[0] + '\n---\n'
export function library() {
  return [
    {
      id: 'bearer',
      title: 'The Borrowed Road',
      hook: 'onReceive',
      body: reader,
      verse:
        'When offered an object, weigh the request, the contents and the journey. Keep looking for the reader until you hand it over or call off the trip.',
    },
    ...Object.entries(covers).map(([id, title]) => ({
      id,
      title,
      body: method(id + '/moves.ts'),
      verse: page(id + '/verse.nl')
        .slice(template.length)
        .trim(),
    })),
    {
      id: 'guide',
      title: 'A Miller’s Almanac',
      verse:
        'At Amber Mill, enter the waterwheel and collect flour from the store. Read the notice. In rain, seek a roof. Voices can carry farther than clear words. Approach before whispering.',
    },
  ].map((book) => ({ ...book, kind: 'book', version: 1 }))
}
export function validateBook({ title, verse, body, hook }) {
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    typeof verse !== 'string' ||
    !verse.trim() ||
    (body !== undefined && typeof body !== 'string')
  )
    throw Error('Give the binding a title, a lesson and optional method text.')
  if (hook !== undefined && (!actorEvents.includes(hook) || !body?.trim()))
    throw Error('Choose a listed event and supply its method body.')
  if (body) compile(body)
}
export function bindBook(s, a, { title, verse, body, hook }) {
  validateBook({ title, verse, body, hook })
  s.serial = (s.serial ?? 0) + 1
  const book = { kind: 'book', version: 1, id: 'folio-' + s.serial, title, verse, body, hook }
  a.pack.push(book)
  return book
}
export function learn(a, book) {
  a.lessons.push(book.title + ' · ' + book.verse)
  if (book.body) {
    a.learned ??= {}
    a.learned[book.id] = structuredClone(book)
    if (book.hook) {
      a.methods[book.hook] = book.body
      a.methodVerses ??= {}
      a.methodVerses[book.hook] = book.verse
      a.events = a.events.filter(
        (task) => task.event.name !== book.hook || (!task.pending && !task.event.progress),
      )
    } else {
      a.tactics = book.body
      a.verse = book.verse
      a.state = {}
      a.pending = null
      a.answer = null
      a.replies = []
      start(a)
    }
  }
  a.version++
}
export const reader = method('bearer/receive.ts')
export const judgments = { 'bearer/read': page('bearer/read.nl'), 'bearer/weigh': page('bearer/weigh.nl') }
export function judgment(input) {
  const key = input.inquiry.key
  if (input.rule) return input.rule
  if ((key === 'verse' || key.startsWith('verse/')) && input.verse) return template + input.verse
  return readFileSync(new URL('question.nl', import.meta.url), 'utf8')
}
export function decisionSource(input) {
  const options = input.inquiry.options
  return judgment(input).replace(
    /^returns:.*$/m,
    () =>
      'returns: ' + JSON.stringify('{ choice: ' + options.map((o) => JSON.stringify(o)).join(' | ') + ' }'),
  )
}
