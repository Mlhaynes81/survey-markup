// The one list. Claude looks at the photos from every spot side by side, next to the building plan, and sorts everything into one entry for each real thing.
// Photos read one at a time find the same diffuser again in every photo. Only this list says how many there really are: nothing reaches the plan that is not on it.
// Claude also says roughly where each thing is. suggest.js then measures it better, from where the sight lines meet.
import { layerOf } from './layers.js';
import { keysOf, shotOf, aimed, faced, setOf } from './camera.js';
import { roomOf, heightAt, showFeet, doubtful, isAbove, placesSoFar, looseDrops, sameRuns } from './suggest.js';
import { upright, nameFor, namesOf } from './find.js';
import { areaAround, planPicture, wordsNear, jpeg } from './planpic.js';

const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`, PINK = '#ff3d97', letter = i => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26);
const nice = what => { const [l, t] = what.split('.'); return layerOf(l)?.types.find(x => x.id === t)?.name || what; }, kindOf = what => { const [l, t] = what.split('.'); return layerOf(l)?.types.find(x => x.id === t)?.kind; };
export const readKeys = s => keysOf(s).filter(k => s.found?.[k]);
export const signature = job => 'list3;' + job.spots.filter(s => readKeys(s).length).map(s => s.id + ':' + readKeys(s).map(k => k + ['items', 'runs', 'areas'].map(c => (s.found[k][c] || []).filter(i => !i.late).length).join('.')).join(',')).join(';');
export const comparable = job => { const n = job.spots.map(s => readKeys(s).length); return n.reduce((a, b) => a + b, 0) > 1 || job.spots.some((s, i) => n[i] && !faced(s)); };

// ---------- pictures ----------
const SETS = [['', 'items', 'symbol'], ['r', 'runs', 'line'], ['a', 'areas', 'area']]; // how each sort of find is called in ring names
// Photos with every find numbered, one, two or four to a picture. Upright photos stand side by side so they are shown larger.
async function drawSheet(list, per, get, tall) {
  const [cols, rows, w, h] = per === 1 ? (tall ? [1, 1, 930, 1240] : [1, 1, 1240, 930]) : per === 2 ? (tall ? [2, 1, 640, 900] : [1, 2, 900, 640]) : (tall ? [2, 2, 480, 640] : [2, 2, 640, 480]), c = document.createElement('canvas'), cells = []; c.width = w * Math.min(cols, list.length); c.height = h * Math.min(rows, Math.ceil(list.length / cols)); const g = c.getContext('2d'); g.fillStyle = '#222'; g.fillRect(0, 0, c.width, c.height);
  for (const [n, p] of list.entries()) {
    const pic = await upright(await get(p.s, p.k), shotOf(p.s, p.k).turn90 || 0), f = Math.min((w - 6) / pic.width, (h - 6) / pic.height), pw = pic.width * f, ph = pic.height * f, x = n % cols * w + (w - pw) / 2, y = Math.floor(n / cols) * h + (h - ph) / 2; g.imageSmoothingQuality = 'high'; g.drawImage(pic, x, y, pw, ph); pic.close?.(); cells.push({ p, x, y, w: pw, h: ph });
    const tag = (words, a, b) => { g.font = '700 17px Arial'; const wide = g.measureText(words).width + 8, tx = Math.max(x, Math.min(a, x + pw - wide)), ty = Math.max(y + 12, Math.min(b, y + ph - 12)); g.fillStyle = PINK; g.fillRect(tx, ty - 11, wide, 22); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(words, tx + 4, ty + 6); };
    for (const [c1, set] of SETS.slice(1)) (p.s.found[p.k][set] || []).forEach((it, i) => { const q = it.pts.map(([u, v]) => [x + u * pw, y + v * ph]); g.strokeStyle = PINK; g.lineWidth = 2; g.setLineDash([9, 6]); g.beginPath(); q.forEach(r => g.lineTo(...r)); if (c1 === 'a') g.closePath(); g.stroke(); g.setLineDash([]); const m = q[Math.floor(q.length / 2)], o = q[Math.max(0, Math.floor(q.length / 2) - 1)]; tag(c1 + (i + 1), (m[0] + o[0]) / 2, (m[1] + o[1]) / 2); });
    p.s.found[p.k].items.forEach((it, i) => { if (it.late) return; const a = x + it.uv[0] * pw, b = y + it.uv[1] * ph, r = Math.min(Math.max(13, (it.wide || 0) * pw * .62), pw * .2); g.strokeStyle = PINK; g.lineWidth = 2.5; g.beginPath(); g.arc(a, b, r, 0, 7); g.stroke(); tag(String(i + 1), a + r * .75, b - r * .75 - 10); });
    g.fillStyle = '#000c'; g.fillRect(x, y, 64, 34); g.fillStyle = '#fff'; g.font = '800 25px Arial'; g.textAlign = 'left'; g.fillText(p.name, x + 9, y + 26);
  }
  return { c, cells };
}

// ---------- the question ----------
export const listPrompt = ({ job, spots, photos, sheets, area, said = '', words = [], whole = false, list = [], noted = [] }) => {
  const ft = job.scale, on = (x, y) => `[${((x - area.x) / ft).toFixed(1)}, ${((y - area.y) / ft).toFixed(1)}]`, first = whole ? 3 : 2, short = (t, n) => t ? ` (${String(t).replace(/[()]/g, '').slice(0, n)})` : '';
  const angle = p => { const q = shotOf(p.s, p.k), one = photos.find(o => o.s === p.s && setOf(o.s, o.k) === setOf(p.s, p.k)); return !aimed(q) ? 'the phone gave no angles' : `the phone measured: camera ${Math.abs(Math.round(q.tilt))}° ${q.tilt < 0 ? 'below' : 'above'} level${one === p || Math.abs(q.turn - shotOf(one.s, one.k).turn) < 1 ? '' : `, turned ${Math.round(((q.turn - shotOf(one.s, one.k).turn) % 360 + 360) % 360)}° clockwise from photo ${one.name}`}`; };
  return `You are making the one list of what is overhead in a building, for a fire sprinkler designer's markup. A person stood at ${spots.length === 1 ? 'one position' : spots.length + ' positions'} and took photos in different directions. Each photo was already read on its own, so the same real thing has been found again in every photo that shows it. Your job is to sort that out: one entry for each real thing, however many photos show it.

