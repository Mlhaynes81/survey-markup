// The one file that leaves the phone: a PDF that any Claude chat can read, and people too.
// Page 1 says what to do and holds what was typed in. Then the plan, the plan with the photo spots on it, and the photos with where each was taken.
// The Claude page opens the same file: the survey's data is attached to it, and the photos are taken back out of their pages.
import { loadScript } from './plan.js';
import { INFO } from './layers.js';
import { ORDER, shrink, keysOf, shotOf, nameOf, faced, lensOf, DARK } from './camera.js';
import { roomOf, heightAt, showFeet } from './suggest.js';
import { areaAround, planPicture } from './planpic.js';
import { LIB, SRI, keepSheet, cleaner, safeName } from './export.js';

export const MESSAGE = 'Mark up the plan in this file from my site photos. Page 1 says how. Look at every photo first, and ask me if something is not clear.';
const HOW = (o) => [
  ['h', 'What is in this file'],
  ['-', `Page ${o.plan}: the plan as I uploaded it. Use this page as the base for the markup.`],
  ['-', `Page${o.maps.length > 1 ? 's' : ''} ${o.maps.join(' and ')}: the same plan with my photo spots numbered, and a grid in feet.`],
  ['-', `Pages ${o.first} to ${o.last}: ${o.count} photos. Each says which spot it is from and what the phone measured. They are stored at a larger size than the page shows, so take them out with code and zoom in.`],
  ['h', 'What I typed in'], ...o.typed.map(t => ['-', t]),
  ['h', 'How to do it'],
  ['1.', 'Look at every photo before you mark anything. For each one work out the room, where I stood and which way I faced, from the walls, doors, windows, columns and fixtures. I tapped the spots by hand, so they can be off by a few feet.'],
  ['2.', 'Keep one list of real things for the whole survey. Each time you see something, first ask whether it is already on the list, seen from another side or in other light. Two photos of one diffuser are one diffuser. Count two only when one photo shows both, or when what is around them is clearly different.'],
  ['3.', 'Measure. A tile ceiling is the best ruler: count the tiles, usually 2 ft x 4 ft or 2 ft x 2 ft, from a wall that is on the plan. Without tiles, use the point where the sight lines from two spots cross, with the camera angles and the ceiling height.'],
  ['4.', 'Check each item in a second photo where there is one. Note where the photos and the plan do not agree.'],
  ['5.', 'Cover everything overhead: sprinklers and their pipe, fire alarm devices, structure, ducts, diffusers and equipment, refrigeration lines, conduit and lights, and anything else that sprinkler pipe would have to avoid. Look in coolers and freezers too. Read every size, tag and label you can, and note anything corroded, painted, damaged or missing.'],
  ['6.', 'Follow the sprinkler pipe. Some photos may be taken above the ceiling. Trace every main, branch line and drop in them, and read the sizes cast on fittings and couplings. A drop goes straight down to its sprinkler, so match the drops to the sprinklers you found from below, and place each branch line over the sprinklers it feeds. Draw pipe solid where a photo shows it and dashed where something hides it. Say what each line feeds, and where the main is fed from.'],
  ['7.', 'Ask me about anything the photos do not settle. Say what you see and what you need to know. Do not guess quietly.'],
  ['h', `What to give me: one PDF called "${o.name} - Survey Markup.pdf"`],
  ['-', `First, page ${o.plan} of this file with a small mark and a number on each item (S1, S2, N1). Make them PDF annotations, so I can still move and edit them. Use symbols and one color for each discipline. Solid is what a photo shows. Dashed is what you worked out.`],
  ['-', 'Then the surveyed area drawn larger with the same numbers, a legend that shows the symbols, and a table for each discipline: number, distance from two walls, and the photos that show it. For pipe also the size, where it was read, and what it feeds. After that, notes: how close the places are, what to check first, what the photos do not show, where each size was read, and anything else worth knowing, such as tags, gauges, damage and missing parts.'],
  ['-', 'Look at the finished pages before you send them. The count must be right, nothing may be marked twice, every label must be readable, and nothing may sit outside its room.'],
  ['-', 'Do not write that anything is approved or acceptable, and do not copy text from NFPA standards. If the sheet carries a stamp or a signature, say so and leave it as it is.'],
  ['', 'If you cannot run code or make files here, tell me to turn on "Code execution and file creation" in Settings, under Capabilities.'],
];

