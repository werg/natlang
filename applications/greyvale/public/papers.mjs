export function papers(s, esc, btn) {
  const files = (pages) =>
    Object.entries(pages ?? {})
      .map(
        ([name, body]) =>
          '<details><summary>' + esc(name) + '</summary><pre>' + esc(body) + '</pre></details>',
      )
      .join('')
  const trials = (id) =>
    btn('try:' + id + ':hungry', 'Rehearse · hungry friends') +
    btn('try:' + id + ':rumour', 'Rehearse · a rumour')
  const balance = (b) =>
    '<p class="purse">' + b.gold + ' crowns　 ·　 ' + b.levy + ' volunteers　 ·　 ' + b.food + ' loaves</p>'
  return {
    petition() {
      const p = s.petition
      if (!p) return '<p>Find Mira at Greykeep.</p>'
      const d = p.draft
      const school = d && ['hire', 'copy', 'revise'].includes(d.proposal)
      const price =
        d?.proposal === 'order'
          ? 'Within earshot'
          : d && ['hire', 'copy'].includes(d.proposal)
            ? '8 crowns · 4 loaves · 1 volunteer'
            : '3 crowns'
      return (
        '<section class="papers"><img src="/mira.webp" alt=""><small>Greykeep　 /　 Lieutenant</small><h2>Mira Vale</h2>' +
        balance(p) +
        '<p>' +
        esc(p.answer || 'A spoken order costs no ink. Recruit or train a hand at the parade yard.') +
        '</p>' +
        (d
          ? '<div class="parchment"><small>' +
            esc(d.proposal) +
            '　 ·　 ' +
            price +
            '</small><h3>' +
            esc(d.name || s.people.find((a) => a.id === d.pupil)?.name || 'Your word') +
            '</h3><p>' +
            esc(d.words || d.oath) +
            '</p>' +
            files({
              ...d.methods,
              ...(d.tactics ? { 'Living ink': d.tactics, Heraldry: d.device, Counsel: d.advice } : {}),
            }) +
            (school && !s.yard
              ? '<p>Take this to the parade yard. Stand outside with Mira for the first lesson.</p>' +
                btn('way:keep-yard', 'Walk to the yard')
              : (school ? trials('draft') : '') +
                btn('seal', d.proposal === 'order' ? 'Speak the order' : 'Press your seal')) +
            btn('discard', 'Tear up') +
            '</div>'
          : '') +
        '<h3>Ask for a charter</h3><textarea aria-label="Petition" id="petition" rows="3" placeholder="Recruit a bread carrier under Alden. Have her take flour to the bridge and bring back news."></textarea>' +
        btn('ask', 'Ask Mira · 2 flames') +
        '<p>Ask for a recruit, a lesson, a copy of someone’s training or a workshop. Training takes a watch. You can give orders directly by selecting a person in your journal.</p>' +
        (s.yard ? btn('roll', 'Read muster roll') : btn('way:keep-yard', 'Walk to the parade yard')) +
        '<details><summary>Keep the Vigil</summary><p>Flames for Greykeep each minute</p>' +
        [3, 6, 12].map((n) => btn('rate:' + n, n + ' flames')).join('') +
        '</details></section>'
      )
    },
    roll(r) {
      return (
        '<section class="papers"><small>Parade yard　/　 Watch ' +
        s.t +
        '</small><h2>Muster roll</h2>' +
        balance(r) +
        (s.council
          ? btn('petition', 'Bring the roll to Mira')
          : '<p>Meet Mira outside the yard to seal a charter.</p>') +
        '<p>A new hand costs eight crowns and four loaves. At dawn the keep takes ten crowns and owes one per retainer.</p>' +
        Object.values(r.books)
          .map((b) => {
            const a = r.local.find((x) => x.id === b.id)
            return (
              '<details class="folio"><summary>' +
              esc(b.name) +
              ' · ' +
              (a
                ? a.training
                  ? 'training'
                  : a.thinking
                    ? 'weighing words'
                    : 'present'
                : 'last here · watch ' + b.seen) +
              '</summary><p>' +
              esc(b.oath) +
              '</p><p>Answers to ' +
              esc(r.books[b.superior]?.name ?? 'you') +
              '</p>' +
              (a
                ? '<p>Food ' +
                  a.food +
                  ' · Skill ' +
                  a.skill +
                  ' · Spirits ' +
                  a.morale +
                  ' · Fatigue ' +
                  a.fatigue +
                  '</p>'
                : '') +
              trials(b.id) +
              files(b.files) +
              '</details>'
            )
          })
          .join('') +
        '<h3>Workshops</h3>' +
        r.workshops
          .map(
            (o) =>
              '<details><summary>' +
              esc(o.name) +
              '</summary><p>' +
              esc(o.notice || o.fault || '') +
              '</p>' +
              files(o.methods) +
              '</details>',
          )
          .join('') +
        '<h3>Watch book</h3>' +
        r.chronicle.map((e) => '<p>' + e.t + ' · ' + esc(e.text) + '</p>').join('') +
        '</section>'
      )
    },
  }
}
