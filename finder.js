// Screens for finding items in photos: set up the room, let Claude read, then check each find before it goes on the plan.
import * as store from './store.js';
import { LAYERS, layerOf, typeOf, drawMark } from './layers.js';
import { lensOf, keysOf, shotOf, nameOf, faced } from './camera.js';
import { reader, firstLook, secondLook, trouble, upright } from './find.js';
import { compare, comparable, signature } from './compare.js';
import { suggest, lacks, anchored, parseFeet, showFeet, roomOf, heightAt, columnsOf } from './suggest.js';
import { inClaude, copyLink } from './export.js';
import { linesOf, scaleOf, roomAt, columnsAt } from './readplan.js';

const PINK = '#c9106f';

export function finder(A) { // A: what this file needs from app.js
  const { S, view, esc, many } = A; let stale = true, result = { list: [], spots: new Map() }, moved = new Map(), reading = null, setup = null, now = null;
  const all = () => { if (stale) { result = suggest(S.job); for (const o of result.list) if (moved.has(o.id)) o.pts = moved.get(o.id); for (const [id, L] of result.spots) S.job.spots.find(s => s.id === id).ways = L.ways; stale = false; } return result.list; };
  const waiting = () => S.job ? all().filter(o => !S.job.hidden.includes(o.layer)) : [];
  const unread = s => keysOf(s).filter(k => { const f = s.found?.[k]; return !f || f.scene === undefined && !f.items.length && !f.runs.length && !f.areas.length; }); // also photos an older version came back from with nothing
  const current = () => { const w = waiting(); return w.find(o => o.id === now) || w[0] || null; };
  const labelOf = o => layerOf(o.layer).types.find(t => t.id === o.type).name;

  // ---------- 1. what the app must know first ----------
  const highOf = s => { const h = heightAt(S.job, s); return h ? showFeet(h) : ''; };
  function begin(spot, then) { setup = { spot, then, step: 'where', pts: [], cols: (S.job.cols || []).slice(), high: highOf(spot) }; S.spot = spot; S.mark = null; A.refresh(); }
  // The plan answers what it can by itself: scale from its printed dimensions, columns from its grid, rooms from its walls
  let sheet = { id: null, lines: null };
  async function lines() { const id = S.job.id; if (sheet.id !== id) { const page = await A.sheetPage(), l = await linesOf(page, window.pdfjsLib.OPS); sheet = { id, lines: l }; } return sheet.lines; }
  async function readPlan() {
    const j = S.job; if (!j || j.read && (j.read.cols != null || !j.scale)) return; let L; try { L = await lines(); } catch (e) { console.warn('The plan could not be read', e); if (S.job === j) j.read ??= { dims: 0 }; return; } if (S.job !== j) return;
    if (!j.read) { const s = scaleOf(L); j.read = { dims: s.dims, votes: s.votes || 0, from: s.from || [], title: s.title, titleWords: s.titleWords }; if (!j.scale && s.sure) { j.scale = s.per; j.read.scale = true; } }
    if (j.scale && j.read.cols == null) { const c = j.cols?.length ? [] : columnsAt(L, j.scale).columns; j.read.cols = c.length > 3 ? c.length : 0; if (j.read.cols) j.cols = c.map(o => o.at.map(v => Math.round(v * 10) / 10)); }
    A.changed();
  }
  const planText = () => { const j = S.job, r = j.read; if (!r) return ''; const got = [r.scale && `the scale, from ${many(r.votes, 'printed dimension')}`, r.cols && many(r.cols, 'column')].filter(Boolean); return (got.length ? `Read from the plan: ${got.join(', and ')}.` : j.scale ? '' : 'No dimensions could be read from this plan. It may be a scan.') + (r.scale && r.title && Math.abs(j.scale / r.title - 1) > .015 ? ` The title block says ${r.titleWords}, but the printed dimensions don't match that, so the dimensions were used.` : ''); };
  // What these spots still need from the person, or null when the plan answered it all
  async function missing(list) {
    let s = list.find(s => lacks(S.job, s) === 'height'); if (s) return { spot: s, kind: 'height', title: 'Enter the ceiling height', text: 'The app needs it to place what Claude finds.' };
    await readPlan(); s = list.find(s => lacks(S.job, s)); if (s) return { spot: s, kind: 'scale', title: 'Set the size of the plan', text: 'The app could not read the dimensions on this plan.' };
    for (const s of list) {
      if (roomOf(S.job, s) || s.noRoom || S.job.noRoom) continue; const r = await lines().then(L => roomAt(L, S.job.scale, s.x, s.y)).catch(() => null);
      if (r?.sure) { (S.job.rooms ??= []).push({ id: A.uid(), x0: r.x0, x1: r.x1, y0: r.y0, y1: r.y1, auto: true }); A.changed(); } else if (r) return { spot: s, kind: 'confirm', room: r }; else if (!anchored(S.job, s)) return { spot: s, kind: 'outline', title: `Outline the room for spot ${s.n}`, text: 'The app could not find its walls on the plan. Things land much closer with an outline.' };
    }
    return null;
  }
  function ask(need, then) {
    if (need.kind === 'height') return A.details(then); if (need.kind !== 'confirm') return begin(need.spot, then); const r = need.room;
    setup = { spot: need.spot, then, step: 'confirm', pts: [[r.x0, r.y0], [r.x1, r.y1]], cols: [], high: highOf(need.spot) }; S.spot = null; S.mark = null; S.tab = 'photos'; A.refresh(); requestAnimationFrame(() => { view.resize(); view.place({ k: Math.min(view.cw / (r.x1 - r.x0), view.ch / (r.y1 - r.y0)) * .55, cx: (r.x0 + r.x1) / 2, cy: (r.y0 + r.y1) / 2 }); }); // close enough to judge
  }
  // True when these spots can be placed. Otherwise it asks, and carries on after the answer.
  async function prepare(list, then) { const need = await missing(list); if (need) ask(need, () => then(list)); return !need; }
  const steps = {
    confirm: () => `<p class="lead">Is this the room around spot ${setup.spot.n}?</p><p class="fine" id="fSize">${sizeText()}</p><div class="row"><button class="big" data-do="fYes">Yes</button><button class="quiet" data-do="fOther">No</button></div><p id="fWrong" class="danger" role="alert"></p>`,
    where: () => `<p class="lead">${S.job.scale ? `Outline the room around spot ${setup.spot.n}` : 'Set the size of the plan'}</p><p class="fine">${S.job.scale ? 'This lets the app match the room\'s corners in your photos to the plan, so things land much closer.' : 'Outlining the room works best. It sets the scale and helps things land in the right place.'}</p>
      <div class="row"><button class="big" data-do="fRoom">Outline the room</button><button class="quiet" data-do="fOpen">${S.job.scale ? 'Mark columns' : 'Use a dimension'}</button></div>${!S.job.scale && S.job.read?.title ? `<div class="row"><button class="quiet grow" data-do="fTitle">Use the title block: ${esc(S.job.read.titleWords)}</button></div><p class="fine">Only if this PDF was never resized.</p>` : ''}<div class="row"><button class="quiet grow" data-do="${S.job.scale ? 'fNoRoom' : 'fCancel'}">${S.job.scale ? 'Skip. Places will be rougher' : 'Cancel'}</button></div>`,
    room: () => setup.pts.length < 2 ? `<p class="lead">${setup.pts.length ? 'Now tap the opposite inside corner.' : 'Tap one inside corner of this room on the plan.'}</p><p class="fine">Zoom in first. You can drag a corner to fix it.</p>`
      : `<p class="lead">Check the room</p><div class="fields">${S.job.scale ? '' : `<label>Left to right on the plan<input id="fWide" inputmode="text" placeholder="e.g. 10'-0&quot;" value="${esc(setup.wide || '')}"></label>`}<label class="${S.job.scale ? 'wide' : ''}">Ceiling height here<input id="fHigh" placeholder="e.g. 9'-0&quot;" value="${esc(setup.high || '')}"></label></div>
        <p class="fine" id="fSize">${sizeText()}</p>${doneRow()}`,
    scale: () => setup.pts.length < 2 ? `<p class="lead">${setup.pts.length ? 'Now tap the other end.' : 'Tap one end of a dimension printed on the plan.'}</p><p class="fine">A long one is best. Don't use the scale in the title block: PDFs are often resized.</p>`
      : `<p class="lead">What does that dimension say?</p><div class="fields"><label class="wide">Length<input id="fWide" placeholder="e.g. 24'-0&quot;" value="${esc(setup.wide || '')}"></label></div>${doneRow('Next')}`,
    cols: () => `<p class="lead">Tap the building columns around you.</p><p class="fine">${setup.cols.length ? many(setup.cols.length, 'column') + ' marked.' : 'Mark at least 3 that show in the photos.'} Tap a marked one again to remove it.</p>
      ${doneRow()}`,
  };
  const doneRow = (t = 'Done') => `<div class="row"><button class="big" data-do="fDone">${t}</button><button class="quiet" data-do="fCancel">Cancel</button></div><p id="fWrong" class="danger" role="alert"></p>`;
  function sizeText() {
    if (setup.pts.length < 2) return ''; const [a, b] = setup.pts, w = Math.abs(a[0] - b[0]), h = Math.abs(a[1] - b[1]), wide = parseFeet(setup.wide), ft = S.job.scale || (wide && w / wide);
    return ft ? `${setup.step === 'confirm' ? 'Found on the plan:' : 'The outline measures'} ${showFeet(w / ft)} by ${showFeet(h / ft)}. Drag a corner if that is wrong.` : 'The width sets the scale of the plan.';
  }
  function finishStep() {
    const wrong = t => { document.getElementById('fWrong').textContent = t; }, j = S.job, s = setup, high = parseFeet(s.high), wide = parseFeet(s.wide);
    if (s.step === 'scale') { const d = Math.hypot(s.pts[0][0] - s.pts[1][0], s.pts[0][1] - s.pts[1][1]); if (!wide) return wrong('Type the length, for example 24\'-0"'); if (d < 8) return wrong('Those two points are too close together.'); A.remember(); j.scale = d / wide; Object.assign(s, { step: 'where', pts: [], wide: '' }); return A.changed(); }
    if (s.step === 'room') {
      const [a, b] = s.pts, w = Math.abs(a[0] - b[0]), h = Math.abs(a[1] - b[1]); if (w < 6 || h < 6) return wrong('That outline is too small. Drag the corners.'); if (!j.scale && !wide) return wrong('Type the width of the room, for example 10\'-0"'); if (!high || high < 6.5 || high > 80) return wrong('Type the ceiling height, for example 9\'-0"');
      A.remember(); j.scale ||= w / wide; const r = { id: A.uid(), x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) }; if (!j.ceil) j.ceil = high; if (Math.abs(high - j.ceil) > .01) r.ceil = high;
      j.rooms = (j.rooms || []).filter(o => o.id !== s.old && !(s.spot.x > o.x0 && s.spot.x < o.x1 && s.spot.y > o.y0 && s.spot.y < o.y1)); j.rooms.push(r); if (!roomOf(j, s.spot)) { j.rooms.pop(); return wrong(`Spot ${s.spot.n} is outside that outline. Drag the corners, or move the spot.`); }
    } else { if (s.cols.length < 3) return wrong('Mark at least 3 columns.'); A.remember(); j.cols = s.cols; }
    const { spot, then } = s; setup = null; A.changed(); then?.(spot);
  }

  // ---------- 2. Claude reads the photos ----------
  async function find(list) {
    if (reading) return; const ai = await reader(); if (!ai && inClaude()) return elsewhere();
    if (!await prepare(list, find)) return;
    if (!ai) return A.toClaude(); // typed in on site, with no signal
    if (!S.job.readOk) return A.dialog(`<h2>Let Claude read these photos?</h2><p>The photos from ${list.length ? many(list.length, 'spot') : 'this job'} are sent to Claude on your own Claude account, and count toward its usage. The plan is not sent.</p><p>Make sure that's allowed for this client's job.</p><div class="row"><button class="big" data-do="yes">Read the photos</button><button class="quiet grow" data-do="no">Not now</button></div>`, { no: A.closeDialog, yes: () => { S.job.readOk = true; A.save(); A.closeDialog(); find(list); } });
    const job = S.job, stop = new AbortController(); reading = { text: 'Getting the photos ready…', stop }; S.spot = null; now = null; A.refresh(); const say = t => { if (reading) { reading.text = t; if (S.job === job) A.refresh(); } };
    let problem = '';
    try {
      for (const s of list) {
        const keys = unread(s), get = async k => { const p = shotOf(s, k), blob = await store.getFile(`${job.id}/p/${p.id}`); if (!blob) throw { code: 'image_rejected' }; if (p.mm === undefined) p.mm = await lensOf(blob); return blob; }; let left = keys.length;
        say(`Spot ${s.n}: reading ${many(left, 'photo')}. This takes a minute or two.`); s.found ??= {}; for (const d of Object.keys(job.decided || {})) if (keys.some(k => d.startsWith(`${s.id}.${k}.`))) delete job.decided[d]; // answers about an older photo or reading do not count for this one
        const tried = await Promise.allSettled(keys.map(async k => { const blob = await get(k); if (stop.signal.aborted) throw { code: 'cancelled' }; const saw = await firstLook(ai, blob, shotOf(s, k).turn90 || 0, stop.signal); if (stop.signal.aborted) throw { code: 'cancelled' }; s.found[k] = saw; left--; await store.putJob(job); if (left) say(`Spot ${s.n}: ${many(left, 'photo')} left to read.`); }));
        const bad = tried.find(t => t.status === 'rejected'); if (bad) throw bad.reason;
        const cands = []; for (const k of keysOf(s)) if (s.found[k] && !s.found[k].double) { const blob = await get(k); for (const it of s.found[k].items) cands.push({ ...it, it, k, blob, turn90: shotOf(s, k).turn90 || 0 }); }
        if (cands.length) { say(`Spot ${s.n}: double checking ${many(cands.length, 'item')} up close.`); await secondLook(ai, cands, stop.signal); for (const c of cands) { Object.assign(c.it, { uv: c.uv, sure: c.sure, doubt: c.doubt || '' }); if (c.dropped) { const f = s.found[c.k]; f.items = f.items.filter(i => i !== c.it); (f.skipped ??= []).push({ what: c.what, why: 'Neither look was sure it was real' }); } } }
        for (const k of keysOf(s)) if (s.found[k]) s.found[k].double = true; await store.putJob(job); stale = true;
      }
      if (comparable(job) && job.cross?.of !== signature(job)) { // the cross reference, over the whole job
        const by = new Map(job.spots.map(s => [s.id, s])), next = await compare(ai, job, async (s, k) => { const b = await store.getFile(`${job.id}/p/${shotOf(by.get(s.id), k).id}`); if (!b) throw { code: 'image_rejected' }; return b; }, say, stop.signal); if (stop.signal.aborted) throw { code: 'cancelled' }; job.cross = next; await store.putJob(job); stale = true;
      }
    } catch (e) { if (e?.code !== 'cancelled') { console.error(e); problem = trouble(e); } }
    if (stop.signal.aborted) return; reading = null; if (S.job !== job) return; stale = true; A.save(); const n = waiting().length; if (problem) A.toast(problem, 8000); else if (n) A.toast(`Found ${many(n, 'thing')} to check.`, 5000);
    if (n && !problem) check(); else { A.refresh(); if (!problem) report(list.length ? list : S.job.spots.filter(s => s.found), 'Nothing to put on the plan'); }
  }
  // Everything Claude said about each photo, and why anything was left out
  function report(list, title = 'What Claude saw') {
    all(); const name = w => { const [l, t] = String(w).split('.'); return layerOf(l)?.types?.find(x => x.id === t)?.name.toLowerCase() || w; }, count = l => { const by = new Map(); l.forEach(w => by.set(w, (by.get(w) || 0) + 1)); return [...by].map(([w, n]) => n > 1 ? `${w} (${n})` : w).join(', '); };
    A.dialog(`<h2>${title}</h2>${list.map(s => { const L = result.spots.get(s.id), turned = L?.blind; return `<div class="saw"><b>Spot ${s.n}</b>${keysOf(s).map(k => { const f = s.found?.[k]; if (!f) return ''; const saw = [...f.items, ...f.runs, ...f.areas].map(o => name(o.what)), lost = (L?.lost || []).filter(o => o.k === k && !o.blind).map(o => name(o.what)); return `<p><b>${esc(nameOf(s, k))}.</b> ${esc(f.scene || '')}<br>${saw.length ? `Named: ${esc(count(saw))}.` : 'Named nothing on the list.'}${lost.length ? ` <span class="danger">Too far away or too low to place: ${esc(count(lost))}.</span>` : ''}${(f.skipped || []).map(o => ` <span class="danger">Left out: ${esc(name(o.what))}. ${esc(o.why)}.</span>`).join('')}</p>`; }).join('')}${turned ? `<p class="danger">The app can't tell which way you faced here, so it can't place these. Tap the spot and drag its arrow to show which way photo 1 faces.</p>` : ''}</div>`; }).join('')}${S.job.cross?.summary ? `<div class="saw"><b>All the photos together</b><p>${esc(S.job.cross.summary)}</p></div>` : ''}
      <div class="row"><button class="big" data-do="no">Close</button></div>`, { no: A.closeDialog });
  }
  function elsewhere() {
    A.dialog(`<h2>Claude can't read photos in this view</h2><p>Open this page in Chrome or Safari instead, then open the same job file there.</p><div class="row"><button class="big" data-do="copy">Copy the link</button><button class="quiet" data-do="no">Close</button></div><p id="saved" class="fine" role="status"></p>`, { no: A.closeDialog, copy: async () => { const t = await copyLink(), p = document.getElementById('saved'); if (p) p.textContent = t; } });
  }

  // ---------- 3. the person checks each find ----------
  function check(id) { const w = waiting(); if (!w.length) return A.toast('Nothing left to check.'); S.tab = 'photos'; S.spot = null; S.checking = true; now = id || w[0].id; look(); }
  function look() { const o = current(); A.refresh(); if (!o) return; const c = o.pts.reduce((a, p) => [a[0] + p[0] / o.pts.length, a[1] + p[1] / o.pts.length], [0, 0]); A.reveal({ x: c[0], y: c[1] }, 90); }
  function step(by) { const w = waiting(), i = w.findIndex(o => o.id === now); now = w.length ? w[(i + by + w.length) % w.length].id : null; look(); }
  function decide(what) {
    const o = current(); if (!o) return; const w = waiting(), i = w.indexOf(o), next = w[i + 1] || w[i - 1]; A.remember(); S.job.decided ??= {}; for (const k of o.keys) S.job.decided[k] = what;
    if (what === 'added') {
      const t = layerOf(o.layer).types.find(t => t.id === o.type), up = o.high && o.high > 1 ? `About ${showFeet(o.high)} above floor` : '', note = [o.reads && `Reads "${o.reads}"`, up].filter(Boolean).join('. ');
      const m = { id: A.uid(), layer: o.layer, type: o.type, pts: o.pts.map(p => [...p]), ...t.start, ...A.typed(o.layer, o.type), from: { where: where(o), give: Math.round(o.give * 10) / 10, moved: moved.has(o.id) || undefined } }; if (o.type === 'horn' && o.layer === 'alarm') m.mount = o.wall ? 'W' : 'C'; if (note) m.note = note; S.job.marks.push(m);
    }
    now = next?.id || null; stale = true; A.save(); if (!waiting().length) { S.checking = false; A.refresh(); return A.toast('All checked. Add anything the photos missed by hand, under Mark up.', 7000); } look();
  }
  const where = o => { const by = new Map(); for (const s of o.seen) { const n = S.job.spots.find(p => p.id === s.spot)?.n; if (!by.has(n)) by.set(n, []); by.get(n).push(nameOf(S.job.spots.find(p => p.id === s.spot), s.k).toLowerCase()); } return [...by].map(([n, k]) => { const p = [...new Set(k)].map(t => t.replace('photo ', '')); return `Spot ${n}, photo${p.length > 1 ? 's' : ''} ${p.join(', ')}`; }).join('; '); };
  const near2 = (a, b) => b && Math.hypot(a.x - b.x, a.y - b.y) < 45 * (S.job.scale || 1); // another spot close enough to see the same things
  const near = g => g < .75 ? 'Within about 6 in' : g < 1.5 ? 'Within about 1 ft' : `Within about ${Math.round(g)} ft`;

  function checkPanel() {
    const o = current(), w = waiting(); if (!o) { S.checking = false; return ''; } now = o.id; const kind = typeOf(o).kind, L = result.spots.get(o.seen[0].spot), loose = L && !o.two && (L.tied + L.used.mark < 2 || L.unsure), plan = o.alone ? 'It hangs below the ceiling, so one spot can\'t tell how far away it is. Photos from a second spot fix that.' : loose ? 'The app could not match these photos to the plan, so the place is rough.' : '';
    return `<div class="find"><button data-do="fPic" aria-label="See the photo"><canvas id="fCrop" width="232" height="232"></canvas></button><div><b class="lead">${esc(labelOf(o))}</b><span>${near(o.give)}</span><span class="fine">${esc(where(o))}</span>${o.doubt || o.sure < 60 ? `<span class="danger">Not sure. ${esc(plain(o.doubt))}</span>` : ''}${plan ? `<span class="danger">${plan}</span>` : ''}</div><span class="fine">${w.indexOf(o) + 1} of ${w.length}</span></div>
      <div class="row"><button class="big" data-do="fAdd">Add to plan</button><button class="quiet" data-do="fNo">Not there</button></div>
      <div class="row"><label class="grow really">It's a <select id="fType">${LAYERS.map(l => { const list = l.types.filter(t => t.kind === kind); return list.length ? `<optgroup label="${l.name}">${list.map(t => `<option value="${l.id}.${t.id}" ${l.id === o.layer && t.id === o.type ? 'selected' : ''}>${t.name}</option>`).join('')}</optgroup>` : ''; }).join('')}</select></label><button class="quiet" data-do="fSkip">Skip</button><button class="quiet" data-do="fClose">Close</button></div>`;
  }
  const plain = d => String(d || '').replace(/[a-z]+\.[a-z]+/g, c => { const [l, t] = c.split('.'); return layerOf(l)?.types.find(x => x.id === t)?.name.toLowerCase() || c; });
  const pics = new Map();
  async function picture(seen) { const key = seen.spot + seen.k; if (!pics.has(key)) { const s = S.job.spots.find(p => p.id === seen.spot), p = s && shotOf(s, seen.k), b = p && await store.getFile(`${S.job.id}/p/${p.id}`); if (!b) return null; if (pics.size > 3) { const [k, old] = pics.entries().next().value; old.close?.(); pics.delete(k); } pics.set(key, await upright(b, p.turn90 || 0)); } return pics.get(key); }
  async function crop(canvas, o, part) { // the piece of the photo around the find, ringed, or traced when it is long
    const seen = o.seen[0], p = await picture(seen).catch(() => null); if (!p || !canvas.isConnected) return; const line = seen.line?.map(q => [q[0] * p.width, q[1] * p.height]), span = line ? Math.max(...[0, 1].map(i => Math.max(...line.map(q => q[i])) - Math.min(...line.map(q => q[i])))) * 1.25 : 0, mid = line ? [0, 1].map(i => (Math.max(...line.map(q => q[i])) + Math.min(...line.map(q => q[i]))) / 2) : [seen.uv[0] * p.width, seen.uv[1] * p.height];
    const g = canvas.getContext('2d'), size = Math.min(Math.max(Math.max(p.width, p.height) * part, span), p.width, p.height), x = Math.min(Math.max(mid[0] - size / 2, 0), p.width - size), y = Math.min(Math.max(mid[1] - size / 2, 0), p.height - size), W = canvas.width, k = W / size;
    g.imageSmoothingQuality = 'high'; g.drawImage(p, x, y, size, size, 0, 0, W, W); g.strokeStyle = '#ff3d97'; g.lineJoin = 'round'; g.lineWidth = W / 58; g.beginPath(); if (line) { g.globalAlpha = .75; for (const q of line) g.lineTo((q[0] - x) * k, (q[1] - y) * k); if (typeOf(o).kind === 'area') g.closePath(); } else g.arc((mid[0] - x) * k, (mid[1] - y) * k, W * .17, 0, 7); g.stroke(); g.globalAlpha = 1;
  }

  const acts = {
    fFind() { find([S.spot]); }, fFindAll() { find(S.job.spots.filter(s => unread(s).length)); }, fCompare() { find([]); }, fCheck() { check(); }, fStop() { reading?.stop.abort(); reading = null; stale = true; A.save(); A.refresh(); },
    fSetup() { const r = roomOf(S.job, S.spot); setup = r ? { spot: S.spot, step: 'room', old: r.id, pts: [[r.x0, r.y0], [r.x1, r.y1]], cols: [], high: highOf(S.spot) } : { spot: S.spot, step: 'where', pts: [], cols: (S.job.cols || []).slice(), high: highOf(S.spot) }; A.refresh(); },
    fAgain() { A.dialog(`<h2>Read spot ${S.spot.n} again?</h2><p>This asks Claude again and replaces what it found here. Marks you already added stay on the plan.</p><div class="row"><button class="big" data-do="yes">Read again</button><button class="quiet grow" data-do="no">Cancel</button></div>`, { no: A.closeDialog, yes: () => { const s = S.spot; A.closeDialog(); A.remember(); delete s.found; for (const k of Object.keys(S.job.decided || {})) if (k.startsWith(s.id)) delete S.job.decided[k]; stale = true; find([s]); } }); },
    fRoom() { Object.assign(setup, { step: 'room', pts: [] }); A.refresh(); }, fOpen() { Object.assign(setup, { step: S.job.scale ? 'cols' : 'scale', pts: [] }); A.refresh(); }, fDone: finishStep, fYes() { setup.step = 'room'; finishStep(); if (setup) setup.step = 'confirm'; }, fOther() { const { spot, then } = setup; begin(spot, then); }, fTitle() { const { then, spot } = setup; S.job.scale = S.job.read.title; setup = null; A.changed(); then ? then(spot) : readPlan(); }, fNoRoom() { const { spot, then } = setup; spot.noRoom = true; setup = null; A.changed(); then?.(spot); }, fCancel() { setup = null; A.refresh(); },
    fAdd() { decide('added'); }, fNo() { decide('no'); }, fSkip() { step(1); }, fClose() { S.checking = false; A.refresh(); },
    fSaw() { report(S.spot ? [S.spot] : S.job.spots.filter(s => s.found)); },
    async fPic() { const o = current(); if (!o) return; const c = document.createElement('canvas'); c.width = c.height = 1000; A.dialog(`<div id="fBig"></div><p><b>${esc(labelOf(o))}</b><br><span class="fine" style="color:#b9c3c9">${esc(where(o))}</span></p><div class="row"><button class="quiet grow" data-do="no">Close</button></div>`, { no: A.closeDialog }, 'photo'); document.getElementById('fBig').append(c); crop(c, o, .42); },
  };

  return {
    acts, begin, find, unread: () => S.job.spots.some(s => unread(s).length), readPlan, planText, missing, ask, prepare, get busy() { return !!setup || !!reading || !!S.checking; }, get setup() { return setup; }, fresh() { stale = true; }, reset() { stale = true; moved = new Map(); setup = null; now = null; S.checking = false; if (reading) { reading.stop.abort(); reading = null; } pics.forEach(p => p.close?.()); pics.clear(); },
    panel() { // takes over the bottom panel while something is going on
      if (reading) return `<p class="lead">Claude is reading the photos</p><p role="status">${esc(reading.text)}</p><progress></progress><div class="row"><button class="quiet grow" data-do="fStop">Stop</button></div>`;
      if (setup) return steps[setup.step](); if (S.checking) return checkPanel(); return null;
    },
    after() { const c = document.getElementById('fCrop'), o = current(); if (c && o) crop(c, o, .13); const f = document.getElementById('fType'); if (f) f.onchange = () => { const [l, t] = f.value.split('.'); Object.assign(o, { layer: l, type: t, doubt: '', sure: 90 }); view.paint(); }; for (const [id, k] of [['fWide', 'wide'], ['fHigh', 'high']]) { const e = document.getElementById(id); if (e) e.oninput = () => { setup[k] = e.value; const s = document.getElementById('fSize'); if (s) s.textContent = sizeText(); }; } },
    spotPart(s) { // extra buttons under a spot that has photos
      if (!keysOf(s).length) return ''; const n = unread(s).length, w = waiting().filter(o => o.seen.some(q => q.spot === s.id)).length, L = result.spots.get(s.id);
      if (n) return `<div class="row"><button class="big" data-do="fFind">Find items in ${many(n, 'photo')}</button></div>${faced(s) ? '' : '<p class="fine">Optional: drag the arrow to show which way photo 1 faces.</p>'}`;
      const state = !L ? '' : L.blind ? '<span class="danger">The app can\'t tell which way you faced here. Drag the arrow to show which way photo 1 faces.</span>' : L.tied >= 2 && !L.unsure ? `Matched to ${L.used.column ? 'the columns' : 'the room'}. ${L.moved < .4 ? 'You tapped within a few inches of where you stood.' : `You were about ${L.moved < .8 ? '6 in' : Math.round(L.moved) + ' ft'} from where you tapped.`}` : L.used.mark >= 2 ? 'Lined up with the photos from your other spots.' : 'Not matched to the plan, so places from here are rough. Check the arrow, and outline the room.';
      return `${state ? `<p class="fine">${state}${[...result.spots.keys()].some(id => id !== s.id && near2(s, S.job.spots.find(p => p.id === id))) ? '' : ' Photos from a second spot make things land closer.'}</p>` : ''}<div class="row">${w ? `<button class="big" data-do="fCheck">Check ${many(w, 'found item')}</button>` : ''}<button class="quiet grow" data-do="fSaw">What Claude saw</button><button class="quiet grow" data-do="fSetup">Room outline</button><button class="quiet grow" data-do="fAgain">Read again</button></div>`;
    },
    idlePart() {
      const u = S.job.spots.filter(s => unread(s).length), w = waiting().length, old = !u.length && comparable(S.job) && S.job.cross?.of !== signature(S.job);
      return (w ? `<div class="row"><button class="big" data-do="fCheck">Check ${many(w, 'found item')}</button></div>` : '') + (u.length ? `<div class="row"><button class="${w ? 'quiet grow' : 'big'}" data-do="fFindAll">Find items in ${u.length > 1 ? `photos from ${u.length} spots` : `photos from spot ${u[0].n}`}</button></div>` : old ? `<div class="row"><button class="${w ? 'quiet grow' : 'big'}" data-do="fCompare">Compare the photos from all spots</button></div>` : '');
    },
    undoStep() { if (!setup) return false; if (setup.step === 'confirm') setup = null; else if (setup.step === 'cols' && setup.cols.length) setup.cols.pop(); else if (setup.pts.length) setup.pts.pop(); else setup = null; A.refresh(); return true; },
    tap(x, y, sx, sy) {
      if (reading) return true;
      if (setup) {
        if (setup.step === 'cols') { const i = setup.cols.findIndex(c => { const [a, b] = view.toScreen(...c); return Math.hypot(a - sx, b - sy) < 20; }); if (i >= 0) setup.cols.splice(i, 1); else setup.cols.push([x, y]); A.refresh(); }
        else if (setup.step !== 'where' && setup.pts.length < 2) { setup.pts.push([x, y]); A.refresh(); if (setup.pts.length === 2) A.reveal({ x, y }, 60); } return true;
      }
      if (S.checking) { const hit = waiting().map(o => [Math.min(...o.pts.map(p => { const [a, b] = view.toScreen(...p); return Math.hypot(a - sx, b - sy); })), o]).sort((a, b) => a[0] - b[0])[0]; if (hit && hit[0] < 30) { now = hit[1].id; A.refresh(); } return true; }
      return false;
    },
    grab(sx, sy) { // drag room corners, or nudge the find being checked
      const close = (p, r = 28) => { const [a, b] = view.toScreen(...p); return Math.hypot(a - sx, b - sy) < r; };
      if (setup) { const list = setup.step === 'cols' ? setup.cols : setup.pts, i = list.findIndex(p => close(p)); return i < 0 ? null : { at: [...list[i]], lens: () => list[i], move(x, y) { list[i] = [x, y]; }, end() { A.refresh(); } }; }
      if (S.checking) { const o = current(), i = o ? o.pts.findIndex(p => close(p)) : -1; return i < 0 ? null : { at: [...o.pts[i]], lens: () => o.pts[i], move(x, y) { o.pts[i] = [x, y]; moved.set(o.id, o.pts); }, end() { A.refresh(); } }; }
      return undefined;
    },
    draw(g, v, unit) {
      if (!S.job) return; const dotAt = (p, r) => { const [x, y] = [p[0] * v.k + v.x, p[1] * v.k + v.y]; g.beginPath(); g.arc(x, y, r, 0, 7); };
      if (setup) {
        g.save(); g.strokeStyle = g.fillStyle = PINK; g.lineWidth = 3;
        if ((setup.step === 'room' || setup.step === 'confirm') && setup.pts.length === 2) { const [a, b] = setup.pts.map(p => [p[0] * v.k + v.x, p[1] * v.k + v.y]); g.globalAlpha = .1; g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); g.globalAlpha = 1; g.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); }
        if (setup.step === 'scale' && setup.pts.length === 2) { g.beginPath(); for (const p of setup.pts) g.lineTo(p[0] * v.k + v.x, p[1] * v.k + v.y); g.stroke(); }
        if (!v.lens) for (const p of setup.step === 'cols' ? setup.cols : setup.pts) { dotAt(p, 9); g.fillStyle = '#fff'; g.fill(); g.stroke(); } g.restore(); return;
      }
      const ft = (S.job.scale || 1) * v.k, on = S.checking ? current() : null; for (const o of waiting()) {
        const me = o === on, color = layerOf(o.layer).color; g.save(); g.globalAlpha = me ? 1 : S.checking ? .35 : .5; drawMark(g, { ...o, inferred: typeOf(o).kind !== 'symbol' }, v, unit, me);
        g.setLineDash([4, 4]); g.strokeStyle = color; g.lineWidth = me ? 2.5 : 1.5; if (typeOf(o).kind === 'symbol') { dotAt(o.pts[0], Math.max(me ? 22 : 15, o.give * ft)); g.stroke(); } g.restore();
      }
    },
  };
}
