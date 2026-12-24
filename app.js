import * as store from './store.js';
import { openPdf, sheetOf, drawSheet, sheetScale, PlanView } from './plan.js';
import { LAYERS, SPOTS, FIELDS, INFO, filled, layerOf, typeOf, iconSvg, drawMark, drawLabel, markDistance } from './layers.js';
import { Cam, Aim, wrap, shrink, uprightTurn, sharpness, BLURRY, lensOf, keysOf, shotOf, nameOf, faced, waysOf } from './camera.js';
import { parseFeet, showFeet, heightAt } from './suggest.js';
import { buildPdf, buildZip, readZip, saveFile, shareFile, canShare, inClaude, copyLink, phone, CLAUDE_PAGE } from './export.js';
import { finder } from './finder.js';
import { reader } from './find.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
const many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;
const recall = { get(k) { try { return JSON.parse(localStorage.getItem('sm.' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('sm.' + k, JSON.stringify(v)); } catch {} } };

// Everything on screen follows from this
const S = { job: null, page: null, tab: 'photos', spot: null, mark: null, layer: 'sprinkler', tool: null, draft: null, past: [], straight: true };

const show = id => { for (const m of document.querySelectorAll('main')) m.hidden = m.id !== id; };
let toastTimer;
function toast(text, ms = 3200) { const t = $('toast'); t.textContent = text; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms); }

// ---------- jobs ----------
const photosAt = s => Object.keys(s.shots).length + (s.extra?.length || 0), photosIn = j => j.spots.reduce((n, s) => n + photosAt(s), 0);
const urls = new Map(); // small pictures already loaded
const forget = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); };

async function showJobs() {
  await saveNow(); S.job = S.page = S.spot = S.mark = S.draft = S.tool = null; S.past = []; forget(); recall.set('open', null);
  show('jobs');
  const jobs = await store.listJobs();
  $('jobList').innerHTML = jobs.map(j => `<li><button data-open="${esc(j.id)}"><b>${esc(j.name)}</b><span>${many(j.spots.length, 'spot')}, ${many(photosIn(j), 'photo')}, ${many(j.marks.length, 'mark')} · ${new Date(j.updated).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span></button><button data-menu="${esc(j.id)}" class="plain" aria-label="Rename or delete ${esc(j.name)}">Edit</button></li>`).join('');
  if (!await store.canSave()) notice('This browser is not letting the app save. Export your work before you close this page.');
}
function notice(text) { $('notice').textContent = text; $('notice').hidden = !text; }

$('jobList').onclick = e => { const b = e.target.closest('button'); if (b?.dataset.open) openJob(b.dataset.open); else if (b?.dataset.menu) jobMenu(b.dataset.menu); };
$('pick').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) startJob(f); };

$('openZip').onchange = async e => { // a job saved from another phone or from the other copy of the app
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; notice('Opening the saved job…');
  try {
    const { data, plan, photos } = await readZip(f), id = uid(), now = Date.now(); delete data.about;
    await store.putFile(id + '/plan', plan); for (const [pid, p] of photos) { await store.putFile(`${id}/p/${pid}`, p.blob); await store.putFile(`${id}/t/${pid}`, (await shrink(p.blob, 420, p.turn90 || 0, .75)).blob); }
    await store.putJob({ marks: [], spots: [], next: 1, ...data, id, hidden: [], created: data.created || now, updated: now }); store.keepStorage(); notice(''); await openJob(id);
    if (inClaude() && S.job?.id === id && !S.job.readOk && F.unread()) F.acts.fFindAll(); // straight on to reading: it asks for the room first, then for a yes
  } catch (err) { // any file can be picked, because some phones hide ZIP files when a page asks for them by type
    console.error(err); notice(''); dialog(`<h2>That job did not open</h2><p><b>${esc(f.name)}</b><br>${esc(full(err) || err.say || 'The file could not be read. ' + (err.message || ''))}</p><p>Look in Downloads for the file whose name ends in <b>Survey Photos.zip</b>.</p><div class="row"><button class="big" data-do="again">Pick another file</button><button class="quiet" data-do="no">Close</button></div>`, { no: closeDialog, again: () => { closeDialog(); $('openZip').click(); } });
  }
};

