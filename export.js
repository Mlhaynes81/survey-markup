// Makes the marked-up PDF, opens surveys exported before December 24, 2026 (ZIP files), and hands files to the phone. book.js makes the file that leaves the phone.
import { loadScript } from './plan.js';
import { LAYERS, SPOTS, layerOf, typeOf, shapeOf, shapeBox, symbolHalf, labelSize, labelOf, labelAt, detailsOf } from './layers.js';
import { SHOTS, ORDER, shrink, keysOf, faced, waysOf } from './camera.js';
import { idsFor, labelSpots, detailPages } from './report.js';

export const LIB = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
export const SRI = 'sha512-z8IYLHO8bTgFqj+yrPyIJnzBDf7DDhWwiEsk4sY+Oe6J2M+WQequeGS7qioI5vT6rXgVRb4K1UVQC5ER7MKzKQ==';
const num = v => String(+v.toFixed(3));
const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const safeName = s => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Survey';

// From positions on the sheet as seen (top left, y down) to the PDF's own coordinates, for any page rotation.
// turn is the matrix that keeps symbols and text upright on a rotated sheet.
export function mapper({ rot, view: [x0, y0, x1, y1] }) {
  const to = { 0: (x, y) => [x0 + x, y1 - y], 90: (x, y) => [x0 + y, y0 + x], 180: (x, y) => [x1 - x, y0 + y], 270: (x, y) => [x1 - y, y1 - x] }[rot];
  const o = to(0, 0), r = to(1, 0), u = to(0, -1);
  return { to, rot, turn: [r[0] - o[0], r[1] - o[1], u[0] - o[0], u[1] - o[1]] };
}

const circle = (x, y, r) => { const k = .5523 * r, p = (...a) => a.map(num).join(' '); return `${p(x + r, y)} m ${p(x + r, y + k, x + k, y + r, x, y + r)} c ${p(x - k, y + r, x - r, y + k, x - r, y)} c ${p(x - r, y - k, x - k, y - r, x, y - r)} c ${p(x + k, y - r, x + r, y - k, x + r, y)} c h`; };
// Drawing commands for a symbol around 0,0 with y up
function shapeOps(prims, h, hex, font) {
  const col = rgbOf(hex).map(num).join(' '); let o = `q 1 j ${col} RG `;
  for (const s of prims) {
    if (s.t) { const z = s.s * h, t = font.clean(s.t); o += `BT /F1 ${num(z)} Tf ${col} rg ${num(s.at[0] * h - font.widthOfTextAtSize(t, z) / 2)} ${num(-s.at[1] * h - z * .36)} Td ${font.encodeText(t)} Tj ET `; continue; }
    let path = s.c ? circle(s.c[0] * h, -s.c[1] * h, s.c[2] * h) : ''; if (s.p) for (let i = 0; i < s.p.length; i += 2) path += `${num(s.p[i] * h)} ${num(-s.p[i + 1] * h)} ${i ? 'l' : 'm'} `;
    o += `${num(h * .15 * (s.w || 1))} w ${s.f === 'solid' ? col : '1 1 1'} rg ${path} ${s.f ? 'b' : s.z || s.c ? 's' : 'S'} `;
  }
  return o + 'Q';
}

// Standard PDF fonts only know some characters. clean() swaps the rest.
export function cleaner(f) { f.clean = s => [...String(s).replace(/[\u2033\u201d\u201c]/g, '"').replace(/[\u2032\u2019\u2018]/g, "'").replace(/\s+/g, ' ')].map(c => { try { f.encodeText(c); return c; } catch { return '?'; } }).join(''); return f; }
// Keep one sheet of a set, its drawing layers included, and drop everything only the other sheets used
export function keepSheet(d, index) {
  const { PDFName: N, PDFDict, PDFArray, PDFRef, PDFStream } = window.PDFLib;
  for (let i = d.getPageCount() - 1; i >= 0; i--) if (i !== index) d.removePage(i);
  for (const k of ['Outlines', 'Names', 'Dests', 'PageLabels', 'StructTreeRoot', 'OpenAction', 'AcroForm', 'Threads']) d.catalog.delete(N.of(k));
  const c = d.context, keep = new Set(), walk = [c.trailerInfo.Root, c.trailerInfo.Info]; while (walk.length) {
    const o = walk.pop(); if (!o) continue;
    if (o instanceof PDFRef) { if (!keep.has(o)) { keep.add(o); walk.push(c.lookup(o)); } }
    else if (o instanceof PDFDict) for (const [, v] of o.entries()) walk.push(v); else if (o instanceof PDFArray) for (const v of o.asArray()) walk.push(v); else if (o instanceof PDFStream) walk.push(o.dict);
  }
  for (const [r] of c.enumerateIndirectObjects()) if (!keep.has(r)) c.delete(r);
}

