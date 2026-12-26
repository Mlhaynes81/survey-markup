// Asks Claude to look at the photos. This works only on the Claude page, on the person's own Claude account, after they agree.
// Claude says what it sees and where in the photo. It never says where things are on the plan: locate.js works that out.
import { LAYERS } from './layers.js';

export async function reader() { // null where Claude cannot be asked
  try {
    const sample = await window.claude?.use?.('sample'); if (!sample) return null;
    const lim = await sample.limits(); return lim.images ? { ask: (text, images, signal) => sample.json(text, { images, signal, modelTier: 'complex', cache: false }), most: lim.images.maxCount } : null;
  } catch { return null; }
}

// ---------- pictures ----------
// The whole photo, then closer overlapping views, each small enough that Claude gets it at full detail
export function layout(w, h, most) {
  const wide = w >= h, [cols, rows] = most >= 7 ? (wide ? [3, 2] : [2, 3]) : most >= 5 ? [2, 2] : [0, 0], lap = .12, all = [[0, 0, w, h]];
  if (cols) { const cw = w / (cols - (cols - 1) * lap), ch = h / (rows - (rows - 1) * lap); for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) all.push([c * cw * (1 - lap), r * ch * (1 - lap), cw, ch]); }
  return all.map(([x, y, vw, vh]) => { const f = Math.min(1, Math.sqrt(940000 / (vw * vh))); return { x, y, w: vw, h: vh, tw: Math.max(28, Math.floor(vw * f / 28) * 28), th: Math.max(28, Math.floor(vh * f / 28) * 28) }; });
}
const toBlob = c => new Promise(ok => c.toBlob(ok, 'image/jpeg', .9));
export async function upright(blob, turn90 = 0) { // a drawable picture with up at the top
  const b = await createImageBitmap(blob); if (!turn90) return b; const side = turn90 % 180 !== 0, c = document.createElement('canvas'); c.width = side ? b.height : b.width; c.height = side ? b.width : b.height;
  const g = c.getContext('2d'); g.translate(c.width / 2, c.height / 2); g.rotate(turn90 * Math.PI / 180); g.drawImage(b, -b.width / 2, -b.height / 2); b.close(); return c;
}

// ---------- first look: everything in one photo ----------
const HINTS = {
  'sprinkler.main': 'larger sprinkler pipe that smaller sprinkler pipes connect to', 'sprinkler.branch': 'smaller sprinkler pipe that sprinklers screw into', 'sprinkler.head': 'one sprinkler: pendent, upright, sidewall, or a flat cover plate', 'sprinkler.drop': 'pipe that goes straight down, from a branch line through the ceiling to a sprinkler, or from a larger main to a smaller one. Point to where it leaves the pipe above',
  'alarm.horn': 'fire alarm horn, strobe or speaker/strobe: has a clear flash lens or says FIRE', 'alarm.pull': 'manual pull station on a wall', 'alarm.smoke': 'smoke detector or smoke alarm, round or square, vented, often with a small light, in a home, office or store', 'alarm.heat': 'heat detector', 'alarm.duct': 'smoke detector box on a duct', 'alarm.panel': 'fire alarm panel', 'alarm.module': 'small fire alarm module box',
  'structure.girder': 'deep steel beam or girder', 'structure.joist': 'open web bar joist. Give at most 4', 'structure.column': 'leave this out here, use columns below', 'mech.duct': 'round or square air duct', 'mech.unit': 'hanging heating or cooling unit or heater', 'mech.diffuser': 'supply or return air diffuser, grille, register or vent, in a ceiling or high on a wall', 'mech.fan': 'ceiling fan with blades. Point to its middle',
  'refrig.line': 'insulated or copper refrigeration piping', 'refrig.unit': 'refrigeration equipment', 'elec.conduit': 'electrical conduit. Give the main runs, at most 6', 'elec.tray': 'cable tray or a bundle of cables on hooks', 'elec.light': 'light fixture or row of lights: give both ends', 'elec.unit': 'transformer or electrical box larger than about 2 ft',
  'other.line': 'any other long thing that sprinkler piping would have to avoid', 'other.area': 'any other large thing that sprinkler piping would have to avoid', 'other.item': 'any other single thing on or hanging from the ceiling that would be in the way, such as a ceiling light or lamp. Give at most 4',
};
const names = kind => LAYERS.flatMap(l => l.types.filter(t => t.kind === kind && l.id + '.' + t.id !== 'structure.column').map(t => `  ${l.id}.${t.id}: ${t.name}${HINTS[l.id + '.' + t.id] ? ` (${HINTS[l.id + '.' + t.id]})` : ''}`)).join('\n');

