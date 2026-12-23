// From a point in a photo to a place on the plan. Pure math: no screen, no network, so it can be tested on its own.
// Feet and degrees. World: x to the right of the sheet, y up the sheet, z up from the camera lens.
// Headings are clockwise from the top of the sheet. Photo points are fractions: [0,0] top left, [1,1] bottom right.
const RAD = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const wrap = d => ((d + 540) % 360 + 360) % 360 - 180;

// Lens in pixels from its "35 mm equivalent" length. Phone main cameras are 23 to 27 mm.
export const focalOf = (w, h, mm = 25) => mm / 43.267 * Math.hypot(w, h);

// One photo's view: where it points and how it is rolled
export function viewOf({ head, tilt, roll = 0, w, h, f }) {
  const [ch, sh, ct, st, cr, sr] = [Math.cos(head * RAD), Math.sin(head * RAD), Math.cos(tilt * RAD), Math.sin(tilt * RAD), Math.cos(roll * RAD), Math.sin(roll * RAD)];
  const x = [ch, -sh, 0], y = [-st * sh, -st * ch, ct];
  return { w, h, f, F: [ct * sh, ct * ch, st], X: x.map((v, i) => v * cr + y[i] * sr), Y: y.map((v, i) => v * cr - x[i] * sr) };
}
export const rayOf = (V, [u, v]) => { const a = (u - .5) * V.w / V.f, b = (.5 - v) * V.h / V.f; return V.F.map((c, i) => c + a * V.X[i] + b * V.Y[i]); };
export function project(V, p) { const z = dot(p, V.F); return z < .02 ? null : [.5 + V.f / V.w * dot(p, V.X) / z, .5 - V.f / V.h * dot(p, V.Y) / z]; }

const corners = r => [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]];
const walls = r => { const c = corners(r); return c.map((p, i) => [p, c[(i + 1) % 4]]); };

// Everything that is not known exactly, in one list: camera x, y, facing, ceiling height above the lens, lens length,
// how far column tops are from the ceiling, then tilt, turn and roll of each photo
const P0 = 6;
const unpack = (q, job) => ({
  cam: [job.cam[0] + q[0], job.cam[1] + q[1]], H: job.H + q[3], top: q[5],
  views: job.photos.map((p, i) => viewOf({ head: p.head + q[2] + q[P0 + 1 + 3 * i], tilt: p.tilt + q[P0 + 3 * i], roll: p.roll + q[P0 + 2 + 3 * i], w: p.w, h: p.h, f: p.f * Math.exp(q[4]) })),
});
const spreadOf = job => [job.sdCam ?? 1.2, job.sdCam ?? 1.2, job.sdHead ?? 12, job.sdH ?? .5, job.sdF ?? .04, 1, ...job.photos.flatMap(p => p.guess ? [18, 25, 8] : [1.5, 2, 1.5])];

const K = 1000; // photo distances are counted as if the long side were 1000 pixels
const scaled = (p, V) => { const L = Math.max(V.w, V.h); return [p[0] * V.w / L * K, p[1] * V.h / L * K]; };
function offLine(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1; return ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / n; }

