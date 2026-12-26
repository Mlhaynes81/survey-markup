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

const corners = r => [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].map(at => ({ at }));
const walls = r => { const c = corners(r); return c.map((p, i) => ({ a: p.at, b: c[(i + 1) % 4].at })); };
// A wall has two faces, and a photo only shows the one toward the camera. n points from a face into the room. The camera's place can still be off a little, so a camera just past the face counts too.
const front = (cam, p, n) => (cam[0] - p[0]) * n[0] + (cam[1] - p[1]) * n[1] > -.5;

// Everything that is not known exactly, in one list: camera x, y, facing, ceiling height above the lens, lens length,
// how far column tops are from the ceiling, then tilt, turn and roll of each photo
const P0 = 6;
const unpack = (q, job) => ({
  cam: [job.cam[0] + q[0], job.cam[1] + q[1]], H: job.H + q[3], top: q[5],
  views: job.photos.map((p, i) => viewOf({ head: p.head + q[2] + q[P0 + 1 + 3 * i], tilt: p.tilt + q[P0 + 3 * i], roll: p.roll + q[P0 + 2 + 3 * i], w: p.w, h: p.h, f: p.f * Math.exp(q[4]) })),
});
const spreadOf = job => [job.sdCam ?? 1.2, job.sdCam ?? 1.2, job.sdHead ?? 12, job.sdH ?? .5, job.sdF ?? .04, 1, ...job.photos.flatMap(p => p.guess ? [p.sdTilt ?? 18, p.sdTurn ?? 25, 8] : [1.5, 2, 1.5])];

const K = 1000; // photo distances are counted as if the long side were 1000 pixels
const NOISE = 9; // how well a point is usually read from a photo, on that scale
const scaled = (p, V) => { const L = Math.max(V.w, V.h); return [p[0] * V.w / L * K, p[1] * V.h / L * K]; };
function offLine(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1; return ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / n; }

