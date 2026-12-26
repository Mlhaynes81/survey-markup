// The Claude page: takes a survey from the phone and turns it into a finished markup.
// Claude reads every photo, checks its finds up close, and compares the photos from all spots. The app works out the places and puts everything on the plan.
// Nobody has to draw. A person can look through the items, fix a name, drag one, or take one off.
import * as store from './store.js';
import { LAYERS, FIELDS, layerOf, typeOf, filled } from './layers.js';
import { lensOf, keysOf, shotOf, nameOf } from './camera.js';
import { reader, firstLook, secondLook, trouble, upright } from './find.js';
import { compare, settleDoubts, comparable, signature } from './compare.js';
import { idsFor, placeWords } from './report.js';
import { suggest, heightAt, parseFeet, showFeet } from './suggest.js';
import { copyLink, buildPdf, saveFile } from './export.js';
import { learn, roomsFor } from './readplan.js';
import { drawSheet, sheetScale } from './plan.js';
import { areaAround, planPicture, wordsNear } from './planpic.js';

const PINK = '#ff3d97', $ = id => document.getElementById(id);
const STAGES = ['Reading the photos', 'Checking each find up close', 'Making one list from all the photos', 'Marking up the plan'];

export function markup(A) { // A: what this file needs from app.js
  const { S, view, esc, many } = A; let state = 'idle', work = null, found = { list: [], spots: new Map() }, stale = true, order = [], facing = null;
  const spotOf = id => S.job.spots.find(s => s.id === id), nice = w => { const [l, t] = String(w).split('.'); return layerOf(l)?.types?.find(x => x.id === t)?.name.toLowerCase() || w; }, unsure = m => m.keys && !m.checked && !!m.doubt;
  const withPhotos = () => S.job.spots.filter(s => keysOf(s).length), photos = () => withPhotos().reduce((n, s) => n + keysOf(s).length, 0);
  const unread = s => keysOf(s).filter(k => { const f = s.found?.[k]; return !f || f.scene === undefined && !f.items.length && !f.runs.length && !f.areas.length; }); // also photos an older version came back from with nothing
  const left = () => withPhotos().some(s => unread(s).length) || comparable(S.job) && S.job.cross?.of !== signature(S.job);
  const solve = () => { if (stale) { found = suggest(S.job); for (const [id, L] of found.spots) spotOf(id).ways = L.ways; stale = false; } return found; };
  const said = () => { const j = S.job, i = j.info || {}; return [i.type && `The sprinklers are ${i.type}`, i.finish && `${i.finish} finish`, i.branch && `branch lines are ${i.branch}`, i.main && `mains are ${i.main}`].filter(Boolean).join(', ') + (j.notes ? `. ${j.notes}` : ''); };

  // ---------- from file to markup ----------
  async function open() { // a survey was just opened
    const j = S.job; if (!photos()) { state = 'empty'; return A.refresh(); } if (j.marks.some(m => m.keys) && !left()) { state = 'result'; return A.refresh(); }
    state = 'opening'; A.refresh(); await learn(j, A.planLines); if (S.job !== j) return;
    if (!j.scale) { state = 'size'; return A.refresh(); } if (withPhotos().some(s => !heightAt(j, s))) { state = 'height'; return A.refresh(); }
    if (!await reader()) { if (S.job === j) { state = 'blocked'; A.refresh(); } return; } if (S.job !== j) return; if (!j.sendOk) { state = 'ask'; return A.refresh(); } run();
  }
  async function run() {
    if (work) return; const j = S.job, ai = await reader(), stop = new AbortController(); if (!ai) { state = 'blocked'; return A.refresh(); }
    work = { stage: 0, text: '', stop }; state = 'work'; S.mark = S.spot = null; A.refresh(); const at = (stage, text) => { if (!work || S.job !== j) return; Object.assign(work, { stage, text }); A.refresh(); };
    let problem = ''; const get = async (s, k) => { const p = shotOf(s, k), b = await store.getFile(`${j.id}/p/${p.id}`); if (!b) throw { code: 'image_rejected' }; if (p.mm === undefined) p.mm = await lensOf(b); return b; }, halt = () => { if (stop.signal.aborted) throw { code: 'cancelled' }; };
    try {
      await roomsFor(j, withPhotos(), A.planLines); const page = await A.sheetPage(), lines = await A.planLines().catch(() => null), all = photos(), told = said(); let done = all - withPhotos().reduce((n, s) => n + unread(s).length, 0);
      for (const s of withPhotos()) {
        const keys = unread(s); s.found ??= {}; for (const d of Object.keys(j.decided || {})) if (keys.some(k => d.startsWith(`${s.id}.${k}.`))) delete j.decided[d]; // answers about an older reading do not count for this one
        at(0, `${done} of ${all} photos done`); const plan = keys.length ? { blob: (await planPicture(page, j, areaAround(j, [s]), [s], { here: s })).blob, words: wordsNear(lines, j, [s]) } : null;
        const tried = await Promise.allSettled(keys.map(async k => { const b = await get(s, k); halt(); const saw = await firstLook(ai, b, shotOf(s, k).turn90 || 0, stop.signal, told, plan); halt(); s.found[k] = saw; done++; await store.putJob(j); at(0, `${done} of ${all} photos done`); }));
        const bad = tried.find(t => t.status === 'rejected'); if (bad) throw bad.reason;
      }
      for (const s of withPhotos()) {
        const cands = []; for (const k of keysOf(s)) if (s.found[k] && !s.found[k].double) { const blob = await get(s, k); for (const it of s.found[k].items) cands.push({ ...it, it, k, blob, turn90: shotOf(s, k).turn90 || 0 }); } halt();
        if (cands.length) { at(1, `Spot ${s.n}: ${many(cands.length, 'item')}`); await secondLook(ai, cands, stop.signal); halt(); for (const c of cands) { Object.assign(c.it, { uv: c.uv, sure: c.sure, doubt: c.doubt || '' }); if (c.dropped) { const f = s.found[c.k]; f.items = f.items.filter(i => i !== c.it); (f.skipped ??= []).push({ what: c.what, why: 'Neither look was sure it was real' }); } } }
        for (const k of keysOf(s)) if (s.found[k]) s.found[k].double = true; await store.putJob(j);
      }
      if (comparable(j) && j.cross?.of !== signature(j)) { at(2, `${all} photos from ${many(withPhotos().length, 'spot')}`); const next = await compare(ai, j, get, t => at(2, t), stop.signal, told, { page, lines }); halt(); const of = next.of; j.cross = { ...next, of: '' }; await settleDoubts(ai, j, get, t => at(2, t), stop.signal, { page }); halt(); j.cross.of = of; await store.putJob(j); } // only counts as done when the look-alikes are sorted out too
      at(3, ''); await new Promise(r => setTimeout(r, 60)); stale = true; place();
    } catch (e) { if (e?.code !== 'cancelled') { console.error(e); problem = trouble(e); } }
    // Photos that are not sorted into one list yet would show the same thing again and again, so nothing is drawn from them
    const stopped = stop.signal.aborted; work = null; if (S.job !== j) return; stale = true; if (problem || stopped) { if (j.cross?.list || !comparable(j) && withPhotos().some(s => s.found)) place(); state = 'part'; if (problem) A.toast(problem, 8000); } else state = 'result'; A.save(); A.refresh(); A.fit();
  }
  // Puts everything found on the plan. Items a person has checked or moved stay as they are.
  function place() {
    const j = S.job; j.decided ??= {}; for (const m of j.marks) if (m.keys && !m.checked) for (const k of m.keys) delete j.decided[k]; j.marks = j.marks.filter(m => !m.keys && !m.of || m.checked); j.marks = j.marks.filter(m => !m.of || j.marks.some(o => o.id === m.of)); stale = true;
    j.tops = solve().tops || []; // the walls known to reach the ceiling, for saying where things are
    for (const o of solve().list) {
      const t = layerOf(o.layer).types.find(t => t.id === o.type), up = o.high && o.high > 1 ? `About ${showFeet(o.high)} above floor` : '', note = [o.reads && `Reads "${o.reads}"`, up, o.note].filter(Boolean).join('. '), v = filled(j.info, o.layer, o.type), size = o.layer === 'sprinkler' && sizeIn(o.reads), doubt = o.doubt || (o.sure < 60 ? 'It is hard to make out in the photo.' : o.alone ? 'It hangs below the ceiling and was seen from one spot, so its place is rough.' : '');
      const m = { id: A.uid(), layer: o.layer, type: o.type, pts: o.pts.map(p => [...p]), ...t.start, ...v, ...(Object.keys(v).length && { auto: Object.keys(v) }), keys: o.keys, seen: o.seen, give: Math.round(o.give * 10) / 10, from: { where: where(o.seen), give: Math.round(o.give * 10) / 10 } };
      if (size && t.fields.includes('size')) { if (m.size && sizeIn(m.size) !== size) m.clash = m.size; m.size = size; m.auto = (m.auto || []).filter(k => k !== 'size'); m.sizeRead = true; } if (o.serves?.length) m.serves = o.serves; if (o.dashed) m.inferred = true; if (o.over) m.over = true;
      if (o.layer === 'alarm' && o.type === 'horn') m.mount = o.wall ? 'W' : 'C'; if (note) m.note = note; if (doubt) { m.doubt = doubt; if (t.kind !== 'symbol') m.inferred = true; } j.marks.push(m); for (const k of o.keys) j.decided[k] = 'added'; for (const p of o.more || []) j.marks.push({ id: A.uid(), of: m.id, layer: o.layer, type: o.type, pts: p.pts.map(q => [...q]), ...(!p.solid && { inferred: true }), ...(p.arm && { arm: true }) }); // the rest of the same run: parts nobody saw, and arms to sprinklers beside it
    }
    stale = true;
  }
  // A pipe size in what was read, written the usual way: 2 1/2 or 3 in. A bare number only counts when nothing else was read, because "Sch 10" is not a size.
  const sizeIn = s => { const t = String(s || '').trim(), m = /(?:^|[^\d./-])(\d{1,2})(?:\s*-?\s*(\d)\/(\d))?\s*("|”|in\b|$)/i.exec(t); return m && (m[2] || m[4] || /^\d{1,2}$/.test(t)) && +m[1] > 0 && +m[1] <= 14 ? `${m[1]}${m[2] ? `-${m[2]}/${m[3]}` : ''}"` : ''; };
  const where = seen => { const by = new Map(); for (const s of seen) { const p = spotOf(s.spot); if (!p) continue; if (!by.has(p.n)) by.set(p.n, new Set()); by.get(p.n).add(nameOf(p, s.k).replace('Photo ', '')); } return [...by].map(([n, k]) => `Spot ${n}, photo${k.size > 1 ? 's' : ''} ${[...k].join(', ')}`).join('; '); };

  // ---------- what the panel shows ----------
  const shown = () => S.job.marks.filter(m => !S.job.hidden.includes(m.layer)), lost = () => [...solve().spots].filter(([, L]) => L.blind).map(([id]) => spotOf(id));
  const panels = {
    idle: () => '', opening: () => '<p class="lead">Opening the survey…</p>', empty: () => '<div><p class="lead">There are no photos in this survey</p><p class="fine">Take photos in the phone app, export it again, and open that file here.</p></div>',
    blocked: () => '<div><p class="lead">Claude can\'t read photos in this view</p><p class="fine">Open this page in Chrome or Safari, then open the same file there.</p></div><button class="big wideBtn" data-do="copy">Copy the link</button><p id="said" class="fine" role="status"></p>',
    size: () => `<div><p class="lead">How big is this plan?</p><p class="fine">Its dimensions could not be read, so measure one thing on it.</p></div><button class="big wideBtn" data-do="measure">Measure something</button>${S.job.read?.title ? `<button class="quiet wideBtn" data-do="title">Use the title block: ${esc(S.job.read.titleWords)}</button>` : ''}`,
    height: () => '<label class="lead" for="hCeil">Ceiling or deck height</label><input id="hCeil" placeholder="e.g. 9\'-0&quot;" autocomplete="off"><p id="said" class="danger" role="alert"></p><button class="big wideBtn" data-do="height">Continue</button>',
    ask: () => `<div><p class="lead">Ready to mark up</p><p class="fine">Claude will read ${many(photos(), 'photo')} from ${many(withPhotos().length, 'spot')} on your Claude account. The photos and the plan are sent to Claude. Make sure that's allowed for this client.</p></div><button class="big wideBtn" data-do="start">Mark up the plan</button>`,
    work: () => `<ol class="work">${STAGES.map((t, i) => `<li class="${i < work.stage ? 'ok' : i === work.stage ? 'now' : ''}"><span>${t}${i === work.stage && work.text ? `<br><small class="fine">${esc(work.text)}</small>` : ''}</span></li>`).join('')}</ol><p class="fine">This can take several minutes. Keep this page open.</p><button class="quiet wideBtn" data-do="stop">Stop</button>`,
    part: () => `<div><p class="lead">Not finished</p><p class="fine">What is done so far is saved.</p></div><button class="big wideBtn" data-do="start">Carry on</button>${S.job.marks.length ? '<button class="quiet wideBtn" data-do="so">Show what there is</button>' : ''}`,
    result() {
      const j = S.job, all = j.marks.filter(m => !m.of), q = all.filter(unsure).length, blind = lost(), named = withPhotos().reduce((n, s) => n + keysOf(s).reduce((k, p) => k + (s.found?.[p]?.items.length || 0) + (s.found?.[p]?.runs.length || 0) + (s.found?.[p]?.areas.length || 0), 0), 0);
      if (!all.length && blind.length && named) return `<div><p class="lead">Which way were you facing?</p><p class="fine">Claude found things in the photos, but can't tell which way you faced at spot ${blind[0].n}. Point one arrow and it can place them.</p></div><button class="big wideBtn" data-do="face" data-arg="${esc(blind[0].id)}">Show me the photo</button><button class="quiet wideBtn" data-do="saw">What Claude saw</button>`;
      if (!all.length) return `<div><p class="lead">Claude found nothing to mark</p><p class="fine">See what it made of each photo, or read them again.</p></div><button class="big wideBtn" data-do="saw">What Claude saw</button><button class="quiet wideBtn" data-do="again">Read the photos again</button>`;
      return `<div><p class="lead">${many(all.length, 'item')} on the plan</p><p class="fine">${q ? `${q === 1 ? 'One is' : q + ' are'} marked "?" or dashed, because Claude wasn't sure.` : 'Tap any item to see the photo behind it.'}${j.cross?.differs?.length ? ` ${many(j.cross.differs.length, 'difference')} from the plan: see What Claude saw.` : ''}</p></div>${blind.length ? turn(blind) : ''}
        <div class="chips" role="group" aria-label="Layers">${LAYERS.filter(l => all.some(m => m.layer === l.id)).map(l => `<button data-do="layer" data-arg="${l.id}" aria-pressed="${!j.hidden.includes(l.id)}"><i style="background:${l.color}"></i>${l.name} ${all.filter(m => m.layer === l.id).length}</button>`).join('')}</div>
        <button class="big wideBtn" data-do="pdf">Download the PDF</button><div class="row"><button class="quiet grow" data-do="look">${q ? `Check ${q} unsure` : 'Look through'}</button><button class="quiet grow" data-do="saw">What Claude saw</button></div>`;
    },
    face: () => `<div><p class="lead">Spot ${facing.n}: which way?</p><p class="fine">Drag the arrow to point the way this photo looks.</p></div><button class="shot" data-do="big" aria-label="See the photo"><canvas id="fCrop" width="600" height="450"></canvas></button><button class="big wideBtn" data-do="faced">Done</button>`,
    item() {
      const m = S.mark, t = typeOf(m), i = order.indexOf(m.id); return `<div class="find"><button data-do="big" aria-label="See the photo"><canvas id="fCrop" width="232" height="232"></canvas></button><div><b class="lead">${esc(t.name)} ${idsFor(S.job, S.job.marks.filter(o => !S.job.hidden.includes(o.layer))).get(m) || ''}</b><span class="fine">${esc(placeWords(S.job, m))}. ${m.give ? near(m.give) + '. ' : ''}${esc(m.from?.where || '')}</span>${unsure(m) ? `<span class="danger">Not sure. ${esc(plain(m.doubt))}</span>` : m.checked ? '<span class="good">Checked</span>' : ''}</div></div>
        <div class="row"><button class="big" data-do="right">${m.checked ? 'Next' : 'Looks right'}</button><button class="quiet danger" data-do="off">Take off</button></div>
        <details class="more"><summary>Change it</summary><div class="fields"><label class="wide">What it is<select id="fType">${LAYERS.map(l => { const list = l.types.filter(x => x.kind === t.kind); return list.length ? `<optgroup label="${l.name}">${list.map(x => `<option value="${l.id}.${x.id}" ${l.id === m.layer && x.id === m.type ? 'selected' : ''}>${x.name}</option>`).join('')}</optgroup>` : ''; }).join('')}</select></label>${t.fields.map(k => `<label ${k === 'note' ? 'class="wide"' : ''}>${FIELDS[k][0]}<input data-field="${k}" value="${esc(m[k])}" autocomplete="off"></label>`).join('')}</div><p class="fine">Drag it on the plan to move it.</p></details>
        <div class="row"><span class="fine grow">${i + 1} of ${order.length}</span><button class="plain" data-do="close">Back to the markup</button></div>`;
    },
  };
  const turn = list => `<div class="told"><b>Spot ${list[0].n} needs a hand</b><span>Claude can't tell which way you were facing, so nothing from there is on the plan yet.</span><button class="quiet" data-do="face" data-arg="${esc(list[0].id)}">Show it</button></div>`;
  const near = g => g < .75 ? 'Within about 6 in' : g < 1.5 ? 'Within about 1 ft' : `Within about ${Math.round(g)} ft`, plain = d => String(d || '').replace(/[a-z]+\.[a-z]+/g, nice);

  // ---------- the photo behind an item ----------
  const pics = new Map();
  async function picture(seen) { const key = seen.spot + seen.k; if (!pics.has(key)) { const s = spotOf(seen.spot), p = s && shotOf(s, seen.k), b = p && await store.getFile(`${S.job.id}/p/${p.id}`); if (!b) return null; if (pics.size > 3) { const [k, old] = pics.entries().next().value; old.close?.(); pics.delete(k); } pics.set(key, await upright(b, p.turn90 || 0)); } return pics.get(key); }
  async function crop(canvas, seen, kind, part) { // the piece of the photo around it, ringed, or traced when it is long
    const p = await picture(seen).catch(() => null); if (!p || !canvas.isConnected) return; const line = seen.line?.map(q => [q[0] * p.width, q[1] * p.height]), uv = seen.uv || [.5, .5], span = line ? Math.max(...[0, 1].map(i => Math.max(...line.map(q => q[i])) - Math.min(...line.map(q => q[i])))) * 1.25 : 0, mid = line ? [0, 1].map(i => (Math.max(...line.map(q => q[i])) + Math.min(...line.map(q => q[i]))) / 2) : [uv[0] * p.width, uv[1] * p.height];
    const g = canvas.getContext('2d'), size = Math.min(Math.max(Math.max(p.width, p.height) * part, span), p.width, p.height), x = Math.min(Math.max(mid[0] - size / 2, 0), p.width - size), y = Math.min(Math.max(mid[1] - size / 2, 0), p.height - size), W = canvas.width, k = W / size; g.imageSmoothingQuality = 'high'; g.drawImage(p, x, y, size, size, 0, 0, W, W); if (!kind) return;
    g.strokeStyle = PINK; g.lineJoin = 'round'; g.lineWidth = W / 58; g.beginPath(); if (line) { g.globalAlpha = .75; for (const q of line) g.lineTo((q[0] - x) * k, (q[1] - y) * k); if (kind === 'area') g.closePath(); } else g.arc((mid[0] - x) * k, (mid[1] - y) * k, W * .17, 0, 7); g.stroke(); g.globalAlpha = 1;
  }

  async function whole(c, seen) { const p = await picture(seen).catch(() => null); if (!p || !c.isConnected) return; c.height = Math.round(c.width * p.height / p.width); c.getContext('2d').drawImage(p, 0, 0, c.width, c.height); }

  // ---------- looking through ----------
  function pickMark(m) { S.mark = m; state = 'item'; if (!order.includes(m.id)) order = line(); A.refresh(); const c = m.pts.reduce((a, p) => [a[0] + p[0] / m.pts.length, a[1] + p[1] / m.pts.length], [0, 0]); A.reveal({ x: c[0], y: c[1] }, 90); }
  const line = () => { const all = shown().filter(m => m.keys), q = all.filter(unsure); return (q.length ? [...q, ...all.filter(m => !unsure(m))] : all).map(m => m.id); };
  function onward() { const i = order.indexOf(S.mark?.id), next = order.slice(i + 1).map(id => S.job.marks.find(m => m.id === id)).find(m => m && !m.checked); if (next) return pickMark(next); S.mark = null; state = 'result'; A.refresh(); A.fit(); A.toast('That\'s all of them.'); }
  const settle = m => { if (m.checked) return; m.checked = true; delete m.doubt; };

  // Everything Claude said about each photo, and why anything was left out
  function report() {
    const spots = solve().spots, count = l => { const by = new Map(); l.forEach(w => by.set(w, (by.get(w) || 0) + 1)); return [...by].map(([w, n]) => n > 1 ? `${w} (${n})` : w).join(', '); };
    const real = S.job.cross?.list || []; A.dialog(`<h2>What Claude saw</h2>${real.length ? `<div class="saw"><b>On the final list</b><p>${esc(count(real.map(e => nice(e.what))))}</p></div>` : ''}${S.job.cross?.notes?.length ? `<div class="saw"><b>Also seen</b><ul class="do">${S.job.cross.notes.map(d => `<li>${esc(d)}</li>`).join('')}</ul></div>` : ''}${S.job.cross?.summary ? `<div class="saw"><b>All together</b><p>${esc(S.job.cross.summary)}</p></div>` : ''}${S.job.cross?.differs?.length ? `<div class="saw"><b>Where the photos and the plan differ</b><ul class="do">${S.job.cross.differs.map(d => `<li>${esc(d)}</li>`).join('')}</ul></div>` : ''}${withPhotos().map(s => { const L = spots.get(s.id); return `<div class="saw"><b>Spot ${s.n}</b>${keysOf(s).map(k => { const f = s.found?.[k]; if (!f) return `<p><b>${nameOf(s, k)}.</b> Not read yet.</p>`; const saw = [...f.items, ...f.runs, ...f.areas].map(o => nice(o.what)), far = (L?.lost || []).filter(o => o.k === k && !o.blind).map(o => nice(o.what)); return `<p><b>${nameOf(s, k)}.</b> ${esc(f.scene || '')}<br>${saw.length ? `Named: ${esc(count(saw))}.` : 'Named nothing on the list.'}${Object.entries(S.job.cross?.wrong || {}).filter(([key]) => key.startsWith(`${s.id}.${k}.`)).map(([key, why]) => { const [, , n] = key.split('.'), o = f[{ i: 'items', r: 'runs', a: 'areas' }[n[0]]]?.[+n.slice(1)]; return o ? ` <span class="danger">Left out: ${esc(nice(o.what))}. ${esc(why)}.</span>` : ''; }).join('')}${far.length ? ` <span class="danger">Too far away to place: ${esc(count(far))}.</span>` : ''}${(f.skipped || []).map(o => ` <span class="danger">Left out: ${esc(nice(o.what))}. ${esc(o.why)}.</span>`).join('')}</p>`; }).join('')}${L?.blind ? '<p class="danger">Claude can\'t tell which way you were facing here.</p>' : ''}</div>`; }).join('')}
      <div class="row"><button class="big" data-do="no">Close</button><button class="quiet" data-do="again">Read again</button></div>`, { no: A.closeDialog, again: () => { A.closeDialog(); acts.again(); } });
  }
  async function pdf() {
    const j = S.job, step = t => { const p = $('stepText'); if (p) p.textContent = t; }; A.dialog('<h2>Making the PDF</h2><p id="stepText" role="status">Starting…</p>', {});
    try {
      const f = await buildPdf(j, { get: k => store.getFile(`${j.id}/${k}`), say: step, unit: A.unit(), legend: true, photos: false, picture: async (area, scale) => { const c = await drawSheet(await A.sheetPage(), scale || sheetScale(j.sheet), area, true); return c.done; } });
      A.dialog(`<h2>The PDF is ready</h2><p>${esc(f.name)}<br><span class="fine">${Math.max(.1, f.blob.size / 1e6).toFixed(1)} MB. Page 1 is the plan, with marks you can edit in a PDF editor. Then the area drawn larger, with a table of where everything is.${f.warn ? ' ' + esc(f.warn) + '.' : ''}</span></p><button class="big" data-do="save">Save it</button><button class="quiet" data-do="no">Close</button><p id="said" class="fine" role="status"></p><p class="fine">If this sheet carries someone's stamp or signature, get their OK before you share it.</p>`, { no: A.closeDialog, save: async () => { const tell = t => { const p = $('said'); if (p) p.textContent = t; }; try { await saveFile(f); tell('Saved.'); } catch (e) { tell(e.say || 'It was not saved. Try again.'); } } });
    } catch (e) { console.error(e); A.dialog(`<h2>The PDF could not be made</h2><p>${esc(e.message || '')}</p><button class="quiet" data-do="no">Close</button>`, { no: A.closeDialog }); }
  }

  const acts = {
    start() { S.job.sendOk = true; A.save(); run(); }, stop() { work?.stop.abort(); }, so() { state = 'result'; A.refresh(); }, pdf, saw: report,
    again() { A.dialog('<h2>Read all the photos again?</h2><p>This asks Claude again and uses more of your Claude usage. Items you marked as right stay.</p><div class="row"><button class="big" data-do="yes">Read again</button><button class="quiet" data-do="no">Cancel</button></div>', { no: A.closeDialog, yes: () => { A.closeDialog(); const j = S.job; for (const s of j.spots) delete s.found; delete j.cross; j.decided = {}; for (const m of j.marks) if (m.checked) for (const k of m.keys || []) j.decided[k] = 'added'; stale = true; run(); } }); },
    async copy() { const t = await copyLink(); if ($('said')) $('said').textContent = t; }, measure() { S.measure = []; A.refresh(); }, title() { S.job.scale = S.job.read.title; S.job.scaleBy = `the title block, ${S.job.read.titleWords}`; A.save(); open(); },
    height() { const h = parseFeet($('hCeil').value); if (!(h >= 6.5 && h <= 120)) { $('said').textContent = 'Type it like 9\'-0" or 20'; return; } S.job.ceil = h; A.save(); open(); },
    layer(id) { const h = S.job.hidden; S.job.hidden = h.includes(id) ? h.filter(x => x !== id) : [...h, id]; A.save(); A.refresh(); }, look() { order = line(); const m = S.job.marks.find(m => m.id === order[0]); if (m) pickMark(m); }, close() { S.mark = null; state = 'result'; A.refresh(); },
    right() { const m = S.mark; if (!m.checked) { A.remember(); settle(m); delete m.inferred; A.save(); } onward(); }, off() { const m = S.mark; A.remember(); for (const k of m.keys || []) (S.job.decided ??= {})[k] = 'no'; const i = order.indexOf(m.id); S.job.marks = S.job.marks.filter(x => x !== m && x.of !== m.id); stale = true; A.save(); order = order.filter(id => id !== m.id); const next = S.job.marks.find(x => x.id === order[i]); if (next) pickMark(next); else { S.mark = null; state = 'result'; A.refresh(); A.fit(); } },
    face(id) { facing = S.spot = spotOf(id); facing.faced = true; state = 'face'; A.refresh(); A.reveal(facing, 120); }, faced() { S.spot = facing = null; stale = true; place(); state = 'result'; A.save(); A.refresh(); A.fit(); },
    big() { const seen = state === 'face' ? { spot: facing.id, k: keysOf(facing)[0] } : S.mark?.seen?.[0]; if (!seen) return; const c = document.createElement('canvas'); c.width = c.height = 1000; A.dialog(`<div id="fBig"></div><p><b>${state === 'face' ? `Spot ${facing.n}, photo 1` : esc(typeOf(S.mark).name)}</b><br><span class="fine" style="color:#b9c3c9">${esc(S.mark?.from?.where || '')}</span></p><button class="quiet" data-do="no">Close</button>`, { no: A.closeDialog }, 'photo'); $('fBig').append(c); crop(c, seen, S.mark && typeOf(S.mark).kind, state === 'face' ? 1 : .42); },
  };

  return {
    acts, open, fresh() { stale = true; }, reset() { work?.stop.abort(); work = null; state = 'idle'; stale = true; found = { list: [], spots: new Map() }; order = []; facing = null; pics.forEach(p => p.close?.()); pics.clear(); },
    panel() { if (S.measure) return S.measure.length < 2 ? `<div><p class="lead">${S.measure.length ? 'Now tap the other end' : 'Tap one end of something you know the length of'}</p><p class="fine">A long one is best. Zoom in first.</p></div><button class="quiet wideBtn" data-do="stopMeasure">Cancel</button>` : '<label class="lead" for="mLong">How long is it?</label><input id="mLong" placeholder="e.g. 24\'-0&quot;" autocomplete="off"><p id="mWrong" class="danger" role="alert"></p><div class="row"><button class="big" data-do="measured">Done</button><button class="quiet" data-do="remeasure">Start over</button></div>'; if (state === 'item' && !S.mark) state = 'result'; return panels[state](); },
    after() {
      const c = $('fCrop'); if (c) { if (state === 'face') whole(c, { spot: facing.id, k: keysOf(facing)[0] }); else if (S.mark?.seen?.[0]) crop(c, S.mark.seen[0], typeOf(S.mark).kind, .13); }
      const f = $('fType'), m = S.mark; if (f) f.onchange = () => { A.remember(); const [l, t] = f.value.split('.'); for (const k of m.auto || []) delete m[k]; const v = filled(S.job.info, l, t); Object.assign(m, { layer: l, type: t, ...typeOf({ layer: l, type: t }).start, ...v, auto: Object.keys(v) }); settle(m); A.save(); A.refresh(); };
      for (const e of document.querySelectorAll('#panel [data-field]')) e.onchange = () => { A.remember(); const k = e.dataset.field, v = e.value.trim(); if (v) m[k] = v; else delete m[k]; if (m.auto) m.auto = m.auto.filter(a => a !== k); settle(m); A.save(); view.paint(); };
    },
    tap(sx, sy) { if (state !== 'result' && state !== 'item') return; const best = shown().filter(m => m.keys).map(m => { const P = m.pts.map(p => view.toScreen(...p)); let d = Math.min(...P.map(p => Math.hypot(p[0] - sx, p[1] - sy))); for (let i = 1; i < P.length && typeOf(m).kind === 'line'; i++) { const [a, b] = [P[i - 1], P[i]], n = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, t = Math.max(0, Math.min(1, ((sx - a[0]) * (b[0] - a[0]) + (sy - a[1]) * (b[1] - a[1])) / n)); d = Math.min(d, Math.hypot(a[0] + t * (b[0] - a[0]) - sx, a[1] + t * (b[1] - a[1]) - sy) + 4); } return [d, m]; }).sort((a, b) => a[0] - b[0])[0]; if (best && best[0] < 28) { order = line(); pickMark(best[1]); } else if (state === 'item') acts.close(); },
    grab(near) { // drag the arrow of a spot, or the item being looked at
      if (state === 'face' && facing) { const s = facing, a = (s.dir - 90) * Math.PI / 180, tip = [s.x + 82 * Math.cos(a) / view.k, s.y + 82 * Math.sin(a) / view.k]; return near(tip, 34) ? { at: tip, move(x, y) { s.dir = (Math.round(Math.atan2(x - s.x, s.y - y) * 180 / Math.PI) + 360) % 360; delete s.ways; }, end() { stale = true; A.save(); } } : null; }
      const m = state === 'item' && S.mark, i = m ? m.pts.findIndex(p => near(p, 28)) : -1; if (i < 0) return null; const from = m.pts.map(p => [...p]); return { at: [...m.pts[i]], begin: A.remember, lens: () => m.pts[i], move(x, y) { m.pts[i] = [x, y]; }, end(no) { if (no) { m.pts = from; S.past.pop(); } else { m.from = { ...m.from, moved: true }; settle(m); A.save(); } A.refresh(); } };
    },
  };
}
