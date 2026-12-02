// Cloud sync against Supabase, using its REST APIs directly (no SDK to install).
//   Auth:  GoTrue   /auth/v1/*     (email + password)
//   Data:  PostgREST /rest/v1/*    (tables from supabase/schema.sql, protected by RLS)
//
// Rules that keep data safe:
//   1. Pull first, then push, so a stale device never overwrites newer remote edits.
//   2. Conflicts: last write wins per row (local `updatedAt` vs remote `updated_at`).
//   3. Deletes are tombstoned locally and soft-deleted remotely (`deleted_at`), never hard-deleted.
//   4. Local changes stay marked "on this device" until the server has accepted them.
//   5. A failed sync changes nothing: the next attempt starts from the same state.
import * as S from './store.js';
import { hash } from './store-util.js';
import { CONFIG } from './config.js';

const CFG = 'marginalia.sync';
const AUTH = 'marginalia.auth';
const TIMEOUT_MS = 15000;
const MARGIN_MS = 2 * 60 * 1000; // re-read a little before lastSync to tolerate clock skew
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v) => (v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)));

export const isManaged = () => !!(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
export const getConfig = () => {
  const c = { url: '', anonKey: '', lastSync: null, ...(read(CFG) || {}) };
  if (isManaged()) { c.url = CONFIG.supabaseUrl; c.anonKey = CONFIG.supabaseAnonKey; }
  return c;
};
export const setConfig = (p) => write(CFG, { ...getConfig(), ...p });
export const getSession = () => read(AUTH);
export const isSignedIn = () => !!(getSession() && getConfig().url);

// ---------- status ----------
let status = { state: 'idle', error: '', at: getConfig().lastSync };
const listeners = new Set();
export const getStatus = () => status;
export const onStatus = (f) => { listeners.add(f); return () => listeners.delete(f); };
const setStatus = (s) => { status = { ...status, ...s }; listeners.forEach((f) => f(status)); };

// ---------- http ----------
async function api(path, { method = 'GET', body, prefer, token } = {}) {
  const c = getConfig();
  if (!c.url || !c.anonKey) throw new Error('Add your Supabase project URL and anon key first.');
  const headers = { apikey: c.anonKey, 'Content-Type': 'application/json', Authorization: `Bearer ${token || c.anonKey}` };
  if (prefer) headers.Prefer = prefer;
  let res;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    res = await fetch(c.url.replace(/\/+$/, '') + path, { method, headers, signal: ctl.signal, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    const err = new Error('Can’t reach the server. Your changes are safe on this device.'); err.offline = true; throw err;
  } finally { clearTimeout(timer); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const err = new Error((data && (data.msg || data.message || data.error_description || data.error)) || res.statusText);
    err.status = res.status; err.code = data && data.code; throw err;
  }
  return data;
}

// ---------- auth ----------
function saveSession(d) {
  write(AUTH, { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + (d.expires_in || 3600) * 1000, user: { id: d.user?.id, email: d.user?.email } });
}
export async function signIn(email, password, { create = false } = {}) {
  if (create) {
    const d = await api('/auth/v1/signup', { method: 'POST', body: { email, password } });
    if (!d || !d.access_token) throw new Error('Account created. Confirm the email Supabase sent you, then sign in.');
    saveSession(d);
  } else {
    saveSession(await api('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }));
  }
  setConfig({ lastSync: null });   // first sync of this account pushes everything
  S.markAllDirty();
}
// ---------- Google (OAuth through Supabase), password recovery, account deletion ----------
/** Sends the browser to Google via Supabase. Supabase redirects back here with tokens in the URL fragment. */
export function googleSignIn() {
  const c = getConfig();
  if (!c.url) throw new Error('Add your Supabase project URL first.');
  const back = location.origin + location.pathname;
  location.href = `${c.url.replace(/\/+$/, '')}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(back)}`;
}
/** Call once at startup. Handles the redirect back from Google or from a password-recovery email. */
export async function handleAuthRedirect() {
  const h = location.hash;
  if (!/^#(access_token|error)=/.test(h) && !/^#error_description=/.test(h)) return null;
  const p = new URLSearchParams(h.slice(1));
  history.replaceState(null, '', location.pathname + location.search + '#/settings');
  if (p.get('error_description') || p.get('error')) return { error: (p.get('error_description') || p.get('error')).replace(/\+/g, ' ') };
  const access_token = p.get('access_token');
  try {
    const user = await api('/auth/v1/user', { token: access_token });
    saveSession({ access_token, refresh_token: p.get('refresh_token'), expires_in: Number(p.get('expires_in')) || 3600, user });
    setConfig({ lastSync: null });
    return { ok: true, recovery: p.get('type') === 'recovery' };
  } catch (e) { return { error: e.message }; }
}
export const resetPassword = (email) => api('/auth/v1/recover', { method: 'POST', body: { email } });
export async function setPassword(password) { await api('/auth/v1/user', { method: 'PUT', body: { password }, token: await token() }); }
/** Permanently deletes the cloud account and all its rows (see delete_my_account in schema.sql). Local data stays. */
export async function deleteAccount() {
  await api('/rest/v1/rpc/delete_my_account', { method: 'POST', body: {}, token: await token() });
  signOut();
}

export function signOut() {
  write(AUTH, null);
  setConfig({ lastSync: null });
  setStatus({ state: 'idle', error: '', at: null });
}
async function token() {
  let s = getSession();
  if (!s) throw new Error('Not signed in.');
  if (Date.now() > s.expires_at - 60000) {
    try { saveSession(await api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } })); }
    catch (e) { if (!e.offline) { write(AUTH, null); e.message = 'Signed out: please sign in again.'; } throw e; }
    s = getSession();
  }
  return s.access_token;
}

// ---------- mapping ----------
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const inList = (ids) => `in.(${ids.join(',')})`;
const toLocalPassage = (r) => ({
  id: r.id, text: r.text, bookId: r.book_id || null, chapter: r.chapter || '', page: r.page_number || '',
  sourceUrl: r.source_url || '', sourceTitle: r.source_title || '', note: r.personal_note || '',
  tags: (r.passage_tags || []).map((x) => x.tags && x.tags.name).filter(Boolean),
  collectionIds: (r.passage_collections || []).map((x) => x.collection_id),
  capturedAt: r.captured_at, createdAt: r.created_at, updatedAt: r.updated_at, hash: hash(r.text), syncState: 'synced',
});
const toRemotePassage = (p) => ({
  id: p.id, client_id: p.id, text: p.text, text_hash: p.hash || hash(p.text), source_url: p.sourceUrl || null, source_title: p.sourceTitle || null,
  book_id: p.bookId || null, chapter: p.chapter || null, page_number: p.page || null, personal_note: p.note || null,
  captured_at: p.capturedAt, created_at: p.createdAt, deleted_at: null,
});

async function pageAll(path, tok) {
  const out = [];
  for (let off = 0; ; off += 500) {
    const sep = path.includes('?') ? '&' : '?';
    const rows = await api(`${path}${sep}limit=500&offset=${off}`, { token: tok });
    out.push(...rows);
    if (rows.length < 500) return out;
  }
}

// ---------- the sync itself ----------
let running = false;
export async function syncNow() {
  if (running) return { ok: false, busy: true };
  if (!isSignedIn()) return { ok: false, error: 'Not signed in.' };
  running = true;
  setStatus({ state: 'syncing', error: '' });
  try {
    const tok = await token();
    const st = S.raw();
    const started = new Date().toISOString();
    const cfg = getConfig();
    const since = cfg.lastSync ? new Date(new Date(cfg.lastSync).getTime() - MARGIN_MS).toISOString() : '1970-01-01T00:00:00Z';
    const firstRun = !cfg.lastSync;
    const stats = { pulled: 0, pushed: 0, removed: 0 };

    // ---- 1. PULL ----
    const rBooks = await pageAll(`/rest/v1/books?updated_at=gt.${since}&deleted_at=is.null`, tok);
    for (const r of rBooks) {
      const l = S.getBook(r.id);
      const remote = { id: r.id, title: r.title, author: r.author || '', coverUrl: r.cover_url || '', description: r.description || '', note: r.personal_note || '', updatedAt: r.updated_at };
      if (!l) st.books.push({ ...remote, color: '#713B45' }), stats.pulled++;
      else if (!l.updatedAt || r.updated_at >= l.updatedAt) Object.assign(l, remote);
    }
    const rCols = await pageAll(`/rest/v1/collections?updated_at=gt.${since}`, tok);
    for (const r of rCols) {
      const l = S.getCollection(r.id);
      if (r.deleted_at) { if (l) { S.raw().collections = S.raw().collections.filter((c) => c.id !== r.id); S.raw().passages.forEach((p) => { p.collectionIds = p.collectionIds.filter((x) => x !== r.id); }); stats.removed++; } continue; }
      const remote = { id: r.id, name: r.name, description: r.description || '', coverUrl: r.cover_url || '', createdAt: r.created_at, updatedAt: r.updated_at };
      if (!l) st.collections.push(remote), stats.pulled++;
      else if (!l.updatedAt || r.updated_at >= l.updatedAt) Object.assign(l, remote);
    }
    const rPass = await pageAll(`/rest/v1/passages?select=*,passage_tags(tags(name)),passage_collections(collection_id)&updated_at=gt.${since}&order=updated_at.asc`, tok);
    for (const r of rPass) {
      const l = S.getPassage(r.id);
      if (r.deleted_at) { if (l && l.syncState !== 'local') { st.passages = st.passages.filter((p) => p.id !== r.id); stats.removed++; } continue; }
      const remote = toLocalPassage(r);
      remote.collectionIds = remote.collectionIds.filter((id) => S.getCollection(id));
      if (!l) { st.passages.push(remote); stats.pulled++; }
      else if (l.syncState !== 'local' || r.updated_at > l.updatedAt) { Object.assign(l, remote); stats.pulled++; }
    }

    // ---- 2. PUSH ----
    const dirtyBooks = st.books.filter((b) => firstRun || (b.updatedAt || '') > (cfg.lastSync || ''));
    for (const b of dirtyBooks) {
      const row = { id: b.id, title: b.title, author: b.author || '', cover_url: b.coverUrl || null, description: b.description || null, personal_note: b.note || null };
      try { await api('/rest/v1/books?on_conflict=id', { method: 'POST', body: [row], prefer: 'resolution=merge-duplicates,return=minimal', token: tok }); stats.pushed++; }
      catch (e) {
        if (e.status !== 409 && e.code !== '23505') throw e;
        // The same book already exists in the cloud under another id (created on another device): adopt it.
        const found = await api(`/rest/v1/books?title=ilike.${encodeURIComponent(b.title.replace(/[%_]/g, '\\$&'))}&deleted_at=is.null&select=id,author`, { token: tok });
        const hit = found.find((x) => (x.author || '').toLowerCase() === (b.author || '').toLowerCase());
        if (!hit) throw e;
        S.replaceBookId(b.id, hit.id);
      }
    }
    const dirtyCols = st.collections.filter((c) => firstRun || (c.updatedAt || c.createdAt || '') > (cfg.lastSync || ''));
    for (const c of dirtyCols) {
      const row = { id: c.id, name: c.name, description: c.description || '', cover_url: c.coverUrl || null, deleted_at: null };
      try { await api('/rest/v1/collections?on_conflict=id', { method: 'POST', body: [row], prefer: 'resolution=merge-duplicates,return=minimal', token: tok }); stats.pushed++; }
      catch (e) {
        if (e.status !== 409 && e.code !== '23505') throw e;
        const found = await api(`/rest/v1/collections?name=ilike.${encodeURIComponent(c.name.replace(/[%_]/g, '\\$&'))}&deleted_at=is.null&select=id`, { token: tok });
        if (!found[0]) throw e;
        const oldId = c.id;
        st.collections = st.collections.filter((x) => x.id !== oldId);
        st.passages.forEach((p) => { p.collectionIds = [...new Set(p.collectionIds.map((x) => (x === oldId ? found[0].id : x)))]; });
        if (!S.getCollection(found[0].id)) st.collections.push({ ...c, id: found[0].id });
      }
    }

    const dirty = st.passages.filter((p) => p.syncState === 'local');
    if (dirty.length) {
      const names = [...new Set(dirty.flatMap((p) => p.tags))];
      const tagId = new Map();
      if (names.length) {
        const rows = await api('/rest/v1/tags?on_conflict=user_id,name', { method: 'POST', body: names.map((name) => ({ name })), prefer: 'resolution=merge-duplicates,return=representation', token: tok });
        rows.forEach((t) => tagId.set(t.name, t.id));
      }
      for (const group of chunk(dirty, 100)) {
        await api('/rest/v1/passages?on_conflict=id', { method: 'POST', body: group.map(toRemotePassage), prefer: 'resolution=merge-duplicates,return=minimal', token: tok });
        const ids = group.map((p) => p.id);
        await api(`/rest/v1/passage_tags?passage_id=${inList(ids)}`, { method: 'DELETE', token: tok });
        await api(`/rest/v1/passage_collections?passage_id=${inList(ids)}`, { method: 'DELETE', token: tok });
        const pt = group.flatMap((p) => p.tags.filter((t) => tagId.has(t)).map((t) => ({ passage_id: p.id, tag_id: tagId.get(t) })));
        const pc = group.flatMap((p) => p.collectionIds.filter((id) => S.getCollection(id)).map((id) => ({ passage_id: p.id, collection_id: id })));
        if (pt.length) await api('/rest/v1/passage_tags', { method: 'POST', body: pt, prefer: 'return=minimal', token: tok });
        if (pc.length) await api('/rest/v1/passage_collections', { method: 'POST', body: pc, prefer: 'return=minimal', token: tok });
        // Only mark synced if it wasn't edited again while we were talking to the server.
        group.forEach((p) => { const cur = S.getPassage(p.id); if (cur && cur.updatedAt === p.updatedAt) cur.syncState = 'synced'; });
        stats.pushed += group.length;
      }
    }

    // ---- 3. DELETES (soft) ----
    const dead = st.deleted.slice();
    const now = new Date().toISOString();
    for (const table of ['passages', 'collections']) {
      const ids = dead.filter((d) => d.t === table).map((d) => d.id).filter(S.isUuid);
      for (const group of chunk(ids, 100)) await api(`/rest/v1/${table}?id=${inList(group)}`, { method: 'PATCH', body: { deleted_at: now }, prefer: 'return=minimal', token: tok });
    }
    S.clearTombstones(dead.length);

    // ---- 4. done ----
    setConfig({ lastSync: started });
    S.commitFromSync();
    setStatus({ state: 'idle', error: '', at: started });
    return { ok: true, ...stats };
  } catch (e) {
    setStatus({ state: e.offline ? 'offline' : 'error', error: e.message || String(e) });
    return { ok: false, error: e.message };
  } finally {
    running = false;
  }
}

// ---------- scheduling ----------
let timer;
export function schedule(ms = 2500) {
  if (!isSignedIn()) return;
  clearTimeout(timer);
  timer = setTimeout(() => { if (navigator.onLine !== false) syncNow(); }, ms);
}
export function startAuto() {
  window.addEventListener('online', () => schedule(300));
  setInterval(() => { if (document.visibilityState === 'visible') schedule(0); }, 60000);
  S.subscribeLocal(() => schedule());
  schedule(500);
}