async function startJob(file) {
  notice('Opening the plan…');
  try {
    const doc = await openPdf(file), index = doc.numPages > 1 ? await pickSheet(doc) : 0;
    notice(''); if (index == null) return show('jobs');
    const page = await doc.getPage(index + 1), now = Date.now();
    const job = { id: uid(), name: file.name.replace(/\.pdf$/i, ''), file: file.name, pageIndex: index, pages: doc.numPages, sheet: sheetOf(page), spots: [], marks: [], hidden: [], next: 1, created: now, updated: now };
    await store.putFile(job.id + '/plan', new Blob([file], { type: 'application/pdf' })); await store.putJob(job); store.keepStorage();
    await openJob(job.id, page); details();
  } catch (e) { console.error(e); show('jobs'); notice(e.message || 'That PDF could not be opened.'); }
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
  const job = await store.getJob(id); if (!job) return showJobs();
  Object.assign(S, { job, page: page || null, spot: null, mark: null, draft: null, tool: null, past: [], tab: 'photos' }); forget(); F.reset(); recall.set('open', { job: id });
  $('jobName').textContent = job.name; show('plan'); refresh();
  const busy = t => { $('busy').textContent = t; $('busy').hidden = !t; };
  try {
    view.levels = []; view.sharp = null; view.paintNow(); busy('Drawing the plan…');
    const saved = await store.getFile(id + '/sheet');
    if (saved) view.setSheet(await createImageBitmap(saved), job.sheet);
    else {
      const c = await drawSheet(await sheetPage(), sheetScale(job.sheet)); await c.done; if (S.job !== job) return;
      view.setSheet(c, job.sheet); c.toBlob(b => b && store.putFile(id + '/sheet', b).catch(() => {}), 'image/png');
    }
    busy(''); setTimeout(() => { if (S.job === job) F.readPlan(); }, 400); const look = recall.get('look'); if (look?.job === id && view.cw) view.place(look);
  } catch (e) { console.error(e); busy(e.message || 'The plan could not be drawn.'); }
  const wanted = new Set(job.spots.flatMap(s => [...Object.values(s.shots), ...(s.extra || [])].map(p => p.id))); // photos from deleted spots or retakes, past the point of undo
  for (const k of await store.fileKeys(id)) if (/\/[pt]\//.test(k) && !wanted.has(k.split('/').pop())) store.deleteFile(k).catch(() => {});
}
async function sheetPage() {
  if (S.page) return S.page; const plan = await store.getFile(S.job.id + '/plan'); if (!plan) throw new Error('The plan for this job is missing from this device.');
  return S.page = await (await openPdf(plan)).getPage(S.job.pageIndex + 1);
}

function jobMenu(id) {
  store.getJob(id).then(job => {
    dialog(`<h2>${esc(job.name)}</h2><div class="fields"><label class="wide">Job name<input id="newName" value="${esc(job.name)}"></label></div><div class="row"><button class="big" data-do="rename">Save name</button><button class="quiet danger" data-do="ask">Delete job</button></div>`, {
      rename: async () => { job.name = $('newName').value.trim() || job.name; await store.putJob(job); closeDialog(); showJobs(); },
      ask: () => dialog(`<h2>Delete ${esc(job.name)}?</h2><p>This removes the plan, ${many(photosIn(job), 'photo')} and ${many(job.marks.length, 'mark')} from this device. It can't be undone.</p><div class="row"><button class="quiet grow" data-do="no">Keep it</button><button class="quiet danger grow" data-do="yes">Delete</button></div>`, { no: closeDialog, yes: async () => { await store.deleteJob(id); closeDialog(); showJobs(); } }),
    });
  });
}

// ---------- saving and undo ----------
let saving;
function save() { clearTimeout(saving); saving = setTimeout(saveNow, 250); }
async function saveNow() {
  clearTimeout(saving); if (!S.job) return true; S.job.updated = Date.now();
  try { await store.putJob(S.job); return true; } catch (e) { console.error(e); toast('Could not save. This device may be out of space. Export this job now.', 9000); return false; }
}
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });

const moment = () => JSON.stringify([S.job.spots, S.job.marks, S.job.next, S.job.decided || {}]);
function remember() { S.past.push(moment()); if (S.past.length > 60) S.past.shift(); }
function undo() {
  if (F.undoStep()) return;
  if (S.draft) { S.draft.pts.pop(); if (!S.draft.pts.length) S.draft = null; return refresh(); }
  const last = S.past.pop(); if (!last) return;
  const spot = S.spot?.id, mark = S.mark?.id; [S.job.spots, S.job.marks, S.job.next, S.job.decided] = JSON.parse(last);
  S.spot = S.job.spots.find(s => s.id === spot) || null; S.mark = S.job.marks.find(m => m.id === mark) || null; changed();
}
function changed() { F.fresh(); save(); refresh(); }
function refresh() {
  $('undo').disabled = !S.past.length && !S.draft && !F.setup;
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === S.tab));
  panel(); view.paint();
}

// ---------- plan ----------
const unit = () => Math.min(2, Math.max(.6, Math.max(S.job.sheet.W, S.job.sheet.H) / 2592)); // keeps symbols in proportion on small sheets
const off = id => S.job.hidden.includes(id);
const RAD = Math.PI / 180;

