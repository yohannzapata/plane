// Builds the demo canvas used for the documentation screenshots (run.js calls it). Usage: node seed.js <data dir>
const fs = require('fs'), path = require('path');
const D = process.argv[2]; fs.rmSync(D, { recursive: true, force: true });
for (const d of ['chats', 'store', 'memory', 'media']) fs.mkdirSync(path.join(D, d), { recursive: true });
const w = (f, o) => fs.writeFileSync(path.join(D, f), JSON.stringify(o, null, 1));
const now = Date.now();

// widgets on the canvas (board.json)
w('board.json', { name: 'my day', view: { x: 60, y: 70, z: 1 }, items: [
  { id: 'wclock', type: 'clock', x: 40, y: 150, w: 163, h: 167, z: 5 },
  { id: 'wtodo', type: 'todo', x: 250, y: 120, w: 300, h: 290, z: 6 },
  { id: 'wchart', type: 'chart', x: 40, y: 470, w: 470, h: 250, z: 7 },
  { id: 'wwater', type: 'water', x: 600, y: 120, w: 260, h: 380, z: 8 },
] });
w('store/wtodo.json', [
  { text: 'sketch the landing page', done: true },
  { text: 'ask Claude for a pomodoro widget', done: true },
  { text: 'write the release notes', done: false },
  { text: 'publish v1.0.0', done: false },
]);
w('store/wchart.json', [{ n: 'building', v: 14, c: '#9b8cf0' }, { n: 'design', v: 9, c: '#f59a38' }, { n: 'docs', v: 6, c: '#5fa8e8' }, { n: 'breaks', v: 4, c: '#59c9a5' }]);
w('store/wwater.json', { date: new Date().toDateString(), n: 5 });

// drawings, notes, shapes and text (canvas.json)
const base = { rot: 0, opacity: 1 };
const note = (id, x, y, text, color, rot = 0) => ({ ...base, id, type: 'note', x, y, w: 200, h: 200, rot, z: 20, text, color, size: 'm', font: 'draw', align: 'middle' });
const squiggle = [];
for (let i = 0; i <= 40; i++) squiggle.push([i * 6, Math.sin(i / 3) * 9 + 12, 0.5]);
w('canvas.json', { format: 'plane-canvas', version: 1, shapes: [
  { ...base, id: 'title', type: 'text', x: 40, y: 50, w: 420, h: 60, z: 1, text: 'my day board ✿', color: 'black', size: 'xl', font: 'draw', align: 'start', auto: true },
  { ...base, id: 'line', type: 'draw', x: 44, y: 104, w: 240, h: 26, z: 2, points: squiggle, color: 'violet', fill: 'none', dash: 'draw', size: 'm', pen: false, highlight: false, closed: false },
  note('n1', 920, 120, 'ideas: a habit tracker, a mood ring, a tiny synth', 'black', -0.03),
  note('n2', 920, 350, 'ship v1 ✓', 'light-green', 0.025),
  note('n3', 600, 530, 'drink water between builds', 'light-blue', -0.02),
  { ...base, id: 'star', type: 'geo', x: 1150, y: 170, w: 90, h: 90, z: 3, geo: 'star', color: 'orange', fill: 'semi', dash: 'draw', size: 'm', font: 'draw', align: 'middle', text: '' },
  { ...base, id: 'a1', type: 'arrow', x: 0, y: 0, w: 1, h: 1, z: 4, start: { x: 915, y: 220, bind: { id: 'n1', nx: 0, ny: 0.45 } }, end: { x: 865, y: 260, bind: { id: 'wwater', nx: 1, ny: 0.35 } }, bend: 18, color: 'black', dash: 'draw', size: 'm', font: 'draw', headStart: 'none', headEnd: 'arrow', text: '', line: false },
] });

// chats
const chat = (id, title, messages, extra = {}) => fs.writeFileSync(path.join(D, 'chats', id + '.json'), JSON.stringify({ title, session: '', model: '', backup: '', instructions: '', widgets: [], skills: [], pinned: false, unread: false, archived: false, updated: now - (extra.ago || 0), messages, ...extra }));
let t = now - 600000; const m = (role, text, extra = {}) => ({ id: Math.random().toString(36).slice(2, 9), role, text, t: (t += 20000), ...extra });
chat('cday', 'day board', [
  m('user', 'make me a water tracker for my day board, 8 glasses a day'),
  m('tool', 'Write widgets/water/index.html'),
  m('tool', 'Write widgets/water/widget.json'),
  m('assistant', "Done. **Water** is on your canvas: tap the glass to log one, the ring fills toward 8, and it starts fresh each morning. It's in `widgets/water/`."),
  m('user', 'and a donut chart of where my hours went this week'),
  m('tool', 'Write widgets/chart/index.html'),
  m('assistant', 'Added a **Chart** next to it. Click a slice to rename it or change its hours; the total updates as you type.'),
], { ago: 0 });
chat('csynth', 'tiny synth', [m('user', 'build a small synth with a keyboard and a filter knob'), m('assistant', 'Sure, building it now.')], { ago: 3600000, unread: true });
chat('crelease', 'release notes', [m('user', 'help me write release notes for v1'), m('assistant', 'Here is a first draft.')], { ago: 86400000, pinned: true });
fs.writeFileSync(path.join(D, 'memory.md'), '- likes calm, paper-like designs\n- builds widgets for a personal day board\n');
w('routines.json', [{ id: 'r1', chat: 'cday', name: 'morning summary', prompt: 'Summarise what is on my day board.', schedule: { type: 'daily', time: '08:30', days: [] }, enabled: true, last: 0 }]);
console.log('seeded', D);
