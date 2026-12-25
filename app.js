// The survey: load a plan, take photos around the building, type the details, export one file.
// On the Claude page the same app opens that file and shows the finished markup instead (markup.js).
import * as store from './store.js';
import { openPdf, sheetOf, drawSheet, sheetScale, PlanView } from './plan.js';
import { SPOTS, INFO, drawMark, drawLabel, typeOf } from './layers.js';
import { Cam, Aim, wrap, shrink, uprightTurn, sharpness, BLURRY, brightness, DARK, lensOf, keysOf, shotOf, nameOf, waysOf } from './camera.js';
import { readZip, saveFile, shareFile, canShare, inClaude, phone, canKeep, keepPhoto, copyLink, CLAUDE_PAGE } from './export.js';
import { parseFeet, showFeet } from './suggest.js';
import { linesOf, learn, learned, roomsFor } from './readplan.js';
import { buildBook, readBook, MESSAGE } from './book.js';
import { markup } from './markup.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
const many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;
const recall = { get(k) { try { return JSON.parse(localStorage.getItem('sm.' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('sm.' + k, JSON.stringify(v)); } catch {} } };

// Everything on screen follows from this. step: photos, details, export. measure: the two ends of a dimension, while the size of the plan is being set.
const S = { job: null, page: null, step: 'photos', spot: null, mark: null, measure: null, past: [] };

const show = id => { for (const m of document.querySelectorAll('main')) m.hidden = m.id !== id; };
let toastTimer;
function toast(text, ms = 3200) { const t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms); }

// ---------- the list of surveys ----------
const photosAt = s => Object.keys(s.shots).length + (s.extra?.length || 0), photosIn = j => j.spots.reduce((n, s) => n + photosAt(s), 0);
const urls = new Map(); // small pictures already loaded
const forget = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); };

async function showHome() {
  await saveNow(); Object.assign(S, { job: null, page: null, spot: null, mark: null, measure: null, past: [] }); M.reset(); forget(); recall.set('open', null);
  show('home');
  const jobs = await store.listJobs(); $('listTitle').hidden = !jobs.length;
  $('jobList').innerHTML = jobs.map(j => `<li><button data-open="${esc(j.id)}"><b>${esc(j.name)}</b><span>${inClaude() && j.marks.length ? many(j.marks.filter(m => !m.of).length, 'item') + ' marked' : `${many(j.spots.filter(photosAt).length, 'spot')}, ${many(photosIn(j), 'photo')}${j.exported ? ', exported' : ''}`} · ${new Date(j.updated).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span></button><button data-menu="${esc(j.id)}" class="plain" aria-label="Rename or delete ${esc(j.name)}">Edit</button></li>`).join('');
  if (!await store.canSave()) notice(inClaude() ? 'This browser is not letting the page save. Download the PDF before you close it.' : 'This browser is not letting the app save. Export your survey before you close this page.');
}
function notice(text) { $('notice').textContent = text; $('notice').hidden = !text; }

$('jobList').onclick = e => { const b = e.target.closest('button'); if (b?.dataset.open) openJob(b.dataset.open); else if (b?.dataset.menu) jobMenu(b.dataset.menu); };
$('pick').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) startJob(f); };
$('openFile').onchange = async e => { // a survey exported from the phone
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; notice('Opening the survey…');
  try {
    const pdf = /^%PDF/.test(await f.slice(0, 5).text()), { data, plan, photos } = await (pdf ? readBook(f) : readZip(f)), id = uid(), now = Date.now(); delete data.about;
    await store.putFile(id + '/plan', plan); for (const [pid, p] of photos) { await store.putFile(`${id}/p/${pid}`, p.blob); await store.putFile(`${id}/t/${pid}`, (await shrink(p.blob, 420, p.turn90 || 0, .75)).blob); }
    await store.putJob({ marks: [], spots: [], next: 1, ...data, id, hidden: [], created: data.created || now, updated: now }); store.keepStorage(); notice(''); await openJob(id);
  } catch (err) { // any file can be picked, because some phones hide files when a page asks for them by type
    console.error(err); notice(''); dialog(`<h2>That file did not open</h2><p><b>${esc(f.name)}</b><br>${esc(full(err) || err.say || 'The file could not be read. ' + (err.message || ''))}</p><p>Look in Downloads for the file whose name ends in <b>for Claude</b>.</p><div class="row"><button class="big" data-do="again">Pick another file</button><button class="quiet" data-do="no">Close</button></div>`, { no: closeDialog, again: () => { closeDialog(); $('openFile').click(); } });
  }
};

async function startJob(file) {
  notice('Opening the plan…');
  try {
    const doc = await openPdf(file), index = doc.numPages > 1 ? await pickSheet(doc) : 0;
    notice(''); if (index == null) return show('home');
    const page = await doc.getPage(index + 1), now = Date.now();
    const job = { id: uid(), name: file.name.replace(/\.pdf$/i, ''), file: file.name, pageIndex: index, pages: doc.numPages, sheet: sheetOf(page), spots: [], marks: [], hidden: [], next: 1, created: now, updated: now };
    await store.putFile(job.id + '/plan', new Blob([file], { type: 'application/pdf' })); await store.putJob(job); store.keepStorage();
    await openJob(job.id, page);
  } catch (e) { console.error(e); show('home'); notice(e.message || 'That PDF could not be opened.'); }
}