// Things seen in the photos that are also on the plan: room corners and wall tops at the ceiling, and building columns
function gather(job) {
  const out = [], add = (kind, i, data) => out.push({ kind, i, data });
  job.photos.forEach((p, i) => { if (job.room || job.walls?.length) { (p.corners || []).forEach(d => add('corner', i, d)); (p.edges || []).forEach(d => add('edge', i, d)); } if (job.columns?.length) (p.columns || []).forEach(d => add('column', i, d)); if (job.heads?.length) (p.drops || []).forEach(d => add('head', i, d)); }); // drops seen from above: each is over one of the sprinklers found from below, but nobody said which
  (job.marks || []).forEach((m, k) => out.push({ kind: 'mark', i: m.i, data: m.uv, k })); // things already placed from other spots
  (job.rails || []).forEach((m, k) => out.push({ kind: 'rail', i: m.i, data: m.uv, k })); // pipe whose place is known from the sprinklers on it: [two points on it in the photo]
  return out;
}
// How far a seen thing is from where known thing k should appear, or null if k cannot be in that photo
function missOf(o, k, s, known) {
  const V = s.views[o.i], see = q => scaled(q, V), at = (p, z) => project(V, [p[0] - s.cam[0], p[1] - s.cam[1], z]);
  if (o.kind === 'mark') { // m: { p: [x, y], drop: feet below the ceiling, sd: how sure in feet }
    const k0 = known.marks[k], m = at(k0.p, s.H - k0.drop); if (!m) return null; const a = see(m), b = see(o.data), far = Math.hypot(k0.p[0] - s.cam[0], k0.p[1] - s.cam[1], s.H - k0.drop), loose = Math.hypot(1, k0.sd / Math.max(far, 1) * V.f / Math.max(V.w, V.h) * K / NOISE); return [(a[0] - b[0]) / loose, (a[1] - b[1]) / loose];
  }
  if (o.kind === 'corner') { const c = known.corners[k]; if (c.n && !(c.inner ? front(s.cam, c.at, c.n) && front(s.cam, c.at, c.m) : front(s.cam, c.at, c.n) || front(s.cam, c.at, c.m))) return null; }
  if (o.kind === 'corner' || o.kind === 'head') { const m = at(o.kind === 'head' ? known.heads[k] : known.corners[k].at, s.H); if (!m) return null; const a = see(m), b = see(o.data); return [a[0] - b[0], a[1] - b[1]]; }
  if (o.kind === 'column') { // { top: [u, v] or null, foot: [u, v] } where foot is any lower point on the column
    const c = known.columns[k], lo = at(c, -2.5), hi = at(c, s.H + s.top); if (!lo || !hi) return null; const A = see(lo), B = see(hi), r = [offLine(see(o.data.foot), A, B)];
    if (o.data.top) { const t = see(o.data.top); r.push(t[0] - B[0], (t[1] - B[1]) * .8); } return r;
  }
  // edge or rail: compare with the part of that wall's top edge, or of that pipe, the photo is looking at
  const w = o.kind === 'edge' && known.walls[k]; if (w && w.n && !front(s.cam, w.a, w.n)) return null;
  const [a, b] = w ? [w.a, w.b] : known.rails[k].line, hit = o.data.map(q => { const d = rayOf(V, q); return d[2] * Math.sign(s.H) > .03 ? [s.cam[0] + d[0] / d[2] * s.H, s.cam[1] + d[1] / d[2] * s.H] : null; }); if (!hit[0] || !hit[1]) return null;
  const dx = b[0] - a[0], dy = b[1] - a[1], t = hit.map(h => ((h[0] - a[0]) * dx + (h[1] - a[1]) * dy) / (dx * dx + dy * dy)), slack = w && w.n ? 1.5 / Math.hypot(dx, dy) : .15; if (Math.max(...t) < -slack || Math.min(...t) > 1 + slack || Math.abs(t[0] - t[1]) < 1e-6) return null;
  const m = t.map(v => at([a[0] + v * dx, a[1] + v * dy], s.H)); if (!m[0] || !m[1]) return null; const [A, B] = m.map(see), loose = o.kind === 'rail' ? Math.hypot(1, .4 * known.rails[k].sd / Math.max(1, Math.hypot(hit[0][0] - s.cam[0], hit[0][1] - s.cam[1])) * V.f / Math.max(V.w, V.h) * K / NOISE) : 1; return o.data.map(q => offLine(see(q), A, B) / loose);
}
const sizeOf = r => Math.sqrt(r.reduce((a, b) => a + b * b, 0) / r.length);
// Best one-to-one pairing of seen and known things, nearest first
function pair(obs, s, known, gate) {
  const all = []; obs.forEach((o, n) => { if (o.kind === 'mark' || o.kind === 'rail') { const r = missOf(o, o.k, s, known), m = r && sizeOf(r); if (r && m < gate * 1.6) all.push({ n, k: o.k, m }); return; } const list = known[o.kind === 'edge' ? 'walls' : o.kind + 's']; for (let k = 0; k < list.length; k++) { const r = missOf(o, k, s, known); if (r) { const m = sizeOf(r); if (m < gate) all.push({ n, k, m }); } } });
  all.sort((a, b) => a.m - b.m); const picks = new Map(), taken = new Set(); for (const c of all) { const o = obs[c.n], own = o.kind + o.i + '>' + c.k; if (picks.has(c.n) || (!['edge', 'mark', 'rail'].includes(o.kind) && taken.has(own))) continue; picks.set(c.n, c.k); taken.add(own); } return picks;
}

const bend = r => { const a = Math.abs(r); return a < 2 ? r : Math.sign(r) * Math.sqrt(4 * a - 4); }, soft = r => bend(r / NOISE); // one bad reading must not drag the answer
const prior = (v, i, spread) => i === 2 ? bend(v / spread[i]) : v / spread[i]; // which way the person faced can be plain wrong, the rest is only off by a little
function refine(q, obs, picks, known, job, spread) {
  const residuals = q => { const s = unpack(q, job), r = q.map((v, i) => prior(v, i, spread)); for (const [n, k] of picks) { const m = missOf(obs[n], k, s, known), want = obs[n].kind === 'column' ? (obs[n].data.top ? 3 : 1) : 2; r.push(...(m ? m.map(soft) : Array(want).fill(12))); } return r; };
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
          room: { x0, y0, x1, y1 } or null, columns: [[x, y]], sdCam, sdHead, sdH, sdF,
          walls: every wall face near there, partitions too, instead of the four sides of the room: [{ a: [x, y], b: [x, y], n: which way the room is }], corners: [{ at: [x, y], n, m, inner }] }
   guess: true means the phone gave no angles for that photo. */
