// The cross reference: Claude looks at the photos from every spot side by side, with a map of where each was taken,
// and says which rings are the same real thing and which way each photo faces. It never gives places on the plan:
// suggest.js works those out from where the sight lines meet.
import { layerOf } from './layers.js';
import { keysOf, shotOf, aimed, faced, setOf } from './camera.js';
import { roomOf, heightAt, showFeet } from './suggest.js';
import { upright, nameFor } from './find.js';

const PINK = '#ff3d97', letter = i => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26);
const nice = what => { const [l, t] = what.split('.'); return layerOf(l)?.types.find(x => x.id === t)?.name || what; };
export const readKeys = s => keysOf(s).filter(k => s.found?.[k]);
export const signature = job => job.spots.filter(s => readKeys(s).length).map(s => s.id + ':' + readKeys(s).map(k => k + s.found[k].items.filter(i => !i.late).length).join(',')).join(';');
export const comparable = job => { const n = job.spots.map(s => readKeys(s).length); return n.reduce((a, b) => a + b, 0) > 1 || job.spots.some((s, i) => n[i] && !faced(s)); };

// ---------- pictures ----------
const jpeg = c => new Promise(ok => c.toBlob(ok, 'image/jpeg', .9));
function drawMap(job, spots) {
  const ft = job.scale, rooms = [...new Set(spots.map(s => roomOf(job, s)).filter(Boolean))], X = [...spots.map(s => s.x), ...rooms.flatMap(r => [r.x0, r.x1])], Y = [...spots.map(s => s.y), ...rooms.flatMap(r => [r.y0, r.y1])], pad = (rooms.length ? 6 : 25) * ft, x0 = Math.min(...X) - pad, y0 = Math.min(...Y) - pad, k = 900 / Math.max(Math.max(...X) + pad - x0, Math.max(...Y) + pad - y0);
  const c = document.createElement('canvas'); c.width = Math.round((Math.max(...X) + pad - x0) * k); c.height = Math.round((Math.max(...Y) + pad - y0) * k); const g = c.getContext('2d'), at = (x, y) => [(x - x0) * k, (y - y0) * k]; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#dde2e5'; g.lineWidth = 1; for (let x = 0; x < c.width; x += 5 * ft * k) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, c.height); g.stroke(); } for (let y = 0; y < c.height; y += 5 * ft * k) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke(); }
  g.strokeStyle = '#111'; g.lineWidth = 5; g.fillStyle = '#111'; g.font = '700 20px Arial'; g.textAlign = 'center'; for (const r of rooms) { const [a, b] = at(r.x0, r.y0), [d, e] = at(r.x1, r.y1); g.strokeRect(a, b, d - a, e - b); g.fillText(showFeet((r.x1 - r.x0) / ft), (a + d) / 2, b - 10); g.save(); g.translate(a - 12, (b + e) / 2); g.rotate(-Math.PI / 2); g.fillText(showFeet((r.y1 - r.y0) / ft), 0, 0); g.restore(); }
  for (const p of job.cols || []) { const [x, y] = at(...p); g.fillRect(x - 6, y - 6, 12, 12); }
  for (const s of spots) { const [x, y] = at(s.x, s.y); if (faced(s)) { const a = s.dir * Math.PI / 180; g.strokeStyle = PINK; g.lineWidth = 5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 52 * Math.sin(a), y - 52 * Math.cos(a)); g.stroke(); } g.fillStyle = PINK; g.beginPath(); g.arc(x, y, 19, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '800 21px Arial'; g.textBaseline = 'middle'; g.fillText(s.n, x, y + 1); g.textBaseline = 'alphabetic'; }
  g.fillStyle = '#111'; g.font = '700 18px Arial'; g.fillText('0° is up', c.width / 2, 20); return c;
}
// Photos with every find ringed and numbered, one, two or four to a picture
async function drawSheet(list, per, get) {
  const cols = per > 2 ? 2 : 1, rows = per > 1 ? 2 : 1, w = per > 2 ? 640 : per > 1 ? 900 : 1240, h = per > 2 ? 480 : per > 1 ? 640 : 930, c = document.createElement('canvas'), cells = []; c.width = w * cols; c.height = h * Math.min(rows, Math.ceil(list.length / cols)); const g = c.getContext('2d'); g.fillStyle = '#222'; g.fillRect(0, 0, c.width, c.height);
  for (const [n, p] of list.entries()) {
    const pic = await upright(await get(p.s, p.k), shotOf(p.s, p.k).turn90 || 0), f = Math.min((w - 6) / pic.width, (h - 6) / pic.height), pw = pic.width * f, ph = pic.height * f, x = n % cols * w + (w - pw) / 2, y = Math.floor(n / cols) * h + (h - ph) / 2; g.imageSmoothingQuality = 'high'; g.drawImage(pic, x, y, pw, ph); pic.close?.(); cells.push({ p, x, y, w: pw, h: ph });
    p.s.found[p.k].items.forEach((it, i) => { if (it.late) return; const a = x + it.uv[0] * pw, b = y + it.uv[1] * ph, r = Math.min(Math.max(13, (it.wide || 0) * pw * .62), pw * .2); g.strokeStyle = PINK; g.lineWidth = 2.5; g.beginPath(); g.arc(a, b, r, 0, 7); g.stroke(); const tx = Math.min(a + r * .75, x + pw - 24), ty = Math.max(b - r * .75 - 10, y + 12); g.fillStyle = PINK; g.fillRect(tx - 2, ty - 12, i > 8 ? 30 : 20, 24); g.fillStyle = '#fff'; g.font = '700 18px Arial'; g.textAlign = 'left'; g.fillText(i + 1, tx + 3, ty + 7); });
    g.fillStyle = '#000c'; g.fillRect(x, y, 64, 34); g.fillStyle = '#fff'; g.font = '800 25px Arial'; g.textAlign = 'left'; g.fillText(p.name, x + 9, y + 26);
  }
  return { c, cells };
}