function drawSpot(g, s, v) {
  const [x, y] = [s.x * v.k + v.x, s.y * v.k + v.y], on = s === S.spot && S.tab === 'photos', r = on ? 13 : Math.min(12, Math.max(8, 9 * unit() * v.k + 4)), reach = on ? 58 : r * 2.7;
  g.save();
  for (const way of waysOf(s)) {
    const a = (way - 90) * RAD; g.beginPath(); g.moveTo(x, y); g.arc(x, y, reach, a - 20 * RAD, a + 20 * RAD); g.closePath();
    g.globalAlpha = .3; g.fillStyle = SPOTS.color; g.fill(); g.globalAlpha = 1; g.strokeStyle = SPOTS.color; g.lineWidth = 1; g.stroke();
  }
  if (on) { // the arrow is optional: faint until the person uses it
    if (!faced(s)) { g.globalAlpha = .55; g.setLineDash([5, 5]); }
    const a = (s.dir - 90) * RAD, [hx, hy] = [x + 82 * Math.cos(a), y + 82 * Math.sin(a)];
    g.strokeStyle = SPOTS.color; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(hx, hy); g.stroke();
    g.translate(hx, hy); g.rotate(a); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 17, 0, 7); g.fill(); g.stroke();
    g.fillStyle = SPOTS.color; g.beginPath(); g.moveTo(9, 0); g.lineTo(-5, -8); g.lineTo(-5, 8); g.fill(); g.rotate(-a); g.translate(-hx, -hy); g.globalAlpha = 1; g.setLineDash([]);
  }
  const full = photosAt(s) > 0;
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = full ? SPOTS.color : '#fff'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = SPOTS.color; g.stroke();
  g.fillStyle = full ? '#fff' : SPOTS.color; g.font = `800 ${Math.round(r * (s.n > 99 ? .85 : 1.1))}px Arial, Helvetica, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.n, x, y + .5);
  g.restore();
}

let looked;
const view = new PlanView($('cv'), {
  moved() { clearTimeout(looked); looked = setTimeout(() => { if (S.job && view.cw) recall.set('look', { job: S.job.id, ...view.spot }); }, 400); },
  detail: async (a, scale) => drawSheet(await sheetPage(), scale, a),
  draw(g, v) {
    if (!S.job) return; const u = unit(), marks = S.job.marks.filter(m => !off(m.layer)), rank = { area: 0, line: 1, symbol: 2 };
    marks.sort((a, b) => rank[typeOf(a).kind] - rank[typeOf(b).kind]); for (const m of marks) drawMark(g, m, v, u, m === S.mark && S.tab === 'mark');
    for (const m of marks) drawLabel(g, m, v, u);
    F.draw(g, v, u); if (S.draft) drawMark(g, S.draft, v, u, true);
    if (!off('spots')) { for (const s of S.job.spots) if (s !== S.spot) drawSpot(g, s, v); if (S.spot && !v.lens) drawSpot(g, S.spot, v); }
    const m = S.draft || (S.tab === 'mark' && S.mark); if (!m || v.lens || (typeOf(m).kind === 'symbol')) return;
    for (const [x, y] of m.pts) { g.beginPath(); g.arc(x * v.k + v.x, y * v.k + v.y, 8, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3; g.strokeStyle = layerOf(m.layer).color; g.stroke(); }
  },
  grab(sx, sy, v) {
    if (!S.job) return null; const mine = F.grab(sx, sy); if (mine !== undefined) return mine; const near = (x, y, r) => { const [a, b] = v.toScreen(x, y); return Math.hypot(a - sx, b - sy) < r; };
    if (S.tab === 'photos' && S.spot && !off('spots')) {
      const s = S.spot, a = (s.dir - 90) * RAD, tip = [s.x + 82 * Math.cos(a) / v.k, s.y + 82 * Math.sin(a) / v.k], before = [s.x, s.y, s.dir, s.faced, s.ways];
      const end = no => { if (no) { [s.x, s.y, s.dir, s.faced, s.ways] = before; S.past.pop(); } changed(); };
      if (near(...tip, 30)) return { at: tip, begin: remember, end, move(x, y) { s.faced = true; delete s.ways; const d = Math.atan2(x - s.x, s.y - y) / RAD, snap = Math.round(d / 45) * 45; s.dir = (Math.round(Math.abs(d - snap) < 5 ? snap : d) + 360) % 360; } };
      if (near(s.x, s.y, 28)) return { at: before.slice(0, 2), begin: remember, end, lens: () => [s.x, s.y], move(x, y) { s.x = x; s.y = y; delete s.ways; } };
    }
    const m = S.draft || (S.tab === 'mark' ? S.mark : null);
    if (m) {
      const before = JSON.stringify(m.pts), end = no => { if (no) { m.pts = JSON.parse(before); if (m !== S.draft) S.past.pop(); } if (m === S.draft) refresh(); else changed(); }, begin = () => { if (m !== S.draft) remember(); };
      let i = -1, best = 26; m.pts.forEach((p, j) => { const [a, b] = v.toScreen(...p), d = Math.hypot(a - sx, b - sy); if (d < best) { best = d; i = j; } });
      if (i >= 0) return { at: [...m.pts[i]], begin, end, lens: () => m.pts[i], move(x, y) { m.pts[i] = typeOf(m).kind === 'line' ? squared(m.pts[i - 1] || m.pts[i + 1], x, y) : [x, y]; } };
      if (m !== S.draft && markDistance(m, v, unit(), sx, sy) < 12) { const from = v.toSheet(sx, sy), p0 = JSON.parse(before); return { at: from, begin, end, move(x, y) { m.pts = p0.map(([a, b]) => [a + x - from[0], b + y - from[1]]); } }; }
    }
    return null;
  },
  tap(x, y, sx, sy) {
    if (!S.job || x < 0 || y < 0 || x > S.job.sheet.W || y > S.job.sheet.H) { if (S.job && !S.draft && !F.busy) { S.spot = S.mark = null; refresh(); } return; }
    if (F.tap(x, y, sx, sy)) return;
    if (S.tab === 'photos') tapSpot(x, y, sx, sy); else if (S.tab === 'mark') tapMark(x, y, sx, sy);
  },
});
const squared = (from, x, y) => { // pull nearly level or plumb lines straight
  if (!S.straight || !from) return [x, y]; const dx = Math.abs(x - from[0]), dy = Math.abs(y - from[1]);
  return dy < dx * .12 ? [x, from[1]] : dx < dy * .12 ? [from[0], y] : [x, y];
};

function tapSpot(x, y, sx, sy) {
  if (off('spots')) { S.job.hidden = S.job.hidden.filter(h => h !== 'spots'); }
  const hit = S.job.spots.map(s => { const [a, b] = view.toScreen(s.x, s.y); return [Math.hypot(a - sx, b - sy), s]; }).sort((a, b) => a[0] - b[0])[0];
  if (hit && hit[0] < 24) S.spot = hit[1];
  else {
    remember();
    if (S.spot && !photosAt(S.spot)) Object.assign(S.spot, { x, y }); // still choosing the place
    else { S.spot = { id: uid(), n: S.job.next++, x, y, dir: 0, faced: false, shots: {}, extra: [], at: Date.now() }; S.job.spots.push(S.spot); }
    save();
  }
  refresh(); reveal(S.spot);
}
const reveal = (s, pad = 100) => requestAnimationFrame(() => { view.resize(); view.show(s.x, s.y, pad); }); // after the panel below has taken its space

function tapMark(x, y, sx, sy) {
  if (S.draft) {
    const m = S.draft, kind = typeOf(m).kind;
    if (kind === 'area') { m.pts.push([x, y]); return finish(); }
    const [lx, ly] = view.toScreen(...m.pts.at(-1)); if (m.pts.length > 1 && Math.hypot(lx - sx, ly - sy) < 14) return finish(); // tapping the last corner again ends the line
    m.pts.push(squared(m.pts.at(-1), x, y)); return refresh();
  }
  if (S.tool) {
    const t = layerOf(S.layer).types.find(t => t.id === S.tool), m = { id: uid(), layer: S.layer, type: S.tool, pts: [[x, y]], ...t.start, ...typed(S.layer, S.tool) };
    S.mark = null; if (t.kind !== 'symbol') { S.draft = m; return refresh(); }
    remember(); S.job.marks.push(m); S.mark = m; changed(); return reveal({ x, y }, 60);
  }
  const hit = S.job.marks.filter(m => !off(m.layer)).map(m => [markDistance(m, view, unit(), sx, sy) + ({ area: 6, line: 0, symbol: -3 })[typeOf(m).kind], m]).sort((a, b) => a[0] - b[0])[0];
  S.mark = hit && hit[0] < 18 ? hit[1] : null; if (S.mark) { S.layer = S.mark.layer; reveal({ x, y }, 60); } refresh();
}
function finish() {
  const m = S.draft; S.draft = null; if (!m) return;
  const span = Math.max(...m.pts.map(p => Math.hypot(p[0] - m.pts[0][0], p[1] - m.pts[0][1])));
  if (m.pts.length < 2 || span < 2) { toast('Tap at least two points.'); return refresh(); }
  remember(); S.job.marks.push(m); S.mark = m; changed(); reveal({ x: m.pts.at(-1)[0], y: m.pts.at(-1)[1] }, 60);
}

$('undo').onclick = undo; $('back').onclick = showJobs; $('export').onclick = () => exportSheet(); $('fit').onclick = () => view.fit();
document.querySelector('.tabs').onclick = e => { const t = e.target.closest('button')?.dataset.tab; if (!t || F.setup) return; if (S.draft) finish(); S.tab = t; S.checking = false; if (t !== 'photos') S.spot = null; if (t !== 'mark') { S.mark = null; } refresh(); };

// ---------- bottom panel ----------
const wedge = turn => `<svg viewBox="-20 -36 40 40" aria-hidden="true"><path d="M0 0 -11 -32A34 34 0 0 1 11 -32Z" transform="rotate(${turn})" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="4 3"/></svg>`;
const switches = () => `<ul class="switches">${[SPOTS, ...LAYERS].map(l => { const n = l === SPOTS ? S.job.spots.length : S.job.marks.filter(m => m.layer === l.id).length; return `<li><label><i style="background:${l.color}"></i><b>${l.name}</b><span>${n || 'none'}</span><input type="checkbox" role="switch" id="sw-${l.id}" data-layer="${l.id}" ${off(l.id) ? '' : 'checked'}></label></li>`; }).join('')}</ul>`;
const flip = e => { const id = e.target.dataset?.layer; if (!id) return false; S.job.hidden = e.target.checked ? S.job.hidden.filter(h => h !== id) : [...S.job.hidden, id]; if (S.mark && off(S.mark.layer)) S.mark = null; save(); view.paint(); return true; };

function panel() {
  if (!S.job) return; const P = $('panel'), scroll = [...P.querySelectorAll('.chips')].map(c => c.scrollLeft);
  P.innerHTML = F.panel() ?? { photos: photoPanel, mark: markPanel, layers: () => `${switches()}<p class="fine">Layers that are off stay out of the PDF.</p>` }[S.tab]();
  P.querySelectorAll('.chips').forEach((c, i) => { c.scrollLeft = scroll[i] || 0; }); F.after(); if (S.tab === 'photos' && S.spot) thumbs();
}

function photoPanel() {
  const s = S.spot, j = S.job;
  if (!s) return `<p class="lead">Tap the plan where you're standing.</p><p class="fine">${j.spots.length ? `${many(j.spots.length, 'spot')} and ${many(photosIn(j), 'photo')} so far. Two or more spots per room place things best.` : 'Then take photos of everything overhead.'}</p>${F.idlePart()}<div class="row"><button class="quiet grow" data-do="info">${j.ceil ? `Job details: ${showFeet(j.ceil)} ceiling` : '<span class="need">Enter the ceiling height</span>'}</button></div>${F.planText() ? `<p class="fine">${esc(F.planText())}</p>` : ''}`;
  const keys = keysOf(s);
  return `<div class="row"><b class="lead grow">Spot ${s.n}</b><button data-do="spotDelete" class="danger">Delete</button><button data-do="spotDone" class="quiet">${keys.length ? 'Done' : 'Close'}</button></div>
    ${keys.length ? `<div class="strip" role="group" aria-label="Photos"><button data-do="shoot" class="add">Take more</button>${keys.map(k => `<button data-do="look" data-arg="${k}"><img data-thumb="${esc(shotOf(s, k).id)}" alt="${nameOf(s, k)}"></button>`).join('')}</div>`
      : `<div class="row"><button class="big" data-do="shoot">Take photos</button></div><p class="fine">Drag the number to fine-tune where you stand. The arrow is optional: point it the way your first photo will face.</p>`}${F.spotPart(s)}`;
}
async function thumbs() {
  for (const img of $('panel').querySelectorAll('[data-thumb]')) { const id = img.dataset.thumb; if (!urls.has(id)) { const b = await store.getFile(`${S.job.id}/t/${id}`); if (b) urls.set(id, URL.createObjectURL(b)); } if (urls.has(id)) img.src = urls.get(id); }
}