function pickSheet(doc) {
  return new Promise(done => {
    show('pages'); $('pageGrid').innerHTML = Array.from({ length: doc.numPages }, (_, i) => `<button data-i="${i}"><i></i>Sheet ${i + 1}</button>`).join('');
    const seen = new IntersectionObserver(async list => { for (const x of list) if (x.isIntersecting) { seen.unobserve(x.target); try { const p = await doc.getPage(+x.target.dataset.i + 1), v = p.getViewport({ scale: 1 }), c = await drawSheet(p, 340 / v.width); await c.done; x.target.querySelector('i')?.replaceWith(c); } catch {} } }, { rootMargin: '200px' });
    document.querySelectorAll('#pageGrid button').forEach(b => seen.observe(b));
    const end = i => { seen.disconnect(); $('pageGrid').innerHTML = ''; done(i); };
    $('pageGrid').onclick = e => { const b = e.target.closest('button'); if (b) end(+b.dataset.i); };
    $('pagesBack').onclick = () => end(null);
  });
}

async function openJob(id, page) {
  const job = await store.getJob(id); if (!job) return showHome();
  Object.assign(S, { job, page: page || null, step: 'photos', spot: null, mark: null, measure: null, past: [] }); forget(); M.reset(); plan = { id: null }; recall.set('open', { job: id });
  $('jobName').textContent = job.name; show('survey'); go('photos');
  const busy = t => { $('busy').textContent = t; $('busy').hidden = !t; };
  try {
    view.levels = []; view.sharp = null; view.paintNow(); busy('Drawing the plan…');
    const saved = await store.getFile(id + '/sheet');
    if (saved) view.setSheet(await createImageBitmap(saved), job.sheet);
    else {
      const c = await drawSheet(await sheetPage(), sheetScale(job.sheet)); await c.done; if (S.job !== job) return;
      view.setSheet(c, job.sheet); c.toBlob(b => b && store.putFile(id + '/sheet', b).catch(() => {}), 'image/png');
    }
    busy(''); const look = recall.get('look'); if (look?.job === id && view.cw) view.place(look);
  } catch (e) { console.error(e); busy(e.message || 'The plan could not be drawn.'); }
  const wanted = new Set(job.spots.flatMap(s => [...Object.values(s.shots), ...(s.extra || [])].map(p => p.id))); // photos from deleted spots, past the point of undo
  for (const k of await store.fileKeys(id)) if (/\/[pt]\//.test(k) && !wanted.has(k.split('/').pop())) store.deleteFile(k).catch(() => {});
  if (S.job !== job) return; if (inClaude()) M.open(); else { setTimeout(() => readPlan(), 400); keepPhotos(); }
}
// Every photo also goes in the phone's Pictures folder, under the name of the survey. What is already there is remembered, so nothing is saved twice.
let keeping = false;
async function keepPhotos() {
  const j = S.job; if (!j || keeping || !canKeep()) return; keeping = true; j.kept ??= {};
  try {
    for (let go = true; go && S.job === j;) { go = false; for (const s of j.spots) for (const k of keysOf(s)) { const p = shotOf(s, k); if (j.kept[p.id]) continue; if (p.via !== 'phone camera') { const b = await store.getFile(`${j.id}/p/${p.id}`); if (b) await keepPhoto(b, `Spot ${String(s.n).padStart(2, '0')} ${nameOf(s, k)}.${/png/.test(b.type) ? 'png' : 'jpg'}`, j.name); } j.kept[p.id] = 1; go = true; } } // the phone's own camera already keeps its photos. Go round again for any taken meanwhile
  } catch (e) { console.error(e); if (S.job === j) toast('That photo is safe in the app, but could not be added to the phone\'s Pictures. The phone may be out of space.', 7000); }
  keeping = false; if (S.job === j) save(); else store.getJob(j.id).then(o => o && store.putJob({ ...o, kept: j.kept })).catch(() => {});
}
async function sheetPage() {
  if (S.page) return S.page; const file = await store.getFile(S.job.id + '/plan'); if (!file) throw new Error('The plan for this survey is missing from this device.');
  return S.page = await (await openPdf(file)).getPage(S.job.pageIndex + 1);
}
// The plan's own lines and text, kept while the survey is open
let plan = { id: null };
async function planLines() { const id = S.job.id; if (plan.id !== id) { const page = await sheetPage(), lines = await linesOf(page, window.pdfjsLib.OPS); plan = { id, lines }; } return plan.lines; }
async function readPlan() { const j = S.job; if (!j) return; const was = JSON.stringify([j.scale, j.read]); await learn(j, planLines); if (S.job === j && JSON.stringify([j.scale, j.read]) !== was) changed(); }

function jobMenu(id) {
  store.getJob(id).then(job => {
    dialog(`<h2>${esc(job.name)}</h2><div class="fields"><label class="wide">Name<input id="newName" value="${esc(job.name)}"></label></div><div class="row"><button class="big" data-do="rename">Save name</button><button class="quiet danger" data-do="ask">Delete</button></div>`, {
      rename: async () => { job.name = $('newName').value.trim() || job.name; await store.putJob(job); closeDialog(); showHome(); },
      ask: () => dialog(`<h2>Delete ${esc(job.name)}?</h2><p>This removes the plan and ${many(photosIn(job), 'photo')} from this device. It can't be undone.</p><div class="row"><button class="quiet grow" data-do="no">Keep it</button><button class="quiet danger grow" data-do="yes">Delete</button></div>`, { no: closeDialog, yes: async () => { await store.deleteJob(id); closeDialog(); showHome(); } }),
    });
  });
}

// ---------- saving and undo ----------
let saving;
function save() { clearTimeout(saving); saving = setTimeout(saveNow, 250); }
async function saveNow() {
  clearTimeout(saving); if (!S.job) return true; S.job.updated = Date.now();
  try { await store.putJob(S.job); return true; } catch (e) { console.error(e); toast('Could not save. This device may be out of space. Export this survey now.', 9000); return false; }
}
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });

