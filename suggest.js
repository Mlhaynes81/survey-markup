// Turns what Claude saw in the photos into suggested marks on the plan. Pure logic, no screen and no network.
// Nothing here reaches the export: a suggestion becomes a mark only when the person adds it.
import { LAYERS, typeOf } from './layers.js';
import { SHOTS, keysOf, shotOf } from './camera.js';
import { lock, place, cross, rayOf, focalOf, wrap } from './locate.js';

export const EYE = 5;           // a phone is held about 5 ft above the floor; room corners in the photos correct this
const ROUGH = 'It is far away or low in the photo, so its place is rough.';
const FAR = 45, LOW = 11;       // farther than this, or flatter than this many degrees, a photo cannot place things usefully

// 10  10.5  10'  10'-6"  10' 6 1/2"  10 ft 6 in  -> feet
export function parseFeet(text) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(?:'|’|′|ft\.?|feet)?\s*-?\s*(?:(\d+(?:\.\d+)?)?\s*(?:(\d+)\s*\/\s*(\d+))?\s*(?:"|”|″|in\.?|inches)?)?\s*$/i.exec(String(text ?? '')); if (!m) return null;
  const v = +m[1] + ((+m[2] || 0) + (m[3] && +m[4] ? m[3] / m[4] : 0)) / 12; return v > 0 && (+m[2] || 0) < 12 ? v : null;
}
export const showFeet = v => { let i = Math.round(v * 12); return `${Math.floor(i / 12)}'-${i % 12}"`; };

export const roomOf = (job, s) => (job.rooms || []).find(r => s.x > r.x0 - job.scale && s.x < r.x1 + job.scale && s.y > r.y0 - job.scale && s.y < r.y1 + job.scale) || null;
export const heightAt = (job, s) => roomOf(job, s)?.ceil ?? s.ceil ?? job.ceil ?? null;
export const columnsOf = job => [...(job.cols || []), ...job.marks.filter(m => m.layer === 'structure' && m.type === 'column').map(m => m.pts[0])];
// What is still needed before photos at a spot can be turned into places
export const lacks = (job, s) => !job.scale ? 'scale' : !heightAt(job, s) ? 'height' : !roomOf(job, s) && columnsOf(job).length < 2 ? 'known' : null;

export function lockSpot(job, s) {
  const ft = job.scale, r = roomOf(job, s), H = heightAt(job, s) - EYE, keys = keysOf(s);
  const photos = keys.map(k => {
    const p = shotOf(s, k), has = p.tilt != null && p.turn != null, side = (p.turn90 || 0) % 180 !== 0, w = side ? p.h : p.w, h = side ? p.w : p.h, f = s.found?.[k] || {};
    // photos are always shown to Claude upright, so only the small leftover roll counts
    return { w, h, f: focalOf(w, h, p.mm || 25.5), head: s.dir + (has ? p.turn : SHOTS[k].turn), tilt: has ? p.tilt : 35, roll: has && p.roll != null ? p.roll - 90 * Math.round(p.roll / 90) : 0, guess: !has, corners: f.corners || [], edges: f.edges || [], columns: f.columns || [] };
  });
  const L = lock({ cam: [s.x / ft, -s.y / ft], H, photos, room: r && { x0: r.x0 / ft, x1: r.x1 / ft, y0: -r.y1 / ft, y1: -r.y0 / ft }, columns: columnsOf(job).map(c => [c[0] / ft, -c[1] / ft]), sdF: keys.some(k => shotOf(s, k).mm) ? .03 : .08, sdH: .45 });
  L.keys = keys; L.tied = L.used.corner + L.used.edge + L.used.column; return L;
}