export const namesOf = () => `Single things:\n${names('symbol')}\nLong things:\n${names('line')}\nLarge things:\n${names('area')}`;

// plan: the last picture is the building plan. words: what is printed on it around there
export const firstPrompt = (views, said = '', plan = null) => `You are helping a fire sprinkler designer survey what is overhead in a building. You are looking at one phone photo, taken at any angle.

You get ${views.length} pictures of that same photo. Picture 1 is the whole photo.${views.length > 1 ? ` Pictures 2 to ${views.length} are closer views of parts of it, left to right and then down, overlapping a little.` : ''}
${plan ? `Picture ${views.length + 1} is not a photo. It is the building plan seen from above. The pink dot is where the person stood when they took this photo, and a dashed pink line is the room, if it is known. 0 degrees is toward the top of the plan, 90 is right, 180 is down, 270 is left. Use it to understand which room this is, what is behind the walls, and which way the camera points. ${plan.words?.length ? `Words printed on the plan near there: ${plan.words.join(' | ')}. ` : ''}The plan can be out of date. Never list something because it is drawn on the plan: list only what you can see in the photo, and never give a position in picture ${views.length + 1}.\n` : ''}Picture sizes in pixels, width x height: ${views.map((v, i) => `${i + 1}: ${v.tw} x ${v.th}`).join(', ')}.

Every position you give is [x, y] in pixels in the picture you name, counted from that picture's top left corner. Use the picture where the thing is clearest and largest. Put the point on the exact middle of the thing. Accurate positions matter more than long lists.

${said ? `The person who took the photos says: ${said}\nUse that to understand what you see, but only list things you can see in this photo.\n\n` : ''}The building can be anything from a warehouse to a home. Look over the whole ceiling and the tops of the walls before you answer.

Some photos are taken above a ceiling, from a ladder or a lift: you see the top of the ceiling, framing, ducts and pipe. In those, follow the sprinkler pipe. Trace the main, every branch line and every drop, also where only a short piece shows, and read any size cast on a fitting or coupling or printed on the pipe. Black, grey or painted steel with threaded or grooved fittings is usually sprinkler pipe. White plastic, insulated pipe, thin tubes, wires and hangers are not.

Reply with only one JSON object with these keys, in this order:
"from": "above" if the camera was above a ceiling, looking at the space between the ceiling and the roof, else "below"
"scene": one or two plain sentences: what this photo shows, everything you can see on or near the ceiling, and anything that makes it hard to read (dark, blurry, sideways, blank)
${plan ? '"faces": which way the middle of the photo points, in degrees on the plan. Work it out from doors, windows, corners and the shape of the room. null if you cannot tell\n"faces_sure": 0 to 100\n' : ''}"items": single things. Each {"what", "picture", "at": [x, y], "wide": about how many pixels wide it is in that picture, "on": "ceiling" | "wall" | "hanging", "sure": 0 to 100, "why": a few words on what you can actually see, and its condition when that matters: rusty, painted, damaged, missing its trim ring}
"runs": long things. Each {"what", "picture", "points": [[x, y], ...] along its middle, from one visible end to the other with a point at each bend, "sure", "why", "reads": any size or text you can read on it, else ""}
"areas": big things with a shape. Each {"what", "picture", "corners": four [x, y] around its underside, "sure", "why"}
"room_corners": each place where two walls meet the ceiling, and each end of a wall that stops in the room. Each {"picture", "at": [x, y]}
"wall_tops": each straight line where a wall meets the ceiling, partitions and short walls too. Each {"picture", "from": [x, y], "to": [x, y]}, the two ends you can see. Put both points exactly on that line, because the app measures from it how far things are from the wall. Leave out hoods, shelves, and walls that stop below the ceiling
"columns": building columns that hold up the roof or floor above. Each {"picture", "top": [x, y] where the column meets the beam or ceiling, or null if hidden, "low": [x, y] on the middle of the column as low as you can see}. Leave out posts that only hold shelves, signs, lights or refrigerated cases.

Use only these names for "what".
For "items":
${names('symbol')}
For "runs":
${names('line')}
For "areas":
${names('area')}

Rules:
- List each real thing once, even if it shows in several pictures.
- Leave out security cameras, speakers without a strobe, motion and occupancy sensors, Wi-Fi units, exit signs and emergency lights. They are easily mistaken for fire alarm devices.
- If you cannot tell what something is, give your best name with "sure" below 50 and say why. Never invent something you cannot see.
- Leave out anything you see only in a reflection, on a screen or in a picture on a wall.
- Use [] for a list with nothing in it.`;