// ---------- the question ----------
export const crossPrompt = ({ job, spots, photos, sheets }) => {
  const ft = job.scale, X = Math.min(...spots.map(s => roomOf(job, s)?.x0 ?? s.x)), Y = Math.min(...spots.map(s => roomOf(job, s)?.y0 ?? s.y)), i = job.info || {}, known = [i.type && `sprinklers are ${i.type}`, i.finish && `${i.finish} finish`, i.branch && `branch lines are ${i.branch}`, i.main && `mains are ${i.main}`].filter(Boolean).join(', ');
  const angle = p => { const q = shotOf(p.s, p.k), first = photos.find(o => o.s === p.s && setOf(o.s, o.k) === setOf(p.s, p.k)); return !aimed(q) ? 'the phone gave no angles' : `the phone measured: camera ${Math.abs(Math.round(q.tilt))}° ${q.tilt < 0 ? 'below' : 'above'} level${first === p || Math.abs(q.turn - shotOf(first.s, first.k).turn) < 1 ? '' : `, turned ${Math.round(((q.turn - shotOf(first.s, first.k).turn) % 360 + 360) % 360)}° clockwise from photo ${first.name}`}`; };
  return `You are compiling one ceiling layout for a fire sprinkler designer. One person stood at ${spots.length === 1 ? 'one position' : spots.length + ' positions'} in a building and took photos in different directions. Compare all the photos with each other and with where they were taken.

Picture 1 is a map seen from above. The numbered pink dots are the positions.${spots.some(s => roomOf(job, s)) ? ' The black outline is the room.' : ''}${job.cols?.length ? ' Small black squares are building columns.' : ''} A pink line from a dot shows which way the first photo there was facing, if the person said so. Grid squares are 5 ft. Directions are degrees on this map: 0 is toward the top of the map, 90 is right, 180 is toward the bottom, 270 is left.
${sheets.length > 1 ? `Pictures 2 to ${sheets.length + 1} hold` : 'Picture 2 holds'} the photos. Each has its name in its top left corner: 1A is the first photo from position 1. Pink rings with numbers mark things already found. Ring 3 in photo 1A is called 1A-3.

Positions, in feet from the ${spots.some(s => roomOf(job, s)) ? 'left wall and the top wall of the outline' : 'left and top of the map area'}:
${spots.map(s => `${s.n}: ${((s.x - X) / ft).toFixed(1)} right, ${((s.y - Y) / ft).toFixed(1)} down. Ceiling or deck ${showFeet(heightAt(job, s))} above the floor.`).join('\n')}
${known ? `The person says: ${known}.\n` : ''}
Photos and rings:
${photos.map(p => `${p.name}: ${angle(p)}.${p.s.found[p.k].items.map((it, n) => it.late ? '' : ` ${p.name}-${n + 1} ${nice(it.what)}.`).join('')}`).join('\n')}

Work it out like this. Find fixed things that show in more than one photo: corners, doors, windows, lights, vents, furniture. Use them with the map to decide which way each photo faces. Then decide which rings are the very same real thing seen from different places or angles, and which only look alike. Things on opposite sides of a room are not the same. Two similar things in one photo are never the same.

Reply with only one JSON object with these keys, in this order:
"summary": two to four plain sentences on the layout as a whole: what is on the ceiling, roughly where, and anything that does not add up between photos
"photos": one entry per photo: {"photo": name, "faces": degrees on the map for the middle of the photo, "tilt": degrees the camera points above level, "sure": 0 to 100}
"same": lists of rings that are the same real thing, like [["1A-1", "1B-2", "2A-1"]]. Only when you are fairly sure
"apart": pairs of rings that look alike but are different things, like [["1A-1", "2B-3"]]
"wrong": rings that are not what their name says: {"ring", "what": what it really is, "why": a few words}
"missed": at most 8 things on or near the ceiling that matter to the layout and have no ring: {"what", "picture", "at": [x, y] in pixels in that picture, "on": "ceiling" | "wall" | "hanging", "sure": 0 to 100, "why"}. Use the names in the list above, or plain words. Leave out security cameras, speakers, motion sensors and exit signs.
Use [] for a list with nothing in it. Never guess to fill a list.`;
};

