// Saves jobs, plans and photos on this device only (IndexedDB). Nothing here talks to a server.
let opening, memory = null; // memory: used only when the browser refuses to store anything

function open() {
  return opening ??= new Promise((ok, no) => {
    const r = indexedDB.open('survey-markup', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('jobs', { keyPath: 'id' }); r.result.createObjectStore('files'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error('blocked'));
  }).catch(() => { memory = { jobs: new Map(), files: new Map() }; return null; });
}

async function run(store, mode, work) {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(store, mode), q = work(t.objectStore(store));
    t.oncomplete = () => ok(q?.result);
    t.onerror = t.onabort = () => no(t.error || new Error('The browser could not save.'));
  });
}

export const canSave = async () => { await open(); return !memory; };

export async function listJobs() {
  await open();
  const all = memory ? [...memory.jobs.values()] : await run('jobs', 'readonly', s => s.getAll());
  return all.sort((a, b) => b.updated - a.updated);
}
export async function getJob(id) {
  await open();
  return memory ? structuredClone(memory.jobs.get(id)) : run('jobs', 'readonly', s => s.get(id));
}
export async function putJob(job) {
  await open();
  if (memory) return void memory.jobs.set(job.id, structuredClone(job));
  return run('jobs', 'readwrite', s => s.put(job));
}
export async function putFile(key, blob) {
  await open();
  if (memory) return void memory.files.set(key, blob);
  return run('files', 'readwrite', s => s.put(blob, key));
}
export async function getFile(key) {
  await open();
  return memory ? memory.files.get(key) : run('files', 'readonly', s => s.get(key));
}
export async function deleteFile(key) {
  await open();
  if (memory) return void memory.files.delete(key);
  return run('files', 'readwrite', s => s.delete(key));
}
export async function fileKeys(jobId) {
  await open();
  if (memory) return [...memory.files.keys()].filter(k => k.startsWith(jobId + '/'));
  return run('files', 'readonly', s => s.getAllKeys(IDBKeyRange.bound(jobId + '/', jobId + '/\uffff')));
}
export async function deleteJob(id) {
  await open();
  if (memory) { memory.jobs.delete(id); for (const k of [...memory.files.keys()]) if (k.startsWith(id + '/')) memory.files.delete(k); return; }
  await run('files', 'readwrite', s => s.delete(IDBKeyRange.bound(id + '/', id + '/\uffff')));
  await run('jobs', 'readwrite', s => s.delete(id));
}
// Ask the browser not to clear this app's storage when the device runs low on space
export const keepStorage = () => navigator.storage?.persist?.().catch(() => false);