export function lock(job) {
  const spread = spreadOf(job), blank = spread.map(() => 0), obs = gather(job), known = { corners: job.walls?.length ? job.corners || [] : job.room ? corners(job.room) : [], walls: job.walls?.length ? job.walls : job.room ? walls(job.room) : [], columns: (job.columns || []).filter(c => Math.hypot(c[0] - job.cam[0], c[1] - job.cam[1]) < 80), marks: job.marks || [], rails: job.rails || [], heads: job.heads || [] };
  // Columns repeat and rooms are square, so try many facings and small shifts first, and keep the few that explain the photos best
  const tries = [], CAP = 70, shifts = obs.length ? [[0, 0, 0], [1.3, 0, 0], [-1.3, 0, 0], [0, 1.3, 0], [0, -1.3, 0], ...(job.H > 2.5 ? [[0, 0, -.8]] : [])] : [[0, 0, 0]], reach = obs.length ? job.reach ?? 32 : 0;
  for (let t = -reach; t <= reach; t += 2) for (const [dx, dy, dh] of shifts) { // dh: the phone was held up high
    const q = blank.slice(); q[0] = dx; q[1] = dy; q[2] = t; q[3] = dh; const s = unpack(q, job); let cost = (dx / spread[0]) ** 2 + (dy / spread[1]) ** 2 + prior(t, 2, spread) ** 2 + (dh / spread[3]) ** 2;
    for (const o of obs) { let m = CAP; const own = o.kind === 'mark' || o.kind === 'rail', n = own ? o.k + 1 : known[o.kind === 'edge' ? 'walls' : o.kind + 's'].length; for (let k = own ? o.k : 0; k < n; k++) { const r = missOf(o, k, s, known); if (r) m = Math.min(m, sizeOf(r)); } cost += (m / 22) ** 2; }
    tries.push({ q, cost });
  }
  tries.sort((a, b) => a.cost - b.cost); const starts = []; for (const t of tries) { if (starts.length >= 6) break; const off = starts.map(u => Math.abs(wrap(u.q[2] - t.q[2]))); if (off.every(d => d > 3) && off.filter(d => d < 25).length < 2) starts.push(t); } // not all of them looking the same way
  const ends = starts.map(({ q }) => {
    let picks, fit; for (const gate of [130, 70, 42]) { picks = pair(obs, unpack(q, job), known, gate); fit = refine(q, obs, picks, known, job, spread); q = fit.q; }
    return { ...fit, picks, cost: fit.cost + 11 * (obs.length - picks.size) };
  }).sort((a, b) => a.cost - b.cost);
  const best = ends[0], rival = ends.find(e => Math.hypot(e.q[0] - best.q[0], e.q[1] - best.q[1]) > 1.5 || Math.abs(wrap(e.q[2] - best.q[2])) > 4);
  // How sure: the usual least squares error estimate
  const n = blank.length, M = best.J.map((a, i) => [...best.J.map(b => a.reduce((s, v, k) => s + v * b[k], 0)), ...blank.map((_, j) => +(i === j))]), ok = eliminate(M), S = ok ? M.map(r => r.slice(n)) : blank.map((_, i) => blank.map((_, j) => i === j ? spread[i] ** 2 : 0));
  const s = unpack(best.q, job), used = { corner: 0, edge: 0, column: 0, mark: 0, rail: 0, head: 0 }; for (const k of best.picks.keys()) used[obs[k].kind]++;
  const miss = best.r.slice(n), rms = miss.length ? NOISE * Math.sqrt(miss.reduce((a, b) => a + b * b, 0) / miss.length) : null;
  return { ...s, q: best.q, S, job, keep: { obs, picks: best.picks, known }, used, seen: obs.length, pairs: [...best.picks].map(([n, k]) => ({ ...obs[n], k, to: obs[n].kind === 'head' ? known.heads[k] : obs[n].kind === 'column' ? known.columns[k] : obs[n].kind === 'corner' ? known.corners[k].at : obs[n].kind === 'mark' ? known.marks[k].p : obs[n].kind === 'rail' ? known.rails[k].line : known.walls[k] })), rms, unsure: !!rival && rival.cost - best.cost < 7, moved: Math.hypot(best.q[0], best.q[1]), turned: best.q[2], sdCam: Math.sqrt((S[0][0] + S[1][1]) / 2), sdHead: Math.sqrt(S[2][2]), sdH: Math.sqrt(S[3][3]) };
}

/* Every photo and every real thing worked out together, so each spot is corrected by all the others.
   Ls: answers from lock(). things: [{ sights: [{ L, i, uv }], p: [x, y] first guess in feet, drop, sdDrop: feet below the ceiling, at: [x, y] or null where Claude put it on the plan, sdAt, ties: [{ i: 0 for x or 1 for y, v: where that is in feet, sd }] from its distance to a wall }]
   Changes the Ls in place, and gives each thing x, y, drop, give and miss: how many times the usual reading error each sight line is off. */
