// Local data layer for the website (Phase 1).
// Phase 3 swaps this module's internals for Supabase; the exported API stays the same.
import { seed } from './data.js';
import { hash, uid } from './store-util.js';

const KEY = 'marginalia.v1';
const COLORS = ['#713B45', '#5E6B5A', '#3F4A5C', '#5B4B45', '#4F3B52', '#2F4B54', '#8A6E2F', '#7C5A44', '#9B5A62'];
const subs = new Set();
const localSubs = new Set();

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const s = JSON.parse(raw); s.deleted = s.deleted || []; return s; }
  } catch (e) { console.warn('Could not read archive', e); }
  const s = seed();
  s.deleted = [];
  save(s);
  return s;
}
function save(s = state) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); }
  catch (e) { console.warn('Could not save archive', e); }
}
function commit(origin) { save(); subs.forEach((f) => f()); if (origin !== 'sync') localSubs.forEach((f) => f()); }

export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
/** Fires only for changes the user made (not ones applied by sync). */
export const subscribeLocal = (f) => { localSubs.add(f); return () => localSubs.delete(f); };

// ---- reads ----
export const passages = () => state.passages;
export const books = () => state.books;
export const collections = () => state.collections;
export const getPassage = (id) => state.passages.find((p) => p.id === id);
export const getBook = (id) => state.books.find((b) => b.id === id);
export const getCollection = (id) => state.collections.find((c) => c.id === id);
export const bookPassages = (id) => state.passages.filter((p) => p.bookId === id);
export const collectionPassages = (id) => state.passages.filter((p) => p.collectionIds.includes(id));

