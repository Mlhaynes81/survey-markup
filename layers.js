// Disciplines, the things you can mark in each one, and one set of symbol shapes
// that is drawn three ways: on the plan (canvas), in the buttons (SVG) and in the exported PDF.

// What the person can type in for a mark. The second text is only an example shown in the empty box.
export const FIELDS = {
  name:    ['Name', 'RTU-1'],
  size:    ['Size', '3"'],
  nipple:  ['Riser nipple size', '1"'],
  head:    ['Sprinkler type', 'upright, K8.0'],
  spacing: ['Sprinkler spacing', '7\'-6"'],
  oc:      ['Spacing on center', '5\'-0"'],
  bottom:  ['Bottom above floor', '18\'-4"'],
  mount:   ['C = ceiling, W = wall', 'C'],
  label:   ['Letters on symbol', 'FACU'],
  note:    ['Note', ''],
};

// kind: line (tap each corner), symbol (one tap), area (tap two opposite corners)
// w: line width in points on a 36 x 24 sheet. band: wide see-through line for ducts and trays.
export const LAYERS = [
  { id: 'sprinkler', name: 'Sprinkler', color: '#1238d6', types: [
    { id: 'main',   name: 'Cross main',   kind: 'line', w: 3.2, fields: ['size', 'bottom', 'note'] },
    { id: 'branch', name: 'Branch line',  kind: 'line', w: 1.7, fields: ['size', 'nipple', 'head', 'spacing', 'note'] },
    { id: 'head',   name: 'Sprinkler',    kind: 'symbol', fields: ['head', 'note'] },
    { id: 'drop',   name: 'Drop',         kind: 'symbol', fields: ['size', 'note'] },
    { id: 'riser',  name: 'Riser',        kind: 'symbol', fields: ['size', 'note'] },
    { id: 'valve',  name: 'Valve',        kind: 'symbol', fields: ['size', 'note'] },
    { id: 'fdc',    name: 'Fire dept. connection', kind: 'symbol', fields: ['size', 'note'] },
  ] },
  { id: 'alarm', name: 'Fire alarm', color: '#d3171e', types: [
    { id: 'horn',   name: 'Horn/strobe',    kind: 'symbol', fields: ['mount', 'note'], start: { mount: 'C' } },
    { id: 'pull',   name: 'Pull station',   kind: 'symbol', fields: ['note'] },
    { id: 'smoke',  name: 'Smoke detector', kind: 'symbol', fields: ['note'] },
    { id: 'heat',   name: 'Heat detector',  kind: 'symbol', fields: ['note'] },
    { id: 'duct',   name: 'Duct detector',  kind: 'symbol', fields: ['note'] },
    { id: 'panel',  name: 'Panel',          kind: 'symbol', fields: ['label', 'note'], start: { label: 'FACU' } },
    { id: 'module', name: 'Module',         kind: 'symbol', fields: ['label', 'note'], start: { label: 'AOM' } },
  ] },
  { id: 'structure', name: 'Structure', color: '#80480c', types: [
    { id: 'girder', name: 'Girder or beam', kind: 'line', w: 4, fields: ['size', 'bottom', 'note'] },
    { id: 'joist',  name: 'Joist',          kind: 'line', w: 1.4, fields: ['size', 'oc', 'bottom', 'note'] },
    { id: 'column', name: 'Column',         kind: 'symbol', fields: ['size', 'note'] },
  ] },
  { id: 'mech', name: 'Mechanical equipment', color: '#0a7a3c', types: [
    { id: 'duct',     name: 'Duct',             kind: 'line', w: 8, band: true, fields: ['size', 'bottom', 'note'] },
    { id: 'unit',     name: 'Equipment',        kind: 'area', fields: ['name', 'bottom', 'note'] },
    { id: 'diffuser', name: 'Diffuser or grille', kind: 'symbol', fields: ['size', 'bottom', 'note'] },
    { id: 'fan',      name: 'Ceiling fan',      kind: 'symbol', fields: ['size', 'bottom', 'note'] },
  ] },
  { id: 'refrig', name: 'Refrigeration lines', color: '#00838f', types: [
    { id: 'line', name: 'Refrigeration line',      kind: 'line', w: 2.4, fields: ['size', 'bottom', 'note'] },
    { id: 'unit', name: 'Refrigeration equipment', kind: 'area', fields: ['name', 'bottom', 'note'] },
  ] },
  { id: 'elec', name: 'Electrical conduit', color: '#c25a00', types: [
    { id: 'conduit', name: 'Conduit',              kind: 'line', w: 1.7, fields: ['size', 'bottom', 'note'] },
    { id: 'tray',    name: 'Cable tray',           kind: 'line', w: 6, band: true, fields: ['size', 'bottom', 'note'] },
    { id: 'light',   name: 'Light fixtures',       kind: 'line', w: 4, fields: ['bottom', 'note'] },
    { id: 'unit',    name: 'Electrical equipment', kind: 'area', fields: ['name', 'bottom', 'note'] },
  ] },
  { id: 'other', name: 'Other obstructions', color: '#7327a5', types: [
    { id: 'line', name: 'Long obstruction', kind: 'line', w: 3, fields: ['name', 'size', 'bottom', 'note'] },
    { id: 'area', name: 'Obstruction area', kind: 'area', fields: ['name', 'size', 'bottom', 'note'] },
    { id: 'item', name: 'Other item',       kind: 'symbol', fields: ['name', 'size', 'bottom', 'note'] },
  ] },
];

