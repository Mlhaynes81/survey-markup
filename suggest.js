// Turns what Claude saw in the photos into suggested marks on the plan. Pure logic, no screen and no network.
// Nothing here reaches the export: a suggestion becomes a mark only when the person adds it.
import { LAYERS, typeOf } from './layers.js';
import { SHOTS, keysOf, shotOf, aimed, faced, setOf } from './camera.js';
import { lock, settleAll, place, rayOf, focalOf, wrap } from './locate.js';

export const EYE = 5;           // a phone is held about 5 ft above the floor; room corners in the photos correct this
const ROUGH = 'It is far away or low in the photo, so its place is rough.';
const FAR = 45, LOW = 11;       // farther than this, or flatter than this many degrees, a photo cannot place things usefully

// 10  10.5  10'  10'-6"  10' 6 1/2"  10 ft 6 in  -> feet
export function parseFeet(text) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(?:'|’|′|ft\.?|feet)?\s*-?\s*(?:(\d+(?:\.\d+)?)?\s*(?:(\d+)\s*\/\s*(\d+))?\s*(?:"|”|″|in\.?|inches)?)?\s*$/i.exec(String(text ?? '')); if (!m) return null;
  const v = +m[1] + ((+m[2] || 0) + (m[3] && +m[4] ? m[3] / m[4] : 0)) / 12; return v > 0 && (+m[2] || 0) < 12 ? v : null;
}
export const showFeet = v => { let i = Math.round(v * 12); return `${Math.floor(i / 12)}'-${i % 12}"`; };

export const roomOf = (job, s) => (job.rooms || []).find(r => !r.bad && s.x > r.x0 - job.scale && s.x < r.x1 + job.scale && s.y > r.y0 - job.scale && s.y < r.y1 + job.scale) || null;
export const heightAt = (job, s) => s.ceil ?? roomOf(job, s)?.ceil ?? job.ceil ?? null;
export const columnsOf = job => [...(job.cols || []), ...job.marks.filter(m => m.layer === 'structure' && m.type === 'column').map(m => m.pts[0])];
// What is still needed before photos can be turned into places. A room outline or columns make it much closer, but are not required.
export const lacks = (job, s) => !job.scale ? 'scale' : !heightAt(job, s) ? 'height' : null;
// The columns a photo from this spot could show: the nearest ones, because a big as-built has a hundred
const columnsNear = (job, s) => columnsOf(job).map(c => [Math.hypot(c[0] - s.x, c[1] - s.y) / job.scale, c]).filter(c => c[0] < 70).sort((a, b) => a[0] - b[0]).slice(0, 24).map(c => c[1]);
export const anchored = (job, s) => !!roomOf(job, s) || columnsNear(job, s).length > 1;

/* Photos taken in one go share one unknown: which way the person faced. Each such set is a station.
   The phone notes its own angles while the person just takes photos. A photo without them is a station by itself. */
function stationsOf(s) {
  const sets = new Map(); for (const k of keysOf(s)) { const id = setOf(s, k); if (!sets.has(id)) sets.set(id, []); sets.get(id).push(k); }
  return [...sets.values()].map((keys, n) => ({ s, keys, first: n === 0 }));
}
const turnOf = (s, k) => shotOf(s, k).turn ?? SHOTS[k]?.turn ?? 0;

function lockStation(job, { s, keys, first }, marks = []) {
  const ft = job.scale, r = roomOf(job, s), H = heightAt(job, s) - EYE, told = k => job.cross?.photos?.[s.id + '.' + k] ?? (s.found?.[k]?.faces != null ? { faces: s.found[k].faces, sure: s.found[k].facesSure } : undefined); // from comparing the photos, or from the one photo and the plan
  // Which way: the person's arrow, or else what Claude read from comparing the photos, or else every direction is tried
  let head = s.dir, sdHead = 12, reach = 32, blind = false;
  if (!(first && faced(s))) { let x = 0, y = 0; for (const k of keys) { const c = told(k); if (c?.faces == null) continue; const a = (c.faces - turnOf(s, k)) * Math.PI / 180, w = Math.max(.1, (c.sure ?? 50) / 100); x += w * Math.sin(a); y += w * Math.cos(a); } if (x || y) { head = Math.atan2(x, y) * 180 / Math.PI; sdHead = 28; reach = 80; } else { sdHead = 90; reach = 180; blind = true; } }
  const photos = keys.map(k => {
    const p = shotOf(s, k), has = aimed(p), side = (p.turn90 || 0) % 180 !== 0, w = side ? p.h : p.w, h = side ? p.w : p.h, f = s.found?.[k] || {}, c = told(k);
    // photos are always shown to Claude upright, so only the leftover roll counts
    return { w, h, f: focalOf(w, h, p.mm || 25.5), head: head + turnOf(s, k), tilt: has ? p.tilt : c?.tilt ?? (k[0] === 'x' ? 20 : 35), roll: has && p.roll != null ? p.roll - 90 * Math.round(p.roll / 90) : 0, guess: !has, sdTilt: c?.tilt != null ? 10 : 18, sdTurn: k[0] === 'x' ? 2 : 25, corners: f.corners || [], edges: f.edges || [], columns: f.columns || [] };
  });
  const L = lock({ cam: [s.x / ft, -s.y / ft], H, photos, marks, reach, sdHead, room: r && { x0: r.x0 / ft, x1: r.x1 / ft, y0: -r.y1 / ft, y1: -r.y0 / ft }, columns: columnsNear(job, s).map(c => [c[0] / ft, -c[1] / ft]), sdF: keys.some(k => shotOf(s, k).mm) ? .03 : .08, sdH: .45 });
  L.keys = keys; L.tied = L.used.corner + L.used.edge + L.used.column; L.blind = blind && (L.tied + L.used.mark < 3 || L.unsure); return L;
}