Picture 1 is the building plan seen from above, the part around the positions. The pink grid on it is in feet: the pink numbers along the top and left edges count from this picture's top left corner. Every place you give on the plan is [feet right, feet down] on that grid. The numbered pink dots are the positions.${spots.some(s => roomOf(job, s)) ? ' A dashed pink line is a room.' : ''} A pink line from a dot shows which way the first photo there was facing, if the person said so. Directions are degrees on the plan: 0 is toward the top, 90 is right, 180 is toward the bottom, 270 is left.${words.length ? ` Words printed on the plan around there: ${words.join(' | ')}.` : ''}
${whole ? 'Picture 2 is the whole sheet, for context.\n' : ''}${sheets.length > 1 ? `Pictures ${first} to ${sheets.length + first - 1} hold` : `Picture ${first} holds`} the photos. Each has its name in its top left corner: 1A is the first photo from position 1. What was already found is marked in pink. Numbered rings are single things: ring 3 in photo 1A is called 1A-3. Dashed traces are long things (r1, r2) and large things (a1, a2), called 1A-r1 and 1A-a1.

Positions, as the person tapped them. They can be off by a few feet:
${spots.map(s => `${s.n}: ${on(s.x, s.y)}. Ceiling or deck ${showFeet(heightAt(job, s))} above the floor.`).join('\n')}
${said ? `The person says: ${said}\n` : ''}
Photos, and what was found in them:
${photos.map(p => { const f = p.s.found[p.k]; return `${p.name}${isAbove(p.s, p.k) ? ', taken above the ceiling' : ''}: ${angle(p)}.${f.scene ? ' ' + f.scene.slice(0, 200) : ''}${SETS.map(([c, set]) => (f[set] || []).map((it, n) => it.late ? '' : ` ${p.name}-${c}${n + 1} ${nice(it.what)}${short(it.why, 60)}.`).join('')).join('')}`; }).join('\n')}
${list.length ? `\nThe list so far, from earlier photos of this building. These are drawn on the plan in blue with their numbers. When something here is already on it, give that "id". Rings from earlier photos cannot be named here, so use the numbers, in "serves" too:\n${list.map(e => `${e.id} ${nice(e.what)}${e.at ? ` at ${e.kind === 'symbol' ? on(...e.at) : e.at.map(p => on(...p)).join(' to ')}` : ''}${short(e.note, 60)}`).join('\n')}\n` : ''}${noted.length ? `\nAlready written down, so do not say it again under "differs" or "notes":\n${noted.map(s => '- ' + s).join('\n')}\n` : ''}
Work like this:
1. For each photo, work out where it was taken from and which way it faces. Use what shows in more than one photo, or both in a photo and on the plan: corners, doors, windows, columns, lights, signs, equipment.
2. Start the list with the photo that shows the most. Then go through the other photos one at a time. For every ring, first look for it among the things already on your list. It is most likely there already, seen from another side.
3. Two rings are different things only when one photo shows both, or when what is around them is clearly different: another wall, another door, another light. A thing that looks larger, smaller, darker, less sharp or turned is not a different thing. If you cannot tell, make it one entry and say in its note that it may be two.
4. Place each thing on the plan by measuring from the walls beside it. Partitions and short walls inside a room count, not only the outer walls. When the ceiling has tiles or panels, use them as a ruler: they are usually 2 ft wide and 2 or 4 ft long, and the ones along a wall are often cut narrower. Find the line where the wall meets the ceiling, count the tiles from there to the thing, and judge how far into its tile it sits. Tiles look smaller the farther away they are, so count them instead of comparing lengths. Without tiles, measure from things whose place you know. Then look at the plan once more: a thing on a ceiling never sits on top of a wall, and it is on the same side of each wall as in the photo.
5. Pipe above a ceiling: work it out from the sprinklers. A drop goes straight down, so a drop seen from above and the sprinkler seen from below it are the same place: put the drop's ring in that sprinkler's "seen". Match as many drops as you can, because the app uses them to measure the pipe. A branch line runs over the sprinklers it feeds, or reaches one to the side with a short arm. Judge where a main runs from how far it is from the nearest drops. A drop from a larger main that feeds this pipe is a thing of its own. List each main and each branch line once, even where a duct or a board hides part of it.
6. Before you answer, count again: for each kind of thing, how many real ones can you point to? Does every sprinkler have a branch line, where the pipe could be seen?