export async function buildPdf(job, { get, say, unit, legend, photos, picture }) {
  say('Loading the PDF tools…'); await loadScript(LIB, SRI);
  const { PDFDocument, PDFName: N, PDFString, PDFHexString, PDFDict, PDFArray, StandardFonts } = window.PDFLib;
  const on = id => !job.hidden.includes(id), plainMarks = job.marks.filter(m => on(m.layer)), ids = idsFor(job, plainMarks), marks = plainMarks.map(m => ({ ...m, tag: ids.get(m) })), seen = on('spots') ? job.spots : [], spots = legend ? [] : seen; // with the enlarged plan, the photo spots are shown there and not on the sheet
  let doc, page, map, warn = '';
  say('Opening the plan…');
  try {
    doc = await PDFDocument.load(await (await get('plan')).arrayBuffer(), { updateMetadata: false });
    page = doc.getPages()[job.pageIndex]; map = mapper(job.sheet); // taken before the other sheets go: the library's page list does not notice removals
    if (doc.getPageCount() > 1) keepSheet(doc, job.pageIndex);
  } catch (e) { // locked PDFs cannot be added to, so use a picture of the sheet
    console.warn(e); const c = await picture(); doc = await PDFDocument.create(); page = doc.addPage([job.sheet.W, job.sheet.H]);
    page.drawImage(await doc.embedJpg(await (await new Promise(ok => c.toBlob(ok, 'image/jpeg', .9))).arrayBuffer()), { x: 0, y: 0, width: job.sheet.W, height: job.sheet.H });
    map = mapper({ rot: 0, view: [0, 0, job.sheet.W, job.sheet.H] }); warn = 'This PDF is locked against changes, so the plan in the export is a picture';
  }
  const ctx = doc.context, bold = await doc.embedFont(StandardFonts.HelveticaBold), plain = await doc.embedFont(StandardFonts.Helvetica);
  cleaner(bold); cleaner(plain);

  // One switchable PDF layer per discipline
  say('Adding the marks…');
  const used = [...(spots.length ? [SPOTS] : []), ...LAYERS.filter(l => marks.some(m => m.layer === l.id))], groups = {};
  if (used.length) {
    for (const l of used) groups[l.id] = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFHexString.fromText(l.name) }));
    let props = doc.catalog.lookupMaybe(N.of('OCProperties'), PDFDict); if (!props) { props = ctx.obj({ OCGs: [], D: { Order: [], ON: [] } }); doc.catalog.set(N.of('OCProperties'), props); }
    const list = (d, k) => { let a = d.lookupMaybe(N.of(k), PDFArray); if (!a) { a = ctx.obj([]); d.set(N.of(k), a); } return a; }, D = props.lookup(N.of('D'), PDFDict);
    for (const r of Object.values(groups)) { list(props, 'OCGs').push(r); list(D, 'Order').push(r); list(D, 'ON').push(r); }
  }
  let annots = page.node.Annots(); if (!annots) { annots = ctx.obj([]); page.node.set(N.of('Annots'), annots); }
  const now = PDFString.fromDate(new Date()), fonts = { Font: { F1: bold.ref } };
  function put(layer, sub, rect, ops, { box = rect, matrix, res = {}, subject, text = '', ...extra }) {
    const form = ctx.register(ctx.flateStream(ops, { Type: 'XObject', Subtype: 'Form', BBox: box.map(v => +num(v)), ...(matrix && { Matrix: [...matrix, 0, 0] }), Resources: res }));
    annots.push(ctx.register(ctx.obj({ Type: 'Annot', Subtype: sub, Rect: rect.map(v => +num(v)), F: 4, P: page.ref, OC: groups[layer.id], AP: { N: form }, NM: PDFString.of(crypto.randomUUID?.() ?? String(Math.random())), T: PDFHexString.fromText('Survey Markup'), Subj: PDFHexString.fromText(subject), Contents: PDFHexString.fromText(text), M: now, CreationDate: now, ...extra })));
  }
  // Something drawn upright around a point: symbols, labels and photo spots
  function upright(layer, sub, x, y, box, ops, more) {
    const [a, b, c, d] = map.turn, [px, py] = map.to(x, y), X = [], Y = []; for (const u of [box[0], box[2]]) for (const v of [box[1], box[3]]) { X.push(px + a * u + c * v); Y.push(py + b * u + d * v); }
    put(layer, sub, [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)], ops, { box, matrix: map.turn, res: fonts, ...more });
  }

  // Photo spots go under the marks
  for (const s of spots) {
    const r = 8.5 * unit, reach = 27 * unit, col = rgbOf(SPOTS.color).map(num).join(' '), at = (deg, d) => `${num(d * Math.sin(deg * Math.PI / 180))} ${num(d * Math.cos(deg * Math.PI / 180))}`, no = String(s.n), z = r * (no.length > 2 ? .9 : 1.2);
    let o = `q /G0 gs ${col} rg `; for (const c of waysOf(s)) o += `0 0 m ${[-20, -10, 0, 10, 20].map(i => at(c + i, reach) + ' l').join(' ')} h f `;
    o += `Q q ${col} RG ${num(1.8 * unit)} w 1 1 1 rg ${circle(0, 0, r)} b BT /F1 ${num(z)} Tf ${col} rg ${num(-bold.widthOfTextAtSize(no, z) / 2)} ${num(-z * .36)} Td ${bold.encodeText(no)} Tj ET Q`;
    upright(SPOTS, 'Stamp', s.x, s.y, [-reach - 1, -reach - 1, reach + 1, reach + 1], o, { subject: `Photo spot ${s.n}`, text: `${many(keysOf(s).length, 'photo')}${waysOf(s).length ? `, facing ${waysOf(s).map(w => Math.round((w % 360 + 360) % 360)).join(', ')} degrees clockwise from the top of the sheet` : ''}`, C: rgbOf(SPOTS.color), Name: 'SMspot', res: { ...fonts, ExtGState: { G0: { ca: .4 } } } });
  }
  const order = { area: 0, line: 1, symbol: 2 }, z = labelSize(unit), wideOf = m => Math.max(0, ...labelOf(m).map(s => bold.widthOfTextAtSize(bold.clean(s), z))), clear = labelSpots(marks, unit, m => [wideOf(m), z * 1.2 * labelOf(m).length]);
  for (const m of [...marks].sort((a, b) => order[typeOf(a).kind] - order[typeOf(b).kind])) {
    const L = layerOf(m.layer), t = typeOf(m), C = rgbOf(L.color), col = C.map(num).join(' '), words = [m.tag || (m.of && `Part of ${ids.get(plainMarks.find(o => o.id === m.of)) || 'a run'}`), ...detailsOf(m), t.kind === 'symbol' ? '' : m.inferred ? 'Worked out, not seen' : 'Seen', m.auto?.length && 'From the job details: ' + m.auto.map(k => ({ size: 'size', head: 'sprinkler type' })[k] || k).join(' and '), m.note, m.from && `Found by Claude in photos. ${m.from.where}. ${m.from.moved ? 'Moved by hand' : `Within about ${m.from.give} ft`}. ${m.checked ? 'Checked by a person' : m.doubt ? 'Not sure: ' + m.doubt.replace(/\.$/, '') : 'Not checked by a person yet'}`].filter(Boolean).join('. '), w = (t.w || 1.6) * unit, dash = m.inferred ? [8 * unit, 5 * unit].map(v => +num(v)) : null;
    const info = { subject: t.name, text: words, C, ...(t.kind !== 'symbol' && { BS: { W: +num(w), S: dash ? 'D' : 'S', ...(dash && { D: dash }) } }) }, d = dash ? `[${dash.join(' ')}] 0 d ` : '';
    if (t.kind === 'symbol') { const h = symbolHalf(unit), s = shapeOf(m), b = shapeBox(s); upright(L, 'Stamp', ...m.pts[0], [(b[0] - .15) * h, (-b[3] - .15) * h, (b[2] + .15) * h, (-b[1] + .15) * h], shapeOps(s, h, L.color, bold), { ...info, Name: 'SM' + t.id }); }
    else {
      const p = m.pts.map(q => map.to(...q)), xs = p.map(q => q[0]), ys = p.map(q => q[1]), e = w / 2 + (t.kind === 'line' ? 1 : 0), R = [Math.min(...xs) - e, Math.min(...ys) - e, Math.max(...xs) + e, Math.max(...ys) + e];
      if (t.kind === 'line') put(L, 'PolyLine', R, `q ${t.band ? '/G0 gs ' : ''}1 j ${col} RG ${num(w)} w ${d}${p.map((q, i) => `${num(q[0])} ${num(q[1])} ${i ? 'l' : 'm'}`).join(' ')} S Q`, { ...info, res: t.band ? { ExtGState: { G0: { CA: .45, ca: .45 } } } : {}, Vertices: p.flat().map(v => +num(v)), LE: ['None', 'None'], ...(t.band && { CA: .45 }) });
      else { const r = `${num(R[0] + e)} ${num(R[1] + e)} ${num(R[2] - R[0] - w)} ${num(R[3] - R[1] - w)} re`; put(L, 'Square', R, `q /G0 gs ${col} rg ${r} f Q q ${col} RG ${num(w)} w ${d}${r} S Q`, { ...info, res: { ExtGState: { G0: { ca: .14 } } } }); }
    }
    const lines = labelOf(m).map(bold.clean); if (!lines.length) continue;
    const lead = z * 1.2, wide = Math.max(...lines.map(s => bold.widthOfTextAtSize(s, z))), h = lead * lines.length;
    upright(L, 'FreeText', ...(clear.get(m) || labelAt(m, unit)), [-1.5, -h / 2, wide + 1.5, h / 2], `q /G0 gs 1 1 1 rg -1.5 ${num(-h / 2)} ${num(wide + 3)} ${num(h)} re f Q BT /F1 ${num(z)} Tf ${num(lead)} TL ${col} rg 0 ${num(h / 2 - lead * .8)} Td ${lines.map(s => bold.encodeText(s) + ' Tj T*').join(' ')} ET`,
      { subject: t.name + ' label', text: lines.join('\n'), res: { ...fonts, ExtGState: { G0: { ca: .82 } } }, DA: PDFString.of(`${col} rg /F1 ${num(z)} Tf`), DS: PDFString.of(`font-family:Helvetica;font-weight:bold;font-size:${num(z)}pt;color:${L.color};`), Rotate: map.rot, BS: { W: 0 } });
  }
  if (legend && used.length) { say('Drawing the enlarged plan…'); await detailPages({ doc, job, marks: plainMarks, spots: seen, ids, bold, plain, fonts, shapeOps, circle, picture, lib: window.PDFLib }); }
  if (photos) for (const s of spots) { const more = s.extra || []; say(`Adding photos from spot ${s.n}…`); if (Object.keys(s.shots).length) await photoPage(s); for (let i = 0; i < more.length; i += 6) await extraPage(s, more.slice(i, i + 6), i); }
  say('Saving…');
  return { name: `${safeName(job.name)} Survey Markup.pdf`, blob: new Blob([await doc.save({ useObjectStreams: false })], { type: 'application/pdf' }), warn };

  // ---------- extra pages ----------
  async function photoPage(s) {
    const p = doc.addPage([1224, 792]), ink = rgb(.08, .1, .11), soft = rgb(.36, .4, .43); p.drawText(`Spot ${s.n}`, { x: 36, y: 742, size: 26, font: bold, color: ink }); p.drawText(plain.clean(job.name).slice(0, 110), { x: 36, y: 722, size: 12, font: plain, color: soft });
    let x = 36; for (const k of ['L', 'C', 'R']) {
      const shot = s.shots[k], w = 376, top = 690; p.drawText(SHOTS[k].name, { x, y: 698, size: 14, font: bold, color: ink });
      const blob = shot && await get('p/' + shot.id);
      if (blob) { const small = await shrink(blob, 1700, shot.turn90), im = await doc.embedJpg(await small.blob.arrayBuffer()), f = Math.min(w / im.width, 610 / im.height); p.drawImage(im, { x, y: top - im.height * f, width: im.width * f, height: im.height * f });
        p.drawText([new Date(shot.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), k !== 'C' && shot.turn != null && `turned ${Math.abs(Math.round(shot.turn))} degrees ${shot.turn < 0 ? 'left' : 'right'}`, shot.tilt != null && `tilted ${Math.round(shot.tilt)} degrees up`].filter(Boolean).map(plain.clean).join(', '), { x, y: top - im.height * f - 15, size: 10, font: plain, color: soft });
      } else p.drawText('No photo', { x, y: top - 20, size: 12, font: plain, color: soft });
      x += w + 12;
    }
  }
  async function extraPage(s, list, from) { // six to a page
    const p = doc.addPage([1224, 792]), ink = rgb(.08, .1, .11), soft = rgb(.36, .4, .43); p.drawText(`Spot ${s.n}, photos`, { x: 36, y: 742, size: 26, font: bold, color: ink }); p.drawText(plain.clean(job.name).slice(0, 110), { x: 36, y: 722, size: 12, font: plain, color: soft });
    for (const [n, shot] of list.entries()) {
      const x = 36 + n % 3 * 388, top = 702 - Math.floor(n / 3) * 334, blob = await get('p/' + shot.id); if (!blob) { p.drawText('No photo', { x, y: top - 20, size: 12, font: plain, color: soft }); continue; }
      const small = await shrink(blob, 1400, shot.turn90), im = await doc.embedJpg(await small.blob.arrayBuffer()), f = Math.min(376 / im.width, 300 / im.height); p.drawImage(im, { x, y: top - im.height * f, width: im.width * f, height: im.height * f });
      p.drawText(plain.clean(`Photo ${Object.keys(s.shots).length + from + n + 1}, ${new Date(shot.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`), { x, y: top - im.height * f - 14, size: 10, font: plain, color: soft });
    }
  }
}