const num = v => typeof v === 'number' && isFinite(v), pair = p => Array.isArray(p) && p.length >= 2 && num(p[0]) && num(p[1]);
const KNOWN = new Map(LAYERS.flatMap(l => l.types.map(t => [l.id + '.' + t.id, t.kind])));
// When Claude uses a name that is not on the list, or puts a thing in the wrong list, keep the thing and say so. Never lose it.
const ALIKE = [[/smoke|carbon/, 'alarm.smoke'], [/heat det/, 'alarm.heat'], [/horn|strobe/, 'alarm.horn'], [/pull/, 'alarm.pull'], [/sprinkler|\bhead/, 'sprinkler.head'], [/\bfan/, 'mech.fan'], [/diffuser|grill|register|\bvent/, 'mech.diffuser']], REST = { symbol: 'other.item', line: 'other.line', area: 'other.area' };
export function nameFor(what, kind) { // [name this app has, what to tell the person]
  const w = String(what ?? '').toLowerCase().trim(); if (!w || w === 'structure.column') return null; if (KNOWN.get(w) === kind) return [w, ''];
  const like = kind === 'symbol' && ALIKE.find(([r]) => r.test(w.replace(/[._-]+/g, ' ')))?.[1]; return like ? [like, ''] : [REST[kind], 'Claude called it: ' + w.slice(0, 40)];
}
// Check everything in the answer, and turn positions into fractions of the whole photo
export function tidyAnswer(a, views, planAt = 0) {
  const W = views[0].w, H = views[0].h, list = k => Array.isArray(a?.[k]) ? a[k].slice(0, 60) : [], text = (v, n = 120) => typeof v === 'string' ? v.slice(0, n) : '';
  const at = (o, p) => { if (planAt && num(o.picture) && Math.round(o.picture) === planAt) return null; let v = views[(num(o.picture) ? Math.round(o.picture) : 1) - 1] || views[0]; if (!pair(p) || p[0] < -8 || p[1] < -8) return null; if (p[0] > v.tw + 8 || p[1] > v.th + 8) { v = views[0]; if (p[0] > v.tw + 8 || p[1] > v.th + 8) return null; } return [Math.min(1, Math.max(0, (v.x + p[0] / v.tw * v.w) / W)), Math.min(1, Math.max(0, (v.y + p[1] / v.th * v.h) / H))]; };
  const skipped = [], skip = (o, why) => { skipped.push({ what: text(o?.what, 40) || 'something', why }); return []; };
  const base = (o, kind) => { const n = nameFor(o?.what, kind); return n && { what: n[0], sure: num(o.sure) ? Math.min(100, Math.max(0, o.sure)) : 50, why: text(o.why), ...(n[1] && { doubt: n[1] }) }; };
  // single things that were put in with the long or large ones
  const strays = [...list('runs').map(o => [o, 'points']), ...list('areas').map(o => [o, 'corners'])].filter(([o]) => KNOWN.get(o?.what) === 'symbol' && o.what !== 'structure.column').map(([o, key]) => { const p = (Array.isArray(o[key]) ? o[key] : []).filter(pair), X = p.map(q => q[0]), Y = p.map(q => q[1]); return { ...o, at: p.length ? [(Math.min(...X) + Math.max(...X)) / 2, (Math.min(...Y) + Math.max(...Y)) / 2] : null, wide: p.length ? Math.max(...X) - Math.min(...X) : 0 }; }), own = k => list(k).filter(o => KNOWN.get(o?.what) !== 'symbol');
  const many = (o, key) => (Array.isArray(o[key]) ? o[key] : []).slice(0, 12).map(p => at(o, p)).filter(Boolean);
  const across = o => { const v = views[(num(o.picture) ? Math.round(o.picture) : 1) - 1] || views[0]; return num(o.wide) && o.wide > 0 ? Math.min(1, o.wide / v.tw * v.w / W) : 0; }, bad = 'Claude did not say where in the photo it is';
  return {
    scene: text(a?.scene, 400), ...(a?.from === 'above' && { above: true }), skipped, ...(planAt && num(a?.faces) && { faces: ((a.faces % 360) + 360) % 360, facesSure: num(a.faces_sure) ? Math.min(100, Math.max(0, a.faces_sure)) : 40 }),
    items: [...list('items'), ...strays].flatMap(o => { const b = base(o, 'symbol'), uv = b && at(o, o.at); if (b && !uv) return skip(o, bad); return uv ? [{ ...b, uv, wide: across(o), on: ['wall', 'hanging'].includes(o.on) ? o.on : 'ceiling' }] : []; }),
    runs: own('runs').flatMap(o => { const b = base(o, 'line'), pts = b ? many(o, 'points') : []; if (b && pts.length < 2) return skip(o, bad); return pts.length > 1 ? [{ ...b, pts, reads: text(o.reads, 60) }] : []; }),
    areas: own('areas').flatMap(o => { const b = base(o, 'area'), pts = b ? many(o, 'corners') : []; if (b && pts.length < 3) return skip(o, bad); return pts.length > 2 ? [{ ...b, pts }] : []; }),
    corners: list('room_corners').flatMap(o => { const p = at(o, o?.at); return p ? [p] : []; }),
    edges: list('wall_tops').flatMap(o => { const p = at(o, o?.from), q = at(o, o?.to); return p && q && Math.hypot(p[0] - q[0], p[1] - q[1]) > .04 ? [[p, q]] : []; }),
    columns: list('columns').flatMap(o => { const foot = at(o, o?.low); return foot ? [{ foot, top: o.top ? at(o, o.top) : null }] : []; }),
  };
}

