import { actorEvents } from './actors.mjs'
import { readFileSync } from 'node:fs'
import { compile } from './charter.mjs'
import { start } from './motion.mjs'
import { lifeOf } from './lives.mjs'

const page = (file) => readFileSync(new URL('./behaviors/' + file, import.meta.url), 'utf8')
export function method(file) {
  const code = page(file).trim()
  return code.slice(code.indexOf('{') + 1, -1).trim()
}
const covers = {
  company: 'The Thread Between Us',
  rounds: 'The Long Way Home',
  echo: 'A Little Book of Quiet',
}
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
      verse: page(id + '/verse.md').trim(),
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
// Learning a living script changes the person's program: a hooked script becomes the method for its event,
// any other becomes the routine. The running program restarts with the new one.
export function learn(a, book, s) {
  a.lessons.push(book.title + ' · ' + book.verse)
  if (book.body) {
    if (s) lifeOf(s)?.release(a)
    a.learned ??= {}
    a.learned[book.id] = structuredClone(book)
    if (book.hook) {
      a.methods[book.hook] = book.body
      a.methodVerses ??= {}
      a.methodVerses[book.hook] = book.verse
    } else {
      a.routine = book.body
      a.verse = book.verse
      a.state = {}
      start(a)
    }
  }
  a.version++
}
export const reader = method('bearer/receive.ts')
// Judgment pages every person starts with, by name. Other keys use the general judgment page.
export const judgments = ['bearer/read', 'bearer/weigh']