const between = (a, b) => { const c = a.reduce((s, v, i) => s + v * b[i], 0) / Math.hypot(...a) / Math.hypot(...b); return Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI; };
// How far below the ceiling a thing usually is, and how sure that is, in feet
const dropOf = (what, on, H) => what === 'mech.fan' ? [Math.min(1, H * .3), .4] : on === 'hanging' ? [Math.min(1.5, H * .3), Math.min(2.5, H * .5)] : on === 'wall' ? [Math.min(1.5, H * .4), Math.min(2, H * .5)] : [0, .3];
/* Where the sight lines from any number of photos meet. vs: [{ L, i, uv, x, y }]. Heights are counted from the ceiling, because people hold phones at different heights.
   Returns the place, feet below the ceiling, plus or minus in feet, and the widest miss of any sight line. */
function meeting(vs, what, on) {
  const [d0, sd0] = dropOf(what, on, vs[0].L.H), R = vs.map(v => { const d = rayOf(v.L.views[v.i], v.uv), n = Math.hypot(...d); return { o: [...v.L.cam, -v.L.H], u: d.map(c => c / n), L: v.L }; });
  let p = [vs.reduce((s, v) => s + v.x, 0) / vs.length, vs.reduce((s, v) => s + v.y, 0) / vs.length, -d0], I = null;
  const sigma = r => { const t = Math.max(1, r.u.reduce((s, c, i) => s + c * (p[i] - r.o[i]), 0)); return Math.hypot(t * Math.hypot(.8, Math.min(r.L.sdHead, 20)) * Math.PI / 180, r.L.sdCam); };
  for (let it = 0; it < 4; it++) {
    const A = [[1e-6, 0, 0], [0, 1e-6, 0], [0, 0, 1 / sd0 ** 2]], b = [1e-6 * p[0], 1e-6 * p[1], -d0 / sd0 ** 2];
    for (const r of R) { const w = 1 / sigma(r) ** 2; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const m = w * ((i === j) - r.u[i] * r.u[j]); A[i][j] += m; b[i] += m * r.o[j]; } }
    I = inverse(A); if (!I) return null; p = I.map(row => row.reduce((s, v, j) => s + v * b[j], 0));
  }
  let gap = 0, worst = 0; for (const r of R) { const d = p.map((c, i) => c - r.o[i]), t = d.reduce((s, c, i) => s + c * r.u[i], 0); if (t < .3) return null; const m = Math.hypot(...d.map((c, i) => c - t * r.u[i])); gap = Math.max(gap, m); worst = Math.max(worst, m / sigma(r)); }
  return { x: p[0], y: p[1], drop: -p[2], give: Math.sqrt(I[0][0] + I[1][1]), gap, worst };
}
function inverse(A) { const n = A.length, M = A.map((r, i) => [...r, ...r.map((_, j) => +(i === j))]); for (let i = 0; i < n; i++) { let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k; if (Math.abs(M[p][i]) < 1e-12) return null; [M[i], M[p]] = [M[p], M[i]]; const d = M[i][i]; M[i] = M[i].map(v => v / d); for (let k = 0; k < n; k++) if (k !== i) { const f = M[k][i]; M[k] = M[k].map((v, c) => v - f * M[i][c]); } } return M.map(r => r.slice(n)); }