// What was typed for the last mark like this one. It is only offered, never filled in on its own, so nothing unchecked slips in.
function lastLike(m) {
  const t = typeOf(m), last = S.job.last?.[m.layer + '.' + m.type] || {}, keys = t.fields.filter(k => k !== 'note' && !t.start?.[k]);
  return keys.some(k => m[k]) ? null : keys.filter(k => last[k]).map(k => [k, last[k]]);
}

function markPanel() {
  const L = layerOf(S.layer), t = L.types.find(t => t.id === S.tool), m = S.mark, d = S.draft;
  const pick = `<div class="chips" role="group" aria-label="Discipline">${LAYERS.map(l => `<button data-do="layer" data-arg="${l.id}" aria-pressed="${l === L}" ${l === L ? `style="border-color:${l.color}"` : ''}><i style="background:${l.color}"></i>${l.name}</button>`).join('')}</div>
    <div class="chips" role="group" aria-label="What to mark"><button data-do="tool" data-arg="" aria-pressed="${!t}">Select</button>${L.types.map(x => `<button data-do="tool" data-arg="${x.id}" aria-pressed="${x === t}">${iconSvg(L.id, x)}${x.name}</button>`).join('')}</div>`;
  if (d) return `<p class="lead">${typeOf(d).kind === 'area' ? 'Tap the opposite corner.' : d.pts.length < 2 ? 'Tap the next corner or the end.' : 'Tap the next corner, or finish.'}</p><div class="row">${typeOf(d).kind === 'line' ? `<button class="big" data-do="finish" ${d.pts.length < 2 ? 'disabled' : ''}>Finish line</button>` : ''}<button class="quiet" data-do="drop">Cancel</button></div>`;
  if (m) {
    const f = typeOf(m), kind = f.kind, same = lastLike(m);
    return `<div class="row">${iconSvg(m.layer, f)}<b class="lead grow">${f.name}</b><button data-do="markDelete" class="danger">Delete</button><button data-do="markDone" class="quiet">Done</button></div>
      ${same?.length ? `<button class="quiet" data-do="same">Same as last: ${esc(same.map(([, v]) => v).join(', '))}</button>` : ''}
      <div class="fields">${f.fields.map(k => `<label ${k === 'note' || f.fields.length === 2 ? 'class="wide"' : ''}>${FIELDS[k][0]}<input id="f-${k}" data-field="${k}" value="${esc(m[k])}" placeholder="${FIELDS[k][1] ? 'e.g. ' + esc(FIELDS[k][1]) : ''}" autocomplete="off" enterkeyhint="done" ${k === 'mount' || k === 'label' ? 'maxlength="8"' : ''}></label>`).join('')}</div>
      ${kind === 'symbol' ? '' : `<div class="pair" role="group" aria-label="How sure"><button data-do="sure" data-arg="" aria-pressed="${!m.inferred}">Seen (solid)</button><button data-do="sure" data-arg="1" aria-pressed="${!!m.inferred}">Assumed (dashed)</button></div>`}${S.tool ? `<p class="fine">Tap the plan to add another.</p>` : ''}`;
  }
  return pick + (t ? `<div class="row"><p class="grow">${{ symbol: `Tap the plan to place a ${t.name.toLowerCase()}.`, line: `Tap where the ${t.name.toLowerCase()} starts, then each corner.`, area: 'Tap one corner, then the opposite corner.' }[t.kind]}</p>${t.kind === 'line' ? `<button class="quiet" data-do="straight" aria-pressed="${S.straight}">Keep straight: ${S.straight ? 'on' : 'off'}</button>` : ''}</div>` : `<p>${S.job.marks.length ? 'Tap a mark to change it, or pick something to add.' : 'Pick something to add.'}</p>`);
}