export function tags() {
  const m = new Map();
  state.passages.forEach((p) => p.tags.forEach((t) => m.set(t, (m.get(t) || 0) + 1)));
  return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function query({ q = '', book = '', tag = '', col = '', when = '', sort = 'recent', shuffleSeed = 0 } = {}) {
  const needle = q.trim().toLowerCase();
  const cutoff = when ? Date.now() - Number(when) * 864e5 : 0;
  let out = state.passages.filter((p) => {
    if (book && p.bookId !== book) return false;
    if (tag && !p.tags.includes(tag)) return false;
    if (col && !p.collectionIds.includes(col)) return false;
    if (cutoff && new Date(p.capturedAt).getTime() < cutoff) return false;
    if (needle) {
      const b = getBook(p.bookId);
      const hay = [p.text, p.note, p.sourceTitle, p.tags.join(' '), b?.title, b?.author].join(' \n ').toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
  const t = (p) => new Date(p.capturedAt).getTime();
  if (sort === 'recent') out.sort((a, b) => t(b) - t(a));
  else if (sort === 'oldest') out.sort((a, b) => t(a) - t(b));
  else if (sort === 'alpha') out.sort((a, b) => a.text.localeCompare(b.text));
  else if (sort === 'shuffle') {
    // deterministic shuffle so re-renders don't reorder the list
    const r = (i) => { const x = Math.sin(i * 9301 + shuffleSeed * 49297) * 233280; return x - Math.floor(x); };
    out = out.map((p, i) => [r(i + 1), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  }
  return out;
}

// ---- writes ----
export function resolveBook(title, author) {
  title = (title || '').trim(); author = (author || '').trim();
  if (!title) return null;
  let b = state.books.find((x) => x.title.toLowerCase() === title.toLowerCase() &&
    (!author || !x.author || x.author.toLowerCase() === author.toLowerCase()));
  if (!b) {
    b = { id: uid(), title, author, description: '', note: '', coverUrl: '', color: COLORS[state.books.length % COLORS.length], updatedAt: new Date().toISOString() };
    state.books.push(b);
  } else if (author && !b.author) { b.author = author; b.updatedAt = new Date().toISOString(); }
  return b;
}

export function savePassage(d) {
  const now = new Date().toISOString();
  const book = resolveBook(d.bookTitle, d.bookAuthor);
  const fields = {
    text: d.text.trim(), bookId: book ? book.id : null, chapter: (d.chapter || '').trim(), page: (d.page || '').trim(),
    sourceUrl: (d.sourceUrl || '').trim(), sourceTitle: (d.sourceTitle || '').trim(), note: (d.note || '').trim(),
    tags: [...new Set((d.tags || []).map((t) => t.trim().toLowerCase()).filter(Boolean))],
    collectionIds: d.collectionIds || [],
  };
  let p = d.id && getPassage(d.id);
  if (p) Object.assign(p, fields, { updatedAt: now, hash: hash(fields.text), syncState: 'local' });
  else {
    p = { id: uid(), ...fields, capturedAt: now, createdAt: now, updatedAt: now, hash: hash(fields.text), syncState: 'local' };
    state.passages.push(p);
  }
  commit();
  return p;
}

export function deletePassage(id) {
  state.deleted.push({ t: 'passages', id });
  state.passages = state.passages.filter((p) => p.id !== id);
  commit();
}

export function updateBook(id, patch) {
  const b = getBook(id); if (!b) return;
  Object.assign(b, patch, { updatedAt: new Date().toISOString() }); commit();
}

export function saveCollection(d) {
  let c = d.id && getCollection(d.id);
  if (c) Object.assign(c, { name: d.name.trim(), description: (d.description || '').trim(), coverUrl: (d.coverUrl || '').trim(), updatedAt: new Date().toISOString() });
  else {
    c = { id: uid(), name: d.name.trim(), description: (d.description || '').trim(), coverUrl: (d.coverUrl || '').trim(), createdAt: new Date().toISOString() };
    state.collections.push(c);
  }
  commit();
  return c;
}

export function deleteCollection(id) {
  state.deleted.push({ t: 'collections', id });
  state.collections = state.collections.filter((c) => c.id !== id);
  state.passages.forEach((p) => { p.collectionIds = p.collectionIds.filter((x) => x !== id); });
  commit();
}

export function toggleCollection(passageId, colId) {
  const p = getPassage(passageId); if (!p) return;
  p.collectionIds = p.collectionIds.includes(colId) ? p.collectionIds.filter((x) => x !== colId) : [...p.collectionIds, colId];
  p.updatedAt = new Date().toISOString(); p.syncState = 'local';
  commit();
}

// ---- import / export ----
export function exportJSON() {
  return JSON.stringify({
    app: 'marginalia', version: 1, exportedAt: new Date().toISOString(),
    passages: state.passages.map((p) => {
      const b = getBook(p.bookId);
      return {
        id: p.id, text: p.text, hash: p.hash, sourceUrl: p.sourceUrl, sourceTitle: p.sourceTitle,
        book: b ? { title: b.title, author: b.author } : null, chapter: p.chapter, page: p.page, note: p.note,
        tags: p.tags, collections: p.collectionIds.map((id) => getCollection(id)?.name).filter(Boolean),
        capturedAt: p.capturedAt, createdAt: p.createdAt, updatedAt: p.updatedAt,
      };
    }),
  }, null, 2);
}

/** Accepts a Marginalia export (from the extension or this site). Never overwrites; skips duplicates. */
export function importJSON(text) {
  const data = JSON.parse(text);
  if (data.app !== 'marginalia' || !Array.isArray(data.passages)) throw new Error('This does not look like a Marginalia export.');
  const seen = new Set(state.passages.map((p) => p.hash));
  let added = 0, skipped = 0;
  for (const x of data.passages) {
    if (!x || !x.text) continue;
    const h = hash(x.text);
    if (seen.has(h)) { skipped++; continue; }
    seen.add(h);
    const book = x.book ? resolveBook(x.book.title, x.book.author) : null;
    const colIds = (x.collections || []).map((name) => {
      let c = state.collections.find((c) => c.name.toLowerCase() === String(name).toLowerCase());
      if (!c) { c = { id: uid(), name, description: '', coverUrl: '', createdAt: new Date().toISOString() }; state.collections.push(c); }
      return c.id;
    });
    const now = new Date().toISOString();
    state.passages.push({
      id: uid(), text: x.text, bookId: book ? book.id : null, chapter: x.chapter || '', page: x.page || '',
      sourceUrl: x.sourceUrl || '', sourceTitle: x.sourceTitle || '', note: x.note || '',
      tags: (x.tags || []).map((t) => String(t).toLowerCase()), collectionIds: colIds,
      capturedAt: x.capturedAt || now, createdAt: x.createdAt || now, updatedAt: x.updatedAt || now, hash: h, syncState: 'local',
    });
    added++;
  }
  commit();
  return { added, skipped };
}

export function resetToSample() { state = { ...seed(), deleted: [] }; commit(); }
export function clearAll() {
  // keep tombstones for anything that was already synced so the deletes reach the cloud
  const dead = [...state.passages.map((p) => ({ t: 'passages', id: p.id })), ...state.collections.map((c) => ({ t: 'collections', id: c.id }))];
  state = { passages: [], books: [], collections: [], deleted: [...state.deleted, ...dead] };
  commit();
}
export const duplicateOf = (text, ignoreId) => state.passages.find((p) => p.hash === hash(text) && p.id !== ignoreId);

// ---------- helpers for sync.js ----------
export const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s || '');
export const raw = () => state;
export const hasSample = () => state.passages.some((p) => !isUuid(p.id)) || state.books.some((b) => !isUuid(b.id));

/** Remove the bundled sample content (anything with a non-UUID id) without tombstoning it. */
export function dropSample() {
  state.passages = state.passages.filter((p) => isUuid(p.id));
  state.books = state.books.filter((b) => isUuid(b.id));
  state.collections = state.collections.filter((c) => isUuid(c.id));
  state.passages.forEach((p) => { p.collectionIds = p.collectionIds.filter(isUuid); if (p.bookId && !isUuid(p.bookId)) p.bookId = null; });
  save(); // quiet: the caller re-renders when it's done
}

/** Called after sign-in. Ids minted locally are already UUIDs; this only matters for pre-sync data. */
export function markAllDirty() { state.passages.forEach((p) => { p.syncState = 'local'; }); commit('sync'); }
export function commitFromSync() { commit('sync'); }
export function clearTombstones(upTo) { state.deleted = state.deleted.slice(upTo); save(); }
export function replaceBookId(oldId, newId) {
  const target = state.books.find((b) => b.id === newId);
  if (target) state.books = state.books.filter((b) => b.id !== oldId);
  else { const o = state.books.find((b) => b.id === oldId); if (o) o.id = newId; }  // adopt the cloud's id in place
  state.passages.forEach((p) => { if (p.bookId === oldId) p.bookId = newId; });
}