const moment = () => JSON.stringify([S.job.spots, S.job.marks, S.job.next, S.job.decided || {}]);
function remember() { S.past.push(moment()); if (S.past.length > 60) S.past.shift(); }
function undo() {
  const last = S.past.pop(); if (!last) return; const spot = S.spot?.id, mark = S.mark?.id; [S.job.spots, S.job.marks, S.job.next, S.job.decided] = JSON.parse(last);
  S.spot = S.job.spots.find(s => s.id === spot) || null; S.mark = S.job.marks.find(m => m.id === mark) || null; changed();
}
function changed() { M.fresh(); save(); refresh(); }
function refresh() { if (!S.job) return; $('undo').hidden = !S.past.length || S.step !== 'photos'; if (S.step === 'photos') { $('panel').innerHTML = inClaude() ? M.panel() : S.measure ? measurePanel() : photoPanel(); if (inClaude()) M.after(); else thumbs(); } view.paint(); }

// ---------- the three steps ----------
function go(step) {
  if (!S.job) return; if (step !== 'photos' && !photosIn(S.job)) return toast('Tap the plan where you\'re standing and take a photo first.');
  if (step === 'export' && !S.job.ceil) { go('details'); return wrong('Type the ceiling or deck height, for example 9\'-0"', $('d-ceil')); }
  S.step = step; S.measure = null; if (step !== 'photos') S.spot = null; $('steps').hidden = inClaude();
  for (const b of document.querySelectorAll('#steps button')) { const at = ['photos', 'details', 'export'], n = at.indexOf(b.dataset.step); b.classList.toggle('done', n < at.indexOf(step)); if (n === at.indexOf(step)) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); }
  $('planStep').hidden = step !== 'photos'; $('page').hidden = step === 'photos'; if (step === 'details') detailsPage(); if (step === 'export') exportPage(); $('page').scrollTop = 0; refresh(); if (step === 'photos') requestAnimationFrame(() => view.resize());
}
$('steps').onclick = e => { const s = e.target.closest('button')?.dataset.step; if (!s || s === S.step) return; if (S.step === 'details') keepDetails(); go(s); };

// ---------- step 1: photos ----------
function photoPanel() {
  const s = S.spot, j = S.job, spots = j.spots.filter(photosAt).length;
  if (!s) return `<div><p class="lead">${spots ? 'Tap where you\'re standing next' : 'Tap the plan where you\'re standing'}</p><p class="fine">${spots ? `${many(spots, 'spot')}, ${many(photosIn(j), 'photo')} so far. Go all around the building, and get coolers, freezers and above the ceiling where you can.` : 'Then take photos of everything overhead.'}</p></div>${spots ? '<button class="big wideBtn" data-do="next">Next</button>' : ''}`;
  const keys = keysOf(s);
  return `<div class="row"><div class="grow"><p class="lead">Spot ${s.n}</p><p class="fine">${keys.length ? many(keys.length, 'photo') : 'Drag the number if it isn\'t quite where you are.'}</p></div><button class="plain danger" data-do="drop">Remove</button></div>
    ${keys.length ? `<div class="strip" role="group" aria-label="Photos">${keys.map(k => `<button data-do="look" data-arg="${k}"><img data-thumb="${esc(shotOf(s, k).id)}" alt="${nameOf(s, k)}"></button>`).join('')}</div>` : ''}
    <div class="row">${keys.length ? '<button class="quiet grow" data-do="shoot">Take more</button><button class="big" data-do="done">Done here</button>' : '<button class="big" data-do="shoot">Take photos</button>'}</div>`;
}
async function thumbs() {
  for (const img of $('panel').querySelectorAll('[data-thumb]')) { const id = img.dataset.thumb; if (!urls.has(id)) { const b = await store.getFile(`${S.job.id}/t/${id}`); if (b) urls.set(id, URL.createObjectURL(b)); } if (urls.has(id)) img.src = urls.get(id); }
}
const acts = {
  next() { S.job.spots = S.job.spots.filter(photosAt); go('details'); },
  done() { S.spot = null; refresh(); },
  shoot() { openCamera(S.spot); },
  look(k) { lookAt(S.spot, k); },
  drop() {
    const s = S.spot, n = photosAt(s), go = () => { remember(); S.job.spots = S.job.spots.filter(x => x !== s); S.spot = null; changed(); if (n) toast(`Spot ${s.n} removed. Undo brings it back.`); };
    n ? dialog(`<h2>Remove spot ${s.n}?</h2><p>Its ${many(n, 'photo')} will go too.</p><div class="row"><button class="quiet grow" data-do="no">Keep it</button><button class="quiet danger grow" data-do="yes">Remove</button></div>`, { no: closeDialog, yes: () => { closeDialog(); go(); } }) : go();
  },
  measured() { const v = parseFeet($('mLong').value), [a, b] = S.measure, d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (!v) { $('mWrong').textContent = 'Type the length, for example 24\'-0"'; return; } if (d < 8) { $('mWrong').textContent = 'Those two ends are too close together.'; return; } S.job.scale = d / v; S.job.scaleBy = `one ${showFeet(v)} dimension measured by hand`; S.measure = null; save(); if (inClaude()) M.open(); else { readPlan(); go('details'); } },
  remeasure() { S.measure = []; refresh(); }, stopMeasure() { S.measure = null; if (inClaude()) refresh(); else go('details'); },
};
$('panel').onclick = e => { const b = e.target.closest('[data-do]'); if (b) (inClaude() ? M.acts[b.dataset.do] || acts[b.dataset.do] : acts[b.dataset.do])?.(b.dataset.arg); };
$('undo').onclick = undo; $('back').onclick = () => { if (S.step === 'details') keepDetails(); showHome(); }; $('fit').onclick = () => view.fit();