export async function firstLook(ai, blob, turn90, signal, said, plan) {
  if (ai.most < 8) plan = null; // no room for it without losing detail in the photo. The comparison still gets the plan
  const pic = await upright(blob, turn90), views = layout(pic.width, pic.height, ai.most - (plan ? 1 : 0)), images = [];
  for (const v of views) { const c = document.createElement('canvas'); c.width = v.tw; c.height = v.th; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(pic, v.x, v.y, v.w, v.h, 0, 0, v.tw, v.th); images.push(await toBlob(c)); }
  pic.close?.(); if (plan) images.push(plan.blob); return tidyAnswer(await ai.ask(firstPrompt(views, said, plan), images, signal), views, plan ? views.length + 1 : 0);
}

// ---------- second look: is it really that, and exactly where? ----------
const CELL = 280, ACROSS = 4, DOWN = 3;
export const secondPrompt = (n, sheets) => `You are double checking close-up photos of things on or near a ceiling, for a fire sprinkler survey. A wrong answer is worse than "none".

${sheets > 1 ? `There are ${sheets} pictures. Each` : 'The picture'} is a grid of numbered close-ups, ${ACROSS} across, each ${CELL} x ${CELL} pixels. The numbers run from 1 to ${n}. A thin pink ring marks the middle of each close-up.

For each number, decide what single thing is at the ring, using only what you can see. It can be larger or smaller than the ring. Reply with only a JSON array, one entry per number:
{"n": number, "what": a name from the list, or "none", "sure": 0 to 100, "at": [x, y] the exact middle of the thing, in pixels from the top left corner of that one close-up, "why": a few words}

Names:
${names('symbol')}
Say "none" for a security camera, a speaker without a strobe, a motion or occupancy sensor, a Wi-Fi unit, an exit sign, an emergency light, a stain, a bolt, or nothing in particular.`;

