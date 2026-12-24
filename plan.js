// Opens the PDF plan, turns a sheet into a picture, and lets fingers pan, zoom, tap and drag on it.
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const SRI = {
  main: 'sha512-q+4liFwdPC/bNdhUpZx6aXDx/h77yEQtn4I1slHydcbZK34nLaR3cAeYSJshoxIOq3mjEf7xJE8YWIUHMn+oCQ==',
  worker: 'sha512-BbrZ76UNZq5BhH7LL7pn9A4TKQpQeNCHOo65/akfelcIBbcVvYWOFQKPXIrykE3qZxYjmDX573oa4Ywsc7rpTw==',
};

const scripts = {};
export function loadScript(src, integrity) {
  return scripts[src] ??= new Promise((ok, no) => {
    const s = document.createElement('script');
    Object.assign(s, { src, integrity, crossOrigin: 'anonymous', onload: ok, onerror: () => { delete scripts[src]; s.remove(); no(new Error('This part of the app needs a connection the first time it is used.')); } });
    document.head.append(s);
  });
}

let ready;
async function reader() {
  await loadScript(CDN + 'pdf.min.js', SRI.main);
  return ready ??= (async () => {
    const lib = window.pdfjsLib;
    // Check the worker file before using it. Where the page may not fetch it, load it directly.
    try { const r = await fetch(CDN + 'pdf.worker.min.js', { integrity: SRI.worker }); lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([await r.text()], { type: 'text/javascript' })); }
    catch { lib.GlobalWorkerOptions.workerSrc = CDN + 'pdf.worker.min.js'; }
    return lib;
  })();
}

export async function openPdf(blob) {
  const lib = await reader();
  try { return await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, useSystemFonts: true, verbosity: 0 }).promise; }
  catch (e) {
    if (e?.name === 'PasswordException') throw new Error('This PDF needs a password to open. Save a copy without the password and try again.');
    if (e?.name === 'InvalidPDFException') throw new Error('That file is not a PDF the app can read.');
    throw e;
  }
}

// Size and orientation of a sheet. All positions in the app are in points from the top left of the sheet as you see it.
export function sheetOf(page) {
  const v = page.getViewport({ scale: 1 });
  return { W: v.width, H: v.height, rot: ((page.rotate % 360) + 360) % 360, view: [...page.view] };
}

// Is the screen refreshing? Not when the page is covered or in the background, and browsers do not always say so
const refreshing = () => new Promise(ok => { const t = setTimeout(() => ok(false), 250); requestAnimationFrame(() => { clearTimeout(t); ok(true); }); });
export async function drawSheet(page, scale, area, hidden) { // area {x, y, w, h} in sheet points, or the whole sheet. hidden: draw without waiting for the screen
  hidden ??= !await refreshing();
  const full = page.getViewport({ scale: 1 }), a = area || { x: 0, y: 0, w: full.width, h: full.height };
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.floor(a.w * scale)); c.height = Math.max(1, Math.floor(a.h * scale));
  const task = page.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: page.getViewport({ scale, offsetX: -a.x * scale, offsetY: -a.y * scale }), background: '#fff', intent: hidden ? 'print' : 'display' }); // drawing for the screen waits for the screen, drawing for print does not
  c.cancel = () => task.cancel();
  c.done = task.promise.then(() => c);
  return c;
}

// Phones cap how big a picture can be, so the whole sheet is drawn at up to about 14 million pixels
export const sheetScale = s => Math.min(4, Math.sqrt((navigator.deviceMemory && navigator.deviceMemory < 4 ? 8e6 : 14e6) / (s.W * s.H)));

