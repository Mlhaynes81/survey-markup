// Pictures of the plan for Claude, with the photo spots marked on it. Claude cannot be handed a PDF from a page, so it gets the drawing as a sharp picture, and the words on it as text.
import { drawSheet } from './plan.js';
import { roomOf } from './suggest.js';

const PINK = '#ff3d97', MOST = 1.12e6; // about the largest picture Claude sees at full detail
export const jpeg = c => new Promise(ok => c.toBlob(ok, 'image/jpeg', .9));

// The part of the sheet around some spots: their rooms, or 30 ft each way where there is no room
export function areaAround(job, spots, feet = 30) {
  const ft = job.scale, X = [], Y = []; for (const s of spots) { const r = roomOf(job, s), pad = (r ? 7 : feet) * ft; X.push(s.x - (r ? 0 : pad), s.x + (r ? 0 : pad)); Y.push(s.y - (r ? 0 : pad), s.y + (r ? 0 : pad)); if (r) { X.push(r.x0 - pad, r.x1 + pad); Y.push(r.y0 - pad, r.y1 + pad); } }
  const x = Math.max(0, Math.min(...X)), y = Math.max(0, Math.min(...Y)); return { x, y, w: Math.min(job.sheet.W, Math.max(...X)) - x, h: Math.min(job.sheet.H, Math.max(...Y)) - y };
}
// marks: things already on the list, [{ x, y, id }], drawn with their numbers so later photos can be matched to them.
// here: the one spot a photo was taken from. ways: pink lines for the directions the person gave. grid: feet from the picture's top left corner, so Claude can say where things are.
export async function planPicture(page, job, area, spots, { here = null, ways = [], grid = false, bar: rule = true, big = MOST, marks = [] } = {}) {
  const k = Math.min(6, Math.sqrt(big / (area.w * area.h))), base = await drawSheet(page, k, area, true); await base.done; const c = document.createElement('canvas'); c.width = base.width; c.height = base.height; const g = c.getContext('2d'), z = c.width / area.w, at = (x, y) => [(x - area.x) * z, (y - area.y) * z], u = Math.max(.7, Math.min(1.4, Math.max(c.width, c.height) / 1100)); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(base, 0, 0);
  if (grid) {
    const w = area.w / job.scale, h = area.h / job.scale, step = [1, 2, 5, 10, 20, 50, 100].find(s => Math.max(w, h) / s <= 16) || 200, f = job.scale * z; g.strokeStyle = PINK; g.lineWidth = Math.max(1, u); g.globalAlpha = .33; g.beginPath(); for (let v = step; v < w; v += step) { g.moveTo(v * f, 0); g.lineTo(v * f, c.height); } for (let v = step; v < h; v += step) { g.moveTo(0, v * f); g.lineTo(c.width, v * f); } g.stroke(); g.globalAlpha = 1;
    g.font = `700 ${17 * u}px Arial`; g.textBaseline = 'middle'; const say = (t, x, y) => { const n = g.measureText(t).width + 8 * u; g.fillStyle = '#fffd'; g.fillRect(x - n / 2, y - 11 * u, n, 22 * u); g.fillStyle = PINK; g.textAlign = 'center'; g.fillText(t, x, y + u); }; for (let v = step; v < w - step * .3; v += step) say(v, v * f, 13 * u); for (let v = step; v < h - step * .3; v += step) say(v, 18 * u, v * f);
  }
  g.lineWidth = 4 * u; g.strokeStyle = PINK; g.setLineDash([14 * u, 9 * u]); for (const r of new Set(spots.map(s => roomOf(job, s)).filter(Boolean))) { const [a, b] = at(r.x0, r.y0), [d, e] = at(r.x1, r.y1); g.strokeRect(a, b, d - a, e - b); } g.setLineDash([]);
  for (const { s, dir } of ways) { const [x, y] = at(s.x, s.y), a = dir * Math.PI / 180; g.lineWidth = 6 * u; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 58 * u * Math.sin(a), y - 58 * u * Math.cos(a)); g.stroke(); }
  g.font = `700 ${15 * u}px Arial`; g.textBaseline = 'middle'; g.textAlign = 'left'; for (const m of marks) { if (m.pts) { const p = m.pts.map(q => at(...q)); g.strokeStyle = '#0b3fc4'; g.lineWidth = 3 * u; g.globalAlpha = .55; g.beginPath(); p.forEach(q => g.lineTo(...q)); g.stroke(); g.globalAlpha = 1; } const [x, y] = m.pts ? at((m.pts[0][0] + m.pts.at(-1)[0]) / 2, (m.pts[0][1] + m.pts.at(-1)[1]) / 2) : at(m.x, m.y), w = g.measureText(m.id).width; g.fillStyle = '#fffe'; g.fillRect(x + 7 * u, y - 10 * u, w + 6 * u, 20 * u); g.fillStyle = '#0b3fc4'; g.beginPath(); g.arc(x, y, 6 * u, 0, 7); g.fill(); g.fillText(m.id, x + 10 * u, y + u); }
  for (const s of spots) { const [x, y] = at(s.x, s.y), r = 20 * u; g.fillStyle = PINK; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.lineWidth = 3 * u; g.strokeStyle = '#fff'; g.stroke(); g.strokeStyle = PINK; g.fillStyle = '#fff'; g.font = `800 ${22 * u}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(here ? '●' : s.n, x, y + u); }
  const bar = 10 * job.scale * z; if (rule && bar > 30 && bar < c.width * .6) { const y = c.height - 16 * u; g.fillStyle = '#fffd'; g.fillRect(4, y - 26 * u, bar + 70 * u, 40 * u); g.fillStyle = '#111'; g.fillRect(12, y - 3 * u, bar, 6 * u); g.font = `700 ${17 * u}px Arial`; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText('10 ft', 18 + bar, y + 5 * u); }
  return { blob: await jpeg(c), k: z };
}
// Words printed on the plan near a spot, nearest first: room names, notes, pipe sizes
export function wordsNear(lines, job, spots, feet = 28, most = 24) {
  const seen = new Set(), out = []; for (const t of lines?.texts || []) { if (!/[A-Za-z]{2,}|\d+\s*["”]/.test(t.str) || t.str.length > 90) continue; const d = Math.min(...spots.map(s => Math.hypot(t.at[0] - s.x, t.at[1] - s.y))) / job.scale; if (d < feet) out.push([d, t.str]); }
  return out.sort((a, b) => a[0] - b[0]).map(o => o[1]).filter(s => !seen.has(s) && seen.add(s)).slice(0, most);
}