// job: the survey. page: the plan's sheet as plan.js opened it, for the pictures of it
export async function buildBook(job, { get, say, page }) {
  say('Loading the PDF tools…'); await loadScript(LIB, SRI); const L = window.PDFLib, { PDFDocument, PDFName: N, PDFString, StandardFonts, rgb } = L, spots = job.spots.filter(s => keysOf(s).length), all = spots.flatMap(s => keysOf(s).map(k => ({ s, k, p: shotOf(s, k) }))); let doc, warn = '';
  say('Adding the plan…'); try { doc = await PDFDocument.load(await (await get('plan')).arrayBuffer(), { updateMetadata: false }); if (doc.getPageCount() > 1) keepSheet(doc, job.pageIndex); } catch (e) { console.warn(e); doc = await PDFDocument.create(); const c = await planPicture(page, job, { x: 0, y: 0, w: job.sheet.W, h: job.sheet.H }, [], { big: 9e6 }), im = await doc.embedJpg(await c.blob.arrayBuffer()); doc.addPage([job.sheet.W, job.sheet.H]).drawImage(im, { x: 0, y: 0, width: job.sheet.W, height: job.sheet.H }); warn = 'This PDF is locked against changes, so the plan in the file is a picture'; }
  const bold = cleaner(await doc.embedFont(StandardFonts.HelveticaBold)), plain = cleaner(await doc.embedFont(StandardFonts.Helvetica)), ink = rgb(.08, .1, .11), soft = rgb(.36, .4, .43), pink = rgb(.79, .06, .44), ft = job.scale;
  const wrap = (t, f, z, w) => { const out = []; let line = ''; for (const x of f.clean(t).split(' ')) { const s = line ? line + ' ' + x : x; if (f.widthOfTextAtSize(s, z) > w && line) { out.push(line); line = x; } else line = s; } return [...out, line]; };

  // The plan with the spots on it: close up, and the whole sheet when that is only a small part of it
  const area = areaAround({ ...job, scale: ft || 6 }, spots), whole = area.w * area.h < job.sheet.W * job.sheet.H * .45, maps = [], ways = spots.filter(faced).map(s => ({ s, dir: s.dir })); say('Drawing the photo spots…');
  for (const [a, words, grid] of [[area, `Photo spots, close up.${ft ? ' The pink numbers along the edges are feet from the top left corner of this picture.' : ''}`, !!ft], ...(whole ? [[{ x: 0, y: 0, w: job.sheet.W, h: job.sheet.H }, 'Photo spots on the whole sheet', false]] : [])]) { const c = await planPicture(page, { ...job, scale: ft || 6 }, a, spots, { ways, grid, bar: !!ft, big: 2.4e6 }), im = await doc.embedJpg(await c.blob.arrayBuffer()), k = 900 / Math.max(im.width, im.height), rows = wrap(words, bold, 13, im.width * k), p = doc.addPage([im.width * k + 40, im.height * k + 44 + rows.length * 16]); rows.forEach((s, i) => p.drawText(s, { x: 20, y: im.height * k + 16 + (rows.length - i) * 16, size: 13, font: bold, color: ink })); p.drawImage(im, { x: 20, y: 20, width: im.width * k, height: im.height * k }); maps.push(p); }

  // The photos. Claude looks at up to 100 pages, so long surveys get two or four to a page. The whole file stays small enough to send.
  const per = all.length <= 45 ? 1 : all.length <= 90 ? 2 : 4, room = 25e6 / Math.max(1, all.length), pages = [], notes = p => [p.at && new Date(p.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), p.tilt != null && `camera ${Math.abs(Math.round(p.tilt))} degrees ${p.tilt < 0 ? 'below' : 'above'} level`, p.light != null && p.light < DARK && 'dark photo'].filter(Boolean), data = structuredClone(job), mine = new Map(data.spots.flatMap(s => keysOf(s).map(k => [shotOf(s, k).id, shotOf(s, k)]))); let lost = 0;
  for (let i = 0; i < all.length; i += per) {
    const row = []; for (const { s, k, p } of all.slice(i, i + per)) {
      say(`Adding photo ${i + row.length + 1} of ${all.length}…`); const blob = await get('p/' + p.id); if (!blob) { lost++; continue; }
      const mm = p.mm ?? await lensOf(blob); let long = all.length < 13 ? 3200 : 2600, small = await shrink(blob, long, p.turn90 || 0, .85); if (small.blob.size > room * 1.15) small = await shrink(blob, Math.max(1500, long * Math.sqrt(room / small.blob.size)), p.turn90 || 0, .82);
      const im = await doc.embedJpg(await small.blob.arrayBuffer()); await im.embed(); doc.context.lookup(im.ref).dict.set(N.of('SurveyPhoto'), PDFString.of(p.id)); Object.assign(mine.get(p.id), { w: small.w, h: small.h, turn90: 0, mm: mm ?? null, type: 'image/jpeg', ...(p.roll != null && { roll: p.roll - 90 * Math.round(p.roll / 90) }) });
      const first = keysOf(s).map(q => shotOf(s, q)).find(q => q.set && q.set === p.set), turned = first && first !== p && p.turn != null && first.turn != null ? Math.round(((p.turn - first.turn) % 360 + 540) % 360 - 180) : 0; row.push({ im, title: `Spot ${s.n}, ${nameOf(s, k).toLowerCase()}`, note: [...notes(p), turned && `turned ${Math.abs(turned)} degrees ${turned < 0 ? 'left' : 'right'} of photo ${keysOf(s).findIndex(q => shotOf(s, q) === first) + 1}`, mm && `${mm} mm lens`].filter(Boolean).join(', ') });
    }
    if (!row.length) continue; const tall = row[0].im.height > row[0].im.width, cols = per === 1 ? 1 : per === 4 || tall ? 2 : 1, w = 900 / cols, sizes = row.map(o => Math.min(w / o.im.width, (per === 1 ? 1200 : tall ? 900 : 560) / o.im.height)), high = Math.max(...row.map((o, n) => o.im.height * sizes[n])) + 44, rows = Math.ceil(row.length / cols), p = doc.addPage([900, high * rows]); pages.push(p);
    row.forEach((o, n) => { const x = n % cols * w, y = high * (rows - Math.floor(n / cols)); p.drawText(o.title, { x: x + 10, y: y - 19, size: 15, font: bold, color: pink }); p.drawText(plain.clean(o.note), { x: x + 10, y: y - 35, size: 10, font: plain, color: soft, maxWidth: w - 20 }); p.drawImage(o.im, { x, y: y - 44 - o.im.height * sizes[n], width: o.im.width * sizes[n], height: o.im.height * sizes[n] }); });
  }

  // Page 1 goes in last, when the page numbers are known
  const high = spots.filter(s => s.ceil), typed = [job.ceil && `Ceiling or deck height: ${showFeet(job.ceil)}${high.length ? `, except ${high.map(s => `spot ${s.n}: ${showFeet(s.ceil)}`).join(', ')}` : ''}.`, ...Object.keys(INFO).map(k => job.info?.[k] && `${INFO[k][0]}: ${job.info[k]}`), job.notes && `Notes: ${job.notes}`, ft ? `Plan scale: ${ft.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')} points on the plan page is 1 ft (72 points is 1 inch).${job.read?.scale ? ' Read from its printed dimensions.' : ''}` : 'The plan scale is not known. Work it out from the printed dimensions.'].filter(Boolean);
  const write = (rows, title) => { let p, y; const made = [], fresh = () => { p = doc.insertPage(made.length, [612, 792]); made.push(p); y = 752; }; fresh(); if (title) { p.drawText(bold.clean(title).slice(0, 60), { x: 44, y, size: 18, font: bold, color: ink }); y -= 16; p.drawText('For Claude: mark up the plan in this file from these site photos.', { x: 44, y, size: 10.5, font: plain, color: soft }); y -= 8; } for (const [m, t] of rows) { const h = m === 'h', z = h ? 11.5 : 9.6, w = wrap(t, h ? bold : plain, z, h || !m ? 524 : 508); if (y - w.length * 12.4 - (h ? 26 : 4) < 40) fresh(); y -= h ? 10 : 2.5; w.forEach((s, i) => { y -= h ? 14 : 12.4; if (!i && m && !h) p.drawText(m, { x: 44, y, size: z, font: plain, color: soft }); p.drawText(s, { x: h || !m ? 44 : 60, y, size: z, font: h ? bold : plain, color: ink }); }); } return made.length; };
  const where = s => { const r = roomOf(job, s), a = ft ? `${((s.x - area.x) / ft).toFixed(1)} ft right, ${((s.y - area.y) / ft).toFixed(1)} ft down on the grid` : 'as marked'; return `${a}${r && ft ? `. ${((s.x - r.x0) / ft).toFixed(1)} ft from the left wall and ${((s.y - r.y0) / ft).toFixed(1)} ft from the top wall of its room` : ''}`; };
  const rows = n => [...HOW({ plan: n + 1, maps: maps.map((_, i) => n + 2 + i), first: n + 2 + maps.length, last: n + 1 + maps.length + pages.length, count: all.length - lost, typed, name: safeName(job.name) }), ['h', 'Where I stood'], ...spots.map(s => [`${s.n}.`, `${where(s)}. ${heightAt(job, s) ? `Ceiling ${showFeet(heightAt(job, s))}. ` : ''}${keysOf(s).length} photo${keysOf(s).length === 1 ? '' : 's'}.${faced(s) ? ` Photo 1 faces ${Math.round(s.dir)} degrees clockwise from the top of the sheet.` : ''}`])];
  let lead = write(rows(2), job.name); if (lead !== 2) { for (let i = 0; i < lead; i++) doc.removePage(0); const n = lead; lead = write(rows(n), job.name); }

  delete data.hidden; delete data.last; delete data.kept; for (const s of data.spots) delete s.ways; Object.assign(data, { book: lead, about: 'A survey from the Survey Markup phone app. Positions are in points (72 per inch) from the top left of the plan page as viewed. scale is points for each foot. tilt is degrees the camera pointed above level. turn is degrees clockwise from the first photo of the same set.' });
  await doc.attach(new TextEncoder().encode(JSON.stringify(data)), 'Survey data.json', { mimeType: 'application/json', description: 'Where every photo was taken, and what was typed in' });
  say('Saving…'); return { name: `${safeName(job.name)} for Claude.pdf`, blob: new Blob([await doc.save({ useObjectStreams: false })], { type: 'application/pdf' }), warn: [warn, lost && `${lost} photo${lost === 1 ? '' : 's'} could not be read from this device`].filter(Boolean).join('. ') };
}