const acts = {
  spotDone() { S.spot = null; refresh(); },
  spotDelete() {
    const s = S.spot, n = photosAt(s), go = () => { remember(); S.job.spots = S.job.spots.filter(x => x !== s); S.spot = null; changed(); toast(`Spot ${s.n} deleted. Undo brings it back.`); };
    n ? dialog(`<h2>Delete spot ${s.n}?</h2><p>Its ${many(n, 'photo')} will be deleted too.</p><div class="row"><button class="quiet grow" data-do="no">Keep it</button><button class="quiet danger grow" data-do="yes">Delete</button></div>`, { no: closeDialog, yes: () => { closeDialog(); go(); } }) : go();
  },
  shoot() { const s = S.spot; if (heightAt(S.job, s)) openCamera(s); else details(() => { S.spot = s; openCamera(s); }); },
  info() { details(); },
  look(k) { lookAt(S.spot, k); },
  layer(id) { S.layer = id; S.tool = null; S.mark = null; if (off(id)) { S.job.hidden = S.job.hidden.filter(h => h !== id); save(); toast(`${layerOf(id).name} layer is on again.`); } refresh(); },
  tool(id) { S.tool = id || null; S.mark = null; refresh(); },
  straight() { S.straight = !S.straight; refresh(); },
  finish, drop() { S.draft = null; refresh(); },
  markDone() { document.activeElement?.blur?.(); S.mark = null; refresh(); },
  markDelete() { remember(); S.job.marks = S.job.marks.filter(m => m !== S.mark); S.mark = null; changed(); },
  same() { remember(); Object.assign(S.mark, Object.fromEntries(lastLike(S.mark))); changed(); },
  sure(v) { remember(); if (v) S.mark.inferred = true; else delete S.mark.inferred; changed(); },
};
$('panel').onclick = e => { const b = e.target.closest('[data-do]'); if (b) (acts[b.dataset.do] || F.acts[b.dataset.do])(b.dataset.arg); };
$('panel').onchange = e => { if (flip(e)) return; };
let untyped = null; // the job as it was before typing in a box, so one undo takes back the whole entry
$('panel').addEventListener('focusin', e => { if (e.target.dataset?.field) untyped = moment(); });
$('panel').addEventListener('input', e => {
  const k = e.target.dataset?.field, m = S.mark; if (!k || !m) return;
  if (untyped) { S.past.push(untyped); untyped = null; $('undo').disabled = false; }
  const v = e.target.value.trim(); if (v) m[k] = v; else delete m[k]; if (m.auto) m.auto = m.auto.filter(a => a !== k); // typed for this mark, so the job details no longer change it
  if (k !== 'note') { S.job.last ??= {}; (S.job.last[m.layer + '.' + m.type] ??= {})[k] = v; }
  save(); view.paint();
});
$('panel').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset?.field) e.target.blur(); });

// ---------- pop-up sheet ----------
let doing = {};
function dialog(html, actions, cls = '') { const d = $('sheet'); doing = actions; d.className = cls; d.innerHTML = html; if (!d.open) d.showModal(); }
function closeDialog() { $('sheet').close(); }
$('sheet').addEventListener('close', () => { $('sheet').innerHTML = ''; doing = {}; if (S.job) refresh(); });
$('sheet').onclick = e => { if (e.target === $('sheet')) return closeDialog(); const b = e.target.closest('[data-do]'); if (b) doing[b.dataset.do]?.(b.dataset.arg, b); };
$('sheet').onchange = e => { if (!flip(e)) doing.change?.(e); };

