// The phone's camera and its motion sensors.
// The compass is never used: on one survey it read the same wall as 93, 144 and 210 degrees.
// Turning is measured from the straight photo instead, which only needs the gyroscope.

export const SHOTS = { // in the order they are taken; turn is degrees right of straight
  C: { name: 'Straight', turn: 0,   file: '1 Straight' },
  L: { name: 'Left',     turn: -45, file: '2 Left 45' },
  R: { name: 'Right',    turn: 45,  file: '3 Right 45' },
};
export const ORDER = ['C', 'L', 'R'];
// The photos at a spot that can be placed on the plan: the 3 guided ones, and any extra whose direction the phone recorded
export const shotOf = (s, k) => k[0] === 'x' ? s.extra?.find(p => 'x' + p.id === k) : s.shots[k];
export const aimed = p => p.tilt != null && p.turn != null;
export const keysOf = s => [...ORDER.filter(k => s.shots[k]), ...(s.extra || []).filter(aimed).map(p => 'x' + p.id)];
export const nameOf = (s, k) => k[0] === 'x' ? 'Extra ' + ((s.extra || []).findIndex(p => 'x' + p.id === k) + 1) : SHOTS[k].name;
export const TILT = { best: 35, slack: 5 };  // 30 to 40 degrees up, from the coverage test
export const TURN = { slack: 6 };

const RAD = Math.PI / 180;
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);

// ---------- where the camera points ----------
// Rows of the matrix that turns phone directions into world directions (W3C order: z by alpha, x by beta, y by gamma)
export function matrixOf(alpha, beta, gamma) {
  const [a, b, c] = [alpha, beta, gamma].map(d => d * RAD), [sa, ca, sb, cb, sg, cg] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)];
  return [[ca * cg - sa * sb * sg, -cb * sa, ca * sg + cg * sa * sb], [cg * sa + ca * sb * sg, ca * cb, sa * sg - ca * cg * sb], [-cb * sg, sb, cb * cg]];
}
// tilt: degrees above level. heading: degrees clockwise from an arbitrary zero. roll: 90 means the phone's top points left.
export function aimOf(R, screenAngle = 0) {
  const f = [-R[0][2], -R[1][2], -R[2][2]], s = screenAngle * RAD, ux = R[2][0] * Math.cos(s) - R[2][1] * Math.sin(s), uy = R[2][0] * Math.sin(s) + R[2][1] * Math.cos(s);
  return { tilt: Math.asin(Math.max(-1, Math.min(1, f[2]))) / RAD, heading: Math.atan2(f[0], f[1]) / RAD, roll: Math.atan2(ux, uy) / RAD };
}
// Where a direction in the room shows up on the screen, as offsets in units of the focal length (x right, y down)
export function onScreen(R, heading, tilt, screenAngle = 0) {
  const h = heading * RAD, t = tilt * RAD, T = [Math.cos(t) * Math.sin(h), Math.cos(t) * Math.cos(h), Math.sin(t)], d = [0, 1, 2].map(i => R[0][i] * T[0] + R[1][i] * T[1] + R[2][i] * T[2]);
  const s = screenAngle * RAD, x = d[0] * Math.cos(s) - d[1] * Math.sin(s), y = d[0] * Math.sin(s) + d[1] * Math.cos(s), z = -d[2];
  return { x: x / Math.max(z, .05), y: -y / Math.max(z, .05), front: z > .05 };
}
export const wrap = d => ((d + 540) % 360) - 180;
export const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;

export class Aim {
  // Must be called straight from a tap: iPhones only allow the question then
  start(changed) {
    this.stop(); // never two listeners
    try { window.DeviceOrientationEvent?.requestPermission?.().catch(() => {}); } catch {} // if the answer is no, the readings simply never come and the app shows written steps instead
    this.on = e => { if (e.alpha == null || e.beta == null || e.gamma == null) return; this.R = matrixOf(e.alpha, e.beta, e.gamma); this.at = performance.now(); changed(); };
    addEventListener('deviceorientation', this.on);
  }
  get live() { return !!this.R && performance.now() - this.at < 1500; }
  read() { return this.live ? aimOf(this.R, screenAngle()) : null; }
  stop() { removeEventListener('deviceorientation', this.on); this.R = null; }
}