// Works out where every photo was taken from and which way it faces. Slow, so the answer is kept until something it depends on changes.
let kept = { key: '', stations: [], T: [] };
function settle(job) {
  const key = JSON.stringify([job.scale, job.ceil, job.rooms, columnsOf(job), job.cross, job.spots.map(s => [s.id, s.x, s.y, s.dir, s.faced, s.ceil, s.shots, s.extra, s.found])]); if (kept.key === key) { for (const st of kept.stations) st.s = job.spots.find(s => s.id === st.s.id); return kept; }
  const cross = job.cross || {}, stations = []; for (const s of job.spots) if (s.found && !lacks(job, s)) for (const st of stationsOf(s)) if (st.keys.some(k => s.found[k])) stations.push({ ...st, L: lockStation(job, st) });
  for (const r of job.rooms || []) { // a guessed room has to fit the corners seen in the photos, or it is dropped
    if (!r.guess || r.bad) continue; const mine = stations.filter(st => roomOf(job, st.s) === r), seen = mine.reduce((n, st) => n + st.L.seen, 0), fit = mine.reduce((n, st) => n + st.L.tied, 0); if (seen >= 4 && fit < seen * .4) { r.bad = true; for (const st of mine) st.L = lockStation(job, st); }
  }
  const T = cross.list ? solveList(job, stations) : [];
  // ---- the cross reference: a thing seen from two or more spots ties those photos to each other, so let each spot be corrected by the others
  const ties = (cross.list ? [] : cross.same || []).map(keys => keys.map(key => { const [sid, k, n] = key.split('.'), st = stations.find(t => t.s.id === sid && t.keys.includes(k)), it = st?.s.found[k]?.items[+n.slice(1)]; return it && { st, i: st.keys.indexOf(k), it, key }; }).filter(Boolean)).filter(t => new Set(t.map(v => v.st)).size > 1);
  const sight = v => { const at = place(v.st.L, v.i, v.it.uv); return at && { L: v.st.L, i: v.i, uv: v.it.uv, x: at.x, y: at.y }; };
  for (let round = 0; round < 3 && ties.length; round++) for (const st of stations) {
    const marks = []; for (const t of ties) {
      const mine = t.filter(v => v.st === st), others = t.filter(v => v.st !== st && !v.st.L.blind).map(sight).filter(Boolean); if (!mine.length || !others.length) continue;
      const lead = t.reduce((a, b) => b.it.sure > a.it.sure ? b : a).it, m = meeting(others, lead.what, lead.on); if (m) for (const v of mine) marks.push({ i: v.i, uv: v.it.uv, p: [m.x, m.y], drop: m.drop, sd: Math.hypot(m.give, .3) });
    }
    if (marks.length) st.L = lockStation(job, st, marks);
  }
  kept = { key: JSON.stringify([job.scale, job.ceil, job.rooms, columnsOf(job), job.cross, job.spots.map(s => [s.id, s.x, s.y, s.dir, s.faced, s.ceil, s.shots, s.extra, s.found])]), stations, T }; return kept;
}

/* When Claude has made its one list of real things (compare.js), the list says what is real and how many there are. Only the places are worked out here.
   Each single thing on the list becomes { e: the entry, sights: [{ key, st, L, i, uv, it }], x, y, give, miss } in feet. All photos and all things are solved together. */