async function lookAt(spot, k) {
  const shot = shotOf(spot, k); if (!shot) return; const name = nameOf(spot, k), blob = await store.getFile(`${S.job.id}/p/${shot.id}`); if (!blob) return toast('That photo is missing from this device.');
  const pic = shot.turn90 ? (await shrink(blob, 4000, shot.turn90, .9)).blob : blob, url = URL.createObjectURL(pic), facts = `${new Date(shot.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, ${shot.w} × ${shot.h}`;
  dialog(`<img src="${url}" alt="Spot ${spot.n}, ${name}"><p><b>Spot ${spot.n}, ${name.toLowerCase()}</b><br><span class="fine" style="color:#b9c3c9">${esc(facts)}</span></p><div class="row"><button class="quiet danger grow" data-do="drop">Delete</button><button class="quiet grow" data-do="close">Close</button></div>`, { close: closeDialog, drop() { closeDialog(); remember(); if (k[0] === 'x') spot.extra = spot.extra.filter(p => p !== shot); else delete spot.shots[k]; if (spot.found) delete spot.found[k]; delete spot.ways; changed(); toast('Photo deleted. Undo brings it back.'); } }, 'photo');
  $('sheet').addEventListener('close', () => URL.revokeObjectURL(url), { once: true });
}

// ---------- job details ----------
// The ceiling height is needed to place anything. The rest is optional and fills in the sprinkler marks.
const typed = (layer, type) => { const v = filled(S.job.info, layer, type), k = Object.keys(v); return k.length ? { ...v, auto: k } : {}; };
function details(then) {
  const j = S.job, i = j.info || {}, box = k => `<label>${INFO[k][0]}<input id="d-${k}" value="${esc(i[k])}" placeholder="${INFO[k][1] ? 'e.g. ' + esc(INFO[k][1]) : ''}" autocomplete="off" ${INFO[k][2] ? `list="l-${k}"` : ''}>${INFO[k][2] ? `<datalist id="l-${k}">${INFO[k][2].map(v => `<option value="${esc(v)}">`).join('')}</datalist>` : ''}</label>`;
  dialog(`<h2>Job details</h2><div class="fields"><label class="wide">Ceiling or deck height (required)<input id="d-ceil" value="${j.ceil ? esc(showFeet(j.ceil)) : ''}" placeholder="e.g. 9'-0&quot;" autocomplete="off"></label></div>
    <details class="more" ${Object.values(i).some(Boolean) ? 'open' : ''}><summary>Sprinkler and pipe details (optional)</summary><div class="fields">${Object.keys(INFO).map(box).join('')}</div><p class="fine">These go on the sprinklers and pipes you add, and in the PDF. You can still change any one mark.</p></details>
    <p id="d-wrong" class="danger" role="alert"></p><div class="row"><button class="big" data-do="save">Save</button><button class="quiet" data-do="no">Not now</button></div>`, {
    no: closeDialog, save() {
      const high = parseFeet($('d-ceil').value); if (!high || high < 6.5 || high > 120) { $('d-wrong').textContent = 'Type the ceiling or deck height, for example 9\'-0"'; return $('d-ceil').focus(); }
      j.ceil = high; j.info = Object.fromEntries(Object.keys(INFO).map(k => [k, $('d-' + k).value.trim()]).filter(([, v]) => v));
      for (const m of j.marks) if (m.auto?.length) { const v = filled(j.info, m.layer, m.type); for (const k of m.auto) if (v[k]) m[k] = v[k]; else delete m[k]; } // marks that took these details follow them
      closeDialog(); changed(); then?.();
    },
  });
}

// ---------- finding items in photos ----------
const F = finder({ S, view, esc, many, uid, refresh, changed, remember, save, toast, dialog, closeDialog, reveal: (p, pad) => reveal(p, pad), toClaude, sheetPage: () => sheetPage(), details: then => details(then), typed: (l, t) => typed(l, t) });

// ---------- camera ----------
const cam = new Cam($('video')), aim = new Aim();
let asker; const permissions = () => asker ??= window.claude?.use ? Promise.resolve(window.claude.use('permissions')).catch(() => null) : null; // only when the app runs as a Claude page
permissions();
let shoot = null;

// As many photos as the person wants, in any direction. The phone notes its own angles in the background; nobody has to aim.
async function openCamera(spot) {
  shoot = { spot, set: uid(), zero: null, busy: true, had: photosAt(spot) }; show('camera'); $('camOff').hidden = $('shutter').disabled = true; $('shutter').hidden = $('camOther').hidden = false;
  if (window.CloseWatcher && !phone) { shoot.back = new CloseWatcher(); shoot.back.onclose = closeCamera; } // the phone's Back button leaves the camera, not the app
  aim.start(() => {}); recall.set('open', { job: S.job.id, spot: spot.id }); step(); saveNow();
  if (permissions()) { recall.set('asking', Date.now()); const p = await Promise.race([permissions(), new Promise(ok => setTimeout(ok, 1500))]); try { await p?.request?.(['camera', 'motion']); } catch {} } // saying yes reloads the page
  const mine = shoot;
  try { await cam.start(); recall.set('asking', null); if (shoot !== mine) return cam.stop(); $('shutter').disabled = shoot.busy = false; }
  catch (e) { if (shoot !== mine) return; console.warn(e); shoot.busy = false; cameraOff(e); }
  step();
}
function cameraOff(e) {
  $('camWhy').textContent = e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'No camera was found here. You can still take each photo with the phone\'s own camera.'
    : inClaude() ? 'The camera is not available here. If this is open inside the Claude app, open it in Chrome or Safari instead. You can also take each photo with the phone\'s own camera.'
    : phone ? 'The camera is blocked. Allow it for Survey markup in the phone\'s settings, or take each photo with the phone\'s own camera.' : 'The camera is blocked. Allow it for this page in your browser settings, or take each photo with the phone\'s own camera.';
  $('camOff').hidden = false; $('shutter').hidden = $('camOther').hidden = true;
}
function step() {
  if (!shoot) return; const n = photosAt(shoot.spot) - shoot.had; $('camClose').textContent = n || shoot.had ? 'Done' : 'Close';
  $('shotName').textContent = `Spot ${shoot.spot.n}${n ? ': ' + many(n, 'photo') : ''}`;
  $('shotHint').textContent = shoot.taking ? 'Hold still…' : shoot.leave ? 'Saving…' : n ? 'Turn and take the next one. Tap Done when you have it all.' : 'Take photos of everything overhead, in any direction. Let them overlap a little.';
}

