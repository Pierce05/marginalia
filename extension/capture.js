import * as db from './db.js';
import * as sync from './sync.js';
import { pickerMain } from './picker.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const editId = params.get('id');
const fullMode = params.get('full') === '1';
if (fullMode) document.body.classList.add('win');

let tab = null;
let existing = null;
const DEFAULT_ARCHIVE = 'http://localhost:8080'; // TODO before publishing: your hosted site, e.g. 'https://yourname.netlify.app'
const fmt = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const split = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
const showErr = (msg) => { $('err').textContent = msg; $('err').hidden = !msg; };

// Embedded viewers from another site can't be read by default. Find which, so we can ask for just those sites.
let missingOrigins = [];
async function findMissingFrameOrigins() {
  if (!tab?.id) return [];
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => [...document.querySelectorAll('iframe,frame')].map((f) => f.src).filter(Boolean) });
    const here = new URL(tab.url).origin;
    const origins = [...new Set((r.result || []).map((s) => { try { const u = new URL(s); return /^https?:$/.test(u.protocol) && u.origin !== here ? u.origin : null; } catch { return null; } }).filter(Boolean))];
    const out = [];
    for (const o of origins) if (!(await chrome.permissions.contains({ origins: [o + '/*'] }))) out.push(o);
    return out;
  } catch { return []; }
}
function paintAllow() {
  $('allow').hidden = !missingOrigins.length;
  if (missingOrigins.length) $('allow').textContent = `Allow embedded viewer (${new URL(missingOrigins[0]).hostname})`;
}
async function readSelection() {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  tab = active || null;
  if (!tab?.id) return '';
  try {
    // Runs only now, because you opened the popup (activeTab). Reads only what you have selected.
    const frames = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: () => String(window.getSelection ? window.getSelection() : '').trim(),
    });
    const text = frames.map((f) => f.result || '').sort((a, b) => b.length - a.length)[0] || '';
    missingOrigins = await findMissingFrameOrigins();
    paintAllow();
    if (!text && missingOrigins.length) showErr('This page shows its content in an embedded viewer from another site, which extensions can’t read until you allow it. Tap “Allow embedded viewer” below, or select the text and right-click → Save to Marginalia.');
    return text;
  } catch {
    showErr('Marginalia can’t read this page (browser pages, the Web Store and some PDF viewers block extensions). Try right-click → Save to Marginalia, or paste the passage below.');
    return '';
  }
}

async function fillLists() {
  const all = await db.listPassages();
  const books = new Map(), tags = new Set(), cols = new Set();
  all.forEach((p) => { if (p.book) books.set(p.book.title, p.book.author); p.tags.forEach((t) => tags.add(t)); p.collections.forEach((c) => cols.add(c)); });
  const opts = (arr) => arr.map((v) => `<option value="${v.replace(/"/g, '&quot;')}">`).join('');
  $('booklist').innerHTML = opts([...books.keys()]);
  $('taglist').innerHTML = opts([...tags]);
  $('collist').innerHTML = opts([...cols]);
  $('count').textContent = `${all.length} saved`;
  return books;
}

let dupTimer;
async function checkDupe() {
  const t = $('text').value.trim();
  const hits = t ? (await db.findByHash(db.hash(t))).filter((p) => p.id !== editId) : [];
  $('dupe').hidden = !hits.length;
  if (hits.length) $('dupe').textContent = `You saved this passage on ${fmt(hits[0].capturedAt)}. Saving again makes a second copy.`;
  $('save').textContent = hits.length ? 'Save anyway' : editId ? 'Save changes' : 'Save';
}

function collect() {
  return {
    id: editId || undefined, text: $('text').value, note: $('note').value, tags: split($('tags').value),
    bookTitle: $('book').value.trim(), bookAuthor: $('author').value.trim(), chapter: $('chapter').value, page: $('page').value,
    collections: split($('cols').value),
    ...(editId ? {} : { sourceUrl: tab?.url || '', sourceTitle: tab?.title || '' }),
  };
}

