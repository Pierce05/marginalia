// Extension cloud sync (same protocol and rules as web/sync.js):
// pull first, push second, last write wins, soft deletes, failures change nothing.
// Credentials live in chrome.storage.local. Only passages you saved are ever sent.
import * as db from './db.js';
import { CONFIG } from './config.js';

const TIMEOUT_MS = 15000;
const MARGIN_MS = 2 * 60 * 1000;
const EMPTY = { url: '', anonKey: '', session: null, lastSync: null, status: { state: 'idle', error: '' } };
export const isManaged = () => !!(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
export const getState = async () => {
  const s = { ...EMPTY, ...((await chrome.storage.local.get('sync')).sync || {}) };
  if (isManaged()) { s.url = CONFIG.supabaseUrl; s.anonKey = CONFIG.supabaseAnonKey; }
  return s;
};
const patch = async (p) => chrome.storage.local.set({ sync: { ...(await getState()), ...p } });
export const isSignedIn = async () => { const s = await getState(); return !!(s.session && s.url); };

async function api(path, { method = 'GET', body, prefer, token } = {}) {
  const c = await getState();
  if (!c.url || !c.anonKey) throw new Error('Add your Supabase project URL and anon key first.');
  const headers = { apikey: c.anonKey, 'Content-Type': 'application/json', Authorization: `Bearer ${token || c.anonKey}` };
  if (prefer) headers.Prefer = prefer;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(c.url.replace(/\/+$/, '') + path, { method, headers, signal: ctl.signal, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    const e = new Error('Can’t reach the server. Your captures are safe on this device.'); e.offline = true; throw e;
  } finally { clearTimeout(timer); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const e = new Error((data && (data.msg || data.message || data.error_description || data.error)) || res.statusText);
    e.status = res.status; e.code = data && data.code; throw e;
  }
  return data;
}

const session = (d) => ({ access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + (d.expires_in || 3600) * 1000, user: { email: d.user?.email } });

export async function signIn(url, anonKey, email, password, create = false) {
  await patch({ url: url.trim(), anonKey: anonKey.trim() });
  let d;
  if (create) {
    d = await api('/auth/v1/signup', { method: 'POST', body: { email, password } });
    if (!d || !d.access_token) throw new Error('Account created. Confirm the email Supabase sent you, then sign in.');
  } else d = await api('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  await patch({ session: session(d), lastSync: null, status: { state: 'idle', error: '' } });
  await db.markAllDirty(); // first sync of an account pushes everything
}
// ---------- Google sign-in (OAuth through Supabase) ----------
// Runs in the service worker: the popup closes as soon as the Google window takes focus.
// Supabase must list chrome.identity.getRedirectURL() (https://<extension-id>.chromiumapp.org/) as an allowed redirect URL.
export async function googleSignIn() {
  const c = await getState();
  if (!c.url) throw new Error('Add your Supabase project URL first.');
  const redirect = chrome.identity.getRedirectURL();
  const url = `${c.url.replace(/\/+$/, '')}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirect)}`;
  let result;
  try { result = await chrome.identity.launchWebAuthFlow({ url, interactive: true }); }
  catch (e) { throw new Error('Google sign-in was cancelled.'); }
  await completeOAuth(result);
}
/** Turns the URL Supabase redirected to (tokens in the fragment) into a stored session. */
export async function completeOAuth(resultUrl) {
  const p = new URLSearchParams(new URL(resultUrl).hash.slice(1));
  if (p.get('error_description') || p.get('error')) throw new Error((p.get('error_description') || p.get('error')).replace(/\+/g, ' '));
  const access_token = p.get('access_token');
  if (!access_token) throw new Error('Google sign-in did not complete.');
  const user = await api('/auth/v1/user', { token: access_token });
  await patch({ session: session({ access_token, refresh_token: p.get('refresh_token'), expires_in: Number(p.get('expires_in')) || 3600, user }), lastSync: null, status: { state: 'idle', error: '' } });
  await db.markAllDirty();
}
export const resetPassword = (email) => api('/auth/v1/recover', { method: 'POST', body: { email } });
export async function deleteAccount() {
  await api('/rest/v1/rpc/delete_my_account', { method: 'POST', body: {}, token: await token() });
  await signOut();
}
export const signOut = () => patch({ session: null, lastSync: null, status: { state: 'idle', error: '' } });

async function token() {
  const c = await getState();
  if (!c.session) throw new Error('Not signed in.');
  if (Date.now() < c.session.expires_at - 60000) return c.session.access_token;
  try {
    const d = await api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: c.session.refresh_token } });
    await patch({ session: session(d) });
    return d.access_token;
  } catch (e) {
    if (!e.offline) { await patch({ session: null }); e.message = 'Signed out: please sign in again.'; }
    throw e;
  }
}

const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const inList = (ids) => `in.(${ids.join(',')})`;
const bkey = (t, a) => `${String(t).toLowerCase()}|${String(a || '').toLowerCase()}`;
async function pageAll(path, tok) {
  const out = [];
  for (let off = 0; ; off += 500) {
    const rows = await api(`${path}${path.includes('?') ? '&' : '?'}limit=500&offset=${off}`, { token: tok });
    out.push(...rows);
    if (rows.length < 500) return out;
  }
}