// Opens a file made by buildBook: the survey, the plan by itself again, and the photos
export async function readBook(file) {
  const bad = say => Object.assign(new Error(say), { say }); await loadScript(LIB, SRI); const { PDFDocument, PDFName: N, PDFDict, PDFArray, PDFStream, PDFRawStream, decodePDFRawStream } = window.PDFLib; let doc; try { doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }); } catch { throw bad('That PDF could not be opened.'); }
  let data; try { const names = doc.catalog.lookup(N.of('Names'), PDFDict).lookup(N.of('EmbeddedFiles'), PDFDict).lookup(N.of('Names'), PDFArray); for (let i = 0; i + 1 < names.size() && !data; i += 2) { const f = names.lookup(i + 1, PDFDict).lookup(N.of('EF'), PDFDict).lookup(N.of('F'), PDFStream), t = new TextDecoder().decode(f instanceof PDFRawStream ? decodePDFRawStream(f).decode() : f.getContents()); try { const d = JSON.parse(t); if (d?.sheet && Array.isArray(d.spots)) data = d; } catch {} } } catch {}
  if (!data) throw bad('That PDF has no survey in it. Pick the file the phone app exported. Its name ends in "for Claude".');
  const photos = new Map(); for (const [, o] of doc.context.enumerateIndirectObjects()) if (o instanceof PDFRawStream && o.dict.has(N.of('SurveyPhoto'))) photos.set(o.dict.lookup(N.of('SurveyPhoto')).asString(), { blob: new Blob([o.getContents()], { type: 'image/jpeg' }), turn90: 0 });
  for (const s of data.spots) { s.extra = (s.extra || []).filter(p => photos.has(p.id)); for (const k of ORDER) if (s.shots?.[k] && !photos.has(s.shots[k].id)) delete s.shots[k]; }
  keepSheet(doc, data.book); delete data.book; Object.assign(data, { pageIndex: 0, pages: 1 }); return { data, plan: new Blob([await doc.save({ useObjectStreams: false })], { type: 'application/pdf' }), photos };
}