// Typed in once for a job. Optional, and used to fill in the marks they belong to.
export const INFO = {
  type:   ['Sprinkler type', 'Pendent', ['Pendent', 'Upright', 'Sidewall', 'Concealed pendent', 'Recessed pendent', 'Dry pendent', 'Dry sidewall']],
  finish: ['Finish', 'Chrome', ['Brass', 'Chrome', 'White', 'Black', 'Bronze', 'Stainless steel']],
  k:      ['K-factor', '5.6', ['2.8', '4.2', '5.6', '8.0', '11.2', '14.0', '16.8', '22.4', '25.2', '28.0']],
  maker:  ['Manufacturer', '', ['Reliable', 'Tyco', 'Viking', 'Victaulic', 'Globe', 'Senju']],
  model:  ['Make / model', ''],
  branch: ['Branch line size', '1-1/4"', ['1"', '1-1/4"', '1-1/2"', '2"', '2-1/2"']],
  main:   ['Main size', '3"', ['2"', '2-1/2"', '3"', '4"', '6"', '8"']],
};
export const headText = i => [i.type, i.finish, i.k && 'K' + String(i.k).replace(/^k\s*-?\s*/i, ''), [i.maker, i.model].filter(Boolean).join(' ')].filter(Boolean).join(', ');
// What the job details fill in for one kind of mark
export const filled = (info, layer, type) => { const i = info || {}, head = headText(i); return layer !== 'sprinkler' ? {} : Object.fromEntries(Object.entries({ main: { size: i.main }, branch: { size: i.branch, head }, head: { head } }[type] || {}).filter(([, v]) => v)); };

export const SPOTS = { id: 'spots', name: 'Photo spots', color: '#c9106f' };

export const layerOf = id => id === 'spots' ? SPOTS : LAYERS.find(l => l.id === id);
export const typeOf = m => layerOf(m.layer).types.find(t => t.id === m.type);

