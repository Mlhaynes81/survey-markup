import * as store from './store.js';
import { openPdf, sheetOf, drawSheet, sheetScale, PlanView } from './plan.js';
import { LAYERS, SPOTS, FIELDS, layerOf, typeOf, iconSvg, drawMark, drawLabel, markDistance } from './layers.js';
import { Cam, Aim, SHOTS, ORDER, TILT, TURN, onScreen, wrap, screenAngle, shrink, uprightTurn, sharpness, BLURRY, lensOf } from './camera.js';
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
    await openJob(job.id, page);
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
    busy(''); const look = recall.get('look'); if (look?.job === id && view.cw) view.place(look);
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
  for (const key of ORDER) {
    const shot = s.shots[key], a = (s.dir + (shot?.turn ?? SHOTS[key].turn) - 90) * RAD; if (!shot && !on) continue;
    g.beginPath(); g.moveTo(x, y); g.arc(x, y, reach, a - 20 * RAD, a + 20 * RAD); g.closePath();
    g.globalAlpha = shot ? .42 : .13; g.fillStyle = SPOTS.color; g.fill(); g.globalAlpha = 1; g.strokeStyle = SPOTS.color; g.lineWidth = 1; g.setLineDash(shot ? [] : [4, 4]); g.stroke();
  }
  g.setLineDash([]);
  if (on) {
    const a = (s.dir - 90) * RAD, [hx, hy] = [x + 82 * Math.cos(a), y + 82 * Math.sin(a)];
    g.strokeStyle = SPOTS.color; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(hx, hy); g.stroke();
    g.translate(hx, hy); g.rotate(a); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 17, 0, 7); g.fill(); g.stroke();
    g.fillStyle = SPOTS.color; g.beginPath(); g.moveTo(9, 0); g.lineTo(-5, -8); g.lineTo(-5, 8); g.fill(); g.rotate(-a); g.translate(-hx, -hy);
  }
  const full = Object.keys(s.shots).length === 3;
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
      const s = S.spot, a = (s.dir - 90) * RAD, tip = [s.x + 82 * Math.cos(a) / v.k, s.y + 82 * Math.sin(a) / v.k], before = [s.x, s.y, s.dir];
      const end = no => { if (no) { [s.x, s.y, s.dir] = before; S.past.pop(); } changed(); };
      if (near(...tip, 30)) return { at: tip, begin: remember, end, move(x, y) { const d = Math.atan2(x - s.x, s.y - y) / RAD, snap = Math.round(d / 45) * 45; s.dir = (Math.round(Math.abs(d - snap) < 5 ? snap : d) + 360) % 360; } };
      if (near(s.x, s.y, 28)) return { at: before.slice(0, 2), begin: remember, end, lens: () => [s.x, s.y], move(x, y) { s.x = x; s.y = y; } };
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
    else { S.spot = { id: uid(), n: S.job.next++, x, y, dir: S.job.spots.at(-1)?.dir ?? 0, shots: {}, at: Date.now() }; S.job.spots.push(S.spot); }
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
    const t = layerOf(S.layer).types.find(t => t.id === S.tool), m = { id: uid(), layer: S.layer, type: S.tool, pts: [[x, y]], ...t.start };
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
  if (!s) return `<p class="lead">Tap the plan where you're standing.</p><p class="fine">${j.spots.length ? `${many(j.spots.length, 'spot')} and ${many(photosIn(j), 'photo')} so far.` : 'Beside a column is best, because columns are drawn on the plan.'}</p>${F.idlePart()}`;
  const have = ORDER.filter(k => s.shots[k]), left = 3 - have.length;
  return `<div class="row"><b class="lead grow">Spot ${s.n}${left ? '' : ' is done'}</b><button data-do="spotDelete" class="danger">Delete</button><button data-do="spotDone" class="quiet">Close</button></div>
    <p>${left === 3 ? "Drag the arrow to point the way you're facing. Drag the number to fine-tune the place." : left ? `${many(left, 'photo')} still to take.` : 'Tap the plan for the next spot.'}</p>
    ${have.length ? `<div class="three">${['L', 'C', 'R'].map(k => `<button data-do="${s.shots[k] ? 'look' : 'one'}" data-arg="${k}">${s.shots[k] ? `<img data-thumb="${esc(s.shots[k].id)}" alt="${SHOTS[k].name} photo">` : wedge(SHOTS[k].turn)}${SHOTS[k].name}</button>`).join('')}</div>` : ''}
    ${left ? `<div class="row"><button class="big" data-do="shoot">${left === 3 ? 'Take 3 photos' : left === 1 ? 'Take the last photo' : 'Take the other 2 photos'}</button></div>` : ''}${F.spotPart(s)}
    ${s.extra?.length ? `<div class="strip" role="group" aria-label="Extra photos">${left ? '' : '<button data-do="more" class="add">Add more</button>'}${s.extra.map((p, i) => `<button data-do="look" data-arg="x${i}"><img data-thumb="${esc(p.id)}" alt="Extra photo ${i + 1}"></button>`).join('')}</div><p class="fine">Claude also reads extra photos taken right after the 3 guided ones, while the phone still knows which way it faces.</p>` : ''}
    ${left || s.extra?.length ? '' : '<div class="row"><button class="quiet grow" data-do="more">Add more photos</button></div>'}`;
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
  shoot() { openCamera(S.spot, ORDER.filter(k => !S.spot.shots[k]), true); },
  more() { openCamera(S.spot, [], true); },
  one(k) { openCamera(S.spot, [k]); },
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
  const v = e.target.value.trim(); if (v) m[k] = v; else delete m[k];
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
  const n = k[0] === 'x' ? +k.slice(1) : -1, shot = n < 0 ? spot.shots[k] : spot.extra?.[n]; if (!shot) return; const name = n < 0 ? SHOTS[k].name.toLowerCase() : `extra photo ${n + 1}`, blob = await store.getFile(`${S.job.id}/p/${shot.id}`); if (!blob) return toast('That photo is missing from this device.');
  const pic = shot.turn90 ? (await shrink(blob, 4000, shot.turn90, .9)).blob : blob, url = URL.createObjectURL(pic);
  const facts = [new Date(shot.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), shot.tilt != null && `tilted ${Math.round(shot.tilt)}° up`, n < 0 && k !== 'C' && shot.turn != null && `turned ${Math.abs(Math.round(shot.turn))}° ${shot.turn < 0 ? 'left' : 'right'}`, `${shot.w} × ${shot.h}`].filter(Boolean).join(', ');
  dialog(`<img src="${url}" alt="Spot ${spot.n}, ${name}"><p><b>Spot ${spot.n}, ${name}</b><br><span class="fine" style="color:#b9c3c9">${esc(facts)}</span></p><div class="row">${n < 0 ? '<button class="quiet grow" data-do="retake">Retake</button>' : '<button class="quiet danger grow" data-do="drop">Delete</button>'}<button class="quiet grow" data-do="close">Close</button></div>`, { close: closeDialog, retake() { closeDialog(); openCamera(spot, [k]); }, drop() { closeDialog(); remember(); spot.extra = spot.extra.filter(p => p !== shot); changed(); toast('Photo deleted. Undo brings it back.'); } }, 'photo');
  $('sheet').addEventListener('close', () => URL.revokeObjectURL(url), { once: true });
}