// Only for plans whose dimensions cannot be read, such as scans
const measurePanel = () => S.measure.length < 2 ? `<div><p class="lead">${S.measure.length ? 'Now tap the other end' : 'Tap one end of something you know the length of'}</p><p class="fine">A printed dimension or a measured wall. A long one is best. Zoom in first.</p></div><button class="quiet wideBtn" data-do="stopMeasure">Cancel</button>`
  : `<label class="lead" for="mLong">How long is it?</label><input id="mLong" placeholder="e.g. 24'-0&quot;" autocomplete="off"><p id="mWrong" class="danger" role="alert"></p><div class="row"><button class="big" data-do="measured">Done</button><button class="quiet" data-do="remeasure">Start over</button></div>`;

async function lookAt(spot, k) {
  const shot = shotOf(spot, k); if (!shot) return; const name = nameOf(spot, k), blob = await store.getFile(`${S.job.id}/p/${shot.id}`); if (!blob) return toast('That photo is missing from this device.');
  const pic = shot.turn90 ? (await shrink(blob, 4000, shot.turn90, .9)).blob : blob, url = URL.createObjectURL(pic);
  dialog(`<img src="${url}" alt="Spot ${spot.n}, ${name}"><p><b>Spot ${spot.n}, ${name.toLowerCase()}</b></p><div class="row"><button class="quiet danger grow" data-do="drop">Delete</button><button class="quiet grow" data-do="close">Close</button></div>`, { close: closeDialog, drop() { closeDialog(); remember(); if (k[0] === 'x') spot.extra = spot.extra.filter(p => p !== shot); else delete spot.shots[k]; changed(); toast('Photo deleted. Undo brings it back.'); } }, 'photo');
  $('sheet').addEventListener('close', () => URL.revokeObjectURL(url), { once: true });
}

// ---------- step 2: details ----------
function wrong(text, e) { document.querySelector('.oops')?.remove(); const p = document.createElement('p'); p.className = 'danger oops'; p.role = 'alert'; p.textContent = text; e.after(p); e.focus(); e.scrollIntoView({ block: 'center' }); } // the message goes right under the box it is about
function detailsPage() {
  const j = S.job, i = j.info || {}, v = f => f ? esc(showFeet(f)) : '', box = k => `<label>${INFO[k][0]}<input id="d-${k}" value="${esc(i[k])}" placeholder="${INFO[k][1] ? 'e.g. ' + esc(INFO[k][1]) : ''}" autocomplete="off" ${INFO[k][2] ? `list="l-${k}"` : ''}>${INFO[k][2] ? `<datalist id="l-${k}">${INFO[k][2].map(o => `<option value="${esc(o)}">`).join('')}</datalist>` : ''}</label>`, spots = j.spots.filter(photosAt);
  $('page').innerHTML = `<form class="form" novalidate><div><h2>Details</h2><p class="fine">Only the first ${j.scale ? 'one is' : 'two are'} needed.</p></div>
    <label for="d-ceil">Ceiling or deck height<input id="d-ceil" value="${v(j.ceil)}" placeholder="e.g. 9'-0&quot;" autocomplete="off"></label>
    ${spots.length > 1 ? `<details class="more" ${spots.some(s => s.ceil) ? 'open' : ''}><summary>Some spots have a different height</summary><div class="fields">${spots.map(s => `<label>Spot ${s.n}<input data-spot="${esc(s.id)}" value="${v(s.ceil)}" placeholder="Same" autocomplete="off"></label>`).join('')}</div></details>` : ''}
    <div class="told" id="d-size"></div>
    <h3>Optional: sprinklers</h3><div class="fields">${['type', 'finish', 'k', 'maker', 'model'].map(box).join('')}</div>
    <h3>Optional: pipe</h3><div class="fields">${['branch', 'main'].map(box).join('')}</div>
    <h3>Optional: anything the photos don't show</h3><label for="d-notes" class="gone">Notes for Claude</label><textarea id="d-notes" placeholder="e.g. The office sprinklers are concealed. The main runs above the hall ceiling to the riser.">${esc(j.notes)}</textarea>
    <button class="big wideBtn" type="submit">Save</button></form>`;
  $('page').querySelector('form').onsubmit = e => { e.preventDefault(); saveDetails(); }; sizeBox(); if (!j.read) readPlan().then(sizeBox);
}
function sizeBox() {
  const j = S.job, b = $('d-size'); if (!b || !j) return; const said = learned(j);
  b.innerHTML = j.scale ? `<b class="good">Plan size: ready</b><span>${esc(said || `Set from ${j.scaleBy || 'your measurement'}.`)}</span>${j.scaleBy ? '<button type="button" class="plain" id="d-measure">Measure again</button>' : ''}`
    : !j.read ? '<b>Plan size</b><span>Reading the plan…</span>' : `<b class="danger">Plan size: needed</b><span>${esc(said)}</span><div class="row"><button type="button" class="quiet grow" id="d-measure">Measure something on the plan</button>${j.read.title ? `<button type="button" class="quiet grow" id="d-title">Use ${esc(j.read.titleWords)}</button>` : ''}</div>${j.read.title ? '<span class="fine">Only use the title block scale if this PDF was never resized.</span>' : ''}`;
  if ($('d-measure')) $('d-measure').onclick = () => { keepDetails(); go('photos'); S.measure = []; refresh(); };
  if ($('d-title')) $('d-title').onclick = () => { j.scale = j.read.title; j.scaleBy = `the title block, ${j.read.titleWords}`; save(); readPlan(); sizeBox(); };
}
function keepDetails() { // whatever is typed is kept, even when the person goes back
  const j = S.job; if (!$('d-ceil')) return; const high = parseFeet($('d-ceil').value); if (high >= 6.5 && high <= 120) j.ceil = high;
  j.info = Object.fromEntries(Object.keys(INFO).map(k => [k, $('d-' + k).value.trim()]).filter(([, v]) => v)); j.notes = $('d-notes').value.trim();
  for (const e of $('page').querySelectorAll('[data-spot]')) { const s = j.spots.find(s => s.id === e.dataset.spot), f = parseFeet(e.value); if (!s) continue; if (f >= 6.5 && f <= 120) s.ceil = f; else delete s.ceil; } save();
}
function saveDetails() {
  const text = $('d-ceil').value, high = parseFeet(text); if (!(high >= 6.5 && high <= 120)) return wrong(text.trim() ? 'That height could not be read. Type it like 9\'-0" or 20' : 'Type the ceiling or deck height, for example 9\'-0"', $('d-ceil'));
  for (const e of $('page').querySelectorAll('[data-spot]')) if (e.value.trim()) { const f = parseFeet(e.value); if (!(f >= 6.5 && f <= 120)) return wrong('That height could not be read. Type it like 9\'-0"', e); }
  keepDetails(); if (S.job.scale) return go('export');
  dialog('<h2>The plan size is not set</h2><p>Without it Claude can say what is there, but not where it goes on the plan.</p><div class="row"><button class="big" data-do="set">Set it now</button><button class="quiet" data-do="skip">Later</button></div>', { set: () => { closeDialog(); go('photos'); S.measure = []; refresh(); }, skip: () => { closeDialog(); go('export'); } });
}

