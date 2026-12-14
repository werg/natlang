// One small icon set for the whole interface: stroked line icons for verbs and tools, filled shapes for the
// hold's goods. Every icon is 24×24 and takes its colour from the text around it.
const line = (d, extra = '') => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`
const P = (d) => `<path d="${d}"/>`

export const ICON = {
  look: line(P('M5 3l13 8.5-6 1.2-3 6.3z')),
  dig: line(P('M5 20L14.5 10.5') + P('M7.5 5.5c4.5-2.5 9.5-1 12 3.5-3-1.5-6.5-1.8-9.5-.5')),
  bed: line(P('M3 19V7') + P('M3 15h18v4') + P('M21 15v-3a2 2 0 0 0-2-2h-8v5') + '<circle cx="7" cy="12" r="1.6"/>'),
  kitchen: line(P('M4 10h16') + P('M6 10v5a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4v-5') + P('M10 6.5c0-1.2 1-1.3 1-2.5') + P('M14 6.5c0-1.2 1-1.3 1-2.5')),
  forge: line(P('M3 8h13a4 4 0 0 1-4 4h-1.5v3h3v4H7.5v-4h3v-3H8A5 5 0 0 1 3 8z') + P('M19 6l2-1.5') + P('M19.5 9.5l2 .5')),
  mason: line(P('M3.5 13.5h9v6.5h-9z') + P('M12 10.5l6-6') + P('M16.5 3l4.5 4.5')),
  speak: line(P('M4 5h16v11h-9l-5 4v-4H4z') + P('M8 9.5h8') + P('M8 12.5h5')),
  haul: line(P('M6 9h12l-1.2 11H7.2z') + P('M9 9V7.5a3 3 0 0 1 6 0V9')),
  harvest: line(P('M4 13a8 6.5 0 0 1 16 0z') + P('M10 13v6.5h4V13')),
  chop: line(P('M6 21L15.5 7') + P('M13.5 4.5c3.5-.5 6.5 2 6.5 6l-5.2-1.6')),
  build: line(P('M4 20l8.5-8.5') + P('M10.5 6.5l3-3 7 7-3 3-2-2-2.5 2.5-3-3 2.5-2.5z')),
  craft: line(P('M3 8h13a4 4 0 0 1-4 4h-1.5v3h3v4H7.5v-4h3v-3H8A5 5 0 0 1 3 8z')),
  eat: line(P('M3.5 11h17a8.5 8.5 0 0 1-17 0z') + P('M9 7.5c0-1.2 1-1.5 1-3') + P('M14 7.5c0-1.2 1-1.5 1-3')),
  sleep: line(P('M20 14.5A8.5 8.5 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z')),
  fight: line(P('M14.5 3.5H20.5v6L10 20l-3.5-3.5z') + P('M4.5 14.5l5 5') + P('M3 21l3-3')),
  flee: line(P('M4 12h15') + P('M13 6l6 6-6 6')),
  wander: line('<circle cx="8" cy="8" r="2.2"/><circle cx="16" cy="15" r="2.2"/>' + P('M8 14v.01') + P('M16 8v.01')),
  idle: line(P('M6 12h.01') + P('M12 12h.01') + P('M18 12h.01')),
  ponder: line(P('M9 9a3 3 0 1 1 4.2 2.8c-.8.4-1.2 1-1.2 1.8V15') + P('M12 19h.01')),
  write: line(P('M20 4C13.5 4 8 9.5 7 16.5L5 20l3.5-2C15.5 17 20 11 20 4z') + P('M8.5 15.5l6-6')),
  confused: line(P('M12 5v9') + P('M12 19h.01')),
  pause: line(P('M8 5v14') + P('M16 5v14'), ' stroke-width="2.6"'),
  play: `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5l13 7.5-13 7.5z" fill="currentColor"/></svg>`,
  chronicle: line(P('M7 4h10.5A2.5 2.5 0 0 1 20 6.5V18a2 2 0 0 1-2 2H7') + P('M7 4a2.5 2.5 0 0 0-2.5 2.5V9H7') + P('M7 4v14a2 2 0 0 1-4 0') + P('M10.5 9h6') + P('M10.5 13h6')),
  orders: line(P('M5 21V3.5') + P('M5 4h13l-2.5 4.5L18 13H5')),
  help: line('<circle cx="12" cy="12" r="9"/>' + P('M9.5 9.5a2.6 2.6 0 1 1 3.6 2.4c-.7.3-1.1.9-1.1 1.6v.5') + P('M12 17h.01')),
  close: line(P('M6 6l12 12') + P('M18 6L6 18')),
  book: line(P('M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z') + P('M4 20.5V5.5') + P('M8 7.5h8')),
  hunger: line(P('M3.5 11h17a8.5 8.5 0 0 1-17 0z') + P('M9 7.5c0-1.2 1-1.5 1-3') + P('M14 7.5c0-1.2 1-1.5 1-3')),
  rest: line(P('M20 14.5A8.5 8.5 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z')),
  health: line(P('M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z')),
  mood: line('<circle cx="12" cy="12" r="8.5"/>' + P('M8.5 14.5c1.8 2 5.2 2 7 0') + P('M9 9.8h.01') + P('M15 9.8h.01')),
  danger: line(P('M12 3.5l9.5 16.5h-19z') + P('M12 10v4.5') + P('M12 17.5h.01')),
  star: `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.6 6.1 6.6.5-5 4.3 1.6 6.5L12 16.7l-5.8 3.5 1.6-6.5-5-4.3 6.6-.5z" fill="currentColor"/></svg>`,
  sun: line('<circle cx="12" cy="12" r="4"/>' + P('M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6')),
  moon: line(P('M19.5 14.5A8 8 0 1 1 9.5 4.5a6.2 6.2 0 0 0 10 10z')),
}