// ---------- symbols ----------
// Unit shapes: x to the right, y down, about 1 unit from the middle to the edge.
// p = path points, z = closed, c = circle [x, y, r], t = text, f = fill ('white' or 'solid'), w = line weight
const box = (a, b, c, d) => [a, b, c, b, c, d, a, d];
const hex = r => [0, -r, .87 * r, -.5 * r, .87 * r, .5 * r, 0, r, -.87 * r, .5 * r, -.87 * r, -.5 * r];
const boxed = s => {
  const text = (s || '').slice(0, 8), half = Math.max(.85, .39 * text.length + .3);
  return [{ p: box(-half, -.8, half, .8), z: 1, f: 'white' }, { t: text, at: [0, 0], s: 1.15 }];
};
const SHAPES = {
  'sprinkler.head':  () => [{ c: [0, 0, .66], f: 'white' }, { c: [0, 0, .22], f: 'solid' }],
  'sprinkler.drop':  () => [{ c: [0, 0, .75] }, { p: [-.36, -.16, 0, .3, .36, -.16] }],
  'sprinkler.riser': () => [{ c: [0, 0, .75], f: 'solid' }],
  'sprinkler.valve': () => [{ p: [-1, -.6, -1, .6, 0, 0], z: 1, f: 'white' }, { p: [1, -.6, 1, .6, 0, 0], z: 1, f: 'white' }],
  'sprinkler.fdc':   () => [{ p: [0, 1.1, 0, .1] }, { p: [0, .1, -.62, -.62] }, { p: [0, .1, .62, -.62] }, { c: [-.75, -.75, .24], f: 'white' }, { c: [.75, -.75, .24], f: 'white' }],
  'alarm.horn': m => [
    { p: box(-.8, -.35, .8, 1.25), z: 1, f: 'white' }, { p: [-.8, -.35, .8, 1.25] }, { p: [.8, -.35, -.8, 1.25] },
    { c: [0, .45, .36], f: 'white' }, { p: [-.52, -1.2, .52, -1.2, 0, -.35], z: 1, f: 'white' },
    ...(m.mount ? [{ t: m.mount.slice(0, 2), at: [1.3, .95], s: .95 }] : [])],
  'alarm.pull':   () => boxed('F'),
  'alarm.smoke':  () => [{ p: hex(1), z: 1, f: 'white' }, { t: 'S', at: [0, 0], s: 1.15 }],
  'alarm.heat':   () => [{ p: hex(1), z: 1, f: 'white' }, { t: 'H', at: [0, 0], s: 1.15 }],
  'alarm.duct':   () => [{ p: hex(1), z: 1, f: 'white' }, { t: 'S', at: [0, 0], s: 1.15 }, { t: 'D', at: [1.2, .85], s: .85 }],
  'alarm.panel':  m => boxed(m.label || 'FACU'),
  'alarm.module': m => boxed(m.label || 'AOM'),
  'structure.column': () => [{ p: [-.7, -.8, .7, -.8], w: 2 }, { p: [0, -.8, 0, .8], w: 2 }, { p: [-.7, .8, .7, .8], w: 2 }],
  'mech.diffuser': () => [{ p: box(-.8, -.8, .8, .8), z: 1, f: 'white' }, { p: [-.8, -.8, .8, .8] }, { p: [.8, -.8, -.8, .8] }],
  'mech.fan':     () => [{ c: [0, 0, 1], f: 'white' }, { p: [-.7, -.7, .7, .7], w: 2 }, { p: [.7, -.7, -.7, .7], w: 2 }, { c: [0, 0, .24], f: 'solid' }],
  'other.item':   () => [{ p: [0, -1, 1, 0, 0, 1, -1, 0], z: 1, f: 'white' }, { c: [0, 0, .24], f: 'solid' }],
};
// A question mark beside a symbol: Claude was not sure of it, and no person has checked it
export const shapeOf = m => [...SHAPES[m.layer + '.' + m.type](m), ...(m.doubt && !m.checked ? [{ t: '?', at: [1.55, -.75], s: 1.5 }] : [])];