// ---------- step 3: export ----------
function exportPage(file) {
  const j = S.job, i = j.info || {}, n = Object.values(i).filter(Boolean).length, other = j.spots.filter(s => s.ceil).length;
  $('page').innerHTML = `<div class="form"><h2>${file ? 'Exported' : 'Ready to export'}</h2>${file ? `<div class="told"><b>${esc(file.name)}</b><span>Saved in Downloads. ${(file.blob.size / 1e6).toFixed(1)} MB${file.warn ? '. ' + esc(file.warn) : ''}</span></div>
      <button class="big wideBtn" id="x-send">${canShare(file) ? 'Send to Claude' : 'Open Claude'}</button><p class="fine">${canShare(file) ? `${navigator.onLine ? '' : 'You need a signal for this part. '}Pick <b>Claude</b> if your phone asks, then press send. If the message is empty, type: <b>Mark up this plan.</b>` : 'Attach the file from Downloads and paste the message, which is now copied.'} Claude looks at every photo, asks you about anything unclear, and makes the marked-up PDF.</p>
      <div class="row">${canShare(file) ? '<button class="quiet grow" id="x-share">Share it another way</button>' : ''}<button class="quiet grow" id="x-quick">Quick markup page</button><button class="quiet grow" id="x-go">Export again</button></div>`
    : `<dl class="facts"><div><dt>Plan</dt><dd>${esc(j.name)}</dd></div><div><dt>Photos</dt><dd>${many(photosIn(j), 'photo')} from ${many(j.spots.filter(photosAt).length, 'spot')}</dd></div><div><dt>Height</dt><dd>${esc(showFeet(j.ceil))}${other ? `, different at ${many(other, 'spot')}` : ''}</dd></div><div><dt>Plan size</dt><dd class="${j.scale ? '' : 'danger'}">${j.scale ? j.read?.scale ? 'Read from the plan' : 'Set' : 'Not set'}</dd></div><div><dt>Optional</dt><dd>${n || j.notes ? [n && many(n, 'detail'), j.notes && 'notes'].filter(Boolean).join(' and ') : 'None'}</dd></div></dl>
      <button class="big wideBtn" id="x-go">Export the file</button><p class="fine">One file with the plan, the photos, where each was taken, and your details. Works without a signal.</p>`}<p id="x-said" class="fine" role="status"></p></div>`;
  const tell = t => { const p = $('x-said'); if (p) p.textContent = t; };
  $('x-go').onclick = async () => {
    const b = $('x-go'); b.disabled = true; b.textContent = 'Making the file…'; await saveNow();
    try { await roomsFor(j, j.spots.filter(photosAt), planLines); const f = await buildBook(j, { get: k => store.getFile(`${j.id}/${k}`), say: tell, page: await sheetPage() }); await saveFile(f); j.exported = Date.now(); save(); if (S.job === j && S.step === 'export') exportPage(f); } catch (e) { console.error(e); exportPage(); tell(e.say || 'The file could not be made. ' + (e.message || '')); }
  };
  if ($('x-share')) $('x-share').onclick = async () => { try { await shareFile(file); } catch (e) { if (e.name !== 'AbortError') tell('Sharing did not work here. The file is in Downloads.'); } };
  if ($('x-send')) $('x-send').onclick = async () => { try { if (canShare(file)) await shareFile(file, MESSAGE); else { await navigator.clipboard.writeText(MESSAGE).catch(() => {}); open('https://claude.ai/new', '_blank', 'noopener'); } } catch (e) { if (e.name !== 'AbortError') tell('That did not work here. Open Claude, attach the file from Downloads, and type: Mark up this plan.'); } };
  if ($('x-quick')) $('x-quick').onclick = () => dialog(`<h2>Quick markup page</h2><p>This page marks up the plan by itself in a few minutes. It sees fewer photos at a time than a chat does and can't ask you questions, so expect more to check.</p><ol class="do"><li>Tap <b>Open the page</b>.</li><li>Tap <b>Open the file from your phone</b> and pick <b>${esc(file.name)}</b>.</li></ol><a class="btn big" id="toClaude" href="${CLAUDE_PAGE}" target="_blank" rel="noopener">Open the page</a><div class="row"><button class="quiet grow" data-do="other">${phone ? 'Open in Chrome' : 'Copy the link'}</button><button class="quiet grow" data-do="no">Close</button></div><p id="q-said" class="fine" role="status"></p>`, { no: closeDialog, other: async () => { if (phone) phone.open(CLAUDE_PAGE, 'com.android.chrome'); else $('q-said').textContent = await copyLink(); } });
}