function solveList(job, stations) {
  const ft = job.scale, T = job.cross.list.filter(e => e.kind === 'symbol').map(e => {
    const sights = e.keys.map(key => { const [sid, k, c] = key.split('.'), st = stations.find(t => t.s.id === sid && t.keys.includes(k)), it = st?.s.found[k]?.items[+c.slice(1)]; return it && { key, k, st, i: st.keys.indexOf(k), uv: it.uv, it }; }).filter(Boolean); if (!sights.length) return { e, sights };
    const lead = sights.reduce((a, b) => b.it.sure > a.it.sure ? b : a), [drop, sdDrop] = dropOf(e.what, lead.it.on, lead.st.L.H); return { e, sights, lead, drop, sdDrop: Math.max(.15, sdDrop), at: e.at && [e.at[0] / ft, -e.at[1] / ft], sdAt: Math.max(1.5, e.within ?? 4) * 1.2 };
  });
  const guess = (t, not) => { const seen = t.sights.filter(v => v.st !== not && !v.st.L.blind).map(v => { const p = place(v.st.L, v.i, v.uv, { below: Math.min(t.drop, v.st.L.H * .5) }); return p && { L: v.st.L, i: v.i, uv: v.uv, x: p.x, y: p.y, give: p.give }; }).filter(Boolean); if (!seen.length) return t.at ? [...t.at, t.sdAt] : null; const m = seen.length > 1 && meeting(seen, t.e.what, t.lead.it.on), p = m || seen.reduce((a, b) => b.give < a.give ? b : a); return t.at && t.sdAt < p.give ? [...t.at, t.sdAt] : [p.x, p.y, Math.max(p.give, .5)]; };
  const marks = (st, from) => T.flatMap(t => { const mine = t.sights.filter(v => v.st === st), p = mine.length && from(t); return p ? mine.map(v => ({ i: v.i, uv: v.uv, p: [p[0], p[1]], drop: t.drop, sd: p[2] })) : []; });
  for (const st of stations) { const m = marks(st, t => t.at && [...t.at, t.sdAt]); if (m.length) st.L = lockStation(job, st, m); }
  for (const st of stations) if (st.L.blind) { const m = marks(st, t => guess(t, st)); if (m.length > 1) st.L = lockStation(job, st, m); } // facing not known yet: turn it until it agrees with what the other spots saw
  const solve = () => { const Ls = stations.filter(st => !st.L.blind).map(st => st.L), live = []; for (const t of T) { t.sights.forEach(v => { v.L = v.st.L; }); const all = t.sights.filter(v => !v.L.blind), p = all.length && guess(t); delete t.x; if (p) live.push(Object.assign(t, { all: t.all || t.sights, sights: all, p })); } if (!live.length) return 0; const cost = settleAll(Ls, live); for (const t of live) t.used = t.sights; for (const t of T) if (t.all) t.sights = t.all; return cost; };
  let cost = solve(); // a spot that still disagrees with the others may have started out facing the wrong way: try it again from what the others say
  for (const st of stations) {
    const miss = T.flatMap(t => (t.used || []).flatMap((v, n) => v.st === st && t.used.length > 1 ? [t.miss[n]] : [])).sort((a, b) => a - b); if (!miss.length || miss[miss.length >> 1] < 3) continue;
    const was = stations.map(o => ({ ...o.L })), m = marks(st, t => guess(t, st)); if (!m.length) continue; st.L = lockStation(job, { ...st, first: false }, m); const now = solve(); if (now < cost * .97) cost = now; else { stations.forEach((o, n) => { o.L = was[n]; }); solve(); }
  }
  return T;
}
// Pairs that Claude should look at once more: two entries of one kind that could be the same thing, a sighting that does not fit its entry, and rings that were left off the list
export function doubtful(job) {
  const { T } = settle(job), c = job.cross, out = [], apart = new Set((c.apart || []).flatMap(([a, b]) => [a + '|' + b, b + '|' + a])), photo = k => k.split('.').slice(0, 2).join('.'), best = t => t.sights.reduce((a, b) => (b.it.wide || 0) + b.it.sure / 1e3 > (a.it.wide || 0) + a.it.sure / 1e3 ? b : a), live = T.filter(t => t.x != null);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j]; if (a.e.what !== b.e.what || a.sights.some(v => b.sights.some(w => photo(v.key) === photo(w.key) || apart.has(v.key + '|' + w.key)))) continue; // one photo shows both, so they are two
    const far = Math.hypot(a.x - b.x, a.y - b.y); if (far < Math.min(9, Math.max(3, 1.6 * Math.hypot(a.give, b.give)))) out.push({ sort: 'twins', what: a.e.what, a: best(a).key, b: best(b).key, far });
  }
  for (const t of live) if (t.used.length > 1) t.used.forEach((v, n) => { const lead = best({ sights: t.used.filter(w => w !== v) }); if (t.miss[n] > 2.5 && t.miss[n] === Math.max(...t.miss) && !apart.has(v.key + '|' + lead.key)) out.push({ sort: 'odd', what: t.e.what, a: lead.key, b: v.key, far: null, miss: t.miss[n] }); }); // tried on real photos: 19 of 20 right matches stay under 2, most wrong ones go over
  for (const key of c.left || []) { const [sid, k, n] = key.split('.'); if (n[0] !== 'i') continue; const s = job.spots.find(s => s.id === sid), it = s?.found?.[k]?.items[+n.slice(1)]; if (!it) continue; const near = T.filter(t => t.sights.length && t.e.what === it.what && !t.sights.some(v => photo(v.key) === photo(key))); if (near.length) { const st = kept.stations.find(o => o.s.id === sid && o.keys.includes(k)), p = st && !st.L.blind && place(st.L, st.keys.indexOf(k), it.uv), d = t => p && t.x != null ? Math.hypot(p.x - t.x, p.y - t.y) : 99, t = near.reduce((a, b) => d(b) < d(a) ? b : a); out.push({ sort: 'left', what: it.what, a: best(t).key, b: key, far: d(t) < 99 ? d(t) : null }); } }
  const rank = { left: 0, odd: 1, twins: 2 }; return out.sort((a, b) => rank[a.sort] - rank[b.sort] || (b.miss ?? 0) - (a.miss ?? 0) || (a.far ?? 0) - (b.far ?? 0));
}
// The marks for a job with a list: one for each real thing
function listed(job, stations, T) {
  const ft = job.scale || 1, spots = new Map(), out = [], c = job.cross, done = new Set(Object.keys(job.decided || {})), lost = (key, what, blind) => { const [sid, k] = key.split('.'), s = spots.get(sid); if (s) { s.far++; s.lost.push({ k, what, blind }); } };
  for (const s of job.spots) { const mine = stations.filter(st => st.s === s); if (!mine.length) continue; const all = { ...mine.reduce((a, b) => b.keys.length > a.keys.length ? b : a).L, far: 0, lost: [], blind: mine.some(st => st.L.blind), ways: {} }; spots.set(s.id, all); for (const { L, keys } of mine) if (!L.blind) keys.forEach((k, i) => { all.ways[k] = Math.round((Math.atan2(L.views[i].F[0], L.views[i].F[1]) * 180 / Math.PI + 360) % 360); }); }
  const seenOf = (v, line) => ({ spot: v.st.s.id, k: v.k, uv: v.uv || mid(v.it.pts), line: line && v.it.pts }), sureOf = (e, vs) => Math.min(99, Math.round(Math.max(...vs.map(v => v.it.sure)) * .6 + e.sure * .4) + (new Set(vs.map(v => v.st)).size > 1 ? 5 : 0)), doubtOf = (e, vs) => e.doubt || (vs.every(v => v.it.doubt) ? vs[0].it.doubt : '') || (/may be two|could be two/i.test(e.note) ? 'This may be two.' : '');
  const make = (e, vs, line, more) => out.push({ ...tidy({ keys: e.keys, what: e.what, sure: sureOf(e, vs), doubt: '', reads: e.reads || vs.map(v => v.it.reads).find(Boolean) || '', seen: vs.map(v => seenOf(v, line)), two: new Set(vs.map(v => v.st)).size > 1, ...more }), note: e.note.replace(/\.$/, ''), high: more.high ?? null, wall: more.wall, alone: more.alone });
  for (const t of T) {
    const { e, sights: vs, lead } = t; if (!vs.length) continue; const hangs = lead.it.on === 'hanging' || e.what === 'mech.fan', wall = !hangs && lead.it.on === 'wall', from = new Set(vs.map(v => v.st)).size, order = [lead, ...vs.filter(v => v !== lead)], ceil = heightAt(job, lead.st.s); let doubt = doubtOf(e, vs), at = t.x != null ? { x: t.x, y: t.y, give: t.give } : null;
    if (!at && t.at) at = { x: t.at[0], y: t.at[1], give: Math.max(4, e.within) }; if (!at) { for (const v of vs) lost(v.key, e.what, v.st.L.blind); continue; }
    if (wall && from < 2 && t.x != null) { const p = place(lead.st.L, lead.i, lead.uv); if (p && p.on !== 'ceiling') at = { x: p.x, y: p.y, give: Math.max(at.give, p.give) }; } // on a wall of the room, so follow the sight line to that wall
    const rooms = [...new Set(vs.map(v => roomOf(job, v.st.s)))], r = !wall && rooms.length === 1 && rooms[0]; if (r) { const x = Math.min(Math.max(at.x, r.x0 / ft + .5), r.x1 / ft - .5), y = Math.min(Math.max(at.y, -r.y1 / ft + .5), -r.y0 / ft - .5), off = Math.hypot(x - at.x, y - at.y); if (off > 0 && off < 6) at = { x, y, give: Math.max(at.give, off + 1) }; } // seen only from inside one room, and just past its wall
    const odd = t.used?.length > 1 && t.used.some((v, n) => t.miss[n] > 5 && t.miss[n] * .009 * Math.hypot(t.x - v.L.cam[0], t.y - v.L.cam[1]) > Math.max(2, at.give)); if (odd) { at.give = Math.max(at.give, 3); doubt ||= 'The photos do not agree on where this is.'; } if (t.at && t.x != null && Math.hypot(at.x - t.at[0], at.y - t.at[1]) > Math.max(6, 3 * (e.within ?? 4))) { at.give = Math.max(at.give, 4); doubt ||= 'Claude and the measuring do not agree on where this is.'; } if (at.give > 3) doubt ||= 'Its place is rough.';
    make(e, order, false, { give: at.give, doubt, high: wall && t.x != null ? Math.max(1, ceil - t.low) : hangs && from > 1 && t.low ? ceil - t.low : null, wall, alone: hangs && from < 2 }); out.at(-1).pts = [[at.x, at.y]];
  }
  // long and large things: every trace of one entry is laid on the ceiling, and they make one mark together
  for (const e of c.list.filter(e => e.kind !== 'symbol')) {
    const area = e.kind === 'area', vs = e.keys.map(key => { const [sid, k, n] = key.split('.'), st = stations.find(o => o.s.id === sid && o.keys.includes(k)), it = st?.s.found[k]?.[area ? 'areas' : 'runs'][+n.slice(1)]; return it && { key, k, st, it, i: st.keys.indexOf(k) }; }).filter(Boolean); if (!vs.length) continue;
    const parts = vs.flatMap(v => { if (v.st.L.blind) return []; const p = v.it.pts.map(q => place(v.st.L, v.i, q)).filter(q => q && q.away < 90); return p.length < (area ? 3 : 2) ? [] : [{ p, give: Math.max(...p.map(q => q.give)) }]; }).sort((a, b) => a.give - b.give), told = e.at && e.at.map(p => [p[0] / ft, -p[1] / ft]); let pts = null, give = 99;
    if (area && parts.length) { const w = parts.map(o => 1 / Math.max(.5, o.give) ** 2), W = w.reduce((a, b) => a + b, 0), edge = f => parts.reduce((s, o, n) => s + f(o.p) * w[n], 0) / W, X = f => p => f(...p.map(q => q.x)), Y = f => p => f(...p.map(q => q.y)); pts = [[edge(X(Math.min)), edge(Y(Math.max))], [edge(X(Math.max)), edge(Y(Math.min))]]; give = parts[0].give; }
    if (!area && parts.length) { let L = { ...straight(parts[0].p), give: parts[0].give }; for (const o of parts.slice(1)) { const B = { ...straight(o.p), give: o.give }, j = sameLine(L, B); if (j) L = { ...j, give: Math.max(.7 * Math.max(L.give, B.give), Math.min(L.give, B.give)) }; } pts = [L.a, L.b]; give = L.give; }
    if (told && (!pts || (e.within ?? 4) < give)) { pts = told; give = Math.max(1, e.within ?? 4); } if (!pts) { for (const v of vs) lost(v.key, e.what, v.st.L.blind); continue; } if (!area && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 1) continue;
    make(e, vs, true, { give, doubt: doubtOf(e, vs) || (give > 5 ? 'Its place is rough.' : '') }); out.at(-1).pts = pts;
  }
  const branches = out.filter(o => o.layer === 'sprinkler' && o.type === 'branch' && o.pts.length === 2); for (const o of out) if (o.layer === 'sprinkler' && o.type === 'head') { const [x, y] = o.pts[0]; let best = null; for (const l of branches) { const [a, b] = l.pts, dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1, t = ((x - a[0]) * dx + (y - a[1]) * dy) / n, off = Math.abs((x - a[0]) * dy - (y - a[1]) * dx) / n; if (l.give <= o.give && t > -4 && t < n + 4 && off < Math.max(1, o.give) && off < (best?.off ?? 9e9)) best = { off, at: [a[0] + dx / n * t, a[1] + dy / n * t] }; } if (best) o.pts = [best.at]; } // a sprinkler sits on its branch line
  const list = out.map(o => ({ ...o, pts: o.pts.map(([x, y]) => [x * ft, -y * ft]) })).filter(o => !o.keys.some(k => done.has(k)) && !already(job, o, ft)), rank = o => { const l = LAYERS.findIndex(l => l.id === o.layer); return (o.doubt || o.sure < 60 ? 1e4 : 0) + l * 100 + LAYERS[l].types.findIndex(t => t.id === o.type); };
  return { list: list.sort((a, b) => rank(a) - rank(b) || b.sure - a.sure), spots };
}