export function shapeBox(prims) { // [left, top, right, bottom] in unit coordinates
  const b = [9, 9, -9, -9], grow = (x, y, r = 0) => { b[0] = Math.min(b[0], x - r); b[1] = Math.min(b[1], y - r); b[2] = Math.max(b[2], x + r); b[3] = Math.max(b[3], y + r); };
  for (const s of prims) {
    if (s.p) for (let i = 0; i < s.p.length; i += 2) grow(s.p[i], s.p[i + 1]);
    if (s.c) grow(...s.c);
    if (s.t) { grow(s.at[0] - .36 * s.s * s.t.length, s.at[1] - .4 * s.s); grow(s.at[0] + .36 * s.s * s.t.length, s.at[1] + .4 * s.s); }
  }
  return b;
}

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// A small picture of a mark type for buttons and lists
export function iconSvg(layerId, type, size = 26) {
  const color = layerOf(layerId).color;
  if (type.kind === 'line') return `<svg width="${size}" height="${size}" viewBox="-13 -13 26 26" aria-hidden="true"><path d="M-10 6H1V-6H10" fill="none" stroke="${color}" stroke-width="${Math.min(type.w * 1.2, 7)}" ${type.band ? 'opacity=".5"' : ''}/></svg>`;
  if (type.kind === 'area') return `<svg width="${size}" height="${size}" viewBox="-13 -13 26 26" aria-hidden="true"><rect x="-10" y="-7" width="20" height="14" fill="${color}" fill-opacity=".18" stroke="${color}" stroke-width="2"/></svg>`;
  const prims = SHAPES[layerId + '.' + type.id]({ ...type.start }), b = shapeBox(prims), pad = .15;
  const body = prims.map(s => {
    const fill = s.f === 'solid' ? color : s.f === 'white' ? '#fff' : 'none', w = .15 * (s.w || 1);
    if (s.p) return `<path d="M${s.p.join(' ')}${s.z ? 'Z' : ''}" fill="${fill}" stroke="${color}" stroke-width="${w}"/>`;
    if (s.c) return `<circle cx="${s.c[0]}" cy="${s.c[1]}" r="${s.c[2]}" fill="${fill}" stroke="${color}" stroke-width="${w}"/>`;
    return `<text x="${s.at[0]}" y="${s.at[1] + .36 * s.s}" font-size="${s.s}" font-weight="700" font-family="Arial,Helvetica,sans-serif" text-anchor="middle" fill="${color}">${esc(s.t)}</text>`;
  }).join('');
  return `<svg width="${size}" height="${size}" viewBox="${b[0] - pad} ${b[1] - pad} ${b[2] - b[0] + 2 * pad} ${b[3] - b[1] + 2 * pad}" aria-hidden="true">${body}</svg>`;
}