export function settleAll(Ls, things) {
  const qs = Ls.map(L => L.q.slice()), spreads = Ls.map(L => spreadOf(L.job)), T = things.map(t => [t.p[0], t.p[1], t.drop]), start = []; let nA = 0; for (const q of qs) { start.push(nA); nA += q.length; }
  // Blocks of errors: which station and thing each depends on, and how to work it out
  const blocks = []; Ls.forEach((L, a) => {
    qs[a].forEach((_, i) => blocks.push({ a, own: [i], f: q => [prior(q[i], i, spreads[a])] }));
    for (const [n, k] of L.keep.picks) { const o = L.keep.obs[n]; if (o.kind === 'mark') continue; const own = [0, 1, 2, 3, 4, 5, ...[0, 1, 2].map(j => P0 + 3 * o.i + j)]; blocks.push({ a, own, f: q => (missOf(o, k, unpack(q, L.job), L.keep.known) || [90, 90]).map(soft) }); }
  });
  things.forEach((t, c) => {
    blocks.push({ c, f: (_, p) => [(p[2] - t.drop) / t.sdDrop] }); if (t.at) blocks.push({ c, f: (_, p) => [0, 1].map(i => bend((p[i] - t.at[i]) / t.sdAt)) }); else blocks.push({ c, f: (_, p) => [(p[0] - t.p[0]) / 60, (p[1] - t.p[1]) / 60] });
    for (const w of t.ties || []) blocks.push({ c, f: (_, p) => [bend((p[w.i] - w.v) / w.sd)] }); // how far it is from a wall on the plan
    for (const s of t.sights) { const a = Ls.indexOf(s.L), own = [0, 1, 2, 3, 4, ...[0, 1, 2].map(j => P0 + 3 * s.i + j)], b = { a, c, own, f: (q, p) => { const u = unpack(q, s.L.job), V = u.views[s.i], m = project(V, [p[0] - u.cam[0], p[1] - u.cam[1], u.H - p[2]]); if (!m) return [6, 6]; const A = scaled(m, V), B = scaled(s.uv, V); return [soft(A[0] - B[0]), soft(A[1] - B[1])]; } }; s.block = b; blocks.push(b); }
  });
  const cost = (q, p) => blocks.reduce((sum, b) => sum + b.f(q[b.a], p[b.c]).reduce((s, v) => s + v * v, 0), 0), M3 = m => { const [a, b, c, d, e, f, g, h, i] = m, D = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g) || 1e-12; return [(e * i - f * h) / D, (c * h - b * i) / D, (b * f - c * e) / D, (f * g - d * i) / D, (a * i - c * g) / D, (c * d - a * f) / D, (d * h - e * g) / D, (b * g - a * h) / D, (a * e - b * d) / D]; };
  // The things only depend on the stations, so they are taken out first and the rest is a much smaller sum
  const build = lam => {
    const A = Array.from({ length: nA }, () => new Float64Array(nA)), ga = new Float64Array(nA), C = things.map(() => new Float64Array(9)), gc = things.map(() => new Float64Array(3)), B = things.map(() => new Map());
    for (const b of blocks) {
      const q = qs[b.a], p = T[b.c], r = b.f(q, p), Ja = (b.own || []).map(i => { const h = spreads[b.a][i] * 1e-4, was = q[i]; q[i] += h; const v = b.f(q, p); q[i] = was; return v.map((x, k) => (x - r[k]) / h); }), Jc = p ? [0, 1, 2].map(i => { const was = p[i]; p[i] += 1e-3; const v = b.f(q, p); p[i] = was; return v.map((x, k) => (x - r[k]) / 1e-3); }) : [];
      const dot2 = (u, v) => { let s = 0; for (let k = 0; k < u.length; k++) s += u[k] * v[k]; return s; };
      (b.own || []).forEach((i, m) => { const I = start[b.a] + i; ga[I] += dot2(Ja[m], r); b.own.forEach((j, n) => { A[I][start[b.a] + j] += dot2(Ja[m], Ja[n]); }); if (p) { let row = B[b.c].get(I); if (!row) B[b.c].set(I, row = [0, 0, 0]); for (let d = 0; d < 3; d++) row[d] += dot2(Ja[m], Jc[d]); } });
      if (p) for (let d = 0; d < 3; d++) { gc[b.c][d] += dot2(Jc[d], r); for (let e = 0; e < 3; e++) C[b.c][3 * d + e] += dot2(Jc[d], Jc[e]); }
    }
    for (let i = 0; i < nA; i++) A[i][i] *= 1 + lam; const inv = C.map(c => { const m = [...c]; for (const d of [0, 4, 8]) m[d] = m[d] * (1 + lam) + 1e-9; return M3(m); }), rhs = ga.map(v => -v);
    B.forEach((rows, c) => { const K = inv[c], list = [...rows]; for (const [i, u] of list) { const w = [0, 1, 2].map(d => u[0] * K[d] + u[1] * K[3 + d] + u[2] * K[6 + d]); rhs[i] += w[0] * gc[c][0] + w[1] * gc[c][1] + w[2] * gc[c][2]; for (const [j, v] of list) A[i][j] -= w[0] * v[0] + w[1] * v[1] + w[2] * v[2]; } });
    return { A, rhs, inv, B, gc };
  };
  let best = cost(qs, T), lam = 1e-2; for (let it = 0; it < 40; it++) {
    const { A, rhs, inv, B, gc } = build(lam), M = A.map((r, i) => [...r, rhs[i]]); if (!eliminate(M)) break; const da = M.map(r => r[nA]);
    const q2 = qs.map((q, a) => q.map((v, i) => v + da[start[a] + i])), T2 = T.map((p, c) => { const g = gc[c].map(v => -v); for (const [i, u] of B[c]) for (let d = 0; d < 3; d++) g[d] -= u[d] * da[i]; return p.map((v, d) => v + inv[c][3 * d] * g[0] + inv[c][3 * d + 1] * g[1] + inv[c][3 * d + 2] * g[2]); }), now = cost(q2, T2);
    if (now < best) { const done = best - now < 1e-5 * best; q2.forEach((q, a) => { qs[a].splice(0, q.length, ...q); }); T2.forEach((p, c) => { T[c].splice(0, 3, ...p); }); best = now; lam = Math.max(lam / 5, 1e-7); if (done) break; } else { lam *= 6; if (lam > 1e7) break; }
  }
  const { A, inv, B } = build(0), M = A.map((r, i) => [...r, ...r.map((_, j) => +(i === j))]), ok = eliminate(M), S = ok ? M.map(r => r.slice(nA)) : null;
  Ls.forEach((L, a) => { const u = unpack(qs[a], L.job); Object.assign(L, u, { q: qs[a], moved: Math.hypot(qs[a][0], qs[a][1]), turned: qs[a][2] }); if (S) { L.S = qs[a].map((_, i) => qs[a].map((_, j) => S[start[a] + i][start[a] + j])); L.sdCam = Math.sqrt((L.S[0][0] + L.S[1][1]) / 2); L.sdHead = Math.sqrt(L.S[2][2]); L.sdH = Math.sqrt(L.S[3][3]); } });
  things.forEach((t, c) => {
    let v = 9; if (S) { const K = inv[c], G = [0, 1].map(d => [...B[c]].map(([i, u]) => [i, K[3 * d] * u[0] + K[3 * d + 1] * u[1] + K[3 * d + 2] * u[2]])); v = K[0] + K[4]; for (const g of G) for (const [i, x] of g) for (const [j, y] of g) v += x * S[i][j] * y; }
    [t.x, t.y] = T[c]; t.low = T[c][2]; t.give = Math.sqrt(Math.max(v, .01)); t.miss = t.sights.map(s => Math.hypot(...s.block.f(qs[s.block.a], T[c]).map(r => Math.abs(r) < 2 ? r : (r * r + 4) / 4)));
  });
  return best;
}

