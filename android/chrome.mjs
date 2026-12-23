// Opens a saved job in Chrome on the simulated phone, the way a person does on the Claude page. Looks for the job file in the phone's own file picker.
import { execFileSync } from 'node:child_process'; import fs from 'node:fs';
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1e8 }), sh = c => adb('shell', c).toString().trim(), wait = ms => new Promise(r => setTimeout(r, ms)); fs.mkdirSync('shots', { recursive: true });
const shot = n => fs.writeFileSync(`shots/${n}.png`, adb('exec-out', 'screencap', '-p')), nodes = () => { try { return (adb('exec-out', 'uiautomator', 'dump', '/dev/tty').toString().match(/<node [^>]*>/g) || []).map(n => ({ said: [/ text="([^"]*)"/, /content-desc="([^"]*)"/].map(r => n.match(r)?.[1] || '').join(' | '), on: / enabled="true"/.test(n), b: n.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)?.slice(1).map(Number) })); } catch { return []; } };
async function press(words, tries = 10) { for (let i = 0; i < tries; i++) { const n = nodes().find(n => n.b && words.test(n.said)); if (n) { sh(`input tap ${(n.b[0] + n.b[2]) >> 1} ${(n.b[1] + n.b[3]) >> 1}`); return n; } await wait(600); } return null; }
// a small saved job, made by the app's own code
globalThis.window = globalThis; const { zip } = await import('../export.js'), pdf = '%PDF-1.4\n1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>\nendobj\ntrailer\n<</Root 1 0 R>>\n%%EOF\n';
const job = { name: 'Test Office', file: 'Test Office.pdf', pageIndex: 0, pages: 1, sheet: { W: 612, H: 792, rot: 0, view: [0, 0, 612, 792] }, spots: [], marks: [], next: 1 }; fs.writeFileSync('Test Survey Photos.zip', Buffer.from(await (await zip([{ name: 'Test Office.pdf', blob: new Blob([pdf]) }, { name: 'Survey data.json', blob: new Blob([JSON.stringify(job)]) }])).arrayBuffer()));
if (process.argv[2] === 'file') process.exit();
let failed = 0; const check = (w, ok, m = '') => { console.log(ok ? 'PASS' : 'FAIL', w, m); if (!ok) failed++; };
sh('mkdir -p /sdcard/Download'); adb('push', 'Test Survey Photos.zip', '/sdcard/Download/Test Survey Photos.zip'); sh('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file:///sdcard/Download/Test%20Survey%20Photos.zip"'); adb('reverse', 'tcp:4173', 'tcp:4173'); sh('echo "chrome --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line'); sh('am set-debug-app --persistent com.android.chrome');
for (const page of ['before', 'after']) {
  sh('am force-stop com.android.chrome'); sh(`am start -W -a android.intent.action.VIEW -d http://localhost:4173/${page}/ com.android.chrome`); await wait(5000); await press(/^(Use without an account|No thanks|Got it)/, 2); await wait(800); shot(`${page} 1 page`);
  const b = await press(/Open a saved job/); await wait(2500); shot(`${page} 2 picker`); const file = await press(/Test Survey Photos\.zip/, 6); check(`${page}: the picker shows the job file`, !!b && !!file, file ? (file.on ? 'can be picked' : 'grayed out') : nodes().map(n => n.said).filter(s => s.length > 4).slice(0, 14).join(' / '));
  await wait(4000); shot(`${page} 3 opened`); check(`${page}: the job opens`, nodes().some(n => /Test Office/.test(n.said)));
}
process.exit(failed ? 1 : 0);