// Things seen in the photos that are also on the plan: room corners and wall tops at the ceiling, and building columns
function gather(job) {
  const out = [], add = (kind, i, data) => out.push({ kind, i, data });
  job.photos.forEach((p, i) => { if (job.room) { (p.corners || []).forEach(d => add('corner', i, d)); (p.edges || []).forEach(d => add('edge', i, d)); } if (job.columns?.length) (p.columns || []).forEach(d => add('column', i, d)); });
  return out;
}
// How far a seen thing is from where known thing k should appear, or null if k cannot be in that photo
function missOf(o, k, s, known) {
  const V = s.views[o.i], see = q => scaled(q, V), at = (p, z) => project(V, [p[0] - s.cam[0], p[1] - s.cam[1], z]);
  if (o.kind === 'corner') { const m = at(known.corners[k], s.H); if (!m) return null; const a = see(m), b = see(o.data); return [a[0] - b[0], a[1] - b[1]]; }
  if (o.kind === 'column') { // { top: [u, v] or null, foot: [u, v] } where foot is any lower point on the column
    const c = known.columns[k], lo = at(c, -2.5), hi = at(c, s.H + s.top); if (!lo || !hi) return null; const A = see(lo), B = see(hi), r = [offLine(see(o.data.foot), A, B)];
    if (o.data.top) { const t = see(o.data.top); r.push(t[0] - B[0], (t[1] - B[1]) * .8); } return r;
  }
  // edge: compare with the part of that wall's top edge the photo is looking at
  const [a, b] = known.walls[k], hit = o.data.map(q => { const d = rayOf(V, q); return d[2] > .03 ? [s.cam[0] + d[0] / d[2] * s.H, s.cam[1] + d[1] / d[2] * s.H] : null; }); if (!hit[0] || !hit[1]) return null;
  const dx = b[0] - a[0], dy = b[1] - a[1], t = hit.map(h => ((h[0] - a[0]) * dx + (h[1] - a[1]) * dy) / (dx * dx + dy * dy)); if (Math.max(...t) < -.15 || Math.min(...t) > 1.15 || Math.abs(t[0] - t[1]) < 1e-6) return null;
  const m = t.map(v => at([a[0] + v * dx, a[1] + v * dy], s.H)); if (!m[0] || !m[1]) return null; const [A, B] = m.map(see); return o.data.map(q => offLine(see(q), A, B));
}
const sizeOf = r => Math.sqrt(r.reduce((a, b) => a + b * b, 0) / r.length);
// Best one-to-one pairing of seen and known things, nearest first
function pair(obs, s, known, gate) {
  const all = []; obs.forEach((o, n) => { const list = o.kind === 'column' ? known.columns : known.corners; for (let k = 0; k < list.length; k++) { const r = missOf(o, k, s, known); if (r) { const m = sizeOf(r); if (m < gate) all.push({ n, k, m }); } } });
  all.sort((a, b) => a.m - b.m); const picks = new Map(), taken = new Set(); for (const c of all) { const o = obs[c.n], own = o.kind + o.i + '>' + c.k; if (picks.has(c.n) || (o.kind !== 'edge' && taken.has(own))) continue; picks.set(c.n, c.k); taken.add(own); } return picks;
}

const NOISE = 9; // how well a point is usually read from a photo, on the 1000 pixel scale
const soft = r => { const a = Math.abs(r) / NOISE; return a < 2 ? r / NOISE : Math.sign(r) * Math.sqrt(4 * a - 4); }; // one bad reading must not drag the answer
function refine(q, obs, picks, known, job, spread) {
  const residuals = q => { const s = unpack(q, job), r = q.map((v, i) => v / spread[i]); for (const [n, k] of picks) { const m = missOf(obs[n], k, s, known), want = obs[n].kind === 'column' ? (obs[n].data.top ? 3 : 1) : 2; r.push(...(m ? m.map(soft) : Array(want).fill(12))); } return r; };
  const sum = r => r.reduce((a, b) => a + b * b, 0), n = q.length; let r = residuals(q), best = sum(r), lam = 1e-2, J;
  const slopes = () => q.map((_, i) => { const h = spread[i] * 1e-4, p = q.slice(); p[i] += h; const b = residuals(p); return b.map((v, k) => (v - r[k]) / h); });
  for (let it = 0; it < 25; it++) {
    J = slopes(); const M = J.map((a, i) => [...J.map((b, j) => a.reduce((s, v, k) => s + v * b[k], 0) * (i === j ? 1 + lam : 1)), -a.reduce((s, v, k) => s + v * r[k], 0)]);
    if (!eliminate(M)) break; const t = q.map((v, i) => v + M[i][n]), rt = residuals(t), e = sum(rt);
    if (e < best) { const done = best - e < 1e-5 * best; q = t; r = rt; best = e; lam = Math.max(lam / 5, 1e-7); if (done) break; } else { lam *= 6; if (lam > 1e8) break; }
  }
  return { q, cost: best, J: slopes(), r };
}
function eliminate(M) { // solves in place, last columns become the answer
  const n = M.length; for (let i = 0; i < n; i++) { let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k; if (Math.abs(M[p][i]) < 1e-14) return false; [M[i], M[p]] = [M[p], M[i]]; const d = M[i][i]; M[i] = M[i].map(v => v / d); for (let k = 0; k < n; k++) if (k !== i) { const f = M[k][i]; if (f) M[k] = M[k].map((v, c) => v - f * M[i][c]); } } return true;
}

