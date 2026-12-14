import { readFileSync } from 'node:fs'
import { loadVirtualNatlang } from '@natlang/node'
function load(name) {
  const path = name + '.nl'
  return loadVirtualNatlang(
    { [path]: readFileSync(new URL('./behaviors/company/' + path, import.meta.url), 'utf8') },
    path,
  )
}
const judge = load('compact'),
  practice = load('reading')
export async function convene(input, decide = judge, read = practice) {
  const result = await decide(input)
  if (!result.assent || input.terms.act !== 'seminar') return result
  const { name, trade, oath, lessons, terms } = input
  const rehearse = async (pages) => (await read(name, trade ?? '', oath ?? '', terms.scene, pages)).words
  const before = await rehearse(lessons)
  const after = await rehearse([...lessons, terms.page.title + ' · ' + terms.page.verse])
  return { ...result, before, practice: after }
}