// ---------- plan ----------
// Keeps symbols in proportion: smaller on small sheets, and no bigger than about 2 ft across on the plan, so they do not cover each other at 1/16" scale
const unit = () => { const u = Math.min(2, Math.max(.6, Math.max(S.job.sheet.W, S.job.sheet.H) / 2592)); return S.job.scale ? Math.max(.5, Math.min(u, S.job.scale / 7.2)) : u; };
const RAD = Math.PI / 180;
function drawSpot(g, s, v) {
  const [x, y] = [s.x * v.k + v.x, s.y * v.k + v.y], on = s === S.spot, small = inClaude(), r = on ? 17 : small ? Math.min(10, Math.max(6, 7 * unit() * v.k + 3)) : 14, reach = r * 2.6;
  g.save(); for (const way of waysOf(s)) { const a = (way - 90) * RAD; g.beginPath(); g.moveTo(x, y); g.arc(x, y, reach, a - 20 * RAD, a + 20 * RAD); g.closePath(); g.globalAlpha = small ? .16 : .28; g.fillStyle = SPOTS.color; g.fill(); g.globalAlpha = 1; }
  if (on && small) { const a = (s.dir - 90) * RAD, [hx, hy] = [x + 82 * Math.cos(a), y + 82 * Math.sin(a)]; g.strokeStyle = SPOTS.color; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(hx, hy); g.stroke(); g.translate(hx, hy); g.rotate(a); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 17, 0, 7); g.fill(); g.stroke(); g.fillStyle = SPOTS.color; g.beginPath(); g.moveTo(9, 0); g.lineTo(-5, -8); g.lineTo(-5, 8); g.fill(); g.rotate(-a); g.translate(-hx, -hy); }
  const full = photosAt(s) > 0; g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = full ? SPOTS.color : '#fff'; g.fill(); g.lineWidth = 3; g.strokeStyle = on && full ? '#fff' : SPOTS.color; g.stroke();
  g.fillStyle = full ? '#fff' : SPOTS.color; g.font = `800 ${Math.round(r * (s.n > 99 ? .85 : 1.1))}px Arial, Helvetica, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.n, x, y + .5); g.restore();
}
let looked;
const view = new PlanView($('cv'), {
  moved() { clearTimeout(looked); looked = setTimeout(() => { if (S.job && view.cw) recall.set('look', { job: S.job.id, ...view.spot }); }, 400); },
  detail: async (a, scale) => drawSheet(await sheetPage(), scale, a),
  draw(g, v) {
    if (!S.job) return;
    const marks = () => { const u = unit(), rank = { area: 0, line: 1, symbol: 2 }, marks = S.job.marks.filter(m => !S.job.hidden.includes(m.layer)).sort((a, b) => rank[typeOf(a).kind] - rank[typeOf(b).kind]); for (const m of marks) drawMark(g, m, v, u, m === S.mark); for (const m of marks) drawLabel(g, m, v, u); };
    if (S.measure) { if (inClaude()) marks(); g.save(); g.strokeStyle = SPOTS.color; g.lineWidth = 3; const P = S.measure.map(p => [p[0] * v.k + v.x, p[1] * v.k + v.y]); if (P[1]) { g.beginPath(); g.moveTo(...P[0]); g.lineTo(...P[1]); g.stroke(); } if (!v.lens) for (const p of P) { g.beginPath(); g.arc(...p, 9, 0, 7); g.fillStyle = '#fff'; g.fill(); g.stroke(); } g.restore(); return; }
    for (const s of S.job.spots) if (s !== S.spot) drawSpot(g, s, v); if (inClaude()) marks(); if (S.spot && !v.lens) drawSpot(g, S.spot, v); // found items go over the photo spots
  },
  grab(sx, sy, v) {
    if (!S.job) return null; const near = (p, r) => { const [a, b] = v.toScreen(...p); return Math.hypot(a - sx, b - sy) < r; };
    if (S.measure) { const i = S.measure.findIndex(p => near(p, 28)); return i < 0 ? null : { at: [...S.measure[i]], lens: () => S.measure[i], move(x, y) { S.measure[i] = [x, y]; } }; }
    if (inClaude()) return M.grab(near);
    const s = S.spot; if (!s || !near([s.x, s.y], 30)) return null; const from = [s.x, s.y];
    return { at: from, begin: remember, lens: () => [s.x, s.y], move(x, y) { s.x = x; s.y = y; delete s.ways; }, end(no) { if (no) { [s.x, s.y] = from; S.past.pop(); } changed(); } };
  },
  tap(x, y, sx, sy) {
    if (!S.job) return; const inside = x >= 0 && y >= 0 && x <= S.job.sheet.W && y <= S.job.sheet.H;
    if (S.measure) { if (inside && S.measure.length < 2) { S.measure.push([x, y]); refresh(); if (S.measure.length === 2) { reveal({ x, y }, 60); setTimeout(() => $('mLong')?.focus(), 60); } } return; }
    if (inClaude()) return M.tap(sx, sy); if (!inside) { S.spot = null; return refresh(); }
    const hit = S.job.spots.map(s => { const [a, b] = view.toScreen(s.x, s.y); return [Math.hypot(a - sx, b - sy), s]; }).sort((a, b) => a[0] - b[0])[0];
    if (hit && hit[0] < 26) S.spot = hit[1];
    else { remember(); if (S.spot && !photosAt(S.spot)) Object.assign(S.spot, { x, y }); else { S.job.spots = S.job.spots.filter(photosAt); S.spot = { id: uid(), n: S.job.next++, x, y, dir: 0, faced: false, shots: {}, extra: [], at: Date.now() }; S.job.spots.push(S.spot); } save(); }
    refresh(); reveal(S.spot);
  },
});
const reveal = (s, pad = 100) => requestAnimationFrame(() => { view.resize(); view.show(s.x, s.y, pad); }); // after the panel below has taken its space

// ---------- pop-up sheet ----------
let doing = {};
function dialog(html, actions, cls = '') { const d = $('sheet'); doing = actions; d.className = cls; d.innerHTML = html; if (!d.open) d.showModal(); }
function closeDialog() { $('sheet').close(); }
$('sheet').addEventListener('close', () => { $('sheet').innerHTML = ''; doing = {}; refresh(); });
$('sheet').onclick = e => { if (e.target === $('sheet')) return closeDialog(); const b = e.target.closest('[data-do]'); if (b) doing[b.dataset.do]?.(b.dataset.arg, b); };

// ---------- the markup, on the Claude page ----------
const M = markup({ S, view, esc, many, uid, unit, refresh, changed, remember, save, toast, dialog, closeDialog, reveal, sheetPage, planLines, fit: () => requestAnimationFrame(() => { view.resize(); view.fit(); }) });

// ---------- camera ----------
const cam = new Cam($('video')), aim = new Aim(); let shoot = null;
// As many photos as the person wants, in any direction. The phone notes its own angles in the background; nobody has to aim.
async function openCamera(spot) {
  shoot = { spot, set: uid(), zero: null, busy: true, had: photosAt(spot) }; show('camera'); $('camOff').hidden = $('shutter').disabled = true; $('shutter').hidden = $('camOther').hidden = false;
  if (window.CloseWatcher && !phone) { shoot.back = new CloseWatcher(); shoot.back.onclose = closeCamera; } // the phone's Back button leaves the camera, not the app
  aim.start(() => {}); recall.set('open', { job: S.job.id, spot: spot.id }); step(); saveNow(); const mine = shoot;
  try { await cam.start(); if (shoot !== mine) return cam.stop(); $('shutter').disabled = shoot.busy = false; showLight(); }
  catch (e) { if (shoot !== mine) return; console.warn(e); shoot.busy = false; cameraOff(e); }
  step();
}
const showLight = () => { $('camLight').hidden = !cam.hasLight; $('camLight').setAttribute('aria-pressed', !!cam.lit); $('camLight').textContent = cam.lit ? 'Light on' : 'Light'; };
$('camLight').onclick = async () => { try { await cam.light(!cam.lit); } catch (e) { console.warn(e); toast('The light could not be turned on. Use the phone\'s camera instead.'); } showLight(); };
function cameraOff(e) {
  $('camLight').hidden = true;
  $('camWhy').textContent = e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'No camera was found here. You can still take each photo with the phone\'s own camera.'
    : phone ? 'The camera is blocked. Allow it for Survey markup in the phone\'s settings, or take each photo with the phone\'s own camera.' : 'The camera is blocked. Allow it for this page in your browser settings, or take each photo with the phone\'s own camera.';
  $('camOff').hidden = false; $('shutter').hidden = $('camOther').hidden = true;
}
function step() {
  if (!shoot) return; const n = photosAt(shoot.spot) - shoot.had; $('camClose').textContent = n || shoot.had ? 'Done' : 'Close';
  $('shotName').textContent = `Spot ${shoot.spot.n}${n ? ': ' + many(n, 'photo') : ''}`;
  $('shotHint').textContent = shoot.taking ? 'Hold still…' : shoot.leave ? 'Saving…' : n ? 'Turn and take the next one. Tap Done when you have it all.' : 'Take photos of everything overhead. Let them overlap a little.';
}
$('shutter').onclick = async () => {
  if (!shoot || shoot.taking || shoot.busy) return; const a = aim.read(), mine = shoot; shoot.taking = true; $('shutter').disabled = true; step();
  try { const pic = await cam.shoot(); if (shoot === mine) { navigator.vibrate?.(60); $('video').classList.add('flash'); setTimeout(() => $('video').classList.remove('flash'), 320); await keep(pic, a); } }
  catch (e) { console.error(e); toast(full(e) || 'That photo did not come out. Try again, or use the phone\'s camera.', 6000); }
  mine.taking = false; $('shutter').disabled = false; if (shoot === mine) { if (mine.leave) closeCamera(); else step(); }
};
$('camFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !shoot) return;
  try { const b = await createImageBitmap(f), pic = { blob: f, via: 'phone camera', w: b.width, h: b.height }; b.close(); await keep(pic, null); } catch (e) { console.error(e); toast(full(e) || 'That file is not a photo the app can read.', 6000); }
};
const full = e => e?.name === 'QuotaExceededError' && 'This phone is out of space, so it was not saved. Export this survey, then delete old ones.';
$('camClose').onclick = () => { if (shoot?.taking) { shoot.leave = true; $('shotHint').textContent = 'Saving…'; } else closeCamera(); }; // let a photo that was just taken finish saving

async function keep(pic, a) {
  const { spot, set } = shoot, id = uid(), base = S.job.id, round = n => n == null ? undefined : Math.round(n * 10) / 10;
  let turn90 = uprightTurn(a?.roll); if (turn90 % 180 && (pic.h > pic.w) !== matchMedia('(orientation: portrait)').matches) turn90 = 0; // the phone already turned it
  if (a && shoot.zero == null) shoot.zero = a.heading;
  const small = await shrink(pic.blob, 420, turn90, .75);
  await store.putFile(`${base}/p/${id}`, pic.blob); await store.putFile(`${base}/t/${id}`, small.blob); // the photo is safe before the survey points to it
  remember(); (spot.extra ??= []).push({ id, set, w: pic.w, h: pic.h, via: pic.via, type: pic.blob.type || 'image/jpeg', at: Date.now(), turn90, mm: await lensOf(pic.blob), tilt: round(a?.tilt), roll: round(a?.roll), turn: a ? round(wrap(a.heading - shoot?.zero)) : undefined }); // tilt, roll and turn are noted by the phone, not aimed by the person
  await saveNow(); keepPhotos(); const n = photosAt(spot);
  const p = spot.extra.find(p => p.id === id); Promise.all([sharpness(pic.blob).catch(() => null), brightness(pic.blob).catch(() => null)]).then(([v, l]) => { // checked afterwards, so the next photo does not have to wait
    if (l != null && p) { p.light = l; save(); } if (l != null && l < DARK) toast(`Photo ${n} is dark. ${cam.hasLight && !cam.lit ? 'Tap Light and take it again, or use' : 'Turn on the room lights, or use'} the phone's camera, which sees better in the dark.`, 6500); else if (v != null && v < BLURRY) toast(`Photo ${n} looks blurry. You may want another.`, 4500); });
  if (shoot) step(); else refresh();
}
function closeCamera() { shoot?.back?.destroy(); shoot = null; cam.stop(); aim.stop(); show('survey'); recall.set('open', { job: S.job.id }); refresh(); if (S.spot) reveal(S.spot); else requestAnimationFrame(() => view.resize()); }
addEventListener('visibilitychange', async () => { // phones switch the camera off when you leave the app
  if (document.visibilityState !== 'visible' || !shoot || !$('camOff').hidden || cam.track?.readyState === 'live') return;
  try { cam.stop(); await cam.start(); showLight(); } catch (e) { cameraOff(e); }
});