$('shutter').onclick = async () => {
  if (!shoot || shoot.taking || shoot.busy) return; const a = aim.read(), mine = shoot; shoot.taking = true; $('shutter').disabled = true; step();
  try { const pic = await cam.shoot(); if (shoot === mine) { navigator.vibrate?.(60); $('video').classList.add('flash'); setTimeout(() => $('video').classList.remove('flash'), 320); await keep(pic, a); } }
  catch (e) { console.error(e); toast(full(e) || 'That photo did not come out. Try again, or use the other camera.', 6000); }
  mine.taking = false; $('shutter').disabled = false; if (shoot === mine) { if (mine.leave) closeCamera(); else step(); }
};
$('camFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !shoot) return;
  try { const b = await createImageBitmap(f), pic = { blob: f, via: 'phone camera', w: b.width, h: b.height }; b.close(); await keep(pic, null); } catch (e) { console.error(e); toast(full(e) || 'That file is not a photo the app can read.', 6000); }
};
const full = e => e?.name === 'QuotaExceededError' && 'This phone is out of space, so the photo was not saved. Export this job, then delete old jobs.';
$('camClose').onclick = () => { if (shoot?.taking) { shoot.leave = true; $('shotHint').textContent = 'Saving…'; } else closeCamera(); }; // let a photo that was just taken finish saving

async function keep(pic, a) {
  const { spot, set } = shoot, id = uid(), base = S.job.id, round = n => n == null ? undefined : Math.round(n * 10) / 10;
  let turn90 = uprightTurn(a?.roll); if (turn90 % 180 && (pic.h > pic.w) !== matchMedia('(orientation: portrait)').matches) turn90 = 0; // the phone already turned it
  if (a && shoot.zero == null) shoot.zero = a.heading;
  const small = await shrink(pic.blob, 420, turn90, .75);
  await store.putFile(`${base}/p/${id}`, pic.blob); await store.putFile(`${base}/t/${id}`, small.blob); // the photo is safe before the job points to it
  remember(); (spot.extra ??= []).push({ id, set, w: pic.w, h: pic.h, via: pic.via, type: pic.blob.type || 'image/jpeg', at: Date.now(), turn90, mm: await lensOf(pic.blob), tilt: round(a?.tilt), roll: round(a?.roll), turn: a ? round(wrap(a.heading - shoot?.zero)) : undefined }); // tilt, roll and turn are noted by the phone, not aimed by the person
  F.fresh(); await saveNow(); const n = photosAt(spot);
  sharpness(pic.blob).then(v => { if (v != null && v < BLURRY) toast(`Photo ${n} looks blurry. You may want another.`, 4500); }).catch(() => {}); // checked afterwards, so the next photo does not have to wait
  if (shoot) step(); else refresh();
}
function closeCamera() { const s = shoot?.spot; if (s && photosAt(s)) toast(`Spot ${s.n}: ${many(photosAt(s), 'photo')} saved.`); shoot?.back?.destroy(); shoot = null; cam.stop(); aim.stop(); show('plan'); recall.set('open', { job: S.job.id }); refresh(); if (S.spot) reveal(S.spot); else requestAnimationFrame(() => view.resize()); }
addEventListener('visibilitychange', async () => { // phones switch the camera off when you leave the app
  if (document.visibilityState !== 'visible' || !shoot || !$('camOff').hidden || cam.track?.readyState === 'live') return;
  try { cam.stop(); await cam.start(); } catch (e) { cameraOff(e); }
});

// ---------- export ----------
const opts = { legend: true, photos: false };
function exportSheet() {
  if (S.draft) finish(); const n = photosIn(S.job), tick = (id, label, on) => `<li><label><b>${label}</b><input type="checkbox" role="switch" id="x-${id}" data-opt="${id}" ${on ? 'checked' : ''}></label></li>`;
  dialog(`<div class="row"><h2 class="grow">Export</h2><button class="quiet" data-do="close">Close</button></div>${switches()}<ul class="switches">${tick('legend', 'Legend page', opts.legend)}${n ? tick('photos', `Photo pages (${n})`, opts.photos) : ''}</ul>
    <button class="big" data-do="pdf">Make the PDF</button>${inClaude() ? '' : '<button class="quiet" data-do="claude">Export to Claude</button>'}<button class="quiet" data-do="zip">${n ? 'Get full-size photos and data (ZIP)' : 'Get the plan and data (ZIP)'}</button>
    <p class="fine">If this sheet carries someone's stamp or signature, get their OK before you share the export.</p>`, {
    close: closeDialog, change: e => { const o = e.target.dataset.opt; if (o) opts[o] = e.target.checked; },
    pdf: () => make('pdf'), zip: () => make('zip'), claude: toClaude,
  });
}
async function make(kind) {
  const job = S.job; await saveNow(); dialog('<h2>Making the file</h2><p id="stepText" role="status">Starting…</p>', {});
  try {
    const say = t => { const p = $('stepText'); if (p) p.textContent = t; }, get = k => store.getFile(`${job.id}/${k}`);
    const file = kind === 'pdf' ? await buildPdf(job, { get, say, unit: unit(), legend: opts.legend, photos: opts.photos, picture: async () => { const c = await drawSheet(await sheetPage(), sheetScale(job.sheet)); return c.done; } }) : await buildZip(job, { get, say });
    const mb = file.blob.size / 1e6, about = `<p>${esc(file.name)}<br><span class="fine">${mb < .1 ? '0.1' : mb.toFixed(1)} MB${file.warn ? '. ' + esc(file.warn) : ''}</span></p>`;
    if (kind === 'claude') return handOver(file, about);
    dialog(`<h2>Ready</h2>${about}<div class="row"><button class="big" data-do="save">Save</button>${canShare(file) ? '<button class="quiet grow" data-do="share">Share</button>' : ''}<button class="quiet grow" data-do="back">Back</button></div><p id="saved" class="fine" role="status"></p>`, {
      back: () => exportSheet(),
      save: async () => { try { await saveFile(file); const p = $('saved'); if (p) p.textContent = 'Saved.'; } catch (e) { const p = $('saved'); if (p) p.textContent = e.say || 'It was not saved. Try again.'; } },
      share: async () => { try { await shareFile(file); } catch (e) { if (e.name !== 'AbortError') { const p = $('saved'); if (p) p.textContent = 'Sharing did not work here. Use Save.'; } } },
    });
  } catch (e) { console.error(e); dialog(`<h2>That did not work</h2><p>${esc(e.message || 'The file could not be made.')}</p><div class="row"><button class="quiet grow" data-do="back">Back</button></div>`, { back: () => exportSheet() }); }
}