// ---------- ZIP ----------
// Opens an older export, also after a computer has unpacked and repacked it
export async function readZip(file) {
  const bad = say => Object.assign(new Error(say), { say }), tail = new DataView(await file.slice(Math.max(0, file.size - 66000)).arrayBuffer()); let e = tail.byteLength - 22; while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw bad('That file is not a ZIP.');
  const n = tail.getUint16(e + 10, true), at = tail.getUint32(e + 16, true), v = new DataView(await file.slice(at, at + tail.getUint32(e + 12, true)).arrayBuffer()), dec = new TextDecoder(), all = new Map();
  for (let i = 0, p = 0; i < n; i++) { const name = dec.decode(new Uint8Array(v.buffer, p + 46, v.getUint16(p + 28, true))).replaceAll('\\', '/'); all.set(name, { how: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) }); p += 46 + v.getUint16(p + 28, true) + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); }
  const take = async (end, type) => { const key = all.has(end) ? end : [...all.keys()].find(k => k.endsWith('/' + end)), f = all.get(key); if (!f) return null; const h = new DataView(await file.slice(f.at, f.at + 30).arrayBuffer()), from = f.at + 30 + h.getUint16(26, true) + h.getUint16(28, true), raw = file.slice(from, from + f.size); if (f.how === 0) return new Blob([await raw.arrayBuffer()], { type }); if (f.how === 8) return new Blob([await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()], { type }); throw bad('That ZIP was packed in a way the app cannot open.'); };
  const info = await take('Survey data.json', 'application/json'); if (!info) throw bad('That ZIP is not a job saved from this app.'); const data = JSON.parse(await info.text()); if (!data?.sheet || !Array.isArray(data.spots)) throw bad('That saved job is not complete.');
  const plan = await take([...all.keys()].find(k => /\.pdf$/i.test(k)) || '', 'application/pdf'); if (!plan) throw bad('The plan is missing from that saved job.');
  const photos = new Map(); for (const s of data.spots) for (const k of Object.keys(s.shots || {})) { const p = s.shots[k], b = p.file && await take(p.file, p.type || 'image/jpeg'); if (b) { photos.set(p.id, { blob: b, turn90: p.turn90 }); delete p.file; } else delete s.shots[k]; }
  for (const s of data.spots) if (s.extra) { const kept = []; for (const p of s.extra) { const b = p.file && await take(p.file, p.type || 'image/jpeg'); if (b) { photos.set(p.id, { blob: b, turn90: p.turn90 }); delete p.file; kept.push(p); } } s.extra = kept; }
  return { data, plan, photos };
}