// ---------- start ----------
window.goBack = () => { // the Android app's Back button. False: nothing left to go back from
  if ($('sheet').open) closeDialog(); else if (shoot) $('camClose').click(); else if (!$('pages').hidden) $('pagesBack').click(); else if (S.job) { if (S.measure) acts.stopMeasure(); else if (S.step === 'export') go('details'); else if (S.step === 'details') { keepDetails(); go('photos'); } else if (S.spot) acts.done(); else showHome(); } else return false; return true;
};
if (inClaude()) {
  $('pickLabel').hidden = true; $('openLabel').hidden = false; $('listTitle').textContent = 'Your markups';
  $('intro').textContent = 'Open the file you exported from the phone app. Claude reads the photos and marks up the plan.'; $('foot').textContent = 'The file is in Downloads and its name ends in "for Claude".';
} else $('foot').textContent = `${canKeep() ? 'Your photos are also saved in this phone\'s Pictures, under Survey markup. ' : ''}Nothing leaves this phone until you export it. Works without a signal.`;
(async () => {
  const last = recall.get('open');
  if (last?.job && await store.getJob(last.job)) { await openJob(last.job); const s = !inClaude() && S.job?.spots.find(s => s.id === last.spot); if (s) { S.spot = s; refresh(); reveal(s); } } else await showHome();
  if (!phone && 'serviceWorker' in navigator && window.top === window && (location.protocol === 'https:' || new URLSearchParams(location.search).has('offline'))) navigator.serviceWorker.register('sw.js').catch(() => {});
})();

export { S, view, aim, cam }; // for testing from the browser console