export class PlanView {
  // hooks: draw(g, view), grab(sx, sy, view) -> {at, move, end} or null, tap(x, y, sx, sy), detail(area, scale) -> canvas promise
  constructor(cv, hooks) {
    this.cv = cv; this.g = cv.getContext('2d', { alpha: false }); this.hooks = hooks;
    this.k = 1; this.x = 0; this.y = 0; this.levels = []; this.fingers = new Map();
    new ResizeObserver(() => this.resize()).observe(cv);
    cv.addEventListener('pointerdown', e => this.down(e));
    cv.addEventListener('pointermove', e => this.moved(e));
    for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, e => this.up(e, t === 'pointercancel'));
    cv.addEventListener('wheel', e => { e.preventDefault(); const [sx, sy] = this.local(e); this.zoomAt(sx, sy, Math.exp(-e.deltaY * .0016)); }, { passive: false });
    cv.addEventListener('contextmenu', e => e.preventDefault());
  }

  setSheet(picture, sheet) {
    this.W = sheet.W; this.H = sheet.H; this.sharp = null;
    // Half-size copies keep thin lines visible when zoomed out
    this.levels = [{ c: picture, s: picture.width / sheet.W }];
    while (this.levels.at(-1).c.width > 900) {
      const p = this.levels.at(-1).c, c = document.createElement('canvas'); c.width = Math.ceil(p.width / 2); c.height = Math.ceil(p.height / 2);
      const g = c.getContext('2d', { alpha: false }); g.imageSmoothingQuality = 'high'; g.drawImage(p, 0, 0, c.width, c.height);
      this.levels.push({ c, s: c.width / sheet.W });
    }
    this.fitted = false; this.resize();
  }

  resize() {
    const r = this.cv.getBoundingClientRect(); if (!r.width || !r.height) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 3); this.cw = r.width; this.ch = r.height;
    const w = Math.round(r.width * this.dpr), h = Math.round(r.height * this.dpr);
    if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
    if (this.W && (!this.fitted || this.whole)) this.fit(); else this.paintNow(); // whole: still showing the whole sheet, so keep doing that
  }
  fit() {
    this.k = this.minK = Math.min(this.cw / this.W, this.ch / this.H) * .97; this.fitted = this.whole = true;
    this.x = (this.cw - this.W * this.k) / 2; this.y = (this.ch - this.H * this.k) / 2; this.paint(); this.sharpen();
  }
  place(v) { this.k = v.k; this.x = this.cw / 2 - v.cx * v.k; this.y = this.ch / 2 - v.cy * v.k; this.fitted = true; this.whole = false; this.hold(); this.paint(); this.sharpen(); }
  get spot() { const [cx, cy] = this.toSheet(this.cw / 2, this.ch / 2); return { k: this.k, cx, cy }; }
  local(e) { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  toSheet(sx, sy) { return [(sx - this.x) / this.k, (sy - this.y) / this.k]; }
  toScreen(x, y) { return [x * this.k + this.x, y * this.k + this.y]; }

  hold() { // keep at least part of the sheet on screen
    const m = 60, w = this.W * this.k, h = this.H * this.k;
    this.x = Math.min(this.cw - m, Math.max(m - w, this.x)); this.y = Math.min(this.ch - m, Math.max(m - h, this.y));
  }
  zoomAt(sx, sy, by) {
    this.whole = false;
    const min = Math.min(this.cw / this.W, this.ch / this.H) * .7, k = Math.min(8, Math.max(min, this.k * by)), f = k / this.k;
    this.x = sx - (sx - this.x) * f; this.y = sy - (sy - this.y) * f; this.k = k; this.hold(); this.paint(); this.sharpen();
  }
  show(x, y, pad = 70) { // slide the plan so a point is comfortably visible
    this.whole = false;
    const [sx, sy] = this.toScreen(x, y), px = Math.min(pad, this.cw / 3), py = Math.min(pad, this.ch / 3);
    this.x += Math.min(0, this.cw - px - sx) + Math.max(0, px - sx); this.y += Math.min(0, this.ch - py - sy) + Math.max(0, py - sy); this.paint(); this.sharpen();
  }

  // ---------- fingers ----------
  down(e) {
    try { this.cv.setPointerCapture(e.pointerId); } catch {}
    const [sx, sy] = this.local(e); this.fingers.set(e.pointerId, [sx, sy]);
    if (this.fingers.size === 1) {
      this.start = { sx, sy, t: performance.now(), far: false }; this.held = this.hooks.grab?.(sx, sy, this) || null;
      if (this.held) { const [hx, hy] = this.toScreen(...this.held.at); this.off = [hx - sx, hy - sy]; }
    } else { if (this.held) { this.held.end?.(true); this.held = null; } if (this.start) this.start.far = true; this.pinch = this.span(); }
  }
  span() { const [a, b] = [...this.fingers.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; }
  moved(e) {
    const was = this.fingers.get(e.pointerId); if (!was) return;
    const [sx, sy] = this.local(e); this.fingers.set(e.pointerId, [sx, sy]);
    if (this.fingers.size === 2) {
      const n = this.span(), p = this.pinch; this.x += n.x - p.x; this.y += n.y - p.y; this.zoomAt(n.x, n.y, n.d / p.d); this.pinch = n; return;
    }
    if (this.fingers.size > 2 || !this.start) return;
    if (!this.start.far && Math.hypot(sx - this.start.sx, sy - this.start.sy) < (e.pointerType === 'mouse' ? 4 : 9)) return;
    if (!this.start.far) { this.start.far = true; if (this.held) this.held.begin?.(); }
    if (this.held) { this.held.move(...this.toSheet(sx + this.off[0], sy + this.off[1]), sx, sy); this.lens = this.held.lens ? this.held.lens() : null; this.cv.parentElement.classList.toggle('holding', !!this.lens); }
    else { this.whole = false; this.x += sx - was[0]; this.y += sy - was[1]; this.hold(); this.sharpen(); }
    this.paint();
  }
  up(e, cancelled) {
    if (!this.fingers.delete(e.pointerId)) return;
    if (this.fingers.size === 1) { this.start = { far: true }; return; }
    if (this.fingers.size) return;
    const s = this.start, h = this.held; this.start = this.held = this.lens = null; this.cv.parentElement.classList.remove('holding');
    if (h && s?.far) h.end?.(cancelled);
    else if (s && !s.far && !cancelled) this.hooks.tap?.(...this.toSheet(s.sx, s.sy), s.sx, s.sy);
    this.paint();
  }

  // ---------- drawing ----------
  paint() { this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.paintNow(); }); }
  scene(g, v) {
    const need = v.k * this.dpr, lv = [...this.levels].reverse().find(l => l.s >= need * .9) || this.levels[0]; if (!lv) return;
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.fillStyle = '#fff'; g.fillRect(v.x, v.y, this.W * v.k, this.H * v.k);
    g.drawImage(lv.c, v.x, v.y, this.W * v.k, this.H * v.k);
    const s = this.sharp; if (s && s.scale > lv.s && need > lv.s) g.drawImage(s.c, s.x * v.k + v.x, s.y * v.k + v.y, s.w * v.k, s.h * v.k);
    this.hooks.draw(g, v);
  }
  paintNow() {
    if (!this.cw) return;
    const g = this.g; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = getComputedStyle(this.cv).backgroundColor; g.fillRect(0, 0, this.cw, this.ch); if (!this.levels.length) return; // blank until this job's own plan is ready
    this.scene(g, { k: this.k, x: this.x, y: this.y });
    if (this.lens) { // magnifier, so a finger never hides the point being placed
      const r = Math.min(66, this.ch * .24), [px, py] = this.toScreen(...this.lens), left = px > this.cw / 2, cx = left ? r + 12 : this.cw - r - 12, cy = r + 12, k = Math.min(4, Math.max(this.k * 2, 1.6));
      g.save(); g.beginPath(); g.arc(cx, cy, r, 0, 7); g.clip(); g.fillStyle = '#fff'; g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
      this.scene(g, { k, x: cx - this.lens[0] * k, y: cy - this.lens[1] * k, lens: true });
      g.strokeStyle = 'rgba(0,0,0,.75)'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx - r, cy); g.lineTo(cx - 5, cy); g.moveTo(cx + 5, cy); g.lineTo(cx + r, cy); g.moveTo(cx, cy - r); g.lineTo(cx, cy - 5); g.moveTo(cx, cy + 5); g.lineTo(cx, cy + r); g.stroke();
      g.restore(); g.strokeStyle = '#14191d'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke();
    }
  }

  // When zoomed in past the saved picture, redraw just the visible part from the PDF so small text is crisp
  sharpen() {
    clearTimeout(this.wait); this.drawing?.cancel?.(); this.drawing = null; this.hooks.moved?.();
    if (!this.hooks.detail || !this.levels.length || this.k * this.dpr < this.levels[0].s * 1.25) return;
    this.wait = setTimeout(async () => {
      const [x0, y0] = this.toSheet(0, 0), [x1, y1] = this.toSheet(this.cw, this.ch), a = { x: Math.max(0, x0), y: Math.max(0, y0) };
      a.w = Math.min(this.W, x1) - a.x; a.h = Math.min(this.H, y1) - a.y; if (a.w <= 0 || a.h <= 0) return;
      const scale = Math.min(this.k * this.dpr, Math.sqrt(8e6 / (a.w * a.h)));
      try { const c = await this.hooks.detail(a, scale); this.drawing = c; await c.done; if (this.drawing === c) { this.sharp = { c, ...a, scale }; this.drawing = null; this.paint(); } } catch {}
    }, 260);
  }
}