// ---------- finding items in photos ----------
const F = finder({ S, view, esc, many, uid, refresh, changed, remember, save, toast, dialog, closeDialog, reveal: (p, pad) => reveal(p, pad), toClaude });

// ---------- camera ----------
const cam = new Cam($('video')), aim = new Aim();
let asker; const permissions = () => asker ??= window.claude?.use ? Promise.resolve(window.claude.use('permissions')).catch(() => null) : null; // only when the app runs as a Claude page
permissions();
let shoot = null;

// keys: the guided photos to take. then: stay open afterwards for as many extra photos as the person wants
async function openCamera(spot, keys, then = false) {
  shoot = { spot, keys, i: 0, zero: null, busy: true, then, extra: !keys.length, had: spot.extra?.length || 0 }; show('camera'); $('camOff').hidden = $('shutter').disabled = true; $('shutter').hidden = $('camOther').hidden = false;
  if (window.CloseWatcher && !phone) { shoot.back = new CloseWatcher(); shoot.back.onclose = closeCamera; } // the phone's Back button leaves the camera, not the app
  aim.start(aiming); recall.set('open', { job: S.job.id, spot: spot.id }); step(); saveNow();
  if (permissions()) { recall.set('asking', Date.now()); const p = await Promise.race([permissions(), new Promise(ok => setTimeout(ok, 1500))]); try { await p?.request?.(['camera', 'motion']); } catch {} } // saying yes reloads the page
  const mine = shoot;
  try { await cam.start(); recall.set('asking', null); if (shoot !== mine) return cam.stop(); $('shutter').disabled = shoot.busy = false; }
  catch (e) { if (shoot !== mine) return; console.warn(e); shoot.busy = false; cameraOff(e); }
  step();
}
function cameraOff(e) {
  const inApp = !!window.claude?.use;
  $('camWhy').textContent = e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'No camera was found here. You can still take each photo with the phone\'s own camera.'
    : inApp ? 'The camera is not available here. If this is open inside the Claude app, open it in Chrome or Safari instead. You can also take each photo with the phone\'s own camera.'
    : phone ? 'The camera is blocked. Allow it for Survey markup in the phone\'s settings, or take each photo with the phone\'s own camera.' : 'The camera is blocked. Allow it for this page in your browser settings, or take each photo with the phone\'s own camera.';
  $('camOff').hidden = false; $('shutter').hidden = $('camOther').hidden = true;
}
const needZero = () => !shoot.extra && shoot.zero == null && shoot.keys[shoot.i] !== 'C' && aim.live && $('camOff').hidden;