// The wall faces whose tops these photos show, and which stretch of each: [{ wall, photo, lo, hi }], counted along the wall in feet
export function topsOf(L) {
  const { obs, picks, known } = L.keep, out = []; for (const [n, k] of picks) { const o = obs[n], w = known.walls[k]; if (o.kind !== 'edge' || w?.id == null) continue; const m = missOf(o, k, L, known); if (!m || sizeOf(m) > 30) continue; const i = w.n[0] ? 1 : 0, c = o.data.map(q => { const d = rayOf(L.views[o.i], q); return L.cam[i] + d[i] / d[2] * L.H; }), [lo, hi] = [Math.min(w.a[i], w.b[i]), Math.max(w.a[i], w.b[i])]; out.push({ wall: w, photo: o.i, lo: Math.max(lo, Math.min(...c)), hi: Math.min(hi, Math.max(...c)) }); } return out;
}

// Follow a photo point until it meets the first surface: a wall of the room, or the ceiling
function meet(s, room, i, uv, below = 0) {
  const d = rayOf(s.views[i], uv), n = Math.hypot(d[0], d[1]) || 1e-9, H = s.H - below; let t = d[2] * H > 0 ? H / d[2] : Infinity, on = 'ceiling'; // above a ceiling the pipe is below the camera, and H is negative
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
