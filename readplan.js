// Reads the plan itself: the printed dimensions give the scale, and the wall lines give the room around a spot.
// Works on PDFs made by drawing programs, which hold real lines and text. A scan is only a picture, so nothing is found and the person is asked instead.
// All positions are sheet points from the top left, as in plan.js.

const times = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const on = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const light = c => (c[0] * .3 + c[1] * .59 + c[2] * .11) / 255;

// 14'-6"   6' - 5 7/8"   23' - 0"   9'  -> feet. Only whole dimensions, so notes and part numbers are not taken for one.
export function dimension(text) {
  const m = /^\s*(\d{1,3})\s*['’′]\s*(?:-?\s*(\d{1,2})?\s*(?:(\d{1,2})\s*\/\s*(\d{1,2}))?\s*(?:"|”|″|'')?)?\s*$/.exec(text); if (!m) return null;
  const inch = (+m[2] || 0) + (+m[4] ? m[3] / m[4] : 0); return inch < 12 && +m[1] + inch / 12 > 1.5 ? +m[1] + inch / 12 : null;
}

// Every straight line on the sheet as [x1, y1, x2, y2, lightness, is a fill edge], and every piece of text
export async function linesOf(page, OPS) {
  const view = page.getViewport({ scale: 1 }).transform, { fnArray, argsArray } = await page.getOperatorList(), segs = []; let m = view, stroke = [0, 0, 0], fill = [0, 0, 0], path = []; const kept = [];
  const flush = (how, col) => { const dark = light(col); for (const s of path) segs.push([...s, dark, how]); };
  for (let i = 0; i < fnArray.length; i++) {
    const a = argsArray[i]; switch (fnArray[i]) {
      case OPS.save: kept.push([m, stroke, fill]); break; case OPS.restore: if (kept.length) [m, stroke, fill] = kept.pop(); break; case OPS.transform: m = times(m, a); break;
      case OPS.paintFormXObjectBegin: kept.push([m, stroke, fill]); if (a[0]) m = times(m, a[0]); break; case OPS.paintFormXObjectEnd: if (kept.length) [m, stroke, fill] = kept.pop(); break;
      case OPS.setStrokeRGBColor: stroke = [a[0], a[1], a[2]]; break; case OPS.setFillRGBColor: fill = [a[0], a[1], a[2]]; break;
      case OPS.constructPath: { let k = 0, x = 0, y = 0, sx = 0, sy = 0; const c = a[1], to = (u, v) => { const p = on(m, x, y), q = on(m, u, v); if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > .3) path.push([p[0], p[1], q[0], q[1]]); x = u; y = v; };
        for (const op of a[0]) { if (op === OPS.moveTo) { x = sx = c[k++]; y = sy = c[k++]; } else if (op === OPS.lineTo) to(c[k++], c[k++]); else if (op === OPS.rectangle) { const X = c[k++], Y = c[k++], w = c[k++], h = c[k++]; x = sx = X; y = sy = Y; to(X + w, Y); to(X + w, Y + h); to(X, Y + h); to(X, Y); } else if (op === OPS.curveTo) { k += 4; x = c[k++]; y = c[k++]; } else if (op === OPS.curveTo2 || op === OPS.curveTo3) { k += 2; x = c[k++]; y = c[k++]; } else if (op === OPS.closePath) to(sx, sy); } break; }
      case OPS.stroke: case OPS.closeStroke: flush(0, stroke); path = []; break; case OPS.fill: case OPS.eoFill: flush(1, fill); path = []; break; case OPS.fillStroke: case OPS.eoFillStroke: case OPS.closeFillStroke: case OPS.closeEOFillStroke: flush(0, stroke); path = []; break; case OPS.endPath: path = []; break;
    }
  }
  const texts = (await page.getTextContent()).items.filter(t => t.str?.trim()).map(t => { const n = times(view, t.transform), len = Math.hypot(n[0], n[1]) || 1, u = [n[0] / len, n[1] / len], size = Math.hypot(n[2], n[3]), up = [n[2] / (size || 1), n[3] / (size || 1)]; return { str: t.str.trim(), u, size, wide: t.width, at: [n[4] + u[0] * t.width / 2 + up[0] * size * .35, n[5] + u[1] * t.width / 2 + up[1] * size * .35] }; });
  return { segs, texts };
}