const num = v => typeof v === 'number' && isFinite(v);
// Check the answer, and turn ring and photo names into the app's own keys
export function tidyCross(a, photos, sheets) {
  const byName = new Map(photos.map(p => [p.name.toLowerCase(), p])), list = k => Array.isArray(a?.[k]) ? a[k].slice(0, 200) : [], text = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
  const key = r => { const m = /^\s*(\d+[a-z]+)\s*-\s*(\d+)\s*$/i.exec(String(r ?? '')), p = m && byName.get(m[1].toLowerCase()), it = p?.s.found[p.k].items[m[2] - 1]; return it && !it.late ? `${p.s.id}.${p.k}.i${m[2] - 1}` : null; };
  const out = { summary: text(a?.summary, 900), photos: {}, same: [], apart: [], wrong: {}, missed: [] };
  for (const o of list('photos')) { const p = byName.get(String(o?.photo ?? '').toLowerCase()); if (p && num(o.faces)) out.photos[p.s.id + '.' + p.k] = { faces: ((o.faces % 360) + 360) % 360, tilt: num(o.tilt) ? Math.max(-60, Math.min(90, o.tilt)) : undefined, sure: num(o.sure) ? Math.max(0, Math.min(100, o.sure)) : 50 }; }
  for (const g of list('same')) { const seen = new Set(), keys = (Array.isArray(g) ? g : []).map(key).filter(k => { const photo = k?.split('.').slice(0, 2).join('.'); if (!k || seen.has(photo)) return false; seen.add(photo); return true; }); if (keys.length > 1) out.same.push(keys); }
  for (const g of list('apart')) { const k = (Array.isArray(g) ? g : []).map(key).filter(Boolean); if (k.length === 2 && k[0] !== k[1]) out.apart.push(k); }
  for (const o of list('wrong')) { const k = key(o?.ring); if (k) out.wrong[k] = `Next to the other photos it looks like ${text(o.what, 60) || 'something else'}${o.why ? ': ' + text(o.why, 90) : ''}`; }
  for (const o of list('missed').slice(0, 8)) {
    const cell = num(o?.picture) && Array.isArray(o.at) && num(o.at[0]) && num(o.at[1]) && sheets[Math.round(o.picture) - 2]?.cells.find(c => o.at[0] >= c.x && o.at[0] <= c.x + c.w && o.at[1] >= c.y && o.at[1] <= c.y + c.h), n = nameFor(o?.what, 'symbol'); if (!cell || !n) continue;
    out.missed.push({ p: cell.p, item: { what: n[0], uv: [(o.at[0] - cell.x) / cell.w, (o.at[1] - cell.y) / cell.h], wide: 0, on: ['wall', 'hanging'].includes(o.on) ? o.on : 'ceiling', sure: Math.min(55, num(o.sure) ? Math.max(0, o.sure) : 40), why: text(o.why, 120), doubt: n[1] || 'It was only noticed when the photos were compared.', late: true } });
  }
  return out;
}
// Lists that share a ring are about the same thing
export function chain(groups) { const out = []; for (const g of groups) { const hit = out.filter(o => o.some(k => g.includes(k))), all = [...new Set([...g, ...hit.flat()])]; for (const h of hit) out.splice(out.indexOf(h), 1); out.push(all); } return out; }

