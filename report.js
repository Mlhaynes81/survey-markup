// The pages after the plan in the finished PDF: the surveyed area drawn larger with a number on every item, then a table that says
// where each one is, which photos show it and what is not certain, then notes. The symbols stand beside their names, so the table is also the legend.
import { LAYERS, SPOTS, INFO, layerOf, typeOf, shapeOf, shapeBox, symbolHalf, labelAt, detailsOf } from './layers.js';
import { keysOf } from './camera.js';
import { roomOf, showFeet } from './suggest.js';

const LETTERS = { 'sprinkler.main': 'CM', 'sprinkler.branch': 'BL', 'sprinkler.head': 'S', 'sprinkler.riser': 'R', 'sprinkler.valve': 'V', 'sprinkler.fdc': 'FDC', 'alarm.horn': 'N', 'alarm.pull': 'PS', 'alarm.smoke': 'SD', 'alarm.heat': 'HD', 'alarm.duct': 'DD', 'alarm.panel': 'FP', 'alarm.module': 'M', 'structure.girder': 'G', 'structure.joist': 'J', 'structure.column': 'C', 'mech.duct': 'DU', 'mech.unit': 'EQ', 'mech.diffuser': 'D', 'mech.fan': 'CF', 'refrig.line': 'RL', 'refrig.unit': 'RE', 'elec.conduit': 'EC', 'elec.tray': 'CT', 'elec.light': 'L', 'elec.unit': 'EE', 'other.line': 'OL', 'other.area': 'OA', 'other.item': 'O' };
const num = v => String(+v.toFixed(3)), many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`, mid = m => m.pts.reduce((a, p) => [a[0] + p[0] / m.pts.length, a[1] + p[1] / m.pts.length], [0, 0]), unsure = m => !!m.doubt && !m.checked;

// S1, S2, D1 and so on, counted the way a sheet reads: rows from the top, left to right
export function idsFor(job, marks) {
  const ids = new Map(), row = 3 * (job.scale || 6), n = {}; for (const m of [...marks].sort((a, b) => { const p = mid(a), q = mid(b); return Math.round(p[1] / row) - Math.round(q[1] / row) || p[0] - q[0]; })) { const k = LETTERS[m.layer + '.' + m.type] || 'X'; ids.set(m, k + (n[k] = (n[k] || 0) + 1)); } return ids;
}
// Which side of its symbol each label goes on for the first page, so they do not cover each other. sizeOf gives a label's width and height. Answers are the middle of the label's left edge.
export function labelSpots(marks, unit, sizeOf) {
  const h = symbolHalf(unit), taken = [], out = new Map(), box = m => { const b = shapeBox(shapeOf(m)), [x, y] = m.pts[0]; return [x + b[0] * h, y + b[1] * h, x + b[2] * h, y + b[3] * h]; }; for (const m of marks) if (typeOf(m).kind === 'symbol') taken.push(box(m));
  for (const m of marks) { const [w, t] = sizeOf(m); if (!w) continue; let at = labelAt(m, unit); if (typeOf(m).kind === 'symbol') { const [x0, y0, x1, y1] = box(m), x = (x0 + x1) / 2, y = (y0 + y1) / 2, g = 2, all = [[x1 + g, y], [x0 - g - w, y], [x - w / 2, y0 - g - t / 2], [x - w / 2, y1 + g + t / 2], [x1 + g, y0 - t / 3], [x1 + g, y1 + t / 3], [x0 - g - w, y0 - t / 3], [x0 - g - w, y1 + t / 3]], hit = ([a, b]) => taken.reduce((n, o) => n + Math.max(0, Math.min(a + w, o[2]) - Math.max(a, o[0])) * Math.max(0, Math.min(b + t / 2, o[3]) - Math.max(b - t / 2, o[1])), 0); at = all.map((p, i) => [hit(p) + i * .1, p]).sort((a, b) => a[0] - b[0])[0][1]; } out.set(m, at); taken.push([at[0], at[1] - t / 2, at[0] + w, at[1] + t / 2]); }
  return out;
}
// Where something is, in words: distances from two walls of its room, or from the nearest photo spot
export function placeWords(job, m) {
  if (!job.scale) return ''; const ft = job.scale, [x, y] = mid(m), r = roomOf(job, { x, y }), t = typeOf(m), n = v => Math.max(0, v).toFixed(1) + ' ft', p = m.pts, dx = Math.abs(p.at(-1)[0] - p[0][0]) / ft, dy = Math.abs(p.at(-1)[1] - p[0][1]) / ft;
  const side = !r ? null : [x - r.x0 < r.x1 - x ? `${n((x - r.x0) / ft)} from left wall` : `${n((r.x1 - x) / ft)} from right wall`, y - r.y0 < r.y1 - y ? `${n((y - r.y0) / ft)} from top wall` : `${n((r.y1 - y) / ft)} from bottom wall`];
  const near = () => { const s = job.spots.map(s => [Math.hypot(s.x - x, s.y - y), s]).sort((a, b) => a[0] - b[0])[0]?.[1]; if (!s) return []; const a = (x - s.x) / ft, b = (y - s.y) / ft; return [`${n(Math.abs(a))} ${a < 0 ? 'left' : 'right'}`, `${n(Math.abs(b))} ${b < 0 ? 'up' : 'down'} from photo spot ${s.n}`]; }, at = side || near();
  if (t.kind === 'line') { const long = `${Math.hypot(dx, dy).toFixed(0)} ft`; return dx > 3 * dy ? `Runs left to right, ${long}. ${side ? side[1] : at.join(', ')}` : dy > 3 * dx ? `Runs top to bottom, ${long}. ${side ? side[0] : at.join(', ')}` : `Runs at an angle, ${long}. Middle ${at.join(', ')}`; }
  return (t.kind === 'area' ? `About ${dx.toFixed(0)} x ${dy.toFixed(0)} ft. Middle ` : '') + at.join(', ');
}

// Marks that are close together share one enlarged plan
function groupsOf(job, marks, ids) {
  const ft = job.scale || 6, left = [...marks], out = []; while (left.length) { const g = [left.shift()]; for (let i = 0; i < g.length; i++) for (let k = left.length - 1; k >= 0; k--) if (g[i].pts.some(p => left[k].pts.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 45 * ft))) g.push(...left.splice(k, 1)); out.push(g); }
  return out.sort((a, b) => b.length - a.length).slice(0, 4).map(marks => {
    const X = [], Y = []; for (const m of marks) for (const [x, y] of m.pts) { X.push(x); Y.push(y); const r = roomOf(job, { x, y }); if (r) { X.push(r.x0, r.x1); Y.push(r.y0, r.y1); } } for (const s of job.spots) if (X.some((x, i) => Math.hypot(x - s.x, Y[i] - s.y) < 25 * ft)) { X.push(s.x); Y.push(s.y); }
    const pad = 4 * ft, grow = (a, b, most) => { const c = (a + b) / 2, h = Math.max((b - a) / 2 + pad, 8 * ft); return [Math.max(0, c - h), Math.min(most, c + h)]; }, [x0, x1] = grow(Math.min(...X), Math.max(...X), job.sheet.W), [y0, y1] = grow(Math.min(...Y), Math.max(...Y), job.sheet.H); return { marks, area: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
  });
}

export async function detailPages({ doc, job, marks, spots, ids, bold, plain, fonts, shapeOps, circle, picture, lib: L }) {
  const { rgb } = L, ink = rgb(.08, .1, .11), soft = rgb(.36, .4, .43), ctx = doc.context, col = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), tone = hex => rgb(...col(hex)), ops3 = hex => col(hex).map(num).join(' '), W = 1224, H = 792, ft = job.scale || 6;
  const form = (p, ops, x, y, box, k = 1) => { const key = p.node.newXObject('S', ctx.register(ctx.flateStream(ops, { Type: 'XObject', Subtype: 'Form', BBox: box, Resources: { ...fonts, ExtGState: { G0: { CA: .45, ca: .45 }, G1: { ca: .14 }, G2: { ca: .85 } } } }))); p.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(k, 0, 0, k, x, y), L.drawObject(key), L.popGraphicsState()); };
  const wrap = (s, size, width, font = plain) => { const out = []; let line = ''; for (const w of font.clean(s).split(' ')) { const t = line ? line + ' ' + w : w; if (font.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = w; } else line = t; } return [...out, line]; };

  async function planAt(p, { marks, area }, x, top, w, h) { // one enlarged plan in a box, with its marks
    const k = Math.min(w / area.w, h / area.h), pw = area.w * k, ph = area.h * k, c = await picture(area, Math.min(7, Math.sqrt(3.2e6 / (area.w * area.h)))), im = await doc.embedJpg(await (await new Promise(ok => c.toBlob(ok, 'image/jpeg', .9))).arrayBuffer()), at = q => [(q[0] - area.x) * k, ph - (q[1] - area.y) * k];
    p.drawImage(im, { x, y: top - ph, width: pw, height: ph }); p.drawRectangle({ x, y: top - ph, width: pw, height: ph, color: rgb(1, 1, 1), opacity: .3 }); p.drawRectangle({ x, y: top - ph, width: pw, height: ph, borderColor: rgb(.6, .64, .67), borderWidth: .7 });
    const u = Math.max(4.6, Math.min(8, k * ft * .55)), z = 8.5, full = [0, 0, +num(pw), +num(ph)], taken = []; let back = '', front = ''; // big things under, symbols and names over
    for (const s of spots) { const [a, b] = at([s.x, s.y]); if (a < 0 || b < 0 || a > pw || b > ph) continue; const no = String(s.n); front += `q /G2 gs ${ops3(SPOTS.color)} RG 1.2 w 1 1 1 rg ${circle(a, b, 6)} b BT /F1 7 Tf ${ops3(SPOTS.color)} rg ${num(a - bold.widthOfTextAtSize(no, 7) / 2)} ${num(b - 2.5)} Td ${bold.encodeText(no)} Tj ET Q `; taken.push([a - 7, b - 7, a + 7, b + 7]); }
    const names = []; for (const m of marks) {
      const t = typeOf(m), hex = layerOf(m.layer).color, P = m.pts.map(at), dash = m.inferred || unsure(m) && t.kind !== 'symbol' ? '[6 4] 0 d ' : ''; if (t.kind === 'symbol') { const b = shapeBox(shapeOf(m)); taken.push([P[0][0] + b[0] * u, P[0][1] - b[3] * u, P[0][0] + b[2] * u, P[0][1] - b[1] * u]); names.push([m, P[0], u]); continue; }
      if (t.kind === 'line') { back += `q ${t.band ? '/G0 gs ' : ''}1 j 1 J ${ops3(hex)} RG ${num(Math.max(1.3, t.w * .8))} w ${dash}${P.map((q, i) => `${num(q[0])} ${num(q[1])} ${i ? 'l' : 'm'}`).join(' ')} S Q `; const i = P.slice(1).reduce((b, q, n) => Math.hypot(q[0] - P[n][0], q[1] - P[n][1]) > Math.hypot(P[b + 1][0] - P[b][0], P[b + 1][1] - P[b][1]) ? n : b, 0); names.push([m, [(P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2], 2]); }
      else { const X = P.map(q => q[0]), Y = P.map(q => q[1]), r = `${num(Math.min(...X))} ${num(Math.min(...Y))} ${num(Math.max(...X) - Math.min(...X))} ${num(Math.max(...Y) - Math.min(...Y))} re`; back += `q /G1 gs ${ops3(hex)} rg ${r} f Q q ${ops3(hex)} RG 1.2 w ${dash}${r} S Q `; names.push([m, [(X[0] + X[1]) / 2, (Y[0] + Y[1]) / 2], 0]); }
    }
    form(p, back + ' ', x, top - ph, full); form(p, front + ' ', x, top - ph, full); for (const m of marks) if (typeOf(m).kind === 'symbol') { const [a, b] = at(m.pts[0]); form(p, shapeOps(shapeOf(m), u, layerOf(m.layer).color, bold), x + a, top - ph + b, [-60, -60, 60, 60]); }
    let words = ''; for (const [m, [a, b], r] of names) { // the first side of the symbol where nothing else is
      const s = ids.get(m), wide = bold.widthOfTextAtSize(s, z), q = r + 2, spot = [[q, -3], [-q - wide, -3], [-wide / 2, q + 1], [-wide / 2, -q - 7], [q, q - 2], [-q - wide, q - 2], [q, -q - 5], [-q - wide, -q - 5], [q + 9, -3], [-wide / 2, q + 10]], hit = ([i, j]) => { const B = [a + i - 1, b + j - 1.5, a + i + wide + 1, b + j + 7]; return (B[0] < 0 || B[2] > pw || B[1] < 0 || B[3] > ph ? 50 : 0) + taken.reduce((n, o) => n + Math.max(0, Math.min(B[2], o[2]) - Math.max(B[0], o[0])) * Math.max(0, Math.min(B[3], o[3]) - Math.max(B[1], o[1])), 0); }, best = spot.map((v, n) => [hit(v) + n * .4, v]).sort((e, f) => e[0] - f[0])[0][1];
      const X = a + best[0], Y = b + best[1]; taken.push([X - 1, Y - 1.5, X + wide + 1, Y + 7]); words += `q /G2 gs 1 1 1 rg ${num(X - 1)} ${num(Y - 1.6)} ${num(wide + 2)} 9 re f Q BT /F1 ${z} Tf ${ops3(layerOf(m.layer).color)} rg ${num(X)} ${num(Y)} Td ${bold.encodeText(s)} Tj ET `; }
    form(p, words + ' ', x, top - ph, full);
    const bar = [100, 50, 20, 10, 5, 2].find(v => v * ft * k < w * .4) || 1, bw = bar * ft * k, by = top - ph - 14; p.drawRectangle({ x, y: by, width: bw, height: 3, color: ink }); p.drawText(`${bar} ft`, { x: x + bw + 5, y: by - 1.5, size: 8.5, font: bold, color: ink }); p.drawText('Left, right, top and bottom are as the sheet reads.', { x: x + bw + 34, y: by - 1.5, size: 8.5, font: plain, color: soft }); return by - 10;
  }

  const groups = groupsOf(job, marks, ids), taken = job.spots.flatMap(s => (s.extra || []).map(p => p.at)).filter(Boolean).sort((a, b) => a - b), day = t => new Date(t).toLocaleDateString(undefined, { dateStyle: 'long' });
  let p, cols, c, y; const head = first => { p = doc.addPage([W, H]); p.drawText(bold.clean(`${job.name}: survey markup${first ? '' : ', continued'}`).slice(0, 90), { x: 36, y: H - 44, size: 18, font: bold, color: ink }); if (first) p.drawText(plain.clean(`From ${many(job.spots.reduce((n, s) => n + keysOf(s).length, 0), 'photo')} at ${many(job.spots.filter(s => keysOf(s).length).length, 'spot')}${taken.length ? `, taken ${day(taken[0])}` : ''}. Base plan: ${job.file || 'the uploaded PDF'}.`).slice(0, 150), { x: 36, y: H - 60, size: 9.5, font: plain, color: soft }); };
  const COL = { w: 560 }, next = () => { if (++c >= cols.length) { head(false); cols = [36, 628]; c = 0; y = H - 66; } else y = H - 66; }, room = h => { if (y - h < 34) next(); };
  head(true); cols = [628]; c = 0; y = H - 40; if (groups.length) await planAt(p, groups[0], 36, H - 72, 568, H - 130);
  const X = () => cols[c], title = (t, hex) => { room(44); y -= 14; p.drawText(t.toUpperCase(), { x: X(), y, size: 10.5, font: bold, color: hex ? tone(hex) : ink }); y -= 4; p.drawRectangle({ x: X(), y, width: COL.w, height: .9, color: hex ? tone(hex) : ink }); y -= 3; };
  const cells = [[0, 34], [36, 218], [260, 124], [390, 170]]; // number, place, photos, notes
  for (const l of LAYERS.filter(l => marks.some(m => m.layer === l.id))) {
    title(l.name, l.color); for (const t of l.types) {
      const mine = marks.filter(m => m.layer === l.id && m.type === t.id).sort((a, b) => ids.get(a).localeCompare(ids.get(b), undefined, { numeric: true })); if (!mine.length) continue; room(34); y -= 13;
      const typed = [...new Set(mine.flatMap(m => m.auto || []))].map(k => mine.find(m => m[k])?.[k]).filter(Boolean).join(', '); form(p, t.kind === 'symbol' ? shapeOps(shapeOf({ layer: l.id, type: t.id, ...t.start }), 5.6, l.color, bold) : t.kind === 'line' ? `q ${t.band ? '/G0 gs ' : ''}${ops3(l.color)} RG ${num(Math.min(t.w, 6))} w -13 0 m 13 0 l S Q ` : `q /G1 gs ${ops3(l.color)} rg -11 -5 22 10 re f Q q ${ops3(l.color)} RG 1.3 w -11 -5 22 10 re S Q `, X() + 15, y + 3, [-40, -40, 40, 40]);
      const name = `${t.name} (${mine.length})`; p.drawText(name, { x: X() + 36, y, size: 9.5, font: bold, color: ink }); if (typed) p.drawText(plain.clean(`Typed in by hand: ${typed}`).slice(0, 90), { x: X() + 44 + bold.widthOfTextAtSize(name, 9.5), y, size: 8, font: plain, color: soft }); y -= 4;
      for (const m of mine) {
        const own = detailsOf(m).filter((_, i) => !(m.auto || []).includes(t.fields.filter(f => m[f] && f !== 'note')[i])), say = [unsure(m) && 'Not sure: ' + String(m.doubt).replace(/\.$/, '').replace(/^It is /, '').toLowerCase(), t.id === 'horn' ? (m.mount === 'W' ? 'On a wall' : '') : own.join('. '), m.note].filter(Boolean).join('. '), place = placeWords(job, m) + (m.give ? ` (+/- ${m.give < 1 ? '1' : Math.round(m.give)} ft)` : ''), rows = [[ids.get(m)], wrap(place, 8, cells[1][1]), wrap(m.from?.where || '', 8, cells[2][1]), wrap(say, 8, cells[3][1])], high = Math.max(...rows.map(r => r.length));
        room(high * 9.5 + 3); y -= 10; rows.forEach((r, i) => r.forEach((s, n) => { if (s) p.drawText(s, { x: X() + cells[i][0], y: y - n * 9.5, size: i ? 8 : 8.5, font: i ? plain : bold, color: i === 3 && unsure(m) ? rgb(.72, .1, .1) : i ? ink : tone(l.color) }); })); y -= (high - 1) * 9.5 + 1.5; p.drawRectangle({ x: X(), y: y - 1, width: COL.w, height: .3, color: rgb(.82, .85, .87) });
      } y -= 3;
    }
  }
  // ---------- notes ----------
  const made = marks.filter(m => m.from), ok = made.filter(m => m.checked).length, loose = marks.filter(unsure).map(m => ids.get(m)), give = marks.map(m => m.give).filter(Boolean).sort((a, b) => a - b), high = job.spots.filter(s => s.ceil), off = Object.values(job.cross?.wrong || {}).length;
  const typed = [job.ceil && `Ceiling or deck height ${showFeet(job.ceil)}${high.length ? ` (${high.map(s => `spot ${s.n}: ${showFeet(s.ceil)}`).join(', ')})` : ''}`, ...Object.keys(INFO).map(k => job.info?.[k] && `${INFO[k][0].toLowerCase()} ${job.info[k]}`), job.notes && job.notes.replace(/[.\s]+$/, '')].filter(Boolean).join(', ');
  const list = (name, rows) => { if (!rows.length) return; title(name); rows.forEach((s, i) => { const w = wrap(s, 8.5, COL.w - 16); room(w.length * 10.5 + 2); w.forEach((t, n) => { y -= 10.5; if (!n) p.drawText(`${i + 1}.`, { x: X(), y, size: 8.5, font: plain, color: soft }); p.drawText(t, { x: X() + 16, y, size: 8.5, font: plain, color: ink }); }); y -= 2; }); };
  list('Notes', [
    `Solid means it was seen in a photo. A dashed line or a question mark means it is not certain.${spots.length ? ' Numbered circles are where the photos were taken.' : ''}`, give.length && `Places are measured from the photos. Most are within about ${Math.max(1, Math.round(give[give.length >> 1]))} ft, and the loosest is within about ${Math.max(1, Math.round(give.at(-1)))} ft. Field verify.`, loose.length && `Check these first: ${loose.join(', ')}.`,
    `${ok ? ok === made.length ? 'Every item was' : `${ok} of ${made.length} items ${ok === 1 ? 'was' : 'were'}` : 'No item was'} checked by a person on the Claude page.`, typed && `Typed in by hand: ${typed}.`, job.read?.scale && `Plan scale read from ${many(job.read.votes, 'printed dimension')}.${job.read.title && Math.abs(job.scale / job.read.title - 1) > .015 ? ` The title block says ${job.read.titleWords}, which does not match them and was not used.` : ''}`, off && `${many(off, 'other find')} in the photos ${off === 1 ? 'was' : 'were'} ruled out. What Claude saw on the Claude page says why.`, 'Anything the photos do not show is not on this plan.'].filter(Boolean));
  list('Where the photos and the plan differ', job.cross?.differs || []); list('Also seen in the photos', job.cross?.notes || []);
  for (const [i, g] of groups.slice(1).entries()) { head(false); p.drawText(`Enlarged plan, area ${i + 2}`, { x: 36, y: H - 60, size: 9.5, font: plain, color: soft }); await planAt(p, g, 36, H - 72, W - 72, H - 130); }
}