/* Works out where the photos at one spot were really taken from.
   job: { cam: [x, y] where the person tapped, H: ceiling above the lens, photos: [{ w, h, f, head, tilt, roll, guess, corners, edges, columns }],
          room: { x0, y0, x1, y1 } or null, columns: [[x, y]], sdCam, sdHead, sdH, sdF }
   guess: true means the phone gave no angles for that photo. */
export function lock(job) {
  const spread = spreadOf(job), blank = spread.map(() => 0), obs = gather(job), known = { corners: job.room ? corners(job.room) : [], walls: job.room ? walls(job.room) : [], columns: (job.columns || []).filter(c => Math.hypot(c[0] - job.cam[0], c[1] - job.cam[1]) < 80) };
  // Columns repeat and rooms are square, so try many facings and small shifts first, and keep the few that explain the photos best
  const tries = [], CAP = 70, shifts = obs.length ? [[0, 0], [1.3, 0], [-1.3, 0], [0, 1.3], [0, -1.3]] : [[0, 0]], reach = obs.length ? 32 : 0;
  for (let t = -reach; t <= reach; t += 2) for (const [dx, dy] of shifts) {
    const q = blank.slice(); q[0] = dx; q[1] = dy; q[2] = t; const s = unpack(q, job); let cost = (dx / spread[0]) ** 2 + (dy / spread[1]) ** 2 + (t / spread[2]) ** 2;
    for (const o of obs) { let m = CAP; const n = o.kind === 'column' ? known.columns.length : 4; for (let k = 0; k < n; k++) { const r = missOf(o, k, s, known); if (r) m = Math.min(m, sizeOf(r)); } cost += (m / 22) ** 2; }
    tries.push({ q, cost });
  }
  tries.sort((a, b) => a.cost - b.cost); const starts = []; for (const t of tries) { if (starts.length >= 5) break; if (starts.every(u => Math.abs(u.q[2] - t.q[2]) > 3)) starts.push(t); }
  const ends = starts.map(({ q }) => {
    let picks, fit; for (const gate of [130, 70, 42]) { picks = pair(obs, unpack(q, job), known, gate); fit = refine(q, obs, picks, known, job, spread); q = fit.q; }
    return { ...fit, picks, cost: fit.cost + 11 * (obs.length - picks.size) };
  }).sort((a, b) => a.cost - b.cost);
  const best = ends[0], rival = ends.find(e => Math.hypot(e.q[0] - best.q[0], e.q[1] - best.q[1]) > 1.5 || Math.abs(e.q[2] - best.q[2]) > 4);
  // How sure: the usual least squares error estimate
  const n = blank.length, M = best.J.map((a, i) => [...best.J.map(b => a.reduce((s, v, k) => s + v * b[k], 0)), ...blank.map((_, j) => +(i === j))]), ok = eliminate(M), S = ok ? M.map(r => r.slice(n)) : blank.map((_, i) => blank.map((_, j) => i === j ? spread[i] ** 2 : 0));
  const s = unpack(best.q, job), used = { corner: 0, edge: 0, column: 0 }; for (const k of best.picks.keys()) used[obs[k].kind]++;
  const miss = best.r.slice(n), rms = miss.length ? NOISE * Math.sqrt(miss.reduce((a, b) => a + b * b, 0) / miss.length) : null;
  return { ...s, q: best.q, S, job, used, seen: obs.length, pairs: [...best.picks].map(([n, k]) => ({ ...obs[n], to: obs[n].kind === 'column' ? known.columns[k] : obs[n].kind === 'corner' ? known.corners[k] : known.walls[k] })), rms, unsure: !!rival && rival.cost - best.cost < 7, moved: Math.hypot(best.q[0], best.q[1]), turned: best.q[2], sdCam: Math.sqrt((S[0][0] + S[1][1]) / 2), sdHead: Math.sqrt(S[2][2]), sdH: Math.sqrt(S[3][3]) };
}

