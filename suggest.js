// Turns what Claude saw in the photos into suggested marks on the plan. Pure logic, no screen and no network.
// Nothing here reaches the export: a suggestion becomes a mark only when the person adds it.
import { LAYERS, typeOf } from './layers.js';
import { SHOTS, keysOf, shotOf, aimed, faced, setOf } from './camera.js';
import { runOf, meetUp, piecesOf } from './pipe.js';
import { lock, settleAll, topsOf, place, rayOf, focalOf, wrap } from './locate.js';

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

// ---------- the walls on the plan ----------
// In feet with y up, like everything that is measured here: { id, i: 0 when it is at x = v or 1 when it is at y = v, v, lo, hi, a, b, n: which way the room is }
let faces = { of: null, ft: 0, list: [], corners: [] };
export function facesOf(job) {
  const W = job.walls, ft = job.scale; if (faces.of === W && faces.ft === ft) return faces; const f1 = v => v / ft;
  return faces = { of: W, ft, list: (W?.faces || []).map(([k, v, a, b, open], id) => k ? { id, i: 1, v: -v / ft, lo: f1(a), hi: f1(b), a: [f1(a), -v / ft], b: [f1(b), -v / ft], n: [0, -open] } : { id, i: 0, v: f1(v), lo: -b / ft, hi: -a / ft, a: [f1(v), -a / ft], b: [f1(v), -b / ft], n: [open, 0] }), corners: (W?.corners || []).map(([x, y, p, q, inner]) => ({ at: [f1(x), -y / ft], n: [p, 0], m: [0, -q], inner: !!inner })) };
}
// The ones a photo from this spot could show, nearest first. The four sides of the room are added where the plan has no wall line there.
function wallsNear(job, s, r) {
  const F = facesOf(job), ft = job.scale, x = s.x / ft, y = -s.y / ft; if (!F.list.length) return null; const far = f => Math.hypot(f.i ? Math.max(f.lo - x, 0, x - f.hi) : x - f.v, f.i ? y - f.v : Math.max(f.lo - y, 0, y - f.hi)), near = (l, d, n) => l.map(o => [d(o), o]).filter(([d]) => d < 45).sort((a, b) => a[0] - b[0]).slice(0, n).map(([, o]) => o), ahead = f => ([x, y][f.i] - f.v) * f.n[f.i] > -3;
  return { walls: [...near(F.list.filter(ahead), far, 36), ...sidesOf(job, r)], corners: near(F.corners, c => Math.hypot(c.at[0] - x, c.at[1] - y), 36) };
}
function sidesOf(job, r) { // the sides of a room as faces, without the ones the plan already has a wall line for
  if (!r) return []; const ft = job.scale, [x0, x1, y0, y1] = [r.x0 / ft, r.x1 / ft, -r.y1 / ft, -r.y0 / ft], F = facesOf(job).list; return [{ i: 0, v: x0, lo: y0, hi: y1, n: [1, 0] }, { i: 0, v: x1, lo: y0, hi: y1, n: [-1, 0] }, { i: 1, v: y0, lo: x0, hi: x1, n: [0, 1] }, { i: 1, v: y1, lo: x0, hi: x1, n: [0, -1] }].filter(f => !F.some(o => o.i === f.i && o.n[f.i] === f.n[f.i] && Math.abs(o.v - f.v) < .8 && Math.min(o.hi, f.hi) - Math.max(o.lo, f.lo) > .3 * (f.hi - f.lo))).map(f => ({ ...f, a: f.i ? [f.lo, f.v] : [f.v, f.lo], b: f.i ? [f.hi, f.v] : [f.v, f.hi] }));
}
// The plan has its walls as exact lines, so a distance counted off the ceiling tiles from the wall beside a thing is the best measure there is of where it sits.
// t.e.walls: [[side, feet]]: the wall is on that side of it as the sheet reads. known: where it is as far as anything else can tell, [[x, y, give in feet]].
// The wall that is meant is the one that fits all of those. When two walls fit about as well, none is used.
const SIDES = { left: [0, -1], right: [0, 1], top: [1, 1], bottom: [1, -1] };
function tiesOf(job, t, known) {
  if (!known.length || !t.e.walls?.length) return []; const now = known.reduce((a, b) => b[2] < a[2] ? b : a), room = t.lead && roomOf(job, t.lead.st.s), F = [...facesOf(job).list, ...sidesOf(job, room)], slack = Math.max(.5, .6 * now[2]), out = []; for (const [side, feet] of t.e.walls) {
    const [i, way] = SIDES[side], sd = .3 + .08 * feet, all = F.filter(f => f.i === i && f.n[i] === -way && now[1 - i] > f.lo - slack && now[1 - i] < f.hi + slack).map(f => { const v = f.v - way * feet; return { f, v, miss: Math.hypot(...known.map(p => (v - p[i]) / Math.hypot(Math.max(.7, p[2]), sd))) }; }).sort((a, b) => a.miss - b.miss), best = all[0], next = best && all.find(c => Math.abs(c.v - best.v) > .8);
    if (best && best.miss < 3 && !(next && next.miss < best.miss + .8) && !out.some(o => o.f === best.f)) out.push({ i, v: best.v, sd, f: best.f, feet });
  } return out;
}
// Something mounted on a wall: its sight line crosses every wall behind it, and the crossing nearest to where Claude put it is the place.
// The walls that count are the ones whose top shows in the same photo, and the ones on the side Claude says it is mounted on.
function mountedOn(job, t) {
  const v = t.lead, L = v.st.L, told = t.at ? [[...t.at, t.sdAt]] : []; if (L.blind) return tiesOf(job, t, told);
  const d = rayOf(L.views[v.i], v.uv), said = (t.e.walls || []).filter(([, feet]) => feet < .6).map(([side]) => SIDES[side]), faces = (f, [i, way]) => f.i === i && f.n[i] === -way, seen = topsOf(L).filter(o => o.photo === v.i).map(o => o.wall), all = [...new Set([...seen, ...facesOf(job).list.filter(f => said.some(s => faces(f, s)))])].flatMap(f => {
    const u = (f.v - L.cam[f.i]) / d[f.i], p = [L.cam[0] + d[0] * u, L.cam[1] + d[1] * u], z = d[2] * u; if (!(u > 0) || (L.cam[f.i] - f.v) * f.n[f.i] < 0 || p[1 - f.i] < f.lo - 1 || p[1 - f.i] > f.hi + 1 || z > L.H + .3 || z < -EYE - .5) return [];
    return [{ f, p, miss: (t.at ? Math.hypot(p[0] - t.at[0], p[1] - t.at[1]) / t.sdAt : u / 10) + (seen.includes(f) ? 0 : .3) + (said.length && !said.some(s => faces(f, s)) ? 1 : 0) }];
  }).sort((a, b) => a.miss - b.miss), best = all[0]; if (!best || best.miss > 3) return tiesOf(job, t, told);
  return [{ i: best.f.i, v: best.f.v, sd: .35, f: best.f, feet: 0 }, ...tiesOf(job, { ...t, e: { walls: (t.e.walls || []).filter(([, feet]) => feet >= .6) } }, [[...best.p, .8]]).filter(o => o.i !== best.f.i)];
}
// Nothing on a ceiling sits on top of a wall that goes up to it. When the measuring says so it is off by a little, so the thing goes to the side it was seen from.
function offWalls(at, cams, tops, tied) {
  const p = [at.x, at.y]; let moved = 0; for (const { wall: f, lo, hi } of tops) { const d = (p[f.i] - f.v) * f.n[f.i]; if (d > .35 || d < -1 || p[1 - f.i] < lo - .3 || p[1 - f.i] > hi + .3 || tied.some(o => o.f === f && d > 0) || !cams.every(c => (c[f.i] - f.v) * f.n[f.i] > .3)) continue; moved = Math.max(moved, .5 - d); p[f.i] = f.v + .5 * f.n[f.i]; }
  return moved ? { ...at, x: p[0], y: p[1], give: Math.max(at.give, moved, .75) } : at;
}

