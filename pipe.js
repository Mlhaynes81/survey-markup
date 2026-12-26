// Sprinkler pipe. A drop goes straight down, so a branch line runs over the sprinklers it feeds, and a main crosses its branch lines.
// Works out one straight run from everything known about it. Pure math in feet, y up the sheet: no screen and no network.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
// Square with the sheet when it is close to that
function square([x, y]) { const n = Math.hypot(x, y) || 1, a = Math.atan2(Math.abs(y), Math.abs(x)) * 180 / Math.PI; return a < 15 ? [Math.sign(x) || 1, 0] : a > 75 ? [0, Math.sign(y) || 1] : [x / n, y / n]; }

/* told: where Claude put it, [[x, y], ...], and solid: for each stretch, whether a photo shows it. within: how far off Claude says that could be.
   traces: [{ a, b, give, ends }] the same pipe measured from photos, and how sure each end is. heads: [{ x, y, give, side }] the sprinklers it feeds. side: reached by an arm. Any of them can be missing. */
export function runOf({ told = null, solid = [], within = 4, traces = [], heads = [] }) {
  const good = traces.filter(t => t.give < 4 && Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]) > 2).sort((a, b) => a.give - b.give), far = (() => { let best = null; for (const p of heads) for (const q of heads) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (!best || d > best[0]) best = [d, [q.x - p.x, q.y - p.y]]; } return best && best[0] > 3 ? best[1] : null; })();
  const long = told && told.length > 1 && Math.hypot(told.at(-1)[0] - told[0][0], told.at(-1)[1] - told[0][1]) > 1 ? [told.at(-1)[0] - told[0][0], told.at(-1)[1] - told[0][1]] : null, lead = good.find(t => t.give < 2.5), dir = long || (lead && [lead.b[0] - lead.a[0], lead.b[1] - lead.a[1]]) || far; if (!dir) return null;
  let u = square(dir); if (u[0] < 0 || u[0] === 0 && u[1] < 0) { u = [-u[0], -u[1]]; if (told && dot(told[0], u) > dot(told.at(-1), u)) { told = [...told].reverse(); solid = [...solid].reverse(); } } else if (told && dot(told[0], u) > dot(told.at(-1), u)) { told = [...told].reverse(); solid = [...solid].reverse(); }
  const n = [-u[1], u[0]], offT = told && told.reduce((s, p) => s + dot(p, n), 0) / told.length, same = good.filter(t => Math.abs(dot([(t.b[0] - t.a[0]), (t.b[1] - t.a[1])], n)) < .35 * Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1])), offs = heads.map(h => ({ h, v: dot([h.x, h.y], n) })), under = offs.some(o => o.h.side) && offs.some(o => !o.h.side) ? offs.filter(o => !o.h.side) : offs;
  // The sprinklers right under it: the largest group in a row, unless what was measured or judged is clearly somewhere else. Any other is fed by an arm.
  const near = same.length ? same.reduce((s, t) => s + (dot(t.a, n) + dot(t.b, n)) / 2 / Math.max(.6, t.give) ** 2, 0) / same.reduce((s, t) => s + 1 / Math.max(.6, t.give) ** 2, 0) : offT; let row = [];
  for (const o of under) { const g = under.filter(p => Math.abs(p.v - o.v) < 1.3 + .4 * Math.min(2, Math.max(p.h.give, o.h.give))), worth = l => .6 * Math.min(3, l.length) - (near == null || !l.length ? 0 : Math.abs(l.reduce((s, p) => s + p.v, 0) / l.length - near) / (same.length ? Math.max(1, 1 / Math.sqrt(same.reduce((s, t) => s + 1 / Math.max(.6, t.give) ** 2, 0))) : Math.max(2.5, within))); if (!row.length || worth(g) > worth(row) + 1e-6) row = g; }
  // One sprinkler that far to the side is on an arm, unless Claude named the arms and this is not one of them
  const loose = same.length ? 1 / Math.sqrt(same.reduce((s, t) => s + 1 / t.give ** 2, 0)) : 0;
  if (row.length === 1 && under === offs && near != null && Math.abs(row[0].v - near) > (same.length ? Math.max(2.5, 1.6 * Math.hypot(loose, row[0].h.give)) : Math.max(5, 1.5 * within))) row = [];
  const known = [...row.map(p => [p.v, Math.max(.7, p.h.give)]), ...same.map(t => [(dot(t.a, n) + dot(t.b, n)) / 2, Math.max(.6, t.give)])], use = known.length ? known : offT != null ? [[offT, Math.max(1.5, within)]] : null; if (!use) return null;
  const W = use.reduce((s, [, g]) => s + 1 / g ** 2, 0), off = use.reduce((s, [v, g]) => s + v / g ** 2, 0) / W, spread = Math.sqrt(use.reduce((s, [v, g]) => s + ((v - off) / g) ** 2, 0) / W), at = t => [u[0] * t + n[0] * off, u[1] * t + n[1] * off];
  // How far it runs: over all its sprinklers and everything a photo shows. Claude's own ends count where nothing was measured, and otherwise only when they are well past that.
  // A line that seems to run just past its last sprinkler ends there.
  const stops = heads.map(h => dot([h.x, h.y], u)), shown = same.map(t => [[dot(t.a, u), t.ends?.[0] ?? 1], [dot(t.b, u), t.ends?.[1] ?? 1]].sort((a, b) => a[0] - b[0]).map(([v, g], i) => { if (!stops.length) return v; const last = i ? Math.max(...stops) : Math.min(...stops), over = i ? v - last : last - v; return over > 0 && over < Math.max(2, 2 * g) ? last : v; })), marks = [...stops, ...shown.flat()]; let lo = marks.length ? Math.min(...marks) : Infinity, hi = marks.length ? Math.max(...marks) : -Infinity;
  if (told) { const a = dot(told[0], u), b = dot(told.at(-1), u), slack = marks.length ? Math.max(3.5, within) : 0; if (a < lo - slack) lo = a; if (b > hi + slack) hi = b; }
  // Solid where a photo shows it. Without a measured trace, Claude's own word for each stretch.
  let seen = []; if (shown.length) seen = shown.map(([a, b]) => [a - .8, b + .8]); else if (told) for (let i = 1; i < told.length; i++) if (solid[i - 1] !== false) seen.push([dot(told[i - 1], u) - (i === 1 ? within : .5), dot(told[i], u) + (i === told.length - 1 ? within : .5)]);
  return { u, n, off, at, lo, hi, ends: heads.length ? [Math.min(...marks), Math.max(...marks)] : null, seen, give: Math.max(1 / Math.sqrt(W), spread, .5), measured: same.length > 0, row, arms: offs.filter(o => !row.includes(o) && Math.abs(o.v - off) > 1).map(o => ({ from: at(dot([o.h.x, o.h.y], u)), to: [o.h.x, o.h.y] })) };
}
// Where two runs cross, as the distance along each, or null when they are side by side
export function crossing(A, B) { const d = A.u[0] * B.u[1] - A.u[1] * B.u[0]; if (Math.abs(d) < .3) return null; const p = A.at(0), q = B.at(0), w = [q[0] - p[0], q[1] - p[1]]; return [(w[0] * B.u[1] - w[1] * B.u[0]) / d, (w[0] * A.u[1] - w[1] * A.u[0]) / d]; }
// A main and a branch line it feeds have to meet. Both are carried on to where they cross, but not further than reach.
export function meetUp(main, branch, reach = 12) { const c = crossing(main, branch); if (!c) return false; const add = (r, t) => Math.max(r.lo - t, t - r.hi, 0); if (add(main, c[0]) > reach || add(branch, c[1]) > reach) return false; main.lo = Math.min(main.lo, c[0]); main.hi = Math.max(main.hi, c[0]); branch.lo = Math.min(branch.ends ? branch.ends[0] : branch.lo, c[1]); branch.hi = Math.max(branch.ends ? branch.ends[1] : branch.hi, c[1]); return true; } // a branch line ends at its last sprinkler, or where a photo shows it going on
// The run cut into pieces: [{ pts, solid }], in order
export function piecesOf(r) {
  const cuts = []; for (const [a, b] of [...r.seen].sort((p, q) => p[0] - q[0])) { const s = Math.max(a, r.lo), e = Math.min(b, r.hi); if (e - s < .5) continue; const last = cuts.at(-1); if (last && s - last[1] < 1.5) last[1] = Math.max(last[1], e); else cuts.push([s, e]); } if (cuts.length) { if (cuts[0][0] - r.lo < 1.5) cuts[0][0] = r.lo; if (r.hi - cuts.at(-1)[1] < 1.5) cuts.at(-1)[1] = r.hi; }
  const out = []; let t = r.lo; for (const [s, e] of cuts) { if (s > t) out.push({ pts: [r.at(t), r.at(s)], solid: false }); out.push({ pts: [r.at(s), r.at(e)], solid: true }); t = e; } if (r.hi - t > .01) out.push({ pts: [r.at(t), r.at(r.hi)], solid: false }); return out;
}