function step() {
  if (!shoot) return; const k = shoot.keys[shoot.i], n = shoot.spot.n, all = shoot.keys.length === 3; $('camClose').textContent = shoot.extra ? 'Done' : 'Close';
  if (shoot.extra) { const more = (shoot.spot.extra?.length || 0) - shoot.had; $('shotName').textContent = more ? `Spot ${n}: ${many(more, 'extra photo')}` : shoot.keys.length ? `Spot ${n}: guided photos done` : `Spot ${n}: extra photos`; $('camOther').textContent = 'Other camera'; return aiming(); }
  $('shotName').textContent = shoot.blurry ? 'That one looks blurry' : needZero() ? `Spot ${n}: face straight first` : `Spot ${n}: ${SHOTS[k].name}${k === 'C' ? '' : ' 45°'}${all ? ` (${shoot.i + 1} of 3)` : ''}`;
  $('camOther').textContent = shoot.blurry ? 'Keep it' : 'Other camera'; aiming();
}
function aiming() {
  if (!shoot || $('camera').hidden) return;
  if (shoot.extra) { // no guide: any angle, as many as they want
    const text = shoot.taking ? 'Hold still…' : shoot.leave ? 'Saving…' : 'Take more of anything here, at any angle, or tap Done.'; if ($('shotHint').textContent !== text) $('shotHint').textContent = text; $('shutter').classList.remove('good'); return ring(null);
  }
  const a = aim.read(), k = shoot.keys[shoot.i], zeroing = needZero();
  let text, good = false, target = null;
  if (shoot.taking) text = 'Hold still…';
  else if (shoot.blurry) text = 'Tap the button to take it again.';
  else if (!a) text = { C: 'Face the way the arrow points. Tilt up 35°, about a third of the way to straight up.', L: 'Turn left 45° from straight. Keep the same tilt.', R: 'Turn right 45° from straight. Keep the same tilt.' }[k];
  else if (zeroing) { text = 'Face the way the arrow points, then tap the button.'; good = true; }
  else {
    const to = k === 'C' || shoot.zero == null ? a.heading : shoot.zero + SHOTS[k].turn, turn = wrap(to - a.heading), tilt = TILT.best - a.tilt; target = [to, TILT.best];
    text = Math.abs(turn) > TURN.slack ? `Turn ${turn > 0 ? 'right' : 'left'} ${Math.round(Math.abs(turn))}°` : Math.abs(tilt) > TILT.slack ? `Tilt ${tilt > 0 ? 'up' : 'down'} ${Math.round(Math.abs(tilt))}°` : 'Good. Hold still and tap.';
    good = text.startsWith('Good'); if (!$('camOff').hidden) { target = null; if (good) text = 'Good. Take it now.'; }
  }
  if ($('shotHint').textContent !== text) $('shotHint').textContent = text;
  $('shutter').classList.toggle('good', good); if (good && !shoot.good) navigator.vibrate?.(25); shoot.good = good; ring(target, good);
}
function ring(target, good) { // aim the ring at the dot
  const c = $('guide'), r = c.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2), w = Math.round(r.width * d), h = Math.round(r.height * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, r.width, r.height); if (!target || shoot.taking || shoot.blurry) return;
  const cx = r.width / 2, cy = r.height / 2, f = .69 * Math.max(r.height, r.width, Math.min(r.width, r.height) * 4 / 3), p = onScreen(aim.R, target[0], target[1], screenAngle());
  let x = p.x * f, y = p.y * f; const lx = cx - 34, ly = cy - 120, far = Math.max(Math.abs(x) / lx, Math.abs(y) / ly); if (far > 1) { x /= far; y /= far; }
  const ink = good ? '#38d97c' : '#fff'; g.lineWidth = 7; g.strokeStyle = '#0008'; g.beginPath(); g.arc(cx, cy, 36, 0, 7); g.stroke(); g.lineWidth = 4; g.strokeStyle = ink; g.stroke();
  if (!good && Math.hypot(x, y) > 40) { g.lineWidth = 3; g.setLineDash([3, 8]); g.beginPath(); g.moveTo(cx + 40 * x / Math.hypot(x, y), cy + 40 * y / Math.hypot(x, y)); g.lineTo(cx + x, cy + y); g.stroke(); g.setLineDash([]); }
  g.fillStyle = good ? '#38d97c' : '#ff3d97'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(cx + x, cy + y, 15, 0, 7); g.fill(); g.stroke();
}