// Follow a photo point until it meets the first surface: a wall of the room, or the ceiling
function meet(s, room, i, uv, below = 0) {
  const d = rayOf(s.views[i], uv), n = Math.hypot(d[0], d[1]) || 1e-9, H = s.H - below; let t = d[2] > 0 ? H / d[2] : Infinity, on = 'ceiling';
  if (room) for (const [k, v, wall] of [[0, room.x0, 'left wall'], [0, room.x1, 'right wall'], [1, room.y0, 'bottom wall'], [1, room.y1, 'top wall']]) { const u = (v - s.cam[k]) / d[k]; if (u > 0 && u < t) { t = u; on = wall; } }
  if (!isFinite(t)) return null;
  return { x: s.cam[0] + d[0] * t, y: s.cam[1] + d[1] * t, z: d[2] * t, on, away: n * t, up: Math.atan2(d[2], n) / RAD };
}
/* Place on the plan for a point in photo i, with an honest plus or minus in feet (about 2 out of 3 are closer than this) */
export function place(s, i, uv, { room = s.job.room, below = 0, read = NOISE } = {}) {
  const p = meet(s, room, i, uv, below); if (!p) return null;
  const V = s.views[i], L = Math.max(V.w, V.h); let vx = 0, vy = 0;
  const G = s.q.map((_, k) => { const h = Math.sqrt(Math.max(s.S[k][k], 1e-12)) * .2 + 1e-7, q = s.q.slice(); q[k] += h; const m = meet(unpack(q, s.job), room, i, uv, below); return m ? [(m.x - p.x) / h, (m.y - p.y) / h] : [0, 0]; });
  for (let a = 0; a < G.length; a++) for (let b = 0; b < G.length; b++) { vx += G[a][0] * s.S[a][b] * G[b][0]; vy += G[a][1] * s.S[a][b] * G[b][1]; }
  for (const [du, dv] of [[read / K * L / V.w, 0], [0, read / K * L / V.h]]) { const m = meet(s, room, i, [uv[0] + du, uv[1] + dv], below); if (m) { vx += (m.x - p.x) ** 2; vy += (m.y - p.y) ** 2; } }
  return { ...p, give: Math.sqrt(Math.max(vx, 0) + Math.max(vy, 0)) };
}

/* Two spots looking at the same thing pin it down without knowing its height.
   a, b: { s: lock result, i: photo, uv }. Returns the place, its height above the first lens, and how closely the two sight lines pass. */
export function cross(a, b) {
  const da = rayOf(a.s.views[a.i], a.uv), db = rayOf(b.s.views[b.i], b.uv), na = Math.hypot(...da), nb = Math.hypot(...db), u = da.map(v => v / na), v = db.map(x => x / nb);
  const w = [a.s.cam[0] - b.s.cam[0], a.s.cam[1] - b.s.cam[1], b.s.H - a.s.H], c = dot(u, v), D = 1 - c * c; if (D < .03) return null; // nearly the same line of sight: no fix (w[2] allows for the lens being held at different heights)
  const p = dot(u, w), q = dot(v, w), t = (c * q - p) / D, r = (q - c * p) / D; if (t < .5 || r < .5) return null;
  const A = [a.s.cam[0] + u[0] * t, a.s.cam[1] + u[1] * t, u[2] * t], B = [b.s.cam[0] + v[0] * r, b.s.cam[1] + v[1] * r, v[2] * r + a.s.H - b.s.H], one = 1.1 * RAD;
  return { x: (A[0] + B[0]) / 2, y: (A[1] + B[1]) / 2, z: (A[2] + B[2]) / 2, gap: Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]), give: Math.hypot((t * one + a.s.sdCam) / Math.sqrt(D), (r * one + b.s.sdCam) / Math.sqrt(D)) / 1.6, angle: Math.acos(Math.min(1, Math.abs(c))) / RAD };
}
