export function bonds(s, readers, btn, esc) {
  const claims = s.compacts ?? [],
    readings = s.readings ?? []
  const loan = (p) =>
    '<article><small>' +
    esc(p.status.toUpperCase()) +
    ' · DUE ' +
    p.due +
    (p.guild ? ' · MILL SEAL' : '') +
    '</small><strong>' +
    esc(p.title) +
    '</strong><p>' +
    esc(p.borrower) +
    ' gave their word.</p>' +
    (['open', 'overdue'].includes(p.status)
      ? readers.map((r) => btn('release:' + p.id + ':' + r.id, 'Ask ' + r.name + ' for its return')).join('')
      : '') +
    (p.guild && !p.ruled && ['late', 'overdue'].includes(p.status)
      ? s.council
        ? '<input id="claim' +
          esc(p.id) +
          '" placeholder="Your testimony">' +
          btn('hearing:' + p.id, 'Petition Mira · 2 crowns')
        : '<p>Present the seal at council.</p>'
      : p.ruled
        ? '<p>The court has paid.</p>'
        : '') +
    '</article>'
  const reading = (r, i) =>
    '<article><small>WATCH ' +
    r.watch +
    ' · ' +
    esc(r.reader) +
    '</small><strong>' +
    esc(r.title) +
    '</strong><p>' +
    esc(r.scene) +
    '</p><small>BEFORE</small><blockquote>' +
    esc(r.before) +
    '</blockquote><small>AFTER</small><blockquote>' +
    esc(r.practice) +
    '</blockquote><input aria-label="Revised lesson" id="revision' +
    i +
    '" value="' +
    esc(r.revision) +
    '">' +
    btn('revision:' + i, 'Bind as a new field guide') +
    '</article>'
  return (
    '<section class="bonds"><small>✦ &nbsp; THE BOOK BONDS</small><p>Four watches to return a book. At Amber Mill a crown buys a guarantee. Take a broken seal to Mira at Greykeep.</p>' +
    claims.map(loan).join('') +
    '<small>✧ &nbsp; SCHOOL OF THE LANTERN</small><p>Bring a reader to the yard. Their answer to an imagined scene can become your next book.</p>' +
    readings.map(reading).reverse().join('') +
    '</section>'
  )
}
export function invitations(s, b, i, readers, btn) {
  if (b.kind !== 'book' || !readers.length) return ''
  return (
    (s.yard
      ? '<input id="scene' +
        i +
        '" placeholder="Imagine the last ferry has gone…" aria-label="Imagined scene">'
      : '') +
    readers
      .map(
        (p) =>
          (!b.loan
            ? btn(
                'pledge:' + i + ':' + p.id,
                'Offer bond to ' + p.name + (s.guild && p.at === 'mill' ? ' · 1 crown' : ''),
              )
            : '') + (s.yard ? btn('seminar:' + i + ':' + p.id, 'Teach ' + p.name) : ''),
      )
      .join('')
  )
}
export function meetingAction(s, k, $) {
  const [op, key, id] = k.split(':')
  if (op === 'revision')
    return { op: 'bind', title: s.readings[key].title + ' · New leaf', verse: $('#revision' + key).value }
  if (op === 'hearing') return { op, id: 'mira', compact: key, text: $('#claim' + key).value }
  if (op === 'release') return { op, id, compact: key }
  if (op === 'pledge' || op === 'seminar') {
    const book = s.player.pack[key]
    return {
      op,
      id,
      item: book.id,
      version: book.version,
      ...(op === 'seminar' ? { text: $('#scene' + key).value } : {}),
    }
  }
}