/* All suggestions for a job, by discipline, with doubtful ones last. Each: { id, keys, layer, type, pts (sheet points), give (feet), sure (0-100), doubt, seen: [{ spot, k, uv }], high (feet above floor) }
   Also returns how each spot's position was worked out; far counts things it saw but could not place.
   job.cross is what Claude concluded from comparing the photos: { photos: { 'spot.photo': { faces, tilt, sure } }, same: [[item keys]], apart: [[key, key]], wrong: { key: note } } */
export function suggest(job) {
  const spots = new Map(), pts = [], runs = [], areas = [], cross = job.cross || {}, { stations, T } = settle(job); if (cross.list) return listed(job, stations, T);

  for (const s of job.spots) {
    const mine = stations.filter(st => st.s === s); if (!mine.length) continue; const main = mine.reduce((a, b) => b.keys.length > a.keys.length ? b : a).L, inside = !!roomOf(job, s), all = { ...main, far: 0, lost: [], blind: mine.some(st => st.L.blind), ways: {} }; spots.set(s.id, all);
    for (const { L } of mine) for (const [i, k] of L.keys.entries()) {
      if (!L.blind) all.ways[k] = Math.round((Math.atan2(L.views[i].F[0], L.views[i].F[1]) * 180 / Math.PI + 360) % 360);
      const f = s.found[k]; if (!f) continue; const put = (uv, below = 0) => { const p = !L.blind && place(L, i, uv, { below }); if (!p) return null; const good = p.away <= FAR && (p.on !== 'ceiling' || p.up >= LOW); return good ? p : inside || p.away <= FAR ? { ...p, rough: true } : null; }; // shown, but marked as rough
      const gone = it => { all.far++; all.lost.push({ k, what: it.what, blind: L.blind }); }, why = (it, p) => it.doubt || (p.some(q => q.rough) ? ROUGH : '');
      const base = (it, n, kind) => ({ key: `${s.id}.${k}.${kind}${n}`, what: it.what, sure: it.sure, doubt: cross.wrong?.[`${s.id}.${k}.${kind}${n}`] || it.doubt || '', reads: it.reads || '', on0: it.on, seen: [{ spot: s.id, k, uv: it.uv || mid(it.pts), line: it.uv ? undefined : it.pts }], s: L, L, i });
      // ceiling fans hang about a foot below the ceiling
      (f.items || []).forEach((it, n) => { const p = put(it.uv, it.what === 'mech.fan' ? Math.min(1, L.H * .3) : 0); if (!p) return gone(it); pts.push({ ...base(it, n, 'i'), uv: it.uv, ...p }); });
      (f.runs || []).forEach((it, n) => { const p = it.pts.map(q => put(q)).filter(Boolean); if (p.length < 2) return gone(it); runs.push({ ...base(it, n, 'r'), p, doubt: why(it, p), give: Math.max(...p.map(q => q.give)) }); });
      (f.areas || []).forEach((it, n) => { const p = it.pts.map(q => put(q)).filter(Boolean); if (p.length < 3) return gone(it); const X = p.map(q => q.x), Y = p.map(q => q.y); areas.push({ ...base(it, n, 'a'), doubt: why(it, p), x0: Math.min(...X), x1: Math.max(...X), y0: Math.min(...Y), y1: Math.max(...Y), give: Math.max(...p.map(q => q.give)) }); });
    }
  }
  const out = [], done = new Set(Object.keys(job.decided || {})), join = (a, b) => ({ keys: [...a.keys, ...b.keys], seen: [...a.seen, ...b.seen], sure: Math.max(a.sure, b.sure), doubt: a.doubt && b.doubt ? a.doubt : '', reads: a.reads || b.reads });

  // ---- single things: one group per real thing. Claude's matches first, then whatever the sight lines agree on.
  const apart = new Set((cross.apart || []).flatMap(([a, b]) => [a + '|' + b, b + '|' + a])), byKey = new Map(pts.map(p => [p.key, p])), groups = [], put1 = (g, p) => { g.list.push(p); p.group = g; };
  const photo = p => p.seen[0].spot + '.' + p.seen[0].k, lead = l => l.reduce((a, b) => b.sure > a.sure ? b : a), solve = l => { const m = lead(l); return l.length > 1 ? meeting(l, m.what, m.on0) : null; };
  for (const keys of cross.same || []) { const g = { list: [], told: true }; for (const k of keys) { const p = byKey.get(k); if (p && !p.group && !g.list.some(q => photo(q) === photo(p))) put1(g, p); } if (g.list.length) groups.push(g); }
  for (const p of pts.filter(p => !p.group).sort((a, b) => a.give - b.give)) {
    let best = null; for (const g of groups) {
      if (lead(g.list).what !== p.what || g.list.some(q => photo(q) === photo(p) || apart.has(q.key + '|' + p.key))) continue;
      const near = g.list.some(q => q.L === p.L && between(rayOf(q.L.views[q.i], q.uv), rayOf(p.L.views[p.i], p.uv)) < 3.5), m = solve([...g.list, p]); if (!m) continue;
      if (near || m.worst < 2.2 && m.gap < Math.max(1.3, Math.min(2.5, 1.3 * Math.max(p.give, .5)))) { const cost = near ? 0 : m.worst; if (!best || cost < best.cost) best = { g, cost }; }
    }
    if (best) put1(best.g, p); else { const g = { list: [] }; put1(g, p); groups.push(g); }
  }
  for (const g of groups) {
    const l = g.list, top = lead(l), from = new Set(l.map(p => p.L)).size, m = solve(l), wall = l.every(p => p.on !== 'ceiling') && top.on0 !== 'hanging', w = l.map(p => 1 / Math.max(p.give, .2) ** 2), W = w.reduce((a, b) => a + b, 0), avg = k => l.reduce((s, p, i) => s + p[k] * w[i], 0) / W;
    const at = l.length < 2 ? top : wall || !m ? { x: avg('x'), y: avg('y'), give: Math.max(.6 * Math.min(...l.map(p => p.give)), 1 / Math.sqrt(W)) } : m, hangs = top.on0 === 'hanging' || top.what === 'mech.fan', ceil = heightAt(job, job.spots.find(s => s.id === top.seen[0].spot));
    let give = at.give; if (hangs && from < 2 && top.what !== 'mech.fan') { const low = place(top.L, top.i, top.uv, { below: Math.min(4, top.L.H * .4) }); if (low) give = Math.max(give, Math.hypot(low.x - top.x, low.y - top.y) / 1.5); } // one spot cannot tell how far a hanging thing is
    const odd = g.told && m && m.gap > Math.max(2.5, 2 * give) ? 'The photos do not agree on where this is.' : new Set(l.map(p => p.what)).size > 1 ? 'It was named differently in different photos.' : '', doubt = l.every(p => p.doubt) ? top.doubt : '';
    out.push({ ...tidy({ keys: l.map(p => p.key), what: top.what, give: odd && m ? Math.max(give, m.gap) : give, sure: Math.min(99, Math.max(...l.map(p => p.sure)) + (from > 1 ? 5 : 0)), doubt: doubt || odd || (l.every(p => p.rough) && from < 2 ? ROUGH : ''), reads: l.map(p => p.reads).find(Boolean) || '', seen: [top, ...l.filter(p => p !== top)].flatMap(p => p.seen), two: from > 1 }), pts: [[at.x, at.y]], from, high: wall ? ceil - top.L.H + avg('z') : hangs && from > 1 && m ? ceil - m.drop : null, wall, alone: hangs && from < 2 });
  }

  // ---- pipes, ducts and other long things: pull nearly square lines straight, then join pieces of the same run
  let lines = runs.map(r => ({ ...r, keys: [r.key], ...straight(r.p) }));
  for (let again = true; again;) { again = false; for (let a = 0; a < lines.length && !again; a++) for (let b = a + 1; b < lines.length && !again; b++) { const A = lines[a], B = lines[b]; if (A.what !== B.what || A.s === B.s && A.i === B.i) continue; const j = sameLine(A, B); if (j) { lines[a] = { ...A, ...join(A, B), ...j, give: Math.max(.7 * Math.max(A.give, B.give), Math.min(A.give, B.give)) }; lines.splice(b, 1); again = true; } } }
  // A sprinkler screws into its branch line, so one seen beside a found branch line belongs on it
  const branches = lines.filter(l => l.what === 'sprinkler.branch'); for (const o of out) if (o.layer === 'sprinkler' && o.type === 'head') {
    const [x, y] = o.pts[0]; let best = null; for (const l of branches) { const dx = l.b[0] - l.a[0], dy = l.b[1] - l.a[1], n = Math.hypot(dx, dy) || 1, t = ((x - l.a[0]) * dx + (y - l.a[1]) * dy) / n, off = Math.abs((x - l.a[0]) * dy - (y - l.a[1]) * dx) / n; if (t > -4 && t < n + 4 && off < Math.max(1.3, o.give) && off < (best?.off ?? 9e9)) best = { off, at: [l.a[0] + dx / n * t, l.a[1] + dy / n * t] }; } if (best) o.pts = [best.at];
  }
  for (const l of lines) if (Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]) > 1) out.push({ ...tidy(l), pts: [l.a, l.b] });
  // the same large thing in several photos
  const boxes = []; for (const a of areas.sort((p, q) => p.give - q.give)) { const b = boxes.find(b => b.what === a.what && !b.photos.has(photo(a)) && Math.abs(a.x0 + a.x1 - b.x0 - b.x1) < .7 * Math.max(2, a.x1 - a.x0, b.x1 - b.x0) && Math.abs(a.y0 + a.y1 - b.y0 - b.y1) < .7 * Math.max(2, a.y1 - a.y0, b.y1 - b.y0)); if (b) { const n = b.photos.size; for (const k of ['x0', 'x1', 'y0', 'y1']) b[k] = (b[k] * n + a[k]) / (n + 1); Object.assign(b, join(b, { ...a, keys: [a.key] })); b.photos.add(photo(a)); } else boxes.push({ ...a, keys: [a.key], photos: new Set([photo(a)]) }); }
  for (const a of boxes) out.push({ ...tidy(a), pts: [[a.x0, a.y1], [a.x1, a.y0]] });

  const ft = job.scale || 1, sheet = out.map(o => ({ ...o, pts: o.pts.map(([x, y]) => [x * ft, -y * ft]) })).filter(o => !o.keys.some(k => done.has(k)) && !already(job, o, ft));
  const rank = o => { const l = LAYERS.findIndex(l => l.id === o.layer); return (o.doubt || o.sure < 60 ? 1e4 : 0) + l * 100 + LAYERS[l].types.findIndex(t => t.id === o.type); };
  return { list: sheet.sort((a, b) => rank(a) - rank(b) || b.sure - a.sure), spots };
}
const mid = p => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
const tidy = p => { const [layer, type] = p.what.split('.'); return { id: p.keys.join('+'), keys: p.keys, layer, type, give: p.give, sure: Math.round(p.sure), doubt: p.doubt, reads: p.reads, seen: p.seen, two: !!p.two }; };
const already = (job, o, ft) => job.marks.some(m => m.layer === o.layer && m.type === o.type && typeOf(m).kind === 'symbol' && Math.hypot(m.pts[0][0] - o.pts[0][0], m.pts[0][1] - o.pts[0][1]) < 1.2 * ft);