async function save(afterEdit) {
  const d = collect();
  if (!d.text.trim()) { showErr('There’s nothing to save yet. Select some text, or type a passage.'); $('text').focus(); return; }
  $('save').disabled = $('saveedit').disabled = true;
  try {
    const p = await db.savePassage(d);
    if (p.book) await chrome.storage.local.set({ lastBook: p.book });
    if (afterEdit) {
      await chrome.windows.create({ url: `capture.html?id=${encodeURIComponent(p.id)}&full=1`, type: 'popup', width: 460, height: 760 });
      return window.close();
    }
    chrome.runtime.sendMessage({ type: 'sync-soon' }).catch(() => {});
    $('done').hidden = false;
    setTimeout(() => window.close(), 850);
  } catch (e) {
    showErr('Could not save: ' + (e.message || e));
    $('save').disabled = $('saveedit').disabled = false;
  }
}

async function init() {
  const books = await fillLists();
  const { archiveUrl, lastBook } = await chrome.storage.local.get(['archiveUrl', 'lastBook']);
  $('archiveUrl').value = archiveUrl || '';
  $('archiveUrl').placeholder = DEFAULT_ARCHIVE;

  if (editId) {
    existing = await db.getPassage(editId);
    if (!existing) { showErr('That passage could not be found.'); }
    else {
      $('text').value = existing.text; $('note').value = existing.note; $('tags').value = existing.tags.join(', ');
      $('book').value = existing.book?.title || ''; $('author').value = existing.book?.author || '';
      $('chapter').value = existing.chapter; $('page').value = existing.page; $('cols').value = existing.collections.join(', ');
      $('sub').textContent = existing.sourceTitle || '';
      $('save').textContent = 'Save changes'; $('saveedit').hidden = true;
    }
    $('more').open = true;
  } else {
    $('text').value = await readSelection();
    $('pick').hidden = !tab?.id;
    $('sub').textContent = tab?.title || '';
    $('sub').title = tab?.url || '';
    if (lastBook?.title) {
      $('lastbook').hidden = false;
      $('lastbook').innerHTML = `Continue with <em></em>`;
      $('lastbook').querySelector('em').textContent = lastBook.title;
      $('lastbook').onclick = () => { $('book').value = lastBook.title; $('author').value = lastBook.author || ''; $('more').open = true; $('lastbook').hidden = true; };
    }
  }
  if (fullMode) $('cancel').textContent = 'Close';
  await checkDupe();
  // Keep focus where it helps: the note if we have a passage, otherwise the passage box.
  ($('text').value ? $('note') : $('text')).focus();
}