Reply with only one JSON object with these keys, in this order:
"photos": one entry per photo: {"photo": name, "faces": degrees on the plan for the middle of the photo, "tilt": degrees the camera points above level, "from": "above" if it was taken above a ceiling, else "below", "sure": 0 to 100}
"list": every real thing, once. Each {${list.length ? '"id": only when it is already on the list so far, ' : ''}"what": a name from the list below, "seen": every ring or trace that shows it, like ["1A-1", "1B-2", "2A-1"], "at": its place on the plan. For a single thing [feet right, feet down]. For a long thing the points along it, like [[2, 5], [18, 5]]. For a large thing two opposite corners. For a single thing also "walls": how far it is from the nearest wall, and from the nearest wall at a right angle to that one, as the photos show it. Each is [side, feet]. The side is where that wall is from the thing the way the plan reads: "left", "right", "top" or "bottom". Like [["bottom", 0.8], ["left", 3.5]]. For something mounted on a wall give that wall with 0. The app knows exactly where every wall on the plan is and puts the thing that far from it, so take care with these: they count more than "at". Use [] when no photo shows a wall near it. For a long thing also "solid": true or false for each stretch between two of its points: true where a photo shows it, false where you worked it out. For sprinkler pipe also "serves": one ring for each sprinkler a branch line feeds, or one trace for each branch line a main feeds, even though those rings are used elsewhere too, and "arms": the ones of those sprinklers that sit to the side of the line and are reached by a short arm. "within": how many feet that place could be off, "sure": 0 to 100 that it is real and named right, "reads": any size or words you can read on it, else "", "note": a few words when there is something worth knowing, such as "corroded", "painted", "missing its trim ring" or "may be two", else ""}
"not_real": rings and traces that should not be on the list: {"ring", "what": what it really is, "why": a few words}
"missed": at most 8 things on or near the ceiling that matter and have no ring: {"what", "picture", "point": [x, y] in pixels in that picture, "at": its place on the plan, "within", "on": "ceiling" | "wall" | "hanging", "sure", "why"}. Leave out security cameras, speakers, motion sensors and exit signs.
"differs": at most 8 short sentences on where the photos and the plan do not agree, such as something drawn on the plan that is not there, or something there that is not drawn. Only what you can point to in both
"notes": at most 10 short things a designer would want to know that are not on the plan, each naming its photo: tags, gauge readings, labels and sizes you can read, damage, missing parts, and what was hidden from view
"summary": two to four plain sentences on the layout as a whole

Every ring and trace must be used exactly once in a "seen" or in "not_real". Two rings in one photo are never the same thing. Use [] for a list with nothing in it, and never guess to fill one.