/* Photos taken in one go share one unknown: which way the person faced. Each such set is a station.
   The phone notes its own angles while the person just takes photos. A photo without them is a station by itself.
   Claude says which photos were taken above a ceiling, looking down at the pipe. Those are stations of their own, and nothing in them is at the ceiling. */
export const isAbove = (s, k) => !!s.found?.[k]?.above;
function stationsOf(s) {
  const sets = new Map(), one = keysOf(s)[0] && setOf(s, keysOf(s)[0]); for (const k of keysOf(s)) { const id = setOf(s, k) + (isAbove(s, k) ? ' above' : ''); if (!sets.has(id)) sets.set(id, []); sets.get(id).push(k); }
  return [...sets].map(([id, keys]) => ({ s, keys, above: isAbove(s, keys[0]), first: setOf(s, keys[0]) === one }));
}
const OVER = 4; // a person looking over a ceiling holds the phone about 4 ft above the pipe
const turnOf = (s, k) => shotOf(s, k).turn ?? SHOTS[k]?.turn ?? 0;

function lockStation(job, { s, keys, first, above }, marks = [], rails = [], loose = null) { // loose: { heads: [[x, y]], rings: [{ i, uv }] }, drops that still have to be matched to a sprinkler
  const ft = job.scale, r = above ? null : roomOf(job, s), W = above ? null : wallsNear(job, s, r), H = above ? -OVER : heightAt(job, s) - EYE, told = k => job.cross?.photos?.[s.id + '.' + k] ?? (s.found?.[k]?.faces != null ? { faces: s.found[k].faces, sure: s.found[k].facesSure } : undefined); // from comparing the photos, or from the one photo and the plan
  // Which way: the person's arrow, or else what Claude read from comparing the photos, or else every direction is tried
  let head = s.dir, sdHead = 12, reach = 32, blind = false;
  if (!(first && faced(s))) { let x = 0, y = 0; for (const k of keys) { const c = told(k); if (c?.faces == null) continue; const a = (c.faces - turnOf(s, k)) * Math.PI / 180, w = Math.max(.1, (c.sure ?? 50) / 100); x += w * Math.sin(a); y += w * Math.cos(a); } if (x || y) { head = Math.atan2(x, y) * 180 / Math.PI; sdHead = 18; reach = 80; } else { sdHead = 90; reach = 180; blind = true; } }
  const photos = keys.map(k => {
    const p = shotOf(s, k), has = aimed(p), side = (p.turn90 || 0) % 180 !== 0, w = side ? p.h : p.w, h = side ? p.w : p.h, f = s.found?.[k] || {}, c = told(k);
    // photos are always shown to Claude upright, so only the leftover roll counts
    return { w, h, f: focalOf(w, h, p.mm || 25.5), head: head + turnOf(s, k), tilt: has ? p.tilt : c?.tilt ?? (k[0] === 'x' ? 20 : 35), roll: has && p.roll != null ? p.roll - 90 * Math.round(p.roll / 90) : 0, guess: !has, sdTilt: c?.tilt != null ? 10 : 18, sdTurn: k[0] === 'x' ? 2 : 25, ...(above ? { corners: [], edges: [], columns: [], drops: (loose?.rings || []).filter(r => r.i === keys.indexOf(k)).map(r => r.uv) } : { corners: f.corners || [], edges: f.edges || [], columns: f.columns || [] }) };
  });
  const L = lock({ cam: [s.x / ft, -s.y / ft], H, photos, marks, rails, heads: loose?.heads || [], reach, sdHead, room: r && { x0: r.x0 / ft, x1: r.x1 / ft, y0: -r.y1 / ft, y1: -r.y0 / ft }, walls: W?.walls, corners: W?.corners, columns: above ? [] : columnsNear(job, s).map(c => [c[0] / ft, -c[1] / ft]), sdF: keys.some(k => shotOf(s, k).mm) ? .03 : .08, sdH: above ? 2 : .45, ...(above && { sdCam: 2 }) });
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
let kept = { key: '', stations: [], over: [], T: [] };
const keyOf = job => JSON.stringify([job.scale, job.ceil, job.rooms, job.walls?.faces, columnsOf(job), job.cross, job.spots.map(s => [s.id, s.x, s.y, s.dir, s.faced, s.ceil, s.shots, s.extra, s.found])]);
function settle(job) {
  const key = keyOf(job); if (kept.key === key) { for (const st of [...kept.stations, ...kept.over]) st.s = job.spots.find(s => s.id === st.s.id); return kept; }
  const cross = job.cross || {}, stations = [], over = []; for (const s of job.spots) if (s.found && !lacks(job, s)) for (const st of stationsOf(s)) if (st.keys.some(k => s.found[k])) (st.above ? over : stations).push({ ...st, L: lockStation(job, st) });
  for (const r of job.rooms || []) { // a guessed room has to fit the corners seen in the photos, or it is dropped
    if (!r.guess || r.bad) continue; const mine = stations.filter(st => roomOf(job, st.s) === r), seen = mine.reduce((n, st) => n + st.L.seen, 0), fit = mine.reduce((n, st) => n + st.L.tied, 0); if (seen >= 4 && fit < seen * .4) { r.bad = true; for (const st of mine) st.L = lockStation(job, st); }
  }
  const T = cross.list ? solveList(job, stations, over) : [];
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
  kept = { key: keyOf(job), stations, over, T }; return kept;
}

/* When Claude has made its one list of real things (compare.js), the list says what is real and how many there are. Only the places are worked out here.
   Each single thing on the list becomes { e: the entry, sights: [{ key, st, L, i, uv, it }], x, y, give, miss } in feet. All photos and all things are solved together. */
function solveList(job, stations, over) {
  const ft = job.scale, T = job.cross.list.filter(e => e.kind === 'symbol').map(e => {
    const see = list => e.keys.map(key => { const [sid, k, c] = key.split('.'), st = list.find(t => t.s.id === sid && t.keys.includes(k)), it = st?.s.found[k]?.items[+c.slice(1)]; return it && { key, k, st, i: st.keys.indexOf(k), uv: it.uv, it }; }).filter(Boolean), sights = see(stations), high = see(over), at = e.at && [e.at[0] / ft, -e.at[1] / ft]; if (!sights.length) return { e, sights, high, at, lead: high[0] && high.reduce((a, b) => b.it.sure > a.it.sure ? b : a) };
    const lead = sights.reduce((a, b) => b.it.sure > a.it.sure ? b : a), [drop, sdDrop] = dropOf(e.what, lead.it.on, lead.st.L.H); return { e, sights, high, lead, drop, sdDrop: Math.max(.15, sdDrop), at, sdAt: Math.max(1.5, e.within ?? 4) * 1.2 };
  });
  // Where each thing starts out: Claude's place on the plan, made better by the distances it counted from the walls there
  for (const t of T) if (t.at && t.sights.length) { t.ties = tiesOf(job, t, [[...t.at, t.sdAt]]); const p = [...t.at], sd = [t.sdAt, t.sdAt]; for (const o of t.ties) { p[o.i] = o.v; sd[o.i] = Math.max(.6, 1.3 * o.sd); } t.put = [...p, Math.hypot(...sd) / Math.SQRT2]; }
  const sighted = (t, not) => { const seen = t.sights.filter(v => v.st !== not && !v.st.L.blind).map(v => { const p = place(v.st.L, v.i, v.uv, { below: Math.min(t.drop, v.st.L.H * .5) }); return p && { L: v.st.L, i: v.i, uv: v.uv, x: p.x, y: p.y, give: p.give }; }).filter(Boolean); return seen.length ? seen.length > 1 && meeting(seen, t.e.what, t.lead.it.on) || seen.reduce((a, b) => b.give < a.give ? b : a) : null; }; // from the photos alone
  const guess = (t, not) => { const p = sighted(t, not); if (!p) return t.put || null; return t.put && t.put[2] < p.give ? t.put : [p.x, p.y, Math.max(p.give, .5)]; };
  const marks = (st, from) => T.flatMap(t => { const mine = t.sights.filter(v => v.st === st), p = mine.length && from(t); return p ? mine.map(v => ({ i: v.i, uv: v.uv, p: [p[0], p[1]], drop: t.drop, sd: p[2] })) : []; });
  for (const st of stations) { const m = marks(st, t => t.put); if (m.length) st.L = lockStation(job, st, m); }
  for (const st of stations) if (st.L.blind) { const m = marks(st, t => guess(t, st)); if (m.length > 1) st.L = lockStation(job, st, m); } // facing not known yet: turn it until it agrees with what the other spots saw
  const solve = () => { const Ls = stations.filter(st => !st.L.blind).map(st => st.L), live = []; for (const t of T) { t.sights.forEach(v => { v.L = v.st.L; }); const all = t.sights.filter(v => !v.L.blind), p = all.length && guess(t); delete t.x; if (p) live.push(Object.assign(t, { all: t.all || t.sights, sights: all, p })); } if (!live.length) return 0; const cost = settleAll(Ls, live); for (const t of live) t.used = t.sights; for (const t of T) if (t.all) t.sights = t.all; return cost; };
  let cost = solve(); // a spot that still disagrees with the others may have started out facing the wrong way: try it again from what the others say
  for (const st of stations) {
    const miss = T.flatMap(t => (t.used || []).flatMap((v, n) => v.st === st && t.used.length > 1 ? [t.miss[n]] : [])).sort((a, b) => a - b); if (!miss.length || miss[miss.length >> 1] < 3) continue;
    const was = stations.map(o => ({ ...o.L })), m = marks(st, t => guess(t, st)); if (!m.length) continue; st.L = lockStation(job, { ...st, first: false }, m); const now = solve(); if (now < cost * .97) cost = now; else { stations.forEach((o, n) => { o.L = was[n]; }); solve(); }
  }
  // Then the distances Claude counted from the walls. They move the things, that moves the photos, and a second look makes sure each one is still about the same wall.
  for (let n = 0, was = ''; n < 3; n++) { for (const t of T) { if (t.x == null) { t.ties = []; continue; } if (t.lead.it.on === 'wall') { t.ties = mountedOn(job, t); continue; } const p = sighted(t); t.ties = tiesOf(job, t, [p && [p.x, p.y, p.give], t.at && [...t.at, t.sdAt]].filter(Boolean)); } const now = JSON.stringify(T.map(t => t.ties.map(o => [o.i, o.v]))); if (now === was || !n && !T.some(t => t.ties.length)) break; was = now; solve(); }
  // Above the ceiling: a drop goes straight down to its sprinkler, so the sprinklers found from below say where these photos were taken from. Then the pipe itself can be measured.
  for (const st of over) {
    const m = T.flatMap(t => t.x == null ? [] : t.high.filter(v => v.st === st && v.it.what.startsWith('sprinkler.')).map(v => ({ i: v.i, uv: v.uv, p: [t.x, t.y], drop: 0, sd: Math.max(.5, .7 * t.give), of: t }))); const mine = new Set(m.map(o => o.of)), free = T.filter(t => t.x != null && t.sights.length && t.e.what === 'sprinkler.head' && !mine.has(t)), rings = T.flatMap(t => t.x == null && !t.sights.length && t.e.what === 'sprinkler.head' ? t.high.filter(v => v.st === st && v.it.what.startsWith('sprinkler.')).map(v => ({ i: v.i, uv: v.uv, t })) : []);
    st.marks = m; st.loose = rings.length && rings.length + m.length > 1 && free.length ? { heads: free.map(t => [t.x, t.y]), rings } : null; if (m.length || st.loose) st.L = lockStation(job, st, m, [], st.loose);
    // The drops fit the sprinklers below in only one way, so that also says which drop is which
    st.fits = st.loose && !st.L.unsure ? st.L.pairs.filter(p => p.kind === 'head').map(p => ({ d: rings.find(r => r.uv === p.data).t, h: free[p.k] })) : []; st.tied = mine.size + new Set(st.fits.map(f => f.h)).size;
  }
  // A branch line with a row of sprinklers on it is in a known place, so where it runs through a photo corrects the photo once more
  if (over.length) { const rows = runsOf(job, [...stations, ...over], T).lines.filter(l => l.r && l.e.what === 'sprinkler.branch' && l.r.row.length && !l.r.arms.length); for (const st of over) {
    const rails = rows.flatMap(({ vs, r }) => { const w = r.row.map(p => 1 / Math.max(.6, p.h.give) ** 2), W = w.reduce((a, b) => a + b, 0), off = r.row.reduce((s, p, i) => s + p.v * w[i], 0) / W, at = t => [r.u[0] * t + r.n[0] * off, r.u[1] * t + r.n[1] * off]; return vs.filter(v => v.st === st).map(v => ({ i: v.i, uv: [v.it.pts[0], v.it.pts.at(-1)], line: [at(-300), at(300)], sd: Math.max(r.row.length > 1 ? .5 : 1, 1 / Math.sqrt(W)) })); }); if (rails.length) { st.L = lockStation(job, st, st.marks, rails, st.loose); st.tied += rails.length; }
    if (st.tied) for (const t of T) if (t.x == null && !t.sights.length) for (const v of t.high) if (v.st === st && v.it.what.startsWith('sprinkler.')) { const p = place(st.L, v.i, v.uv, { room: null }), g = p && Math.max(p.give, 1); if (p && g < (t.flat?.give ?? 6)) t.flat = { x: p.x, y: p.y, give: g }; }
  } }
  return T;
}
// Where everything on the list is so far, on the sheet, for the next photos to be matched to
export function placesSoFar(job) { const ft = job.scale, out = new Map(); for (const t of settle(job).T) { const p = t.x != null ? [t.x, t.y] : t.flat ? [t.flat.x, t.flat.y] : t.at; if (p) out.set(t.e, [p[0] * ft, -p[1] * ft]); } return out; }
// A sprinkler seen only from above, as a drop, is one that was found from below, when there is one close enough: [[entry from below, entry from above, how sure]].
// Sprinklers go first. What Claude calls a drop is usually the feed from a larger main, so it only joins a sprinkler it is right on top of.
export function looseDrops(job) {
  const { T } = settle(job), photo = k => k.split('.').slice(0, 2).join('.'), heads = T.filter(t => t.sights.length && t.x != null && t.e.what === 'sprinkler.head'), loose = T.filter(t => !t.sights.length && t.high?.length && ['sprinkler.head', 'sprinkler.drop'].includes(t.e.what)).map(d => ({ d, p: d.flat || d.at && { x: d.at[0], y: d.at[1], give: Math.max(2, d.e.within ?? 4) } })).filter(o => o.p), used = new Set(), out = [], shots = new Map(heads.map(h => [h, new Set(h.e.keys.map(photo))]));
  const pass = (list, reach, sure) => { const pairs = []; for (const { d, p } of list) if (!used.has(d)) for (const h of heads) { const far = Math.hypot(p.x - h.x, p.y - h.y); if (far < reach(p, h) && !d.e.keys.some(k => shots.get(h).has(photo(k)))) pairs.push([far, h, d]); } for (const [, h, d] of pairs.sort((a, b) => a[0] - b[0])) { if (used.has(d) || d.e.keys.some(k => shots.get(h).has(photo(k)))) continue; used.add(d); d.e.keys.forEach(k => shots.get(h).add(photo(k))); out.push([h.e, d.e, sure]); } };
  // First by how the drops in the photos line up with the sprinklers below, then by where Claude judged them to be
  const votes = new Map(); for (const st of kept.over) for (const f of st.fits || []) { const v = votes.get(f.d) || votes.set(f.d, new Map()).get(f.d); v.set(f.h, (v.get(f.h) || 0) + 1); } for (const [d, v] of votes) { const [h, n] = [...v].sort((a, b) => b[1] - a[1])[0]; if (n * 2 <= [...v.values()].reduce((a, b) => a + b, 0) || d.e.keys.some(k => shots.get(h)?.has(photo(k)))) continue; used.add(d); d.e.keys.forEach(k => shots.get(h).add(photo(k))); out.push([h.e, d.e, true]); }
  const own = loose.filter(o => o.d.e.what === 'sprinkler.head'); pass(own, (p, h) => Math.min(4.5, 1.6 * Math.hypot(p.give, h.give, 1)), true); pass(own, () => 6, false); pass(loose.filter(o => o.d.e.what === 'sprinkler.drop'), () => 1.5, true); return out;
}
// Pairs that Claude should look at once more: two entries of one kind that could be the same thing, a sighting that does not fit its entry, and rings that were left off the list
export function doubtful(job) {
  const { T } = settle(job), c = job.cross, out = [], // things seen only from above a ceiling cannot be measured against each other, so they are left as Claude sorted them
    apart = new Set((c.apart || []).flatMap(([a, b]) => [a + '|' + b, b + '|' + a])), photo = k => k.split('.').slice(0, 2).join('.'), best = t => t.sights.reduce((a, b) => (b.it.wide || 0) + b.it.sure / 1e3 > (a.it.wide || 0) + a.it.sure / 1e3 ? b : a), live = T.filter(t => t.x != null);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j]; if (a.e.what !== b.e.what || a.sights.some(v => b.sights.some(w => photo(v.key) === photo(w.key) || apart.has(v.key + '|' + w.key)))) continue; // one photo shows both, so they are two
    const far = Math.hypot(a.x - b.x, a.y - b.y); if (far < Math.min(9, Math.max(3, 1.6 * Math.hypot(a.give, b.give)))) out.push({ sort: 'twins', what: a.e.what, a: best(a).key, b: best(b).key, far });
  }
  for (const t of live) if (t.used.length > 1) t.used.forEach((v, n) => { const lead = best({ sights: t.used.filter(w => w !== v) }); if (t.miss[n] > 2.5 && t.miss[n] === Math.max(...t.miss) && !apart.has(v.key + '|' + lead.key)) out.push({ sort: 'odd', what: t.e.what, a: lead.key, b: v.key, far: null, miss: t.miss[n] }); }); // tried on real photos: 19 of 20 right matches stay under 2, most wrong ones go over
  for (const key of c.left || []) { const [sid, k, n] = key.split('.'); if (n[0] !== 'i') continue; const s = job.spots.find(s => s.id === sid), it = s?.found?.[k]?.items[+n.slice(1)]; if (!it) continue; const near = T.filter(t => t.sights.length && t.e.what === it.what && !t.sights.some(v => photo(v.key) === photo(key))); if (near.length) { const st = kept.stations.find(o => o.s.id === sid && o.keys.includes(k)), p = st && !st.L.blind && place(st.L, st.keys.indexOf(k), it.uv), d = t => p && t.x != null ? Math.hypot(p.x - t.x, p.y - t.y) : 99, t = near.reduce((a, b) => d(b) < d(a) ? b : a); out.push({ sort: 'left', what: it.what, a: best(t).key, b: key, far: d(t) < 99 ? d(t) : null }); } }
  const rank = { left: 0, odd: 1, twins: 2 }; return out.sort((a, b) => rank[a.sort] - rank[b.sort] || (b.miss ?? 0) - (a.miss ?? 0) || (a.far ?? 0) - (b.far ?? 0));
}
// Long things: one run for each entry, from every photo that shows it, the sprinklers it feeds, and where Claude says it is
function runsOf(job, every, T) {
  const ft = job.scale || 1, c = job.cross;
  const tracesOf = (e, set) => e.keys.map(key => { const [sid, k, n] = key.split('.'), st = every.find(o => o.s.id === sid && o.keys.includes(k)), it = st?.s.found[k]?.[set]?.[+n.slice(1)]; return it && { key, k, st, it, i: st.keys.indexOf(k) }; }).filter(Boolean), flat = v => v.st.above ? !v.st.tied : v.st.L.blind, onto = v => v.it.pts.map(q => place(v.st.L, v.i, q, v.st.above ? { room: null } : {})).filter(q => q && q.away < 90), toFeet = e => e.at && e.at.map(p => [p[0] / ft, -p[1] / ft]);
  const lines = []; for (const e of c.list.filter(e => e.kind === 'line')) {
    const vs = tracesOf(e, 'runs'); if (!vs.length) continue; const told = toFeet(e), chord = told && told.length > 2 && [told.at(-1)[0] - told[0][0], told.at(-1)[1] - told[0][1]], bent = chord && Math.max(...told.map(p => Math.abs((p[0] - told[0][0]) * chord[1] - (p[1] - told[0][1]) * chord[0]) / (Math.hypot(...chord) || 1))) > 2.5;
    const traces = vs.flatMap(v => { if (flat(v)) return []; const all = onto(v), near = all.filter(q => q.give < 5), p = near.length > 1 ? near : all; if (p.length < 2) return []; const s = straight(p), at = e => p.reduce((a, b) => Math.hypot(b.x - e[0], b.y - e[1]) < Math.hypot(a.x - e[0], a.y - e[1]) ? b : a).give; return [{ ...s, ends: [at(s.a), at(s.b)], give: Math.max(.5, 1.2 / Math.sqrt(p.reduce((s, q) => s + 1 / q.give ** 2, 0))) }]; }), side = new Set((e.arms || []).map(key => T.find(t => t.e.keys.includes(key)))), heads = (e.serves || []).map(key => T.find(t => t.e.keys.includes(key))).filter((t, i, l) => t?.x != null && l.indexOf(t) === i).map(t => ({ x: t.x, y: t.y, give: t.give, side: side.has(t), t }));
    lines.push({ e, vs, bent, told, r: bent ? null : runOf({ told, solid: e.solid, within: e.within ?? 4, traces, heads }) });
  }
  return { lines, tracesOf, onto, toFeet };
}
// The same pipe can be listed twice when a survey is sorted in parts. A sprinkler hangs from one branch line, so two lines that feed the same one are one line. So are two that lie on top of each other or follow on. Lines that feed different sprinklers can be only a few feet apart.
export function sameRuns(job) {
  const { stations, over, T } = settle(job), { lines } = runsOf(job, [...stations, ...over], T), c = job.cross, photos = e => new Set(e.keys.map(k => k.split('.').slice(0, 2).join('.'))), of = k => c.list.find(e => e.keys.includes(k)), out = [];
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const A = lines[i], B = lines[j]; if (A.e.what !== B.e.what) continue; const fedA = (A.e.serves || []).map(of).filter(Boolean), fed = (B.e.serves || []).map(of).some(e => e && fedA.includes(e)), pa = photos(A.e), both = [...photos(B.e)].some(p => pa.has(p));
    let near = false; if (A.r && B.r && Math.abs(A.r.u[0] * B.r.u[1] - A.r.u[1] * B.r.u[0]) < .2) { const q = B.r.at((B.r.lo + B.r.hi) / 2), off = Math.abs(q[0] * A.r.n[0] + q[1] * A.r.n[1] - A.r.off), s = [B.r.at(B.r.lo), B.r.at(B.r.hi)].map(p => p[0] * A.r.u[0] + p[1] * A.r.u[1]).sort((x, y) => x - y), gap = Math.max(s[0] - A.r.hi, A.r.lo - s[1]); const apart = fedA.length && (B.e.serves || []).map(of).filter(Boolean).length && !fed; near = off < (apart ? 1 : Math.min(2, Math.max(1.2, .6 * (A.r.give + B.r.give)))) && gap < 6; } if (A.r && B.r && fed && !near) { const q = B.r.at((B.r.lo + B.r.hi) / 2), off = Math.abs(q[0] * A.r.n[0] + q[1] * A.r.n[1] - A.r.off); near = off < 6 && Math.abs(A.r.u[0] * B.r.u[1] - A.r.u[1] * B.r.u[0]) < .35; }
    if (near && !(both && !fed)) out.push([A.e, B.e]);
  } return out;
}
// The marks for a job with a list: one for each real thing
function listed(job, stations, over, T) {
  const ft = job.scale || 1, spots = new Map(), out = [], c = job.cross, every = [...stations, ...over], done = new Set(Object.keys(job.decided || {})), lost = (key, what, blind) => { const [sid, k] = key.split('.'), s = spots.get(sid); if (s) { s.far++; s.lost.push({ k, what, blind }); } };
  for (const s of job.spots) { const mine = every.filter(st => st.s === s); if (!mine.length) continue; const all = { ...mine.reduce((a, b) => b.keys.length > a.keys.length ? b : a).L, far: 0, lost: [], blind: mine.some(st => !st.above && st.L.blind), ways: {} }; spots.set(s.id, all); for (const { L, keys } of mine) if (!L.blind) keys.forEach((k, i) => { all.ways[k] = Math.round((Math.atan2(L.views[i].F[0], L.views[i].F[1]) * 180 / Math.PI + 360) % 360); }); }
  const seenOf = (v, line) => ({ spot: v.st.s.id, k: v.k, uv: v.uv || mid(v.it.pts), line: line && v.it.pts }), sureOf = (e, vs) => Math.min(99, Math.round(Math.max(...vs.map(v => v.it.sure)) * .6 + e.sure * .4) + (new Set(vs.map(v => v.st)).size > 1 ? 5 : 0)), doubtOf = (e, vs) => e.doubt || (vs.every(v => v.it.doubt) ? vs[0].it.doubt : '') || (/may be two|could be two/i.test(e.note) ? 'This may be two.' : '');
  const tops = [...stations.filter(st => !st.L.blind).flatMap(st => topsOf(st.L)), ...T.flatMap(t => (t.ties || []).filter(o => o.f.id != null).map(o => ({ wall: o.f, lo: [t.x, t.y][1 - o.i] - 1, hi: [t.x, t.y][1 - o.i] + 1 })))]; // walls that are known to go up to the ceiling
  const make = (e, vs, line, more) => out.push({ ...tidy({ keys: e.keys, what: e.what, sure: sureOf(e, vs), doubt: '', reads: e.reads || vs.map(v => v.it.reads).find(Boolean) || '', seen: vs.map(v => seenOf(v, line)), two: new Set(vs.map(v => v.st)).size > 1, ...more }), note: e.note.replace(/\.$/, ''), high: more.high ?? null, wall: more.wall, alone: more.alone, over: more.over, serves: e.serves });
  for (const t of T) {
    const { e, sights: vs, high = [], lead } = t; if (!lead) continue; let doubt = doubtOf(e, [...vs, ...high]);
    if (!vs.length) { // seen only from above a ceiling: measured on the level of the pipe when it is part of it, or else where Claude judged it to be
      const judged = t.at && { x: t.at[0], y: t.at[1], give: Math.max(2, e.within ?? 4) }, p = t.flat && (!judged || t.flat.give < judged.give) ? t.flat : judged; if (!p) { for (const v of high) lost(v.key, e.what, false); continue; } make(e, [lead, ...high.filter(v => v !== lead)], false, { give: p.give, over: true, doubt: doubt || (p.give > 5 ? 'Its place is rough.' : '') }); out.at(-1).pts = [[p.x, p.y]]; continue; }
    const hangs = lead.it.on === 'hanging' || e.what === 'mech.fan', wall = !hangs && lead.it.on === 'wall', from = new Set(vs.map(v => v.st)).size, order = [lead, ...vs.filter(v => v !== lead), ...high], ceil = heightAt(job, lead.st.s); let at = t.x != null ? { x: t.x, y: t.y, give: t.give } : null;
    if (!at && t.at) at = { x: t.at[0], y: t.at[1], give: Math.max(4, e.within) }; if (!at) { for (const v of vs) lost(v.key, e.what, v.st.L.blind); continue; }
    if (wall && from < 2 && t.x != null && !t.ties?.length) { const p = place(lead.st.L, lead.i, lead.uv); if (p && p.on !== 'ceiling' && (!t.at || Math.hypot(p.x - t.at[0], p.y - t.at[1]) < Math.max(3, e.within ?? 4))) at = { x: p.x, y: p.y, give: Math.max(at.give, p.give) }; else if (t.at && (e.within ?? 4) < at.give) at = { x: t.at[0], y: t.at[1], give: e.within }; } // follow the sight line to the wall of the room, unless Claude says it is on a wall inside it
    const rooms = [...new Set(vs.map(v => roomOf(job, v.st.s)))], r = !wall && rooms.length === 1 && rooms[0]; if (r) { const x = Math.min(Math.max(at.x, r.x0 / ft + .5), r.x1 / ft - .5), y = Math.min(Math.max(at.y, -r.y1 / ft + .5), -r.y0 / ft - .5), off = Math.hypot(x - at.x, y - at.y); if (off > 0 && off < 6) at = { x, y, give: Math.max(at.give, off + 1) }; } // seen only from inside one room, and just past its wall
    if (!wall && t.x != null) at = offWalls(at, vs.filter(v => !v.st.L.blind).map(v => v.st.L.cam), tops, t.ties || []);
    const odd = t.used?.length > 1 && t.used.some((v, n) => t.miss[n] > 5 && t.miss[n] * .009 * Math.hypot(t.x - v.L.cam[0], t.y - v.L.cam[1]) > Math.max(2, at.give)); if (odd) { at.give = Math.max(at.give, 3); doubt ||= 'The photos do not agree on where this is.'; } if (t.at && t.x != null && Math.hypot(at.x - t.at[0], at.y - t.at[1]) > Math.max(6, 3 * (e.within ?? 4))) { at.give = Math.max(at.give, 4); doubt ||= 'Claude and the measuring do not agree on where this is.'; } if (at.give > 3) doubt ||= 'Its place is rough.';
    make(e, order, false, { give: at.give, doubt, high: wall && t.x != null ? Math.max(1, ceil - t.low) : hangs && from > 1 && t.low ? ceil - t.low : null, wall, alone: hangs && from < 2 }); out.at(-1).pts = [[at.x, at.y]];
  }
  const { lines, tracesOf, onto, toFeet } = runsOf(job, every, T);
  const pipe = w => lines.filter(l => l.r && l.e.what === 'sprinkler.' + w); for (const m of pipe('main')) for (const b of pipe('branch')) { const fed = (m.e.serves || []).some(k => b.e.keys.includes(k)); if (fed || !m.e.serves?.length) b.met = meetUp(m.r, b.r, fed ? 15 : 8) || b.met; } for (const b of pipe('branch')) if (!b.met) for (const m of pipe('main')) if (meetUp(m.r, b.r, 6)) break; // every branch line starts at a main
  // Pipe over one room stays inside it
  for (const l of lines) if (l.r) { const inside = l.r.row.map(p => roomOf(job, { x: p.h.x * ft, y: -p.h.y * ft })).find(Boolean); if (inside) { const t = [[inside.x0, inside.y0], [inside.x1, inside.y1]].map(([x, y]) => [x / ft, -y / ft]), k = Math.abs(l.r.u[0]) > .99 ? 0 : Math.abs(l.r.u[1]) > .99 ? 1 : -1; if (k >= 0) { const [a, b] = [t[0][k], t[1][k]].map(v => v * Math.sign(l.r.u[k])).sort((p, q) => p - q); l.r.lo = Math.max(l.r.lo, a + .3); l.r.hi = Math.min(l.r.hi, b - .3); } } }
  // A sprinkler right under its branch line sits on it, when they are that close anyway. The line is known from all its sprinklers together. One that was measured from a wall that way stays where it is.
  for (const { e, r } of lines) if (r && e.what === 'sprinkler.branch') for (const { h, v } of r.row) { const d = r.off - v, o = out.find(o => o.keys === h.t.e.keys), i = Math.abs(r.n[1]) > .99 ? 1 : Math.abs(r.n[0]) > .99 ? 0 : -1; if (o && Math.abs(d) > .02 && Math.abs(d) < Math.max(.8, 1.2 * h.give) && !(h.t.ties || []).some(o => i < 0 || o.i === i)) o.pts = [[o.pts[0][0] + r.n[0] * d, o.pts[0][1] + r.n[1] * d]]; }
  for (const { e, vs, bent, told, r } of lines) {
    const parts = r ? piecesOf(r) : bent ? told.slice(1).reduce((l, p, i) => { const ok = e.solid?.[i] !== false; if (l.at(-1)?.solid === ok) l.at(-1).pts.push(p); else l.push({ pts: [told[i], p], solid: ok }); return l; }, []) : []; if (!parts.length || !r && !bent) { for (const v of vs) lost(v.key, e.what, false); continue; } if (Math.max(...parts.map(p => Math.hypot(p.pts.at(-1)[0] - p.pts[0][0], p.pts.at(-1)[1] - p.pts[0][1]))) < .8) continue;
    const size = p => Math.hypot(p.pts.at(-1)[0] - p.pts[0][0], p.pts.at(-1)[1] - p.pts[0][1]) + (p.solid ? 100 : 0), first = parts.reduce((a, b) => size(b) > size(a) ? b : a), give = r ? r.give : Math.max(1, e.within ?? 4);
    make(e, vs, true, { give, doubt: doubtOf(e, vs) || (give > 5 ? 'Its place is rough.' : '') }); Object.assign(out.at(-1), { pts: first.pts, dashed: !first.solid, more: [...parts.filter(p => p !== first).map(p => ({ pts: p.pts, solid: p.solid })), ...(r?.arms || []).map(a => ({ pts: [a.from, a.to], solid: false, arm: true }))] });
  }
  for (const e of c.list.filter(e => e.kind === 'area')) {
    const vs = tracesOf(e, 'areas'); if (!vs.length) continue; const parts = vs.flatMap(v => { if (v.st.above || v.st.L.blind) return []; const p = onto(v); return p.length < 3 ? [] : [{ p, give: Math.max(...p.map(q => q.give)) }]; }).sort((a, b) => a.give - b.give), told = toFeet(e); let pts = null, give = 99;
    if (parts.length) { const w = parts.map(o => 1 / Math.max(.5, o.give) ** 2), W = w.reduce((a, b) => a + b, 0), edge = f => parts.reduce((s, o, n) => s + f(o.p) * w[n], 0) / W, X = f => p => f(...p.map(q => q.x)), Y = f => p => f(...p.map(q => q.y)); pts = [[edge(X(Math.min)), edge(Y(Math.max))], [edge(X(Math.max)), edge(Y(Math.min))]]; give = parts[0].give; }
    if (told && (!pts || (e.within ?? 4) < give)) { pts = told; give = Math.max(1, e.within ?? 4); } if (!pts) { for (const v of vs) lost(v.key, e.what, v.st.L.blind); continue; } if (Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 1) continue;
    make(e, vs, true, { give, doubt: doubtOf(e, vs) || (give > 5 ? 'Its place is rough.' : '') }); out.at(-1).pts = pts;
  }
  const branches = out.filter(o => o.layer === 'sprinkler' && o.type === 'branch' && o.pts.length === 2 && !o.serves?.length); for (const o of out) if (o.layer === 'sprinkler' && o.type === 'head') { const [x, y] = o.pts[0]; let best = null; for (const l of branches) { const [a, b] = l.pts, dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1, t = ((x - a[0]) * dx + (y - a[1]) * dy) / n, off = Math.abs((x - a[0]) * dy - (y - a[1]) * dx) / n; if (l.give <= o.give && t > -4 && t < n + 4 && off < Math.max(1, o.give) && off < (best?.off ?? 9e9)) best = { off, at: [a[0] + dx / n * t, a[1] + dy / n * t] }; } if (best) o.pts = [best.at]; } // a sprinkler sits on its branch line, when Claude did not say which ones a line feeds
  const sheetOf = p => p.map(([x, y]) => [x * ft, -y * ft]), list = out.map(o => ({ ...o, pts: sheetOf(o.pts), ...(o.more && { more: o.more.map(m => ({ ...m, pts: sheetOf(m.pts) })) }) })).filter(o => !o.keys.some(k => done.has(k)) && !already(job, o, ft)), rank = o => { const l = LAYERS.findIndex(l => l.id === o.layer); return (o.doubt || o.sure < 60 ? 1e4 : 0) + l * 100 + LAYERS[l].types.findIndex(t => t.id === o.type); };
  return { list: list.sort((a, b) => rank(a) - rank(b) || b.sure - a.sure), spots, tops: [...new Set(tops.map(o => o.wall.id))].map(id => job.walls.faces[id]) };
}

/* All suggestions for a job, by discipline, with doubtful ones last. Each: { id, keys, layer, type, pts (sheet points), give (feet), sure (0-100), doubt, seen: [{ spot, k, uv }], high (feet above floor) }
   Also returns how each spot's position was worked out; far counts things it saw but could not place.
   job.cross is what Claude concluded from comparing the photos: { photos: { 'spot.photo': { faces, tilt, sure } }, same: [[item keys]], apart: [[key, key]], wrong: { key: note } } */
export function suggest(job) {
  const spots = new Map(), pts = [], runs = [], areas = [], cross = job.cross || {}, { stations, over, T } = settle(job); if (cross.list) return listed(job, stations, over, T);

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
