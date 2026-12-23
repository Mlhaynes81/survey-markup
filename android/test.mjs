// Uses the app on the simulated phone with no signal, the way a person would: plan, spot, photos, room size, PDF, export to Claude.
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import WebSocket from 'ws';
const APP = 'io.github.mlhaynes81.surveymarkup', adb = (...a) => execFileSync('adb', a, { maxBuffer: 1e8 }), sh = c => adb('shell', c).toString().trim(), wait = ms => new Promise(r => setTimeout(r, ms)); fs.mkdirSync('shots', { recursive: true });
let n = 0, failed = 0; const shot = name => fs.writeFileSync(`shots/${String(++n).padStart(2, '0')} ${name}.png`, adb('exec-out', 'screencap', '-p')), check = (what, ok, more = '') => { console.log(ok ? 'PASS' : 'FAIL', what, more); if (!ok) failed++; };
let ws, id = 0; const waiting = new Map();
async function connect() {
  sh(`am start -W -n ${APP}/.Main`); let page; for (let i = 0; i < 40 && !page; i++) { await wait(1500); try { const pid = sh(`pidof ${APP}`); adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`); page = (await (await fetch('http://127.0.0.1:9333/json')).json()).find(p => p.type === 'page' && p.url.startsWith('https://appassets')); } catch {} }
  if (!page) { shot('no page'); throw new Error('The app did not open.'); } ws = new WebSocket(page.webSocketDebuggerUrl, { maxPayload: 1e8 }); await new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no); });
  ws.on('message', m => { m = JSON.parse(m); if (m.method === 'Runtime.exceptionThrown') console.log('PAGE ERROR', m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); if (m.method === 'Runtime.consoleAPICalled' && /error|warn/.test(m.params.type)) console.log('console', m.params.type, m.params.args.map(a => a.value ?? a.description).join(' ')); waiting.get(m.id)?.(m); waiting.delete(m.id); });
  await send('Runtime.enable'); await run(`globalThis.wait = ms => new Promise(r => setTimeout(r, ms)); globalThis.until = async (f, s = 30) => { for (let i = 0; i < s * 5; i++) { const v = await f(); if (v) return v; await wait(200); } return null; }; globalThis.el = q => document.querySelector(q); return 1`);
}
const send = (method, params = {}) => new Promise(ok => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); });
const run = async code => { const r = await send('Runtime.evaluate', { expression: `(async () => { ${/\breturn\b/.test(code) ? code : 'return ' + code} })()`, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'page error'); return r.result?.result?.value; };
const files = () => sh('ls /sdcard/Download 2>/dev/null || true').split('\n').map(s => s.trim()).filter(Boolean);

// finds something on the phone's own screens by its words and presses it
async function press(words, tries = 8) {
  for (let i = 0; i < tries; i++) { const xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty').toString(); for (const n of xml.match(/<node [^>]*>/g) || []) { const said = [/ text="([^"]*)"/, /content-desc="([^"]*)"/].map(r => n.match(r)?.[1] || ''), b = n.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/); if (b && said.some(s => words.test(s))) { sh(`input tap ${(+b[1] + +b[3]) >> 1} ${(+b[2] + +b[4]) >> 1}`); return true; } } await wait(700); }
  return false;
}

try {
  await connect(); await wait(1500); shot('start');
  console.log(await run(`({ url: location.href, secure: isSecureContext, still: 'ImageCapture' in window, bridge: typeof Phone, agent: navigator.userAgent })`));
  check('start screen says no signal is needed', /without a signal/.test(await run(`el('#signal').textContent`)));

  check('a PDF plan opens with no signal', await run(`const { S } = await import('./app.js'), plan = await import('./plan.js'); const src = (await (await fetch('export.js')).text()).match(/const SRI = '([^']+)'/)[1];
    await plan.loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js', src); const d = await PDFLib.PDFDocument.create(), p = d.addPage([612, 792]); p.drawRectangle({ x: 156, y: 246, width: 300, height: 300, borderWidth: 3 }); p.drawText('Test Office', { x: 260, y: 600, size: 20 });
    const t = new DataTransfer(); t.items.add(new File([await d.save()], 'Test Office.pdf', { type: 'application/pdf' })); el('#pick').files = t.files; el('#pick').dispatchEvent(new Event('change')); await until(() => S.job && el('#busy').hidden); await wait(1500); return S.job?.name === 'Test Office' && el('#busy').hidden`));
  check('it asks for the ceiling height first', await run(`await until(() => el('#d-ceil'), 5); return /Ceiling or deck height/.test(el('#sheet').innerText)`)); shot('job details');
  check('the height and sprinkler details are saved', await run(`const { S } = await import('./app.js'); el('#d-ceil').value = "9'-0\\""; el('#d-type').value = 'Pendent'; el('#d-branch').value = '1-1/4"'; el('[data-do=save]').click(); await wait(500); return S.job.ceil === 9 && S.job.info.type === 'Pendent' && !el('#sheet').open`)); shot('plan');

  // tap the plan with a real finger press, where the middle of the room is
  const at = await run(`const { view } = await import('./app.js'); const r = el('#cv').getBoundingClientRect(), [x, y] = view.toScreen(306, 396); return [(r.left + x) * devicePixelRatio, (r.top + y) * devicePixelRatio]`), top = await run(`(screen.height - innerHeight) * devicePixelRatio`), bars = sh('dumpsys window displays | grep -m1 -o "statusBars.*" || true');
  const down = +(sh(`dumpsys window | grep -m1 -oE "type=statusBars frame=\\[0,0\\]\\[[0-9]+,[0-9]+\\]" || true`).match(/,(\d+)\]$/)?.[1] || 0); sh(`input tap ${Math.round(at[0])} ${Math.round(at[1] + down)}`); await wait(1200);
  check('tapping the plan makes a photo spot', await run(`const { S } = await import('./app.js'); return S.job.spots.length === 1`), `status bar ${down}`); shot('spot');

  await run(`el('[data-do=shoot]').click(); return 1`); await wait(2000); shot('camera question'); check('the phone asks before using the camera', await press(/^While using the app$/i)); await wait(4000); shot('camera'); check('the camera opens inside the app', await run(`el('#camOff').hidden && el('#video').videoWidth > 0`), await run(`el('#video').videoWidth + ' x ' + el('#video').videoHeight + ', sensors: ' + el('#shotHint').textContent`));
  const took = await run(`const { S } = await import('./app.js'); for (let i = 0; i < 3; i++) { await until(() => !el('#shutter').disabled); el('#shutter').click(); await wait(500); await until(() => !el('#shutter').disabled); } return S.job.spots[0].extra.map(p => p.w + 'x' + p.h + ' ' + p.via + ', tilt ' + p.tilt + ', turned ' + p.turn)`);
  check('photos are taken with no aiming, and the phone notes its own angles', took.length === 3 && !took.some(s => /undefined/.test(s)), took.join('; ')); await run(`el('#camClose').click(); await until(() => el('#camera').hidden); return 1`); await wait(2500); shot('photos');

  await run(`el('#export').click(); await wait(300); el('[data-do=pdf]').click(); await until(() => el('[data-do=save]')); el('[data-do=save]').click(); await until(() => el('#saved')?.textContent); return 1`); shot('PDF saved'); console.log('app says:', await run(`el('#saved').textContent`));
  const pdf = files().find(f => /\.pdf$/i.test(f)); check('the PDF is saved to Downloads', !!pdf, pdf); if (pdf) { adb('pull', `/sdcard/Download/${pdf}`, 'out.pdf'); check('the PDF is whole', fs.readFileSync('out.pdf').subarray(0, 5).toString() === '%PDF-' && fs.readFileSync('out.pdf').subarray(-1024).includes('%%EOF'), fs.statSync('out.pdf').size + ' bytes'); }

  await run(`el('#sheet').close(); await wait(200); el('#export').click(); await wait(300); el('[data-do=claude]').click(); await wait(300); return 1`); check('export asks for the size of the plan first', /Set the size of the plan/.test(await run(`el('#sheet').innerText`))); shot('room needed');
  await run(`el('[data-do=add]').click(); await wait(400); el('[data-do=fRoom]').click(); await wait(300); const { S } = await import('./app.js'); const { view } = await import('./app.js'); for (const p of [[156, 246], [456, 546]]) { const r = el('#cv').getBoundingClientRect(), [x, y] = view.toScreen(...p), o = { bubbles: true, clientX: r.left + x, clientY: r.top + y, pointerId: 1, isPrimary: true, button: 0, buttons: 1 }; el('#cv').dispatchEvent(new PointerEvent('pointerdown', o)); el('#cv').dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 })); await wait(700); }
    for (const [q, v] of [['#fWide', "10'-0\\""], ['#fHigh', "9'-0\\""]]) { el(q).value = v; el(q).dispatchEvent(new Event('input', { bubbles: true })); } el('[data-do=fDone]').click(); await until(() => el('#hSave')); return 1`); await wait(1200); shot('export to Claude');
  check('room size is saved with no signal', await run(`const { S } = await import('./app.js'); return S.job.rooms?.length === 1 && S.job.scale > 0 && S.job.ceil === 9`));
  await run(`el('#hSave').click(); await until(() => el('#saved').textContent); return 1`); const zip = files().find(f => /\.zip$/i.test(f)); check('the job file is saved to Downloads', !!zip, zip);
  if (zip) { adb('pull', `/sdcard/Download/${zip}`, 'out.zip'); const list = execFileSync('unzip', ['-t', 'out.zip']).toString(); check('the job file is whole', /No errors/.test(list) && (list.match(/Photos\//g) || []).length === 3 && /Survey data\.json/.test(list), fs.statSync('out.zip').size + ' bytes');
    check('the job file opens again', await run(`const { readZip } = await import('./export.js'); const b = Uint8Array.from(atob('${fs.readFileSync('out.zip').length < 4e7 ? fs.readFileSync('out.zip').toString('base64') : ''}'), c => c.charCodeAt(0)); const z = await readZip(new File([b], 'a.zip')); return z.photos.size === 3 && z.data.rooms.length === 1`)); }

  await run(`goBack(); await wait(500); return 1`); sh('input keyevent 4'); await wait(1200); check('the Back button goes to the job list', await run(`!el('#jobs').hidden && el('#jobList').children.length === 1`)); shot('jobs');
  const spot = await run(`const r = el('label[for=pick]').getBoundingClientRect(); return [(r.left + r.width / 2) * devicePixelRatio, (r.top + r.height / 2) * devicePixelRatio]`); sh(`input tap ${Math.round(spot[0])} ${Math.round(spot[1] + down)}`); await wait(3000); shot('file picker');
  check('the phone\'s file picker lists the PDF', await press(/Survey Markup\.pdf/)); check('a plan picked from the phone opens', await run(`const { S } = await import('./app.js'); await until(() => S.job && /Survey Markup/.test(S.job.name) && el('#busy').hidden || !el('#pages').hidden, 20); return /Survey Markup/.test(S.job?.name || '') || !el('#pages').hidden`)); await wait(1500); shot('picked plan');
  await run(`if (!el('#pages').hidden) el('#pagesBack').click(); else el('#back').click(); await wait(600); return 1`); const jobs = await run(`el('#jobList').children.length`);
  ws.close(); sh(`am force-stop ${APP}`); await wait(1500); await connect(); await wait(2500); check('the job is still there after the app is closed', await run(`el('#jobList').children.length`) === jobs && jobs >= 1, jobs + ' on the list');
  await run(`[...document.querySelectorAll('#jobList [data-open]')].at(-1).click(); await wait(2500); el('#export').click(); await wait(300); el('[data-do=claude]').click(); await until(() => el('#hOpen')); return 1`);
  const from = sh('date +"%m-%d %H:%M:%S.000"'); await run(`setTimeout(() => el('#hOpen').click(), 50); return 1`); await wait(4000); const log = adb('logcat', '-d', '-T', from).toString().split('\n').filter(l => /START u0.*dat=https:\/\/claude\.ai\//.test(l)); check('Open Claude hands the page to the phone', log.length > 0, log[0]?.trim().slice(0, 220)); shot('after Open Claude');
} catch (e) { console.log('STOPPED', e); failed++; shot('stopped'); }
fs.writeFileSync('shots/logcat.txt', adb('logcat', '-d').toString().split('\n').filter(l => /surveymarkup|chromium|AndroidRuntime|cr_/.test(l)).slice(-400).join('\n'));
console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);