// cands: [{ what, uv, sure, blob, turn90 }]. Changes them in place: better position, agreement or doubt. Returns how many were dropped.
export async function secondLook(ai, cands, signal) {
  if (!cands.length) return 0; const sheets = [], per = ACROSS * DOWN, pics = new Map(), crop = []; let dropped = 0;
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i], cell = i % per; if (!cell) { const s = document.createElement('canvas'); s.width = CELL * ACROSS; s.height = CELL * Math.min(DOWN, Math.ceil((cands.length - i) / ACROSS)); const g = s.getContext('2d'); g.fillStyle = '#222'; g.fillRect(0, 0, s.width, s.height); sheets.push(s); }
    if (!pics.has(c.blob)) pics.set(c.blob, await upright(c.blob, c.turn90)); const p = pics.get(c.blob), long = Math.max(p.width, p.height), size = Math.min(long * .5, Math.max(long * .085, (c.wide || 0) * p.width * 2.2)), x = c.uv[0] * p.width - size / 2, y = c.uv[1] * p.height - size / 2, g = sheets.at(-1).getContext('2d'), ox = cell % ACROSS * CELL, oy = Math.floor(cell / ACROSS) * CELL;
    crop.push({ x, y, size, w: p.width, h: p.height }); g.save(); g.beginPath(); g.rect(ox + 1, oy + 1, CELL - 2, CELL - 2); g.clip(); g.imageSmoothingQuality = 'high'; g.drawImage(p, x, y, size, size, ox, oy, CELL, CELL);
    g.strokeStyle = '#ff3d97'; g.lineWidth = 1.5; g.beginPath(); g.arc(ox + CELL / 2, oy + CELL / 2, 62, 0, 7); g.stroke(); g.fillStyle = '#000'; g.fillRect(ox, oy, 38, 28); g.fillStyle = '#fff'; g.font = '700 21px Arial'; g.fillText(i + 1, ox + 7, oy + 21); g.restore();
  }
  pics.forEach(p => p.close?.()); const blobs = []; for (const s of sheets) blobs.push(await toBlob(s));
  for (let at = 0; at < blobs.length; at += ai.most) {
    const part = blobs.slice(at, at + ai.most), from = at * per, n = Math.min(cands.length - from, part.length * per);
    const ans = await ai.ask(secondPrompt(n, part.length).replace('The numbers run from 1 to ' + n, `The numbers run from ${from + 1} to ${from + n}`), part, signal);
    for (const o of Array.isArray(ans) ? ans : []) {
      const i = Math.round(o?.n) - 1, c = cands[i], k = crop[i]; if (!c || c.checked) continue; c.checked = true; const sure = num(o.sure) ? Math.min(100, Math.max(0, o.sure)) : 50;
      if (o.what === c.what) { c.sure = Math.round((c.sure + sure) / 2 + 5); c.sure = Math.min(99, c.sure); if (pair(o.at) && Math.hypot(o.at[0] - CELL / 2, o.at[1] - CELL / 2) < 95) c.uv = [(k.x + o.at[0] / CELL * k.size) / k.w, (k.y + o.at[1] / CELL * k.size) / k.h]; }
      else if (o.what === 'none' && sure >= 75 && c.sure < 50) { c.dropped = true; dropped++; } // both looks doubt it. It still shows under What Claude saw
      else { c.sure = Math.min(o.what === 'none' ? 30 : 45, c.sure); c.doubt = o.what === 'none' ? 'The second look was not sure it is a real item' : KNOWN.get(o.what) === 'symbol' ? 'The second look said: ' + o.what : 'The two looks did not agree'; }
    }
  }
  for (const c of cands) if (!c.checked) { c.sure = Math.min(50, c.sure); c.doubt ||= 'Not double checked'; }
  return dropped;
}

export const trouble = e => ({ // what to tell the person when a call fails
  not_granted: 'Claude was not allowed to read photos on this page. Reload the page and allow it to try again.', sampling_disabled: 'Claude is not available for this account.', images_unavailable: 'Claude cannot read photos in this view. Open this page in Chrome or Safari.',
  rate_limited: e?.reason === 'usage_limit' ? 'You have reached your Claude usage limit for now. Try again later. Your photos are saved.' : 'Claude is busy. Wait a minute and try again.', session_expired: 'Sign in to Claude again, then try once more.', image_rejected: 'Claude could not open one of the photos.', refused: 'Claude declined to read these photos.', cancelled: '',
}[e?.code] ?? 'Claude could not finish reading. Try again. Your photos are saved.');