Names for "what":
${namesOf()}`;
};

const WAY = { left: 'left', right: 'right', top: 'top', above: 'top', up: 'top', bottom: 'bottom', below: 'bottom', down: 'bottom' }, wallsOf = v => arrOf(v).map(w => Array.isArray(w) ? w : [w?.side, w?.feet]).map(([side, feet]) => [WAY[String(side ?? '').toLowerCase().trim()], feet]).filter(([side, feet]) => side && num(feet) && feet >= 0 && feet < 60).slice(0, 4);
const arrOf = v => Array.isArray(v) ? v.slice(0, 60) : [], num = v => typeof v === 'number' && isFinite(v), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), photoOf = key => key.split('.').slice(0, 2).join('.');
// Check the answer, and turn ring names into the app's own keys and feet on the grid into places on the sheet
export function tidyList(a, photos, sheets, { first = 2, area, scale, sheet, list = [] }) { // first: the number of the first picture with photos. list: what is on it already
  const byName = new Map(photos.map(p => [p.name.toLowerCase(), p])), arr = k => Array.isArray(a?.[k]) ? a[k].slice(0, 400) : [], text = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '', used = new Set();
  const find = r => { const m = /^\s*(\d+[a-z]+)\s*-\s*([ra]?)\s*(\d+)\s*$/i.exec(String(r ?? '')), p = m && byName.get(m[1].toLowerCase()), [c, set, kind] = (m && SETS.find(s => s[0] === m[2].toLowerCase())) || [], it = p?.s.found[p.k][set]?.[m[3] - 1]; return it && !it.late ? { key: `${p.s.id}.${p.k}.${c || 'i'}${m[3] - 1}`, it, kind } : null; };
  const spot = v => { if (!Array.isArray(v) || !num(v[0]) || !num(v[1])) return null; const p = [area.x + v[0] * scale, area.y + v[1] * scale]; return p[0] < -20 || p[1] < -20 || p[0] > sheet.W + 20 || p[1] > sheet.H + 20 ? null : p; };
  const place = (v, kind) => { if (kind === 'symbol') return spot(Array.isArray(v?.[0]) ? v[0] : v); const pts = (Array.isArray(v) ? v : []).map(spot).filter(Boolean).slice(0, 12); return pts.length > 1 ? kind === 'area' ? [pts[0], pts.at(-1)] : pts : null; };
  const out = { summary: text(a?.summary, 900), differs: arr('differs').map(v => text(v, 240)).filter(Boolean).slice(0, 8), notes: arr('notes').map(v => text(v, 240)).filter(Boolean).slice(0, 10), photos: {}, from: {}, list: [], wrong: {}, left: [], missed: [] };
  for (const o of arr('photos')) { const p = byName.get(String(o?.photo ?? '').toLowerCase()); if (p && ['above', 'below'].includes(o.from)) out.from[p.s.id + '.' + p.k] = o.from === 'above'; if (p && num(o.faces)) out.photos[p.s.id + '.' + p.k] = { faces: ((o.faces % 360) + 360) % 360, tilt: num(o.tilt) ? clamp(o.tilt, -60, 90) : undefined, sure: num(o.sure) ? clamp(o.sure, 0, 100) : 50 }; }
  for (const o of arr('list')) {
    const rings = (Array.isArray(o?.seen) ? o.seen : []).map(find).filter(f => f && !used.has(f.key)); if (!rings.length) continue; const n = Object.fromEntries(SETS.map(([, , k]) => [k, rings.filter(f => f.kind === k).length])), named = kindOf(String(o.what)), kind = n[named] ? named : Object.keys(n).reduce((x, y) => n[y] > n[x] ? y : x);
    const mine = [], apart = []; for (const f of rings) { used.add(f.key); if (f.kind !== kind) continue; // the same thing found once as a point and once as a shape
      const twin = kind === 'symbol' && mine.find(m => photoOf(m.key) === photoOf(f.key)); if (!twin) mine.push(f); else if (Math.hypot(twin.it.uv[0] - f.it.uv[0], twin.it.uv[1] - f.it.uv[1]) > .05) apart.push(f); } // two rings in one photo are two things, unless they sit on top of each other
    const lead = mine.reduce((x, y) => y.it.sure > x.it.sure ? y : x), entry = (what, list, more) => out.list.push({ what, kind, keys: list.map(f => f.key), ...more });
    entry((KIND_OK(o.what, kind) && o.what) || lead.it.what, mine, { ...(o.id && { id: text(String(o.id), 8) }), at: place(o.at, kind), within: clamp(num(o.within) ? o.within : 4, 1, 20), sure: num(o.sure) ? clamp(o.sure, 0, 100) : 60, reads: text(o.reads, 60), note: text(o.note, 140), ...(kind === 'symbol' && { walls: wallsOf(o.walls) }), ...(kind === 'line' && { solid: arrOf(o.solid).map(v => v !== false), ...Object.fromEntries(['serves', 'arms'].map(n => [n, [...new Set(arrOf(o[n]).map(r => find(r)?.key || list.find(e => e.id === String(r).trim())?.keys[0]).filter(Boolean))]])) }) });
    for (const f of apart) entry(f.it.what, [f], { at: null, within: 8, sure: 40, reads: '', note: '', doubt: 'Claude first took it for the same thing as another one in the same photo.' });
  }
  for (const o of arr('not_real')) { const f = find(o?.ring); if (f && !used.has(f.key)) { used.add(f.key); out.wrong[f.key] = `${text(o.what, 60) || 'Not a real item'}${o.why ? ': ' + text(o.why, 110) : ''}`; } }
  for (const p of photos) for (const [c, set] of SETS) (p.s.found[p.k][set] || []).forEach((it, i) => { const key = `${p.s.id}.${p.k}.${c || 'i'}${i}`; if (!it.late && !used.has(key)) out.left.push(key); });
  for (const o of arr('missed').slice(0, 8)) {
    const cell = num(o?.picture) && Array.isArray(o.point) && num(o.point[0]) && num(o.point[1]) && sheets[Math.round(o.picture) - first]?.cells.find(c => o.point[0] >= c.x && o.point[0] <= c.x + c.w && o.point[1] >= c.y && o.point[1] <= c.y + c.h), n = nameFor(o?.what, 'symbol'); if (!cell || !n) continue;
    const sure = Math.min(55, num(o.sure) ? Math.max(0, o.sure) : 40); out.missed.push({ p: cell.p, item: { what: n[0], uv: [(o.point[0] - cell.x) / cell.w, (o.point[1] - cell.y) / cell.h], wide: 0, on: ['wall', 'hanging'].includes(o.on) ? o.on : 'ceiling', sure, why: text(o.why, 120), late: true }, entry: { what: n[0], kind: 'symbol', at: place(o.at, 'symbol'), within: clamp(num(o.within) ? o.within : 6, 2, 20), sure, reads: '', note: '', doubt: n[1] || 'It was only noticed when the photos were compared.' } });
  }
  return out;
}
const plainly = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), KIND_OK = (what, kind) => what !== 'structure.column' && kindOf(String(what)) === kind;

// Adds entries to the list, joining the ones that are about the same thing
export function addTo(list, entries) {
  for (const e of entries) {
    const same = list.find(o => e.id && o.id === e.id && o.kind === e.kind) || list.filter(o => o.kind === e.kind).map(o => [o.keys.filter(k => e.keys.includes(k)).length, o]).filter(([n]) => n).sort((a, b) => b[0] - a[0])[0]?.[1];
    if (same) join(same, e); else list.push({ ...e, id: 'T' + (1 + Math.max(0, ...list.map(o => +o.id.slice(1) || 0))) });
  } return list;
}
export function join(a, b, note = '') { // b becomes part of a. One ring for each photo
  for (const k of b.keys) if (!a.keys.includes(k) && (a.kind !== 'symbol' || !a.keys.some(o => photoOf(o) === photoOf(k)))) a.keys.push(k);
  for (const [side, feet] of b.walls || []) { const o = (a.walls ??= []).find(o => o[0] === side && Math.abs(o[1] - feet) < .5 + .15 * feet); if (o) o[1] = (o[1] + feet) / 2; else if (a.walls.length < 6) a.walls.push([side, feet]); } // the same wall measured in other photos, or another wall on that side
  for (const n of ['serves', 'arms']) if (b[n]) a[n] = [...new Set([...(a[n] || []), ...b[n]])]; if (b.at && (!a.at || b.within < a.within)) { a.at = b.at; a.within = b.within; if (b.solid) a.solid = b.solid; } a.sure = Math.max(a.sure, b.sure); a.reads ||= b.reads; a.note = [...new Set([a.note, b.note, note].filter(Boolean))].join('. ').slice(0, 220); if (a.doubt && !b.doubt) delete a.doubt;
}

// Even parts of at most room, each starting with the last two of the one before
export function inParts(list, room) { const back = room > 4 ? 2 : 0; if (list.length <= room) return list.length ? [list] : []; const n = Math.ceil((list.length - back) / (room - back)), size = Math.ceil((list.length + back * (n - 1)) / n), out = []; for (let i = 0; i < list.length - back; i += size - back) out.push(list.slice(i, i + size)); return out; }

export async function compare(ai, job, get, say, signal, said, { page, lines }) {
  const result = { of: signature(job), summary: '', differs: [], notes: [], photos: {}, list: [], wrong: {}, apart: [] }, left = [], all = job.spots.flatMap(s => { for (const k of readKeys(s)) s.found[k].items = s.found[k].items.filter(i => !i.late); return readKeys(s).map(k => ({ s, k, name: s.n + letter(keysOf(s).indexOf(k)) })); }).sort((a, b) => isAbove(a.s, a.k) - isAbove(b.s, b.k)); // photos from above a ceiling come last, when the sprinklers under it are on the list
  // Twelve or so photos at a time, so each is large enough to see what is around things. The last two are shown again with the next ones, and the list goes along.
  // The photos from above a ceiling stay together, so all the pipe can be followed at once.
  const room = Math.max(1, ai.most - 2) * 2, high = all.filter(p => isAbove(p.s, p.k)), batches = all.length <= room ? [all] : [...inParts(all.filter(p => !high.includes(p)), room), ...inParts(high, room)];
  for (const [b, photos] of batches.entries()) {
    const spots = [...new Set(photos.map(p => p.s))]; say(`${many(photos.length, 'photo')} side by side${batches.length > 1 ? `, part ${b + 1} of ${batches.length}` : ''}`);
    const area = areaAround(job, spots), whole = ai.most > 4 && area.w * area.h < job.sheet.W * job.sheet.H * .45, slots = Math.max(1, ai.most - (whole ? 2 : 1)), per = photos.length <= slots ? 1 : photos.length <= slots * 2 ? 2 : 4, tall = photos.filter(p => { const q = shotOf(p.s, p.k); return ((q.turn90 || 0) % 180 ? q.w > q.h : q.h > q.w); }).length * 2 >= photos.length, sheets = [];
    for (let i = 0; i < photos.length; i += per) { sheets.push(await drawSheet(photos.slice(i, i + per), per, get, tall)); if (signal.aborted) throw { code: 'cancelled' }; }
    const places = b ? placesSoFar({ ...job, cross: { ...result, list: result.list } }) : new Map(); for (const e of result.list) if (e.kind === 'symbol' && places.has(e)) e.now = places.get(e);
    const near = result.list.map(e => e.now ? { ...e, at: e.now } : e).filter(e => { const p = e.at && (e.kind === 'symbol' ? e.at : e.at[0]); return !p || p[0] > area.x - 20 * job.scale && p[0] < area.x + area.w + 20 * job.scale && p[1] > area.y - 20 * job.scale && p[1] < area.y + area.h + 20 * job.scale; });
    const drawn = near.filter(e => e.at).map(e => e.kind === 'symbol' ? { x: e.at[0], y: e.at[1], id: e.id } : { pts: e.at, id: e.id }), ways = spots.filter(faced).map(s => ({ s, dir: s.dir })), images = [(await planPicture(page, job, area, spots, { ways, grid: true, marks: drawn })).blob]; if (whole) images.push((await planPicture(page, job, { x: 0, y: 0, w: job.sheet.W, h: job.sheet.H }, spots)).blob); for (const s of sheets) images.push(await jpeg(s.c));
    const t = tidyList(await ai.ask(listPrompt({ job, spots, photos, sheets, area, said, words: wordsNear(lines, job, spots, 34, 60), whole, list: near, noted: [...result.differs, ...result.notes] }), images, signal), photos, sheets, { first: whole ? 3 : 2, area, scale: job.scale, sheet: job.sheet, list: result.list });
    for (const p of photos) { const v = t.from[p.s.id + '.' + p.k], f = p.s.found[p.k]; if (v === true) f.above = true; else if (v === false) delete f.above; } // side by side it is clearer which photos were taken above the ceiling
    Object.assign(result.photos, t.photos); Object.assign(result.wrong, t.wrong); for (const k of ['differs', 'notes']) result[k] = [...result[k], ...t[k].filter(s => !result[k].some(o => plainly(o) === plainly(s)))]; result.summary += (result.summary ? ' ' : '') + t.summary; addTo(result.list, t.list); left.push(...t.left);
    for (const m of t.missed) { const items = m.p.s.found[m.p.k].items; items.push(m.item); addTo(result.list, [{ ...m.entry, keys: [`${m.p.s.id}.${m.p.k}.i${items.length - 1}`] }]); }
  }
  for (const e of result.list) delete e.now; const on = new Set(result.list.flatMap(e => e.keys)); for (const k of Object.keys(result.wrong)) if (on.has(k)) delete result.wrong[k]; result.left = [...new Set(left)].filter(k => !on.has(k) && !result.wrong[k]); return result;
}

// ---------- one thing or two? ----------
// Two entries of the same sort that could be one thing, or a sighting that does not fit its entry, are shown to Claude again as a pair, large, with nothing else to think about
export const pairPrompt = (asks, names) => `You are checking a list of what is overhead in a building. Picture 1 is the building plan with the numbered positions the photos were taken from. Each of the other pictures holds two photos side by side, with ring A in the left one and ring B in the right one.