// ---------- scale: what do the printed dimensions agree on? ----------
export function scaleOf({ segs, texts }) {
  const dims = texts.map(t => ({ ...t, ft: dimension(t.str) })).filter(t => t.ft && (Math.abs(t.u[0]) > .999 || Math.abs(t.u[1]) > .999)), votes = [];
  // a grid of buckets, so each dimension only looks at the lines around it
  const B = 60, grid = new Map(), put = (k, s) => { const l = grid.get(k); if (l) l.push(s); else grid.set(k, [s]); }; for (const s of segs) { const x0 = Math.floor(Math.min(s[0], s[2]) / B), x1 = Math.floor(Math.max(s[0], s[2]) / B), y0 = Math.floor(Math.min(s[1], s[3]) / B), y1 = Math.floor(Math.max(s[1], s[3]) / B); for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) put(x * 1e4 + y, s); }
  for (const [n, d] of dims.entries()) {
    const flat = Math.abs(d.u[0]) > .5, A = flat ? 0 : 1, O = 1 - A, near = d.size * 1.9 + 3, [s0, o0] = [d.at[A], d.at[O]], strip = new Set(), bo0 = Math.floor((o0 - near) / B), bo1 = Math.floor((o0 + near) / B);
    const reach = Math.min(1400, d.ft * 80), ba = Math.floor((s0 - reach) / B), bb = Math.floor((s0 + reach) / B); for (let a = ba; a <= bb; a++) for (let o = bo0; o <= bo1; o++) for (const s of grid.get(flat ? a * 1e4 + o : o * 1e4 + a) || []) strip.add(s);
    // the dimension line: runs along the text, close to it
    const rows = []; for (const s of strip) if (Math.abs(s[O] - s[O + 2]) < .4 && Math.abs(s[A] - s[A + 2]) > 2 && Math.abs(s[O] - o0) < near) { const r = rows.find(r => Math.abs(r.o - s[O]) < .5); if (r) r.on.push(s); else rows.push({ o: s[O], on: [s] }); }
    const found = new Map(); for (const r of rows) {
      const lo = Math.min(...r.on.map(s => Math.min(s[A], s[A + 2]))), hi = Math.max(...r.on.map(s => Math.max(s[A], s[A + 2]))), stops = r.on.flatMap(s => [[s[A], 1], [s[A + 2], 1]]); // 1: only the end of a line, 0: crossed by an end mark, which counts for more
      for (const s of strip) { const da = s[A + 2] - s[A], dd = s[O + 2] - s[O]; if (Math.abs(dd) < 1) continue; const t = (r.o - s[O]) / dd, past = Math.max(-t, t - 1) * Math.abs(dd); if (past < 1.5) { const p = s[A] + da * t; if (p > lo - 2 && p < hi + 2) stops.push([p, 0]); } }
      stops.sort((a, b) => a[0] - b[0]); const own = []; for (const [v, loose] of stops) { const e = own.at(-1); if (e && v - e[0] <= .25) e[1] = Math.min(e[1], loose); else own.push([v, loose]); } const left = own.filter(v => v[0] < s0 - 1).slice(-8), right = own.filter(v => v[0] > s0 + 1).slice(0, 8);
      for (const [a, x] of left) for (const [b, y] of right) { const len = b - a, off = Math.abs((a + b) / 2 - s0), poor = Math.min(1, off / len * 25) + (x + y) * .45; if (len > 6 && off < Math.max(4, len * .2)) { const key = Math.round(len * 4), had = found.get(key); if (!had || poor < had.poor) found.set(key, { n, ft: d.ft, len, per: len / d.ft, poor }); } }
    }
    votes.push(...found.values());
  }
  const titles = texts.map(t => /(\d+)?\s*(?:(\d+)\s*\/\s*(\d+))?\s*(?:"|”|″)\s*=\s*1\s*['’′]/.exec(t.str)).filter(Boolean).map(m => Object.assign([...m], { words: m[0].trim() + '-0"' })).map(m => Object.assign(new Number(72 * (m[3] ? (+m[1] && m[2] ? +m[1] : 0) + (m[2] ?? m[1]) / m[3] : +m[1])), { words: m.words })).filter(v => v > 1), said = titles.length ? +titles[0] : null;
  // A drawing program draws dimensions exactly, so a true match is tight. Counting loose matches is no proof: on a busy sheet nearly any scale fits something.
  const by = dims.map(() => []); for (const v of votes) if (v.per > 1 && v.per < 200) by[v.n].push(v);
  const weigh = (per, wide = 1) => { const sd = Math.hypot(.12, .006 * per) * wide, who = []; let score = said && Math.abs(per / said - 1) < .004 ? .5 : 0, feet = 0; for (const l of by) { let top = 0, w = null; for (const v of l) { const r = (v.len - per * v.ft) / sd; if (r > 4 || r < -4) continue; const q = Math.exp(-.5 * r * r) * (1 - .4 * v.poor); if (q > top) { top = q; w = v; } } score += top; if (top > .12) { who.push(w); feet += w.ft; } } return { per, score: score + Math.min(.3, feet / 300), who }; };
  const first = [], used = new Set(); for (const v of by.flat()) { const k = Math.round(Math.log(v.per) * 2500); if (!used.has(k)) { used.add(k); first.push(weigh(v.per, 2.5)); } } first.sort((a, b) => b.score - a.score);
  const ends = []; for (const f of first) { if (ends.length > 11) break; let g = f; for (let i = 0; i < 4 && g.who.length; i++) g = weigh(g.who.reduce((s, w) => s + w.len * w.ft, 0) / g.who.reduce((s, w) => s + w.ft * w.ft, 0), i < 2 ? 1.7 : 1); if (g.who.length && !ends.some(e => Math.abs(e.per / g.per - 1) < .003)) ends.push(g); } // long dimensions count the most
  ends.sort((a, b) => b.score - a.score); const best = ends[0], title = said, titleWords = titles[0]?.words || ''; if (!best) return { per: null, title, titleWords, dims: dims.length };
  const clear = best.score - (ends[1]?.score || 0), sizes = new Set(best.who.map(w => w.ft.toFixed(2))).size, backed = title && Math.abs(best.per / title - 1) < .01, votesIn = best.who.length; // clear: how much better than any other scale
  return { per: best.per, title, titleWords, dims: dims.length, votes: votesIn, clear, from: best.who.sort((a, b) => b.ft - a.ft).slice(0, 3).map(w => dims[w.n].str), sure: clear > Math.max(.5, votesIn * .1) && (sizes > 1 || !!backed) && votesIn >= Math.max(backed ? 1 : 2, Math.min(4, dims.length * .3)) };
}

// ---------- the room around a spot ----------
// As-builts draw walls as two or more parallel lines a few inches apart, often in light gray, with gaps at the doors.
const WALL = [.2, .98], DOOR = 4.3, WIDE = 6.6, FAR = 160, GAP = 2; // feet. WIDE: a pair of doors
function wallLines(segs, per, A, P) { // A 0: walls that run up and down the sheet, 1: across
  const O = 1 - A, by = new Map(), reach = FAR * per; for (const s of segs) {
    if (s[4] > .92 && !s[5] || Math.abs(s[A] - s[A + 2]) > .3 || Math.abs(s[A] - P[A]) > reach) continue; const a = Math.min(s[O], s[O + 2]), b = Math.max(s[O], s[O + 2]); if (b - a < .25 * per || b < P[O] - reach || a > P[O] + reach) continue;
    const k = Math.round(s[A] * 3), l = by.get(k); if (l) l.bits.push([a, b]); else by.set(k, { v: s[A], bits: [[a, b]] });
  }
  const join = (bits, gap) => { bits.sort((a, b) => a[0] - b[0]); const u = []; for (const b of bits) { const e = u.at(-1); if (e && b[0] <= e[1] + gap) e[1] = Math.max(e[1], b[1]); else u.push([...b]); } return u; }, all = [...by.values()].sort((a, b) => a.v - b.v); for (const l of all) l.bits = join(l.bits, .15 * per);
  // keep only the stretches that have a partner line a wall's thickness away
  const out = []; for (const [i, l] of all.entries()) {
    const both = []; for (const dir of [-1, 1]) for (let j = i + dir; all[j] && Math.abs(all[j].v - l.v) <= WALL[1] * per; j += dir) if (Math.abs(all[j].v - l.v) >= WALL[0] * per) for (const [a, b] of l.bits) for (const [c, d] of all[j].bits) { const p = Math.max(a, c), q = Math.min(b, d); if (q - p > .4 * per) both.push([p, q]); }
    if (!both.length) continue; const solid = join(both, .15 * per), length = solid.reduce((s, b) => s + b[1] - b[0], 0); if (length > .8 * per) out.push({ v: l.v, solid });
  }
  // one wall is often drawn in pieces a fraction of an inch apart, so judge each line together with its close neighbors
  return out.map((l, i) => { const near = l.solid.map(b => [...b]); for (const dir of [-1, 1]) for (let j = i + dir; out[j] && Math.abs(out[j].v - l.v) < .3 * per; j += dir) near.push(...out[j].solid.map(b => [...b])); const solid = join(near, .15 * per); return { v: l.v, own: l.solid.reduce((s, b) => s + b[1] - b[0], 0), solid, walled: join(solid, DOOR * per) }; }) // walled: with door openings closed up
    .filter(l => l.walled.some(([p, q]) => q - p > 3.5 * per && p < P[O] + per && q > P[O] - per)) // a wall of this room runs past the spot. Most furniture does not
    .filter((l, i, all) => { for (const dir of [-1, 1]) for (let j = i + dir; all[j] && Math.abs(all[j].v - l.v) < .22 * per; j += dir) if (all[j].own > l.own || all[j].own === l.own && dir < 0) return false; return true; }); // one line for each face of a wall
}
export function roomAt({ segs, texts }, per, x, y) {
  const P = [x, y], V = wallLines(segs, per, 0, P), H = wallLines(segs, per, 1, P), part = (list, a, b) => list.reduce((s, [p, q]) => s + Math.max(0, Math.min(q, b) - Math.max(p, a)), 0) / (b - a);
  const cover = (l, a, b) => { const w = part(l.walled, a, b); return w < .8 ? 0 : Math.min(w, part(l.solid, a, b) + .3); }; // mostly wall, and no more than doors in between
  const less = (L, v) => L.filter(l => l.v < v - .5 * per).sort((a, b) => b.v - a.v).slice(0, 60), more = (L, v) => L.filter(l => l.v > v + .5 * per).sort((a, b) => a.v - b.v).slice(0, 60), T = less(H, y), B = more(H, y);
  // a printed dimension backs up a side only when it is beside this room and runs the same way
  const dims = texts.map(t => ({ ft: dimension(t.str), at: t.at, flat: Math.abs(t.u[0]) > .5 })).filter(d => d.ft), printed = (r, flat, v) => dims.some(d => d.flat === flat && Math.abs(d.ft - v) < .1 && (flat ? d.at[0] > r.x0 && d.at[0] < r.x1 && d.at[1] > r.y0 - 12 * per && d.at[1] < r.y1 + 12 * per : d.at[1] > r.y0 && d.at[1] < r.y1 && d.at[0] > r.x0 - 12 * per && d.at[0] < r.x1 + 12 * per));
  // a storage aisle can look like a long thin room, so nothing longer than 6 to 1
  let best = null; for (const l of less(V, x)) for (const r of more(V, x)) {
    const w = (r.v - l.v) / per; if (w < 4.5 || w > FAR) continue; if (best && -Math.log(w * 3.5) * .5 + 5 < best.score) continue; const tops = T.map(t => [t, cover(t, l.v, r.v)]).filter(t => t[1] > .5), ends = B.map(b => [b, cover(b, l.v, r.v)]).filter(b => b[1] > .5);
    for (const [t, ct] of tops) for (const [b, cb] of ends) { const h = (b.v - t.v) / per; if (h < 4.5) continue; const low = Math.min(ct, cb, cover(l, t.v, b.v), cover(r, t.v, b.v)); if (low < .62 || Math.max(w / h, h / w) > 6) continue; const box = { x0: l.v, x1: r.v, y0: t.v, y1: b.v }, match = +printed(box, true, w) + +printed(box, false, h), score = (match === 2 ? 3 : match * .6) + low * 1.6 - Math.log(w * h) * .5; if (!best || score > best.score) best = { ...box, score, w, h, low, match }; }
  }
  return best && { x0: best.x0, x1: best.x1, y0: best.y0, y1: best.y1, w: best.w, h: best.h, low: best.low, sure: best.match === 2 };
}

// ---------- every wall around some spots ----------
// The outline of a room is not enough. A sprinkler is measured from the wall beside it, and that is often a partition or a short stub inside the room.
// A wall is two lines a wall's thickness apart. Pipe or a ceiling grid drawn beside a wall can look the same, so a pair that is closed counts before one that is not:
// a line crosses from face to face at an end, a door or a window, or both faces turn the same corner, one a wall's thickness before the other.
// A face is the side of a wall with room to stand in front of it: not the inside of a wall made of two, or of a gap between two walls. Faces are joined over doors, because the wall over a door still meets the ceiling.
// box: { x0, y0, x1, y1 }. Returns { faces: [[k, v, a, b, open]], corners: [[x, y, side a, side b, inner]] } in sheet points.
// k 0: a wall that runs up and down the sheet at x = v, from y = a to b. k 1: one that runs across at y = v, from x = a to b. open: the side the room is on, -1 left or up, 1 right or down.
// A corner has the open sides of its two walls, left or right first, then up or down. inner 1: it is seen from between the two. 0: it is the end of a wall.
const joined = (bits, gap) => { const u = []; for (const b of [...bits].sort((a, b) => a[0] - b[0])) { const e = u.at(-1); if (e && b[0] <= e[1] + gap) e[1] = Math.max(e[1], b[1]); else u.push([...b]); } return u; };
const without = (A, B) => B.reduce((l, [p, q]) => l.flatMap(([a, b]) => q <= a || p >= b ? [[a, b]] : [[a, p], [q, b]].filter(([c, d]) => d > c)), A), size = l => l.reduce((s, [a, b]) => s + b - a, 0);
export function wallsIn({ segs }, per, box) {
  const lo = [box.x0, box.y0], hi = [box.x1, box.y1], tidy = v => Math.round(v * 100) / 100, near = .12 * per, lines = [0, 1].map(A => {
    const O = 1 - A, by = new Map(); for (const s of segs) { if (s[4] > .92 && !s[5] || Math.abs(s[A] - s[A + 2]) > .3) continue; const v = s[A], a = Math.min(s[O], s[O + 2]), b = Math.max(s[O], s[O + 2]); if (v < lo[A] || v > hi[A] || b < lo[O] || a > hi[O] || b - a < .15 * per) continue; const k = Math.round(v * 3), l = by.get(k); if (l) l.raw.push([a, b]); else by.set(k, { v, raw: [[a, b]] }); }
    return [...by.values()].map(l => ({ ...l, bits: joined(l.raw, .15 * per) })).sort((p, q) => p.v - q.v);
  });
  // Quick ways to find the lines at a place, and the pieces that start at a place
  const shelf = list => { const m = new Map(); for (const [v, o] of list) { const k = Math.round(v / near), l = m.get(k); if (l) l.push([v, o]); else m.set(k, [[v, o]]); } return v => { const k = Math.round(v / near); return [k - 1, k, k + 1].flatMap(i => m.get(i) || []).filter(([u]) => Math.abs(u - v) < near).map(([, o]) => o); }; };
  const linesAt = lines.map(all => shelf(all.map(l => [l.v, l]))), startAt = lines.map(all => shelf(all.flatMap(l => l.raw.map(([a, b]) => [a, [b, l.v]]))));
  const faces = lines.flatMap((all, A) => {
    const pairs = []; for (const [i, l] of all.entries()) for (let j = i + 1; all[j] && all[j].v - l.v <= WALL[1] * per; j++) {
      const m = all[j]; if (m.v - l.v < WALL[0] * per) continue; const both = []; for (const [a, b] of l.bits) for (const [c, d] of m.bits) { const p = Math.max(a, c), q = Math.min(b, d); if (q - p > .4 * per) both.push([p, q]); } if (!both.length) continue;
      const caps = startAt[1 - A](l.v).filter(([b]) => Math.abs(b - m.v) < near).map(([, v]) => v), stops = (o, v, i) => o.bits.filter(b => b[0] <= v + near && b[1] >= v - near).flatMap(b => [1, -1].filter(way => linesAt[1 - A](b[i]).some(c => c.bits.some(([p, q]) => way > 0 ? Math.abs(p - o.v) < near && q - p > per : Math.abs(q - o.v) < near && q - p > per))).map(way => [b[i], way])); // where this line stops because another one goes off to a side, for a foot or more
      const turns = (v, i) => stops(l, v, i).some(([a, w]) => stops(m, v, i).some(([b, z]) => w === z && Math.abs(a - b) > WALL[0] * per * .8 && Math.abs(a - b) < WALL[1] * per && Math.min(Math.abs(a - v), Math.abs(b - v)) < near));
      for (const run of joined(both, WIDE * per)) pairs.push({ l, m, on: both.filter(([p, q]) => p >= run[0] && q <= run[1]), closed: caps.some(v => v > run[0] - .3 * per && v < run[1] + .3 * per) || turns(run[0], 0) || turns(run[1], 1) });
    }
    const low = new Map(all.map(l => [l, []])), high = new Map(all.map(l => [l, []])); for (const p of pairs) { low.get(p.l).push(p); high.get(p.m).push(p); } const of = l => [...low.get(l), ...high.get(l)];
    for (const p of pairs) if (!p.closed) p.on = without(p.on, [...of(p.l), ...of(p.m)].filter(o => o.closed).flatMap(o => o.on)).filter(([a, b]) => b - a > .4 * per);
    const out = all.flatMap((l, i) => [1, -1].flatMap(open => {
      const back = (open > 0 ? high : low).get(l).flatMap(p => p.on), front = []; if (!back.length) return []; for (let j = i; all[j] && Math.abs(all[j].v - l.v) < GAP * per; j += open) for (const p of (open > 0 ? low : high).get(all[j])) if (p.closed || Math.abs(all[j].v - l.v) <= WALL[1] * per) front.push(...p.on);
      const free = without(joined(back, .15 * per), front).filter(([a, b]) => b - a > .4 * per); return joined(free, WIDE * per).filter(([a, b]) => { const own = free.filter(([p, q]) => p >= a && q <= b); return Math.max(...own.map(([p, q]) => q - p)) > 1.2 * per && size(own) > .35 * (b - a); }).map(([a, b]) => ({ k: A, v: l.v, a, b, open }));
    }));
    return out.filter(f => !out.some(o => o !== f && o.open === f.open && Math.abs(o.v - f.v) < .2 * per && Math.min(o.b, f.b) - Math.max(o.a, f.a) > .6 * (f.b - f.a) && (o.b - o.a > f.b - f.a || o.b - o.a === f.b - f.a && (o.v - f.v) * f.open > 0))); // the same face drawn twice
  });
  // Inside corners: two faces that look at each other's side and come together, or stop within a few inches of it. Outside corners: a face that stops at a line across the end of its wall.
  const corners = [], add = c => { if (!corners.some(o => Math.hypot(o[0] - c[0], o[1] - c[1]) < .15 * per && o[2] === c[2] && o[3] === c[3])) corners.push(c); }, meets = (f, v, open) => (open > 0 ? f.b - v : v - f.a) > .5 * per && (open > 0 ? f.a - v : v - f.b) < .6 * per; // the face runs on the open side of a wall at v, and starts close to it
  for (const f of faces) if (!f.k) for (const g of faces) if (g.k && meets(g, f.v, f.open) && meets(f, g.v, g.open)) add([f.v, g.v, f.open, g.open, 1]);
  const tips = []; for (const f of faces) for (const [end, away] of [[f.a, -1], [f.b, 1]]) for (const l of linesAt[1 - f.k](end)) { const hit = l.bits.find(([a, b]) => a - near < f.v && b + near > f.v); if (!hit || (f.open > 0 ? hit[1] - f.v : f.v - hit[0]) > .5 * per || (f.open > 0 ? f.v - hit[0] : hit[1] - f.v) < WALL[0] * per * .8) continue; add(f.k ? [l.v, f.v, away, f.open, 0] : [f.v, l.v, f.open, away, 0]); if (hit[1] - hit[0] < 1.2 * per && !tips.some(o => o.k !== f.k && o.open === away && Math.abs(o.v - l.v) < near && Math.min(o.b, hit[1]) > Math.max(o.a, hit[0]))) tips.push({ k: 1 - f.k, v: l.v, a: hit[0], b: hit[1], open: away }); } // the end of a wall is a small face of its own
  return { faces: [...faces, ...tips].map(f => [f.k, tidy(f.v), tidy(f.a), tidy(f.b), f.open]), corners: corners.map(c => c.map(tidy)) };
}

// ---------- columns: where the lettered and numbered grid lines cross ----------
export function columnsAt({ segs, texts }, per) {
  const marks = texts.filter(t => /^([A-Z]{1,2}|\d{1,2})(\.\d{1,2})?$/.test(t.str)), lines = [0, 1].map(A => { // A 0: lines that run up and down, with their labels in a row across the sheet
    const O = 1 - A, found = []; for (const m of marks) {
      if (marks.filter(o => Math.abs(o.at[O] - m.at[O]) < .7 * per && Math.abs(o.at[A] - m.at[A]) > 4 * per).length < 2) continue; // at least three labels in line
      const by = new Map(); for (const s of segs) if (s[4] < .95 && Math.abs(s[A] - s[A + 2]) < .3 && Math.abs(s[A] - m.at[A]) < .8 * per) { const k = Math.round(s[A] * 2), l = by.get(k), b = [Math.min(s[O], s[O + 2]), Math.max(s[O], s[O + 2])]; if (l) l.bits.push(b); else by.set(k, { v: s[A], bits: [b] }); }
      let best = null; for (const { v, bits } of by.values()) { bits.sort((a, b) => a[0] - b[0]); const runs = []; for (const b of bits) { const e = runs.at(-1); if (e && b[0] <= e[1] + 3.5 * per) e[1] = Math.max(e[1], b[1]); else runs.push([...b]); } for (const [a, b] of runs) { const off = Math.max(a - m.at[O], m.at[O] - b, Math.min(Math.abs(m.at[O] - a), Math.abs(m.at[O] - b))); if (b - a > 30 * per && off < 9 * per && (!best || b - a > best.b - best.a + 5 * per)) best = { v, a, b, name: m.str }; } }
      if (best && !found.some(f => Math.abs(f.v - best.v) < 1.5 * per && Math.min(f.b, best.b) > Math.max(f.a, best.a))) found.push(best);
    }
    return found;
  });
  const out = []; for (const v of lines[0]) for (const h of lines[1]) if (h.v > v.a - per && h.v < v.b + per && v.v > h.a - per && v.v < h.b + per) out.push({ at: [v.v, h.v], name: h.name + v.name });
  return { columns: out, across: lines[0].map(l => l.name), down: lines[1].map(l => l.name) };
}

// ---------- what a survey learns from its plan ----------
// Fills in job.scale and job.cols where the plan shows them. lines: a function that gives linesOf for this plan.
export async function learn(job, lines) {
  if (job.read && (job.read.cols != null || !job.scale)) return; let L; try { L = await lines(); } catch (e) { console.warn('The plan could not be read', e); job.read ??= { dims: 0 }; return; }
  if (!job.read) { const s = scaleOf(L); job.read = { dims: s.dims, votes: s.votes || 0, from: s.from || [], title: s.title, titleWords: s.titleWords }; if (!job.scale && s.sure) { job.scale = s.per; job.read.scale = true; } }
  if (job.scale && job.read.cols == null) { const c = job.cols?.length ? [] : columnsAt(L, job.scale).columns; job.read.cols = c.length > 3 ? c.length : 0; if (job.read.cols) job.cols = c.map(o => o.at.map(v => Math.round(v * 10) / 10)); }
}
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export function learned(job) { // the same, in words
  const r = job.read; if (!r) return ''; const got = [r.scale && many(r.votes, 'printed dimension'), r.cols && many(r.cols, 'column')].filter(Boolean);
  return (got.length ? `Read from the plan: ${got.join(' and ')}.` : job.scale ? '' : 'No dimensions could be read from this plan. It may be a scan.') + (r.scale && r.title && Math.abs(job.scale / r.title - 1) > .015 ? ` The title block says ${r.titleWords}, but the printed dimensions don't match it, so the dimensions were used.` : '');
}
// Finds the room around each spot. One that matches the printed dimensions is certain. Any other is a guess, which the photos then have to bear out (see settle in suggest.js).
export async function roomsFor(job, spots, lines) {
  if (!job.scale) return; let L; try { L = await lines(); } catch { return; } job.rooms ??= [];
  for (const s of spots) { if (job.rooms.some(r => s.x > r.x0 && s.x < r.x1 && s.y > r.y0 && s.y < r.y1)) continue; const r = roomAt(L, job.scale, s.x, s.y); if (r) job.rooms.push({ id: 'r' + s.id, x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1, auto: true, ...(!r.sure && { guess: true }) }); }
  // Every wall within sight of a spot, partitions too
  const pad = 45 * job.scale, X = spots.map(s => s.x), Y = spots.map(s => s.y), close = (x0, y0, x1, y1) => spots.some(s => Math.hypot(Math.max(x0 - s.x, 0, s.x - x1), Math.max(y0 - s.y, 0, s.y - y1)) < pad); if (!spots.length) return;
  const W = wallsIn(L, job.scale, { x0: Math.min(...X) - pad, y0: Math.min(...Y) - pad, x1: Math.max(...X) + pad, y1: Math.max(...Y) + pad }); job.walls = { faces: W.faces.filter(([k, v, a, b]) => k ? close(a, v, b, v) : close(v, a, v, b)), corners: W.corners.filter(([x, y]) => close(x, y, x, y)) };
}
