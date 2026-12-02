// Local-first storage for the extension (IndexedDB). Every capture lands here first.
// `norm` and `hash` are identical to web/store-util.js so duplicate detection agrees across both.

export const norm = (t) =>
  String(t || '').toLowerCase().replace(/[\s ]+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, '').trim();

export function hash(t) {
  const s = norm(t);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + s.length.toString(36);
}

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));

let dbp;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open('marginalia', 1);
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore('passages', { keyPath: 'id' });
      s.createIndex('hash', 'hash');
      s.createIndex('capturedAt', 'capturedAt');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
const run = async (mode, fn) => {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('passages', mode);
    const out = fn(tx.objectStore('passages'));
    tx.oncomplete = () => resolve(out && 'result' in out ? out.result : out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};

export const getPassage = (id) => run('readonly', (s) => s.get(id));
export const listPassages = () => run('readonly', (s) => s.getAll()).then((a) => a.sort((x, y) => y.capturedAt.localeCompare(x.capturedAt)));
export const findByHash = (h) => run('readonly', (s) => s.index('hash').getAll(h));

export async function savePassage(d) {
  const now = new Date().toISOString();
  const text = String(d.text || '').trim();
  if (!text) throw new Error('Nothing to save.');
  const existing = d.id ? await getPassage(d.id) : null;
  const p = {
    id: existing?.id || uid(),
    text,
    hash: hash(text),
    sourceUrl: d.sourceUrl ?? existing?.sourceUrl ?? '',
    sourceTitle: d.sourceTitle ?? existing?.sourceTitle ?? '',
    book: d.bookTitle ? { title: d.bookTitle.trim(), author: (d.bookAuthor || '').trim() } : (d.bookTitle === '' ? null : existing?.book || null),
    chapter: (d.chapter ?? existing?.chapter ?? '').trim(),
    page: (d.page ?? existing?.page ?? '').trim(),
    note: (d.note ?? existing?.note ?? '').trim(),
    tags: [...new Set((d.tags ?? existing?.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))],
    collections: [...new Set((d.collections ?? existing?.collections ?? []).map((t) => t.trim()).filter(Boolean))],
    capturedAt: existing?.capturedAt || now,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    syncState: 'local',
  };
  await run('readwrite', (s) => s.put(p));
  return p;
}

export const deletePassage = (id) => run('readwrite', (s) => s.delete(id));

export async function exportAll() {
  const passages = await listPassages();
  return JSON.stringify({ app: 'marginalia', version: 1, exportedAt: new Date().toISOString(), passages }, null, 2);
}

// ---------- helpers for sync.js ----------
export const listDirty = () => listPassages().then((a) => a.filter((p) => p.syncState === 'local'));
export const putRaw = (p) => run('readwrite', (s) => s.put(p));
export async function markSynced(id, updatedAt) {
  const cur = await getPassage(id);
  if (cur && cur.updatedAt === updatedAt) await putRaw({ ...cur, syncState: 'synced' });
}
export async function markAllDirty() {
  for (const p of await listPassages()) await putRaw({ ...p, syncState: 'local' });
}