$('shutter').onclick = async () => {
  if (!shoot || shoot.taking || shoot.busy) return; const a = aim.read();
  if (needZero() && !shoot.blurry) { shoot.zero = a.heading; return step(); }
  shoot.blurry = null; shoot.taking = true; $('shutter').disabled = true; step(); const mine = shoot;
  try { const pic = await cam.shoot(); if (shoot === mine) { navigator.vibrate?.(60); $('video').classList.add('flash'); setTimeout(() => $('video').classList.remove('flash'), 320); await keep(pic, a); } }
  catch (e) { console.error(e); toast(full(e) || 'That photo did not come out. Try again, or use the other camera.', 6000); }
  mine.taking = false; $('shutter').disabled = false; if (shoot === mine) { if (mine.leave) closeCamera(); else step(); }
};
$('camFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || !shoot) return;
  try { const b = await createImageBitmap(f), pic = { blob: f, via: 'phone camera', w: b.width, h: b.height }; b.close(); await keep(pic, null); } catch (e) { console.error(e); toast(full(e) || 'That file is not a photo the app can read.', 6000); }
};
const full = e => e?.name === 'QuotaExceededError' && 'This phone is out of space, so the photo was not saved. Export this job, then delete old jobs.';
$('camOther').onclick = e => { if (shoot?.blurry) { e.preventDefault(); shoot.blurry = null; next(); } };
$('camClose').onclick = () => { if (shoot?.taking) { shoot.leave = true; $('shotHint').textContent = 'Saving…'; } else closeCamera(); }; // let a photo that was just taken finish saving

async function keep(pic, a) {
  const { spot, keys, i, extra } = shoot, k = keys[i], id = uid(), base = S.job.id;
  let turn90 = uprightTurn(a?.roll); if (turn90 % 180 && (pic.h > pic.w) !== matchMedia('(orientation: portrait)').matches) turn90 = 0; // the phone already turned it
  if (k === 'C' && a) shoot.zero = a.heading;
  const [small, sharp] = await Promise.all([shrink(pic.blob, 420, turn90, .75), extra ? null : sharpness(pic.blob)]);
  await store.putFile(`${base}/p/${id}`, pic.blob); await store.putFile(`${base}/t/${id}`, small.blob); // the photo is safe before the job points to it
  remember(); const round = n => n == null ? undefined : Math.round(n * 10) / 10, zero = shoot?.zero;
  const about = { id, w: pic.w, h: pic.h, via: pic.via, type: pic.blob.type || 'image/jpeg', at: Date.now(), turn90, sharp: round(sharp), mm: await lensOf(pic.blob), tilt: round(a?.tilt), roll: round(a?.roll), turn: a && (k === 'C' || zero != null) ? round(k === 'C' ? 0 : wrap(a.heading - zero)) : undefined };
  if (extra) { // kept for reference at this spot; the blur check runs afterwards so the next photo does not have to wait
    (spot.extra ??= []).push(about); const n = spot.extra.length; await saveNow(); sharpness(pic.blob).then(v => { if (v != null && v < BLURRY) toast(`Extra photo ${n} looks blurry. You may want another.`, 4500); }).catch(() => {}); return shoot ? step() : refresh();
  }
  spot.shots[k] = about;
  if (spot.found) delete spot.found[k]; F.fresh(); await saveNow(); // a new photo has not been read yet
  if (!shoot) return refresh(); if (sharp != null && sharp < BLURRY) { shoot.blurry = true; return step(); }
  next();
}
function next() { if (++shoot.i < shoot.keys.length) return step(); if (shoot.then) { shoot.extra = true; navigator.vibrate?.([40, 60, 40]); return step(); } closeCamera(); }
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
function toClaude() {
  const s = F.unready(); if (s) return dialog(`<h2>Add the room for spot ${s.n}</h2><p>The app needs the room outline or the columns, and the ceiling height, to place what Claude finds. You can add them now without a signal.</p><div class="row"><button class="big" data-do="add">Add them now</button><button class="quiet" data-do="skip">Export anyway</button></div>`, { add: () => { closeDialog(); S.tab = 'photos'; S.spot = s; F.begin(s, toClaude); }, skip: () => make('claude') });
  if (S.job.spots.some(s => Object.keys(s.shots).length)) return make('claude');
  dialog(`<h2>Take photos first</h2><p>Claude marks up the plan from the 3 photos at each spot, and this job has none yet.</p><div class="row"><button class="quiet grow" data-do="close">Close</button></div>`, { close: closeDialog });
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