const between = (a, b) => { const c = a.reduce((s, v, i) => s + v * b[i], 0) / Math.hypot(...a) / Math.hypot(...b); return Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI; };
const mean = (a, b) => { const wa = 1 / a.give ** 2, wb = 1 / b.give ** 2, w = wa + wb; return { x: (a.x * wa + b.x * wb) / w, y: (a.y * wa + b.y * wb) / w, give: Math.max(.6 * Math.min(a.give, b.give), 1 / Math.sqrt(w)) }; };

/* All suggestions for a job, by discipline, with doubtful ones last. Each: { id, keys, layer, type, pts (sheet points), give (feet), sure (0-100), doubt, seen: [{ spot, k, uv }], high (feet above floor) }
   Also returns how each spot's position was worked out; far counts things it saw but could not place. */
export function suggest(job) {
  const spots = new Map(), pts = [], runs = [], areas = [];
  for (const s of job.spots) {
    if (!s.found || lacks(job, s)) continue; const L = lockSpot(job, s); L.far = 0; L.lost = []; spots.set(s.id, L); const inside = !!roomOf(job, s);
    for (const [i, k] of L.keys.entries()) {
      const f = s.found[k]; if (!f) continue; const put = (uv, below = 0) => { const p = place(L, i, uv, { below }); if (!p) return null; const good = p.away <= FAR && (p.on !== 'ceiling' || p.up >= LOW); return good ? p : inside ? { ...p, rough: true } : null; }; // the walls of a room keep a far thing from running off, so show it and say so
      const gone = it => { L.far++; L.lost.push({ k, what: it.what }); }, why = (it, p) => it.doubt || (p.some(q => q.rough) ? ROUGH : '');
      const base = (it, n, kind) => ({ key: `${s.id}.${k}.${kind}${n}`, what: it.what, sure: it.sure, doubt: it.doubt || '', reads: it.reads || '', hangs: it.on === 'hanging', seen: [{ spot: s.id, k, uv: it.uv || mid(it.pts), line: it.uv ? undefined : it.pts }], s: L, i });
      // ceiling fans hang about a foot below the ceiling
      (f.items || []).forEach((it, n) => { const p = put(it.uv, it.what === 'mech.fan' ? Math.min(1, L.H * .3) : 0); if (!p) return gone(it); pts.push({ ...base(it, n, 'i'), uv: it.uv, ...p }); });
      (f.runs || []).forEach((it, n) => { const p = it.pts.map(put).filter(Boolean); if (p.length < 2) return gone(it); runs.push({ ...base(it, n, 'r'), p, doubt: why(it, p), give: Math.max(...p.map(q => q.give)) }); });
      (f.areas || []).forEach((it, n) => { const p = it.pts.map(put).filter(Boolean); if (p.length < 3) return gone(it); const X = p.map(q => q.x), Y = p.map(q => q.y); areas.push({ ...base(it, n, 'a'), doubt: why(it, p), x0: Math.min(...X), x1: Math.max(...X), y0: Math.min(...Y), y1: Math.max(...Y), give: Math.max(...p.map(q => q.give)) }); });
    }
  }
  const out = [], done = new Set(Object.keys(job.decided || {})), join = (a, b) => ({ keys: [...a.keys, ...b.keys], seen: [...a.seen, ...b.seen], sure: Math.max(a.sure, b.sure), doubt: a.doubt && b.doubt ? a.doubt : '', rough: a.rough && b.rough, reads: a.reads || b.reads });

  // ---- single things. First the same thing in two photos from one spot, then from two spots.
  let list = pts.map(p => ({ ...p, keys: [p.key], views: [p] }));
  for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const A = list[a], B = list[b]; if (!A || !B || A.what !== B.what || A.s !== B.s || A.i === B.i) continue;
    if (between(rayOf(A.s.views[A.i], A.uv), rayOf(B.s.views[B.i], B.uv)) < 3.5 || Math.hypot(A.x - B.x, A.y - B.y) < Math.max(.7, A.give + B.give)) { list[a] = { ...A, ...mean(A, B), ...join(A, B) }; list[b] = null; }
  }
  list = list.filter(Boolean);
  const pairs = []; list.forEach((A, a) => list.forEach((B, b) => {
    if (b <= a || A.what !== B.what || A.s === B.s) return; const x = cross(A, B), flat = Math.hypot(A.x - B.x, A.y - B.y), near = flat < Math.max(1, 1.3 * Math.hypot(A.give, B.give)) && !A.hangs && !B.hangs;
    if (x && x.gap < 1.3 && x.z > .8 && x.z < A.s.H + .8 && x.angle > 12) pairs.push({ a, b, cost: x.gap + .12 * Math.max(0, A.s.H - x.z) + (near ? 0 : .3), fix: near && A.s.H - x.z < 1 ? { ...mean(A, B), high: null } : { x: x.x, y: x.y, give: x.give, high: x.z + EYE } }); else if (near) pairs.push({ a, b, cost: flat, fix: { ...mean(A, B), high: null } });
  }));
  pairs.sort((p, q) => p.cost - q.cost); const used = new Set(), whole = []; for (const p of pairs) { if (used.has(p.a) || used.has(p.b)) continue; used.add(p.a); used.add(p.b); whole.push({ ...list[p.a], ...join(list[p.a], list[p.b]), ...p.fix, two: true }); }
  list.forEach((p, i) => { if (!used.has(i)) whole.push(p); });
  for (const p of whole) {
    if (p.hangs && !p.two) { const low = place(p.s, p.i, p.uv, { below: Math.min(4, p.s.H * .4) }); if (low) p.give = Math.max(p.give, Math.hypot(low.x - p.x, low.y - p.y) / 1.5); } // one spot cannot tell how far a hanging thing is
    out.push({ ...tidy(p), doubt: p.doubt || (p.rough && !p.two ? ROUGH : ''), pts: [[p.x, p.y]], high: p.high ?? (p.on !== 'ceiling' && p.z ? p.z + EYE : null), wall: p.on !== 'ceiling', alone: p.hangs && !p.two });
  }

  // ---- pipes, ducts and other long things: pull nearly square lines straight, then join pieces of the same run
  let lines = runs.map(r => ({ ...r, keys: [r.key], ...straight(r.p) }));
  for (let again = true; again;) { again = false; for (let a = 0; a < lines.length && !again; a++) for (let b = a + 1; b < lines.length && !again; b++) { const A = lines[a], B = lines[b]; if (A.what !== B.what || A.s === B.s && A.i === B.i) continue; const j = sameLine(A, B); if (j) { lines[a] = { ...A, ...join(A, B), ...j, give: Math.max(.7 * Math.max(A.give, B.give), Math.min(A.give, B.give)) }; lines.splice(b, 1); again = true; } } }
  // A sprinkler screws into its branch line, so one seen beside a found branch line belongs on it
  const branches = lines.filter(l => l.what === 'sprinkler.branch'); for (const o of out) if (o.layer === 'sprinkler' && o.type === 'head') {
    const [x, y] = o.pts[0]; let best = null; for (const l of branches) { const dx = l.b[0] - l.a[0], dy = l.b[1] - l.a[1], n = Math.hypot(dx, dy) || 1, t = ((x - l.a[0]) * dx + (y - l.a[1]) * dy) / n, off = Math.abs((x - l.a[0]) * dy - (y - l.a[1]) * dx) / n; if (t > -4 && t < n + 4 && off < Math.max(1.3, o.give) && off < (best?.off ?? 9e9)) best = { off, at: [l.a[0] + dx / n * t, l.a[1] + dy / n * t] }; } if (best) o.pts = [best.at];
  }
  for (const l of lines) if (Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]) > 1) out.push({ ...tidy(l), pts: [l.a, l.b] });
  for (const a of areas) out.push({ ...tidy({ ...a, keys: [a.key] }), pts: [[a.x0, a.y1], [a.x1, a.y0]] });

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
