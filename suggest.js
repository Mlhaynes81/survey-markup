// Turns what Claude saw in the photos into suggested marks on the plan. Pure logic, no screen and no network.
// Nothing here reaches the export: a suggestion becomes a mark only when the person adds it.
import { LAYERS, typeOf } from './layers.js';
import { SHOTS, keysOf, shotOf, aimed, faced, setOf } from './camera.js';
import { lock, place, rayOf, focalOf, wrap } from './locate.js';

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
let kept = { key: '', stations: [] };
function settle(job) {
  const key = JSON.stringify([job.scale, job.ceil, job.rooms, columnsOf(job), job.cross, job.spots.map(s => [s.id, s.x, s.y, s.dir, s.faced, s.ceil, s.shots, s.extra, s.found])]); if (kept.key === key) { for (const st of kept.stations) st.s = job.spots.find(s => s.id === st.s.id); return kept.stations; }
  const cross = job.cross || {}, stations = []; for (const s of job.spots) if (s.found && !lacks(job, s)) for (const st of stationsOf(s)) if (st.keys.some(k => s.found[k])) stations.push({ ...st, L: lockStation(job, st) });
  for (const r of job.rooms || []) { // a guessed room has to fit the corners seen in the photos, or it is dropped
    if (!r.guess || r.bad) continue; const mine = stations.filter(st => roomOf(job, st.s) === r), seen = mine.reduce((n, st) => n + st.L.seen, 0), fit = mine.reduce((n, st) => n + st.L.tied, 0); if (seen >= 4 && fit < seen * .4) { r.bad = true; for (const st of mine) st.L = lockStation(job, st); }
  }
  // ---- the cross reference: a thing seen from two or more spots ties those photos to each other, so let each spot be corrected by the others
  const ties = (cross.same || []).map(keys => keys.map(key => { const [sid, k, n] = key.split('.'), st = stations.find(t => t.s.id === sid && t.keys.includes(k)), it = st?.s.found[k]?.items[+n.slice(1)]; return it && { st, i: st.keys.indexOf(k), it, key }; }).filter(Boolean)).filter(t => new Set(t.map(v => v.st)).size > 1);
  const sight = v => { const at = place(v.st.L, v.i, v.it.uv); return at && { L: v.st.L, i: v.i, uv: v.it.uv, x: at.x, y: at.y }; };
  for (let round = 0; round < 3 && ties.length; round++) for (const st of stations) {
    const marks = []; for (const t of ties) {
      const mine = t.filter(v => v.st === st), others = t.filter(v => v.st !== st && !v.st.L.blind).map(sight).filter(Boolean); if (!mine.length || !others.length) continue;
      const lead = t.reduce((a, b) => b.it.sure > a.it.sure ? b : a).it, m = meeting(others, lead.what, lead.on); if (m) for (const v of mine) marks.push({ i: v.i, uv: v.it.uv, p: [m.x, m.y], drop: m.drop, sd: Math.hypot(m.give, .3) });
    }
    if (marks.length) st.L = lockStation(job, st, marks);
  }
  kept = { key: JSON.stringify([job.scale, job.ceil, job.rooms, columnsOf(job), job.cross, job.spots.map(s => [s.id, s.x, s.y, s.dir, s.faced, s.ceil, s.shots, s.extra, s.found])]), stations }; return stations;
}

/* All suggestions for a job, by discipline, with doubtful ones last. Each: { id, keys, layer, type, pts (sheet points), give (feet), sure (0-100), doubt, seen: [{ spot, k, uv }], high (feet above floor) }
   Also returns how each spot's position was worked out; far counts things it saw but could not place.
   job.cross is what Claude concluded from comparing the photos: { photos: { 'spot.photo': { faces, tilt, sure } }, same: [[item keys]], apart: [[key, key]], wrong: { key: note } } */
export function suggest(job) {
  const spots = new Map(), pts = [], runs = [], areas = [], cross = job.cross || {}, stations = settle(job);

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
