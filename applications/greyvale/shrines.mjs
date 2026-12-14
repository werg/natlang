import { shrines } from './public/paths.mjs'
import { method } from './books.mjs'

const volumes = {
  witness: [
    'The Second Tongue',
    'onHear',
    'Record a speaker’s own observation as first hand. Keep a retelling as hearsay even if the tale is familiar. Leave greetings and requests out of the ledger.',
  ],
  grace: [
    'The Guest’s Loaf',
    'onGift',
    'Thank a stranger for bread. Reserve the promise of a loaf for a familiar benefactor when your own larder is full. Keep silent if speaking would betray a confidence.',
  ],
  dispatch: [
    'A Road Written Twice',
    'onArrival',
    'Spend a sheet on a settlement short of bread, a gathering of travellers or news of rain. Carry the account until a trusted reader can take it.',
  ],
}

export function seedShrines(s) {
  if (s.shrinesOpened) return
  s.caches ??= []
  for (const { id, x, z, name } of shrines) {
    const [title, hook, verse] = volumes[id]
    const book = {
      id: 'shrine-' + id,
      kind: 'book',
      version: 1,
      title,
      hook,
      verse,
      body: method('shrines/' + id + '.ts'),
    }
    s.caches.push({ x: x + 1.1, z, name, pack: [book] })
  }
  s.shrinesOpened = true
}