let running = false;
export async function syncNow() {
  if (running) return { ok: false, busy: true };
  if (!(await isSignedIn())) return { ok: false, error: 'Not signed in.' };
  running = true;
  await patch({ status: { state: 'syncing', error: '' } });
  try {
    const tok = await token();
    const cfg = await getState();
    const started = new Date().toISOString();
    const since = cfg.lastSync ? new Date(new Date(cfg.lastSync).getTime() - MARGIN_MS).toISOString() : '1970-01-01T00:00:00Z';
    const stats = { pulled: 0, pushed: 0 };
    const loadBooks = () => pageAll('/rest/v1/books?deleted_at=is.null&select=id,title,author', tok);
    const loadCols = () => pageAll('/rest/v1/collections?deleted_at=is.null&select=id,name', tok);
    let books = await loadBooks();
    let cols = await loadCols();

    // ---- PULL ----
    const remote = await pageAll(`/rest/v1/passages?select=*,passage_tags(tags(name)),passage_collections(collection_id)&updated_at=gt.${since}&order=updated_at.asc`, tok);
    for (const r of remote) {
      const l = await db.getPassage(r.id);
      if (r.deleted_at) { if (l && l.syncState !== 'local') await db.deletePassage(r.id); continue; }
      if (l && l.syncState === 'local' && r.updated_at <= l.updatedAt) continue; // local edit is newer
      const b = books.find((x) => x.id === r.book_id);
      await db.putRaw({
        id: r.id, text: r.text, hash: db.hash(r.text), sourceUrl: r.source_url || '', sourceTitle: r.source_title || '',
        book: b ? { title: b.title, author: b.author || '' } : null, chapter: r.chapter || '', page: r.page_number || '', note: r.personal_note || '',
        tags: (r.passage_tags || []).map((x) => x.tags && x.tags.name).filter(Boolean),
        collections: (r.passage_collections || []).map((x) => cols.find((c) => c.id === x.collection_id)?.name).filter(Boolean),
        capturedAt: r.captured_at, createdAt: r.created_at, updatedAt: r.updated_at, syncState: 'synced',
      });
      stats.pulled++;
    }

    // ---- PUSH ----
    const dirty = await db.listDirty();
    if (dirty.length) {
      // books
      const bookId = new Map(books.map((b) => [bkey(b.title, b.author), b.id]));
      for (const p of dirty) {
        if (!p.book?.title || bookId.has(bkey(p.book.title, p.book.author))) continue;
        const row = { id: crypto.randomUUID(), title: p.book.title, author: p.book.author || '' };
        try { await api('/rest/v1/books', { method: 'POST', body: [row], prefer: 'return=minimal', token: tok }); bookId.set(bkey(row.title, row.author), row.id); }
        catch (e) {
          if (e.status !== 409 && e.code !== '23505') throw e;
          books = await loadBooks(); books.forEach((b) => bookId.set(bkey(b.title, b.author), b.id)); // created elsewhere meanwhile
          if (!bookId.has(bkey(row.title, row.author))) throw e;
        }
      }
      // collections
      const colId = new Map(cols.map((c) => [c.name.toLowerCase(), c.id]));
      for (const name of new Set(dirty.flatMap((p) => p.collections))) {
        if (colId.has(name.toLowerCase())) continue;
        const row = { id: crypto.randomUUID(), name };
        try { await api('/rest/v1/collections', { method: 'POST', body: [row], prefer: 'return=minimal', token: tok }); colId.set(name.toLowerCase(), row.id); }
        catch (e) {
          if (e.status !== 409 && e.code !== '23505') throw e;
          cols = await loadCols(); cols.forEach((c) => colId.set(c.name.toLowerCase(), c.id));
          if (!colId.has(name.toLowerCase())) throw e;
        }
      }
      // tags
      const names = [...new Set(dirty.flatMap((p) => p.tags))];
      const tagId = new Map();
      if (names.length) {
        const rows = await api('/rest/v1/tags?on_conflict=user_id,name', { method: 'POST', body: names.map((name) => ({ name })), prefer: 'resolution=merge-duplicates,return=representation', token: tok });
        rows.forEach((t) => tagId.set(t.name, t.id));
      }
      // passages + junctions
      for (const group of chunk(dirty, 100)) {
        await api('/rest/v1/passages?on_conflict=id', {
          method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', token: tok,
          body: group.map((p) => ({
            id: p.id, client_id: p.id, text: p.text, text_hash: p.hash, source_url: p.sourceUrl || null, source_title: p.sourceTitle || null,
            book_id: p.book?.title ? bookId.get(bkey(p.book.title, p.book.author)) : null, chapter: p.chapter || null, page_number: p.page || null,
            personal_note: p.note || null, captured_at: p.capturedAt, created_at: p.createdAt, deleted_at: null,
          })),
        });
        const ids = group.map((p) => p.id);
        await api(`/rest/v1/passage_tags?passage_id=${inList(ids)}`, { method: 'DELETE', token: tok });
        await api(`/rest/v1/passage_collections?passage_id=${inList(ids)}`, { method: 'DELETE', token: tok });
        const pt = group.flatMap((p) => p.tags.filter((t) => tagId.has(t)).map((t) => ({ passage_id: p.id, tag_id: tagId.get(t) })));
        const pc = group.flatMap((p) => p.collections.filter((n) => colId.has(n.toLowerCase())).map((n) => ({ passage_id: p.id, collection_id: colId.get(n.toLowerCase()) })));
        if (pt.length) await api('/rest/v1/passage_tags', { method: 'POST', body: pt, prefer: 'return=minimal', token: tok });
        if (pc.length) await api('/rest/v1/passage_collections', { method: 'POST', body: pc, prefer: 'return=minimal', token: tok });
        for (const p of group) await db.markSynced(p.id, p.updatedAt);
        stats.pushed += group.length;
      }
    }

    await patch({ lastSync: started, status: { state: 'idle', error: '' } });
    return { ok: true, ...stats };
  } catch (e) {
    await patch({ status: { state: e.offline ? 'offline' : 'error', error: e.message || String(e) } });
    return { ok: false, error: e.message };
  } finally { running = false; }
}