// The phone copy cannot reach Claude, and no web page can put a file into another one. So: save the job, open the Claude page, pick the file there.
async function toClaude() {
  const list = S.job.spots.filter(photosAt); if (!list.length) return dialog(`<h2>Take photos first</h2><p>Claude marks up the plan from the photos at each spot, and this job has none yet.</p><div class="row"><button class="quiet grow" data-do="close">Close</button></div>`, { close: closeDialog });
  dialog('<h2>Reading the plan…</h2><p class="fine">A big as-built can take a few seconds.</p>', {}); const need = await F.missing(list); if (!need) return make('claude');
  if (need.kind === 'confirm') { closeDialog(); return F.ask(need, toClaude); }
  dialog(`<h2>${need.title}</h2><p>${need.text} You can do it now without a signal.</p><div class="row"><button class="big" data-do="add">Do it now</button><button class="quiet" data-do="skip">Export anyway</button></div>`, { add: () => { closeDialog(); S.tab = 'photos'; F.ask(need, toClaude); }, skip: () => make('claude') });
}
function handOver(file, about) {
  const tell = t => { const p = $('saved'); if (p) p.textContent = t; };
  const done = () => { $('hSave').className = 'quiet'; $('hSave').textContent = 'Save it again'; $('hOpen').className = 'btn big'; };
  dialog(`<h2>Export to Claude</h2>${about}<ol class="steps"><li>Save the job file on this phone.</li><li>Open Claude and tap <b>Open a job from your phone</b>.</li><li>Pick the file. Claude reads the photos, and you check each thing it found.</li></ol>
    <div class="row"><button class="big" id="hSave" data-do="save">Save the job file</button><a class="btn quiet" id="hOpen" href="${CLAUDE_PAGE}" target="_blank" rel="noopener">Open Claude</a></div>
    <p id="saved" class="fine" role="status">${navigator.onLine ? '' : 'No signal right now. Save the file, then open Claude when you have one.'}</p>
    <div class="row">${canShare(file) ? '<button class="quiet grow" data-do="share">Share the file</button>' : ''}<button class="quiet grow" data-do="copy">${phone ? 'Open in Chrome' : 'Copy the link'}</button><button class="quiet grow" data-do="back">Back</button></div>`, {
    back: () => exportSheet(), copy: async () => { if (phone) phone.open(CLAUDE_PAGE, 'com.android.chrome'); else tell(await copyLink()); },
    save: async () => { try { await saveFile(file); tell(`Saved in Downloads as "${file.name}".${navigator.onLine ? '' : ' Open Claude when you have a signal.'}`); done(); } catch (e) { console.error(e); tell('It was not saved. Try again.'); } },
    share: async () => { try { await shareFile(file); done(); } catch (e) { if (e.name !== 'AbortError') tell('That did not work here. Use Save the job file.'); } },
  });
}

// ---------- start ----------
window.goBack = () => { // the Android app's Back button. False: nothing left to go back from
  if ($('sheet').open) closeDialog(); else if (shoot) $('camClose').click(); else if (!$('pages').hidden) $('pagesBack').click(); else if (S.job) { if (F.setup) F.acts.fCancel(); else if (S.checking) F.acts.fClose(); else showJobs(); } else return false; return true;
};
if (inClaude()) { // on the Claude page, most people arrive with a job from the phone app
  const [fresh, saved] = ['pick', 'openZip'].map(id => document.querySelector(`label[for=${id}]`)); saved.className = 'big'; saved.textContent = 'Open a job from your phone'; fresh.className = 'plain'; fresh.before(saved);
  $('intro').textContent = 'Open a job from the phone app. Look in Downloads for the file ending in "Survey Photos.zip".';
  reader().then(ai => { if (ai) return; notice('Claude can\'t read photos in this view. Open this page in Chrome or Safari instead. '); const b = document.createElement('button'); b.className = 'quiet'; b.textContent = 'Copy the link'; b.onclick = async () => { b.replaceWith(await copyLink()); }; $('notice').append(b); });
}
(async () => {
  const last = recall.get('open');
  if (last?.job && await store.getJob(last.job)) { await openJob(last.job); const s = S.job?.spots.find(s => s.id === last.spot); if (s) { S.spot = s; refresh(); reveal(s); if (Date.now() - recall.get('asking') < 120000) toast('If you just allowed the camera, tap "Take 3 photos" again.', 6000); } recall.set('asking', null); }
  else await showJobs();
  if (phone) $('signal').textContent = 'This app works without a signal. Only Claude\'s photo reading needs one.';
  else if ('serviceWorker' in navigator && window.top === window && (location.protocol === 'https:' || new URLSearchParams(location.search).has('offline'))) navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => { $('signal').textContent = 'The app itself opens without a signal.'; }).catch(() => {});
  else if (window.claude?.use) $('signal').textContent = 'This version needs a signal to open, so load it before you go on site.';
})();

export { S, view, aim, cam }; // for testing from the browser console