// ---------- camera ----------
export class Cam {
  constructor(video) { this.v = video; }
  async start() {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No camera access here', 'NotFoundError');
    // With still capture the live picture only has to look good. Without it, each photo is a frame of the live picture, so ask for the biggest.
    const big = !('ImageCapture' in window), video = { facingMode: { ideal: 'environment' }, aspectRatio: { ideal: 4 / 3 }, width: { ideal: big ? 4032 : 1920 }, height: { ideal: big ? 3024 : 1440 } };
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video });
    this.track = this.stream.getVideoTracks()[0]; this.stills = null;
    this.v.srcObject = this.stream; this.v.muted = true; this.v.playsInline = true; await this.v.play().catch(() => {});
    const zoom = this.track.getCapabilities?.().zoom; if (zoom && zoom.min <= 1 && zoom.max >= 1) await this.track.applyConstraints({ advanced: [{ zoom: 1 }] }).catch(() => {}); // the normal 1x lens
  }
  async shoot() {
    if ('ImageCapture' in window) {
      this.stills ??= new ImageCapture(this.track); let best = {};
      try { const c = await within(this.stills.getPhotoCapabilities(), 2000); if (c.imageWidth?.max > 0 && c.imageHeight?.max > 0) best = { imageWidth: c.imageWidth.max, imageHeight: c.imageHeight.max }; } catch {}
      for (const options of [best, undefined]) try { const blob = await within(this.stills.takePhoto(options), 9000); if (blob?.size) return { blob, via: 'photo', ...await sizeOf(blob) }; } catch {}
      if (this.track.readyState === 'ended') await this.start();
    }
    const c = document.createElement('canvas'); c.width = this.v.videoWidth; c.height = this.v.videoHeight;
    if (!c.width) throw new Error('The camera picture is not ready yet.');
    c.getContext('2d').drawImage(this.v, 0, 0);
    return { blob: await new Promise(ok => c.toBlob(ok, 'image/jpeg', .94)), via: 'video frame', w: c.width, h: c.height };
  }
  stop() { this.stream?.getTracks().forEach(t => t.stop()); this.v.srcObject = null; this.stream = null; }
}

export async function sizeOf(blob) { const b = await createImageBitmap(blob), s = { w: b.width, h: b.height }; b.close(); return s; }

// A smaller JPEG, turned upright. turn90 is how far to rotate it clockwise.
export async function shrink(blob, longEdge, turn90 = 0, quality = .82) {
  const b = await createImageBitmap(blob), f = Math.min(1, longEdge / Math.max(b.width, b.height)), w = Math.round(b.width * f), h = Math.round(b.height * f), side = turn90 % 180 !== 0;
  const c = document.createElement('canvas'); c.width = side ? h : w; c.height = side ? w : h;
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.translate(c.width / 2, c.height / 2); g.rotate(turn90 * RAD); g.drawImage(b, -w / 2, -h / 2, w, h); b.close();
  return { blob: await new Promise(ok => c.toBlob(ok, 'image/jpeg', quality)), w: c.width, h: c.height };
}
// How far to turn a photo clockwise so up is up, when the phone was held sideways with its screen locked upright
export const uprightTurn = roll => roll == null ? 0 : (((-Math.round(roll / 90) * 90) % 360) + 360) % 360;

// Blur check. Hand shake only smears one direction, so detail is measured in four directions and the weakest one counts.
// Tried on 65 photos from a real survey: 2.6 caught all 39 copies blurred by focus or shake, and flagged 4 of the 65 originals.
export const BLURRY = 2.6;
export async function sharpness(blob) { // null when the picture is too small to judge
  const b = await createImageBitmap(blob), long = Math.max(b.width, b.height); if (long < 2400) { b.close(); return null; }
  const f = 2000 / long, w = Math.round(b.width * f), h = Math.round(b.height * f), c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, w, h); b.close();
  const d = g.getImageData(0, 0, w, h).data, y = new Float32Array(w * h); for (let i = 0; i < y.length; i++) y[i] = .299 * d[4 * i] + .587 * d[4 * i + 1] + .114 * d[4 * i + 2];
  const n = 167, scores = [[1, 0], [1, 1], [0, 1], [-1, 1]].map(([dx, dy]) => {
    const o = dy * w + dx, tiles = [];
    for (let ty = 2; ty + n < h - 2; ty += n) for (let tx = 2; tx + n < w - 2; tx += n) { let s = 0, k = 0; for (let j = ty; j < ty + n; j += 2) for (let i = tx; i < tx + n; i += 2) { const p = j * w + i, v = 2 * y[p] - y[p - o] - y[p + o]; s += v * v; k++; } tiles.push(Math.sqrt(s / k) / (dx && dy ? 1.2 : 1)); }
    tiles.sort((a, b) => b - a); return tiles[Math.floor(tiles.length * .2)]; // the busier parts of the picture, so a plain wall does not count as blur
  });
  return Math.min(...scores);
}

// The lens length written in the photo ("35 mm equivalent"), or null
export async function lensOf(blob) {
  try {
    const v = new DataView(await blob.slice(0, 262144).arrayBuffer()); if (v.getUint16(0) !== 0xffd8) return null;
    for (let p = 2; p < v.byteLength - 12;) {
      const mark = v.getUint16(p), len = v.getUint16(p + 2); if (mark >> 8 !== 0xff || mark === 0xffda) return null;
      if (mark === 0xffe1 && v.getUint32(p + 4) === 0x45786966) {
        const t = p + 10, le = v.getUint16(t) === 0x4949, u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le), tag = (dir, want) => { for (let i = 0; i < u16(dir); i++) if (u16(dir + 2 + 12 * i) === want) return dir + 2 + 12 * i; return 0; };
        const sub = tag(u32(4), 0x8769), mm = sub && tag(u32(sub + 8), 0xa405); return mm && u16(mm + 8) >= 10 && u16(mm + 8) <= 200 ? u16(mm + 8) : null;
      }
      p += 2 + len;
    }
  } catch {} return null;
}