// ---------- handing the file over ----------
export const CLAUDE_PAGE = 'https://claude.ai/artifact/4jY1CskpuUqfM5Eb9AmVsD'; // private to its owner until they share it. Phones with the Claude app open it there
export const inClaude = () => !!window.claude?.use;
export const copyLink = async () => { try { await navigator.clipboard.writeText(CLAUDE_PAGE); return 'Link copied. Paste it in Chrome or Safari.'; } catch { return 'Open this in Chrome or Safari: ' + CLAUDE_PAGE; } };
export const phone = window.Phone || null; // only in the installed Android app: saves files and opens other apps (android/Main.java)
const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
let saved = null; // the last file saved, so sharing it does not save it twice
let turn = Promise.resolve(); const inTurn = f => (turn = turn.then(f, f)); // the phone writes one file at a time
const savePhone = f => inTurn(async () => { await write(f, () => phone.start(f.name, f.blob.type || 'application/octet-stream')); saved = f; });
// A photo in the phone's own Pictures folder, where the gallery shows it and removing the app does not delete it
export const canKeep = () => !!phone?.startPhoto;
export const keepPhoto = (blob, name, folder) => inTurn(() => write({ blob }, () => phone.startPhoto(safeName(name), blob.type || 'image/jpeg', safeName(folder).slice(0, 80))));
async function write(f, start) { // a piece at a time, so a job with many photos does not fill the phone's memory
  const bad = () => Object.assign(new Error('not saved'), { say: 'It was not saved. The phone may be out of space.' }), size = 3 * 2 ** 19; if (!start()) throw bad();
  for (let at = 0; at < f.blob.size; at += size) if (!phone.add(await base64(f.blob.slice(at, at + size)))) throw bad();
  if (!phone.finish()) throw bad();
}
export const canShare = f => { try { return !!phone || !inClaude() && !!navigator.canShare?.({ files: [new File([f.blob], f.name, { type: f.blob.type })] }); } catch { return false; } };
// words: goes along as the message. With it the phone app opens the Claude app straight away when it can
export async function shareFile(f, words = '') { if (phone) { if (saved !== f) await savePhone(f); return void (words && phone.shareWith ? phone.shareWith(words) : phone.share()); } await navigator.share({ files: [new File([f.blob], f.name, { type: f.blob.type })], ...(words && { text: words }) }); }
export async function saveFile(f) {
  if (phone) return savePhone(f);
  if (inClaude()) {
    const d = await window.claude.use('downloads'); if (!d) throw Object.assign(new Error('no downloads'), { say: 'Files cannot be saved here. Open this page in Chrome or Safari and try again.' });
    try { return await d.save({ filename: f.name, data: f.blob }); } catch (e) { throw Object.assign(e, { say: { declined: 'It was not saved.', rate_limited: 'A save is already open. Finish that one first.', host_unavailable: 'The Claude app cannot save files. Open this page in Chrome or Safari and try again.' }[e.code] }); }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f.blob); a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