function straight(p) { // ends of a run, made exactly level or plumb on the sheet when it is within 9 degrees
  let a = p[0], b = p[0], best = -1; for (const q of p) for (const r of p) { const d = Math.hypot(q.x - r.x, q.y - r.y); if (d > best) { best = d; a = q; b = r; } }
  const ang = Math.abs(Math.atan2(b.y - a.y, b.x - a.x)) * 180 / Math.PI, w = q => 1 / q.give ** 2, avg = k => p.reduce((s, q) => s + q[k] * w(q), 0) / p.reduce((s, q) => s + w(q), 0);
  if (Math.min(ang, 180 - ang) < 9) { const y = avg('y'); return { a: [a.x, y], b: [b.x, y] }; } if (Math.abs(ang - 90) < 9) { const x = avg('x'); return { a: [x, a.y], b: [x, b.y] }; } return { a: [a.x, a.y], b: [b.x, b.y] };
}
function sameLine(A, B) {
  const d = [A.b[0] - A.a[0], A.b[1] - A.a[1]], L = Math.hypot(...d) || 1, u = [d[0] / L, d[1] / L], e = [B.b[0] - B.a[0], B.b[1] - B.a[1]], M = Math.hypot(...e) || 1; if (Math.abs(u[0] * e[1] - u[1] * e[0]) / M > .17) return null;
  const off = q => (q[0] - A.a[0]) * -u[1] + (q[1] - A.a[1]) * u[0], along = q => (q[0] - A.a[0]) * u[0] + (q[1] - A.a[1]) * u[1], gap = (off(B.a) + off(B.b)) / 2; if (Math.abs(gap) > Math.max(.8, .8 * Math.hypot(A.give, B.give))) return null;
  const t = [along(B.a), along(B.b)], lo = Math.min(...t), hi = Math.max(...t); if (lo > L + 4 || hi < -4) return null;
  const s = gap * A.give ** 2 / (A.give ** 2 + B.give ** 2), at = v => [A.a[0] + u[0] * v - u[1] * s, A.a[1] + u[1] * v + u[0] * s]; return { a: at(Math.min(0, lo)), b: at(Math.max(L, hi)) };
}
export { wrap };