// ---------- wiring ----------
$('text').addEventListener('input', () => { showErr(''); clearTimeout(dupTimer); dupTimer = setTimeout(checkDupe, 250); });
$('book').addEventListener('change', async () => {
  const all = await db.listPassages();
  const hit = all.find((p) => p.book && p.book.title.toLowerCase() === $('book').value.trim().toLowerCase());
  if (hit && !$('author').value) $('author').value = hit.book.author || '';
});
$('save').addEventListener('click', () => save(false));
$('saveedit').addEventListener('click', () => save(true));
$('cancel').addEventListener('click', () => window.close());
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); save(false); }
  if (e.key === 'Escape') window.close();
});
$('open').addEventListener('click', async () => {
  const { archiveUrl } = await chrome.storage.local.get('archiveUrl');
  chrome.tabs.create({ url: archiveUrl || DEFAULT_ARCHIVE });
});
$('archiveUrl').addEventListener('change', () => chrome.storage.local.set({ archiveUrl: $('archiveUrl').value.trim() }));
$('export').addEventListener('click', async () => {
  const url = URL.createObjectURL(new Blob([await db.exportAll()], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `marginalia-capture-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
});

$('allow').addEventListener('click', async () => {
  // Chrome shows its own permission prompt for just these sites. The popup may close; reopen it afterwards.
  let granted = false;
  try { granted = await chrome.permissions.request({ origins: missingOrigins.map((o) => o + '/*') }); } catch { /* ignore */ }
  if (granted) { showErr(''); $('text').value = await readSelection(); checkDupe(); }
});
$('pick').addEventListener('click', async () => {
  try {
    if (missingOrigins.length) { try { await chrome.permissions.request({ origins: missingOrigins.map((o) => o + '/*') }); } catch { /* optional */ } }
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: pickerMain });
    window.close();
  } catch { showErr('Marginalia can’t run on this page (browser pages and the Web Store block extensions).'); }
});

// ---------- cloud sync settings ----------
async function paintSync() {
  const s = await sync.getState(), on = !!(s.session && s.url);
  $('syncOut').hidden = !on; $('syncIn').hidden = on;
  if (on) {
    $('syncWho').textContent = `Signed in as ${s.session.user?.email || 'your account'}`;
    const st = s.status || {};
    $('syncMsg').textContent = st.state === 'syncing' ? 'Syncing…' : st.state === 'offline' ? 'Offline. Will sync when reachable.' : st.state === 'error' ? `Sync problem: ${st.error}` : `Last synced ${s.lastSync ? fmt(s.lastSync) + ' ' + new Date(s.lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'never'}`;
  } else { $('sCfg').hidden = sync.isManaged(); $('sUrl').value = $('sUrl').value || s.url; $('sKey').value = $('sKey').value || s.anonKey; }
}
$('syncForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const create = e.submitter?.value === 'create';
  $('sMsg').textContent = 'Connecting…';
  try {
    await sync.signIn($('sUrl').value || (await sync.getState()).url, $('sKey').value || (await sync.getState()).anonKey, $('sEmail').value.trim(), $('sPass').value, create);
    $('sPass').value = '';
    $('sMsg').textContent = '';
    await paintSync(); $('syncMsg').textContent = 'Syncing…';
    await chrome.runtime.sendMessage({ type: 'sync-now' });
    await fillLists();
  } catch (err) { $('sMsg').textContent = err.message; }
  paintSync();
});
$('syncNow').addEventListener('click', async () => { $('syncMsg').textContent = 'Syncing…'; await chrome.runtime.sendMessage({ type: 'sync-now' }); await fillLists(); paintSync(); });
$('gBtn').addEventListener('click', async () => {
  if (!sync.isManaged() && !$('sUrl').value.trim()) { $('sMsg').textContent = 'Enter your Supabase URL first.'; return; }
  if (!sync.isManaged()) await chrome.storage.local.set({ sync: { ...(await sync.getState()), url: $('sUrl').value.trim(), anonKey: $('sKey').value.trim() } });
  $('sMsg').textContent = 'Opening Google… (this popup may close; reopen it afterwards)';
  const r = await chrome.runtime.sendMessage({ type: 'google-signin' });
  $('sMsg').textContent = r?.error || '';
  await fillLists(); paintSync();
});
$('forgot').addEventListener('click', async () => {
  const email = $('sEmail').value.trim();
  if (!email) { $('sMsg').textContent = 'Type your email above first.'; return; }
  try { await sync.resetPassword(email); $('sMsg').textContent = 'If that account exists, a reset link is on its way.'; } catch (err) { $('sMsg').textContent = err.message; }
});
$('delAcct').addEventListener('click', async () => {
  if (!confirm('Permanently delete your Marginalia account and all passages stored in the cloud? Copies on this device stay.')) return;
  try { await sync.deleteAccount(); } catch (err) { $('syncMsg').textContent = err.message; }
  paintSync();
});
chrome.storage.onChanged.addListener((ch) => { if (ch.sync) paintSync(); });
$('syncOutBtn').addEventListener('click', async () => { await sync.signOut(); paintSync(); });

init();
paintSync();