export async function compare(ai, job, get, say, signal) {
  const spots = job.spots.filter(s => readKeys(s).length), result = { of: signature(job), summary: '', photos: {}, same: [], apart: [], wrong: {} }; for (const s of spots) for (const k of readKeys(s)) s.found[k].items = s.found[k].items.filter(i => !i.late);
  // As many spots at once as fit. When a job has more, each batch repeats the last spot of the one before, which ties them together.
  const room = Math.max(1, ai.most - 1) * 4, batches = []; let now = [], count = 0; for (const s of spots) { const n = readKeys(s).length; if (now.length && count + n > room) { batches.push(now); const last = now.at(-1); now = readKeys(last).length + n <= room ? [last] : []; count = now.length ? readKeys(last).length : 0; } now.push(s); count += n; } batches.push(now);
  for (const [b, list] of batches.entries()) {
    say(`Comparing the photos from ${list.length > 1 ? 'all the spots' : `spot ${list[0].n}`}${batches.length > 1 ? `, part ${b + 1} of ${batches.length}` : ''}. This takes a minute or two.`);
    const photos = list.flatMap(s => readKeys(s).map(k => ({ s, k, name: s.n + letter(keysOf(s).indexOf(k)) }))).slice(0, room), slots = Math.max(1, ai.most - 1), per = photos.length <= slots ? 1 : photos.length <= slots * 2 ? 2 : 4, sheets = [];
    for (let i = 0; i < photos.length; i += per) { sheets.push(await drawSheet(photos.slice(i, i + per), per, get)); if (signal.aborted) throw { code: 'cancelled' }; }
    const images = [await jpeg(drawMap(job, list))]; for (const s of sheets) images.push(await jpeg(s.c)); const t = tidyCross(await ai.ask(crossPrompt({ job, spots: list, photos, sheets }), images, signal), photos, sheets);
    Object.assign(result.photos, t.photos); result.same.push(...t.same); result.apart.push(...t.apart); Object.assign(result.wrong, t.wrong); result.summary += (result.summary ? ' ' : '') + t.summary; for (const m of t.missed) m.p.s.found[m.p.k].items.push(m.item);
  }
  result.same = chain(result.same); return result;
}