For each picture: are A and B one and the same real thing, or two different ones? Look at what is around each: walls, corners, doors, windows, lights, ceiling tiles, signs, furniture, and which way each photo faces. A thing looks different from another side, nearer, darker or less sharp. That is no reason to call it another thing. Say "different" only when you can name something that shows it.

${asks.map((q, i) => `${i + 1}: picture ${i + 2}. A is in photo ${names(q.a)}, B is in photo ${names(q.b)}. Both were called: ${nice(q.what)}.${q.far != null ? ` Measured about ${Math.max(1, Math.round(q.far))} ft apart, which can be off by several feet.` : ''}`).join('\n')}

Reply with only a JSON array, one entry for each: {"n": number, "around_a": what is around A, "around_b": what is around B, "answer": "same" | "different" | "cannot tell" | "A is not real" | "B is not real", "sure": 0 to 100}`;

export async function settleDoubts(ai, job, get, say, signal, { page }) {
  const c = job.cross; for (const key of [...(c.left || [])]) { const [sid, k, n] = key.split('.'), it = n[0] === 'i' && job.spots.find(s => s.id === sid)?.found?.[k]?.items[+n.slice(1)]; if (it && !c.list.some(e => e.what === it.what)) { c.left = c.left.filter(o => o !== key); addTo(c.list, [{ what: it.what, kind: 'symbol', keys: [key], at: null, within: 8, sure: Math.min(50, it.sure), reads: '', note: '', doubt: 'Claude saw it, but left it off its final list.' }]); } } // the only one of its kind
  const all = doubtful(job), most = Math.max(1, ai.most - 1), spotOf = key => job.spots.find(s => s.id === key.split('.')[0]), nameKey = key => { const s = spotOf(key), k = key.split('.')[1]; return s.n + letter(keysOf(s).indexOf(k)); }, findOf = key => { const [, k, n] = key.split('.'); return spotOf(key).found[k][{ i: 'items', r: 'runs', a: 'areas' }[n[0]]][+n.slice(1)]; };
  const close = q => q.sort === 'twins' && q.far < 1.2, open = all.filter(q => !close(q)).slice(0, most * 2), answers = new Map(all.filter(close).map(q => [q, { say: 'same', sure: 90 }])); // nothing of one kind is mounted within a foot of another
  for (let at = 0; at < open.length; at += most) {
    const asks = open.slice(at, at + most); say(`Making sure of ${many(open.length, 'item')} seen from different spots`); const pics = []; for (const q of asks) {
      const c2 = document.createElement('canvas'); c2.width = 1240; c2.height = 900; const g = c2.getContext('2d'); g.fillStyle = '#222'; g.fillRect(0, 0, 1240, 900);
      for (const [side, key] of [q.a, q.b].entries()) { const s = spotOf(key), k = key.split('.')[1], it = findOf(key), pic = await upright(await get(s, k), shotOf(s, k).turn90 || 0), f = Math.min(614 / pic.width, 894 / pic.height), w = pic.width * f, h = pic.height * f, x = side * 620 + (620 - w) / 2, y = (900 - h) / 2; g.imageSmoothingQuality = 'high'; g.drawImage(pic, x, y, w, h); pic.close?.(); const px = x + it.uv[0] * w, py = y + it.uv[1] * h, r = Math.min(Math.max(18, (it.wide || 0) * w * .7), w * .2); g.strokeStyle = PINK; g.lineWidth = 3; g.beginPath(); g.arc(px, py, r, 0, 7); g.stroke(); g.fillStyle = PINK; const tx = Math.min(px + r * .8, x + w - 26), ty = Math.max(py - r * .8 - 14, y + 2); g.fillRect(tx, ty, 26, 28); g.fillStyle = '#fff'; g.font = '800 22px Arial'; g.fillText(side ? 'B' : 'A', tx + 5, ty + 22); g.fillStyle = '#000c'; g.fillRect(x, y, 64, 34); g.fillStyle = '#fff'; g.font = '800 25px Arial'; g.fillText(nameKey(key), x + 9, y + 26); }
      pics.push(await jpeg(c2)); if (signal.aborted) throw { code: 'cancelled' }; }
    const spots = [...new Set(asks.flatMap(q => [spotOf(q.a), spotOf(q.b)]))], ans = await ai.ask(pairPrompt(asks, nameKey), [(await planPicture(page, job, areaAround(job, spots), spots)).blob, ...pics], signal);
    for (const o of Array.isArray(ans) ? ans : []) { const q = asks[Math.round(o?.n) - 1]; if (q && !answers.has(q)) answers.set(q, { say: String(o.answer || '').toLowerCase(), sure: num(o.sure) ? o.sure : 50 }); }
  }
  applyAnswers(c, all, answers); tidyUp(job); return c;
}
// Sightings that were just split off one at a time can still be one thing between them
export function tidyUp(job) {
  const c = job.cross, entry = key => c.list.find(e => e.keys.includes(key)); for (let n = 0; n < 30; n++) { const q = doubtful(job).find(q => q.sort === 'twins' && (q.far < 1.2 || q.far < 3 && (entry(q.a)?.split || entry(q.b)?.split))); if (!q) break; const [A, B] = [entry(q.a), entry(q.b)].sort((x, y) => !!x.split - !!y.split), sure = q.far < 1.2; join(A, B, sure ? '' : 'May be two'); c.list.splice(c.list.indexOf(B), 1); }
  for (const e of c.list) delete e.split; for (const [h, d, sure] of looseDrops(job)) { join(h, { ...d, at: null }, sure ? '' : 'May be two'); c.list.splice(c.list.indexOf(d), 1); }
  for (let n = 0; n < 60; n++) { const pair = sameRuns(job)[0]; if (!pair) break; join(pair[0], pair[1]); c.list.splice(c.list.indexOf(pair[1]), 1); } return c;
}
// What each answer does to the list. When nobody can tell, it stays one item with a note: one mark to check on site beats a second one that is not there.
export function applyAnswers(c, asks, answers) {
  const entry = key => c.list.find(e => e.keys.includes(key)), drop = e => { if (e && !e.keys.length) c.list.splice(c.list.indexOf(e), 1); }, out = (key, why) => { const e = entry(key); if (e) { e.keys = e.keys.filter(k => k !== key); drop(e); } c.left = (c.left || []).filter(k => k !== key); c.wrong[key] = why; };
  for (const q of asks) { // clash: by now one photo shows both, so they are two whatever was said
    const o = answers.get(q) || { say: '' }, A = entry(q.a), B = entry(q.b); if (/a is not real/i.test(o.say)) { out(q.a, 'Not a real item, on a closer look'); continue; } if (/b is not real/i.test(o.say)) { out(q.b, 'Not a real item, on a closer look'); continue; } if (!A) continue;
    const clash = B && A !== B && A.keys.some(k => B.keys.some(n => photoOf(n) === photoOf(k))), two = clash || /different/i.test(o.say), free = (c.left || []).includes(q.b); // free: a ring that was left off the list
    if (two) { c.apart.push([q.a, q.b]); if (free || q.sort === 'odd') { if (B) { B.keys = B.keys.filter(k => k !== q.b); drop(B); } c.left = (c.left || []).filter(k => k !== q.b); addTo(c.list, [{ what: q.what, kind: 'symbol', keys: [q.b], at: null, within: 8, sure: 50, reads: '', note: '', split: true, doubt: 'It was sorted out as a separate item on a second look.' }]); } continue; }
    if (q.sort === 'odd') continue; const sure = /same/i.test(o.say); if (!sure && !o.say && q.far > 2.5 && !free) continue; // it was not asked, and they are not close together
    if (free) { c.left = c.left.filter(k => k !== q.b); join(A, { keys: [q.b], sure: 0, within: 99, note: '' }, sure ? '' : 'May be two'); } else if (B && A !== B) { join(A, B, sure ? '' : 'May be two'); c.list.splice(c.list.indexOf(B), 1); }
  }
  for (const k of c.left || []) if (k.split('.')[2][0] === 'i') c.wrong[k] ??= 'It was not matched to anything on the final list'; return c;
}
