import { readFileSync } from 'node:fs'
import { compile } from './charter.mjs'
import { centers, gap, point } from './public/paths.mjs'
import { queue } from './life.mjs'
import { start } from './motion.mjs'

const page = (file) => readFileSync(new URL('./behaviors/' + file, import.meta.url), 'utf8')
const covers = {
  company: 'The Thread Between Us',
  rounds: 'The Long Way Home',
  echo: 'A Little Book of Quiet',
}
const template = page('company/verse.nl').split('\n---\n')[0] + '\n---\n'
export function library() {
  return [
    ...Object.entries(covers).map(([id, title]) => ({
      id,
      title,
      body: page(id + '/moves.ts')
        .split('{')
        .slice(1)
        .join('{')
        .trim()
        .slice(0, -1)
        .trim(),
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
  ]
}
export function bindBook(s, { title, verse, body }) {
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    typeof verse !== 'string' ||
    !verse.trim() ||
    (body !== undefined && typeof body !== 'string')
  )
    throw Error('Give the binding a title, a lesson and optional method text.')
  if (body) compile(body)
  s.serial = (s.serial ?? 0) + 1
  const book = { id: 'folio-' + s.serial, title, verse, body }
  s.player.books.push(book)
  return book
}
export function hand(s, a, b, id, delivery) {
  const book = id === 'latest' ? a.books.at(-1) : a.books.find((o) => o.id === id)
  if (!book || a === b || a.inside !== b.inside || gap(point(a), point(b)) > 4)
    throw Error('Bring the volume within reach of its reader.')
  if (
    delivery &&
    (!Object.hasOwn(centers, delivery.site) || typeof delivery.reader !== 'string' || !delivery.reader.trim())
  )
    throw Error('Address the book to a reader at a mapped site.')
  a.books.splice(a.books.indexOf(book), 1)
  b.books.push(book)
  if (a.delivery?.book === book.id) delete a.delivery
  if (b !== s.player) queue(s, b, 'onBook', { book: book.id, from: a.name, delivery })
  return book
}
export function learn(a, book) {
  a.lessons.push(book.title + ' · ' + book.verse)
  if (book.body) {
    a.learned ??= {}
    a.learned[book.id] = structuredClone(book)
    a.tactics = book.body
    a.verse = book.verse
    a.state = {}
    start(a)
  }
  a.version++
  a.pending = null
  a.answer = null
  a.replies = []
}
export const reader = `
const book=ctx.books.find(b=>b.id===event.book)
if(!book)return ctx.wait()
const choices=event.delivery&&!ctx.delivery?["carry","decline","learn"]:["learn","decline"]
const choice=await this.decide("read","What should I do with this volume?",choices,{book,from:event.from,delivery:event.delivery})
const speech={learn:"I will remember this.",carry:"I will take it to "+event.delivery?.reader+".",decline:"I am keeping this one closed."}[choice]
return ctx.play({title:choice+" "+book.title,book:{id:book.id,choice},speech})
`
export const errand = `
const {book,reader,site}=ctx.delivery
const to=ctx.visible.find(b=>b.id!==ctx.id && (b.name===reader||b.id===reader))
if(to?.distance<=4)return ctx.play({title:"Deliver volume",book:{id:book,choice:"pass",to:to.id}})
if(to)return ctx.play(ctx.follow(to,2,"last"))
if(ctx.here!==site)return ctx.play(await this.travelTo(site))
const decision=await this.decide("missing","The reader is absent. Wait here or abandon the errand and keep the book?",["wait","abandon"],ctx.delivery)
return decision==="wait"?ctx.wait():ctx.play({title:"End errand",book:{id:book,choice:"decline"}})
`
export function judgment(input) {
  const key = input.inquiry.key
  if (key === 'read') return page('read.nl')
  if ((key === 'verse' || key.startsWith('verse/')) && input.verse) return template + input.verse
  return readFileSync(new URL('question.nl', import.meta.url), 'utf8')
}