function paintShape(g, prims, cx, cy, half, color) {
  g.lineJoin = 'round';
  for (const s of prims) {
    g.lineWidth = Math.max(1, half * .15) * (s.w || 1); g.strokeStyle = color;
    g.fillStyle = s.f === 'solid' ? color : '#fff';
    if (s.t) {
      g.fillStyle = color; g.font = `700 ${s.s * half}px Arial, Helvetica, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(s.t, cx + s.at[0] * half, cy + s.at[1] * half); continue;
    }
    g.beginPath();
    if (s.c) g.arc(cx + s.c[0] * half, cy + s.c[1] * half, s.c[2] * half, 0, 7);
    else { for (let i = 0; i < s.p.length; i += 2) g.lineTo(cx + s.p[i] * half, cy + s.p[i + 1] * half); if (s.z) g.closePath(); }
    if (s.f) g.fill();
    g.stroke();
  }
}

// ---------- marks ----------
export const symbolHalf = unit => 7.2 * unit;       // half the size of a symbol, in sheet points
export const labelSize = unit => Math.max(5.5, 8 * unit);

// Short text printed beside a mark on the plan. tag: its number in the finished PDF, where notes are in the table instead
export function labelOf(m) {
  const out = [], a = [m.tag, m.doubt && !m.checked && typeOf(m).kind !== 'symbol' && '?', m.name, m.size].filter(Boolean).join(' ');
  if (a) out.push(a);
  if (m.oc) out.push(m.oc + ' OC');
  if (m.bottom) out.push('BOT ' + m.bottom);
  if (m.note && !m.tag) out.push(m.note.length > 42 ? m.note.slice(0, 40) + '…' : m.note);
  return out;
}

// Everything typed in for a mark, in words
export function detailsOf(m) {
  return typeOf(m).fields.filter(f => m[f] && f !== 'note').map(f => `${f === 'mount' ? 'Mounted' : FIELDS[f][0]}: ${f === 'mount' ? ({ C: 'ceiling', W: 'wall' }[m[f].toUpperCase()] || m[f]) : m[f]}`);
}

// Where the label goes, in sheet points
export function labelAt(m, unit) {
  const p = m.pts, t = typeOf(m);
  if (t.kind === 'symbol') { const b = shapeBox(shapeOf(m)); return [p[0][0] + (b[2] + .35) * symbolHalf(unit), p[0][1]]; }
  if (t.kind === 'area') return [Math.min(p[0][0], p[1][0]) + 3 * unit, (p[0][1] + p[1][1]) / 2];
  let best = 0, at = p[0];
  for (let i = 1; i < p.length; i++) {
    const d = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (d > best) { best = d; const flat = Math.abs(p[i][0] - p[i - 1][0]) > Math.abs(p[i][1] - p[i - 1][1]); at = [(p[i][0] + p[i - 1][0]) / 2 + (flat ? 0 : t.w / 2 * unit + 3 * unit), (p[i][1] + p[i - 1][1]) / 2 - (flat ? t.w / 2 * unit + 7 * unit : 0)]; }
  }
  return at;
}

export function drawMark(g, m, v, unit, selected) {
  const t = typeOf(m), color = layerOf(m.layer).color, P = m.pts.map(([x, y]) => [x * v.k + v.x, y * v.k + v.y]);
  g.save();
  if (selected) { g.shadowColor = color; g.shadowBlur = 10; }
  if (t.kind === 'symbol') paintShape(g, shapeOf(m), P[0][0], P[0][1], Math.max(symbolHalf(unit) * v.k, 9), color);
  else {
    g.strokeStyle = g.fillStyle = color; g.lineJoin = 'round'; g.lineCap = 'butt';
    const w = Math.max(t.kind === 'area' ? 1.6 * unit * v.k : t.w * unit * v.k, t.kind === 'area' ? 1.5 : Math.min(1.2 + t.w * .6, 6));
    g.lineWidth = w; if (m.inferred) g.setLineDash([Math.max(8 * unit * v.k, 7), Math.max(5 * unit * v.k, 5)]);
    g.beginPath();
    if (t.kind === 'area' && P[1]) g.rect(Math.min(P[0][0], P[1][0]), Math.min(P[0][1], P[1][1]), Math.abs(P[1][0] - P[0][0]), Math.abs(P[1][1] - P[0][1]));
    else for (const q of P) g.lineTo(...q);
    if (t.kind === 'area') { g.globalAlpha = .14; g.fill(); g.globalAlpha = 1; }
    if (t.band) g.globalAlpha = .45;
    g.stroke();
  }
  g.restore();
}

export function drawLabel(g, m, v, unit) {
  const size = labelSize(unit) * v.k, lines = labelOf(m);
  if (!lines.length || size < 7) return;
  const [x, y] = labelAt(m, unit), sx = x * v.k + v.x, sy = y * v.k + v.y, fs = Math.min(Math.max(size, 11), 22);
  g.font = `700 ${fs}px Arial, Helvetica, sans-serif`; g.textAlign = 'left'; g.textBaseline = 'middle';
  const w = Math.max(...lines.map(s => g.measureText(s).width)), h = fs * 1.2;
  g.fillStyle = 'rgba(255,255,255,.86)'; g.fillRect(sx - 2, sy - h * lines.length / 2, w + 4, h * lines.length);
  g.fillStyle = layerOf(m.layer).color; lines.forEach((s, i) => g.fillText(s, sx, sy + (i - (lines.length - 1) / 2) * h));
}

// Distance in screen pixels from a finger to a mark
export function markDistance(m, v, unit, sx, sy) {
  const t = typeOf(m), P = m.pts.map(([x, y]) => [x * v.k + v.x, y * v.k + v.y]);
  if (t.kind === 'symbol') return Math.max(0, Math.hypot(sx - P[0][0], sy - P[0][1]) - Math.max(symbolHalf(unit) * v.k, 9));
  if (t.kind === 'area' && P[1]) { const [x0, x1] = [P[0][0], P[1][0]].sort((a, b) => a - b), [y0, y1] = [P[0][1], P[1][1]].sort((a, b) => a - b); return Math.hypot(Math.max(x0 - sx, 0, sx - x1), Math.max(y0 - sy, 0, sy - y1)); }
  let best = Infinity;
  for (let i = 1; i < P.length; i++) {
    const [ax, ay] = P[i - 1], dx = P[i][0] - ax, dy = P[i][1] - ay, L = dx * dx + dy * dy, u = L ? Math.max(0, Math.min(1, ((sx - ax) * dx + (sy - ay) * dy) / L)) : 0;
    best = Math.min(best, Math.hypot(sx - ax - u * dx, sy - ay - u * dy));
  }
  return P.length === 1 ? Math.hypot(sx - P[0][0], sy - P[0][1]) : best;
}