// Goods are filled shapes in the colours the scene uses for them.
const fill = (d, color, extra = '') => `<svg class="good" viewBox="0 0 24 24" aria-hidden="true"><g fill="${color}" ${extra}>${d}</g></svg>`
export const GOOD = {
  stone: fill('<path d="M5 15.5l2.5-7 6-2.5 5 3.5 1 6.5-5.5 3.5H9z"/><path d="M7.5 8.5l6-2.5 5 3.5-6 1.5z" fill="#fff" opacity=".18"/>', '#9a9288'),
  ore: fill('<path d="M4.5 14l3-7 7-1.5 5 5-1.5 7-7 2z"/><circle cx="10" cy="11" r="1.6" fill="#ffd39a"/><circle cx="14.5" cy="14.5" r="1.2" fill="#ffd39a"/>', '#c8743a'),
  gem: fill('<path d="M12 3l6.5 7L12 21 5.5 10z"/><path d="M12 3l6.5 7H5.5z" fill="#fff" opacity=".35"/>', '#6ff0ff'),
  wood: fill('<rect x="3" y="8" width="16" height="8" rx="2"/><ellipse cx="19" cy="12" rx="2.6" ry="4" fill="#d9a066"/><ellipse cx="19" cy="12" rx="1" ry="1.6" fill="#8a5a32"/>', '#8a5a32'),
  food: fill('<path d="M3.5 13a8.5 7 0 0 1 17 0z"/><rect x="9.8" y="12.5" width="4.4" height="7.5" rx="1.5" fill="#d8ead8"/><circle cx="9" cy="9.5" r="1.2" fill="#fff" opacity=".6"/>', '#5fffc8'),
  ingot: fill('<path d="M3 17l3.5-8h11L21 17z"/><path d="M6.5 9h11l1.2 2.8H5.3z" fill="#fff" opacity=".35"/>', '#e0b25a'),
  block: fill('<path d="M12 3.5l8 4.2v8.6l-8 4.2-8-4.2V7.7z"/><path d="M12 3.5l8 4.2-8 4.2-8-4.2z" fill="#fff" opacity=".3"/><path d="M12 11.9v8.6l-8-4.2V7.7z" fill="#000" opacity=".15"/>', '#cfc6b4'),
  jewel: fill('<path d="M7 4h10l4 5-9 12L3 9z"/><path d="M7 4h10l4 5H3z" fill="#fff" opacity=".35"/>', '#ff5fd2'),
  wealth: fill('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5.5" fill="none" stroke="#7a5418" stroke-width="1.5"/>', '#e6c27a'),
  mushroom: fill('<path d="M3.5 13a8.5 7 0 0 1 17 0z"/><rect x="9.8" y="12.5" width="4.4" height="7.5" rx="1.5" fill="#d8ead8"/>', '#5fffc8'),
  meal: fill('<path d="M3.5 11h17a8.5 8.5 0 0 1-17 0z"/><path d="M6 11c1-3 4-4 6-4s5 1 6 4z" fill="#e0a060"/>', '#a8683a'),
}
