// Marginalia service worker.
// Privacy: nothing here runs on web pages by itself. Text is read only after you
// explicitly invoke the extension (context menu, shortcut or toolbar button), and only the
// text you selected is ever read. There are no content scripts and no host permissions.
import * as db from './db.js';
import * as sync from './sync.js';
import { pickerMain } from './picker.js';

const MENU_ID = 'marginalia-save';
const PICK_ID = 'marginalia-pick';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_ID, title: 'Save to Marginalia', contexts: ['selection'] });
    chrome.contextMenus.create({ id: PICK_ID, title: 'Pick text to save (pages that block selection)', contexts: ['page', 'frame'] });
  });
  chrome.alarms.create('marginalia-sync', { periodInMinutes: 5 });
});

chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'marginalia-sync') sync.syncNow(); });
const syncSoon = () => sync.isSignedIn().then((ok) => ok && sync.syncNow());

// ---------- reading the selection (explicit user action only) ----------
async function readSelectionInfo(tabId) {
  const frames = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => ({ t: String(window.getSelection ? window.getSelection() : '').trim(), n: document.querySelectorAll('iframe,frame').length }),
  });
  const text = frames.map((f) => f.result?.t || '').sort((a, b) => b.length - a.length)[0] || '';
  return { text, iframes: frames.some((f) => f.result?.n > 0) };
}
const readSelection = async (tabId) => (await readSelectionInfo(tabId)).text;

// ---------- on-page toast (shadow DOM so the page's CSS can't touch it) ----------
function pageToast(msg, actions, ms) {
  const ID = 'marginalia-toast-host';
  document.getElementById(ID)?.remove();
  const host = document.createElement('div');
  host.id = ID;
  host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;left:50%;bottom:28px;transform:translateX(-50%)';
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    .t{display:flex;align-items:center;gap:16px;background:#49352E;color:#F4EEE5;padding:11px 20px;border-radius:999px;
       font:italic 400 19px/1.2 'Cormorant Garamond','Iowan Old Style',Georgia,serif;box-shadow:0 14px 32px -14px rgba(0,0,0,.55);
       opacity:0;transform:translateY(10px);transition:all .35s ease}
    .t.on{opacity:1;transform:none}
    button{all:unset;cursor:pointer;font:500 12.5px/1 system-ui,sans-serif;letter-spacing:.03em;color:#E3B1B8;border-bottom:1px solid rgba(227,177,184,.5);padding-bottom:1px}
    button:hover{color:#fff;border-color:#fff}
    @media (prefers-reduced-motion:reduce){.t{transition:none}}`;
  const box = document.createElement('div');
  box.className = 't';
  box.setAttribute('role', 'status');
  const label = document.createElement('span');
  label.textContent = msg;
  box.append(label);
  const close = () => { box.classList.remove('on'); setTimeout(() => host.remove(), 400); };
  for (const a of actions || []) {
    const b = document.createElement('button');
    b.textContent = a.label;
    b.addEventListener('click', () => { chrome.runtime.sendMessage(a.message); close(); });
    box.append(b);
  }
  root.append(style, box);
  document.documentElement.append(host);
  requestAnimationFrame(() => box.classList.add('on'));
  setTimeout(close, ms);
}

async function toast(tabId, msg, actions = [], ms = 3200) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, func: pageToast, args: [msg, actions, ms] });
  } catch {
    // Page doesn't allow injection (chrome:// pages, the Web Store…). Fall back to the badge.
    chrome.action.setBadgeBackgroundColor({ color: '#713B45' });
    chrome.action.setBadgeText({ text: msg.startsWith('Filed') ? '✓' : '!', tabId });
    setTimeout(() => chrome.action.setBadgeText({ text: '', tabId }), 2500);
  }
}

// ---------- quick save (no form) ----------
async function quickSave(tab, text, { force = false } = {}) {
  text = (text || '').trim();
  if (!text) return toast(tab.id, 'Select some text first.');
  if (!force) {
    const dupes = await db.findByHash(db.hash(text));
    if (dupes.length) {
      return toast(tab.id, 'You’ve saved this one before.', [
        { label: 'Save again', message: { type: 'save-again', text, url: tab.url, title: tab.title } },
      ], 6000);
    }
  }
  // Reading the same book page again? Carry the book over from the last capture on that URL.
  const prior = (await db.listPassages()).find((p) => p.sourceUrl === tab.url && p.book);
  const p = await db.savePassage({
    text, sourceUrl: tab.url || '', sourceTitle: tab.title || '',
    bookTitle: prior?.book?.title, bookAuthor: prior?.book?.author,
  });
  await toast(tab.id, 'Filed away.', [{ label: 'Add details', message: { type: 'open-details', id: p.id } }], 4500);
  syncSoon();
}

// ---------- pick mode (explicit, per request) ----------
async function startPicker(tab) {
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: pickerMain });
  } catch {
    chrome.action.setBadgeBackgroundColor({ color: '#713B45' });
    chrome.action.setBadgeText({ text: '!', tabId: tab.id });
    setTimeout(() => chrome.action.setBadgeText({ text: '', tabId: tab.id }), 2500);
  }
}

// ---------- entry points ----------
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab) return;
  if (info.menuItemId === PICK_ID) return startPicker(tab);
  if (info.menuItemId !== MENU_ID) return;
  await quickSave(tab, info.selectionText);
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'save-selection' && command !== 'pick-text') return;
  tab = tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!tab) return;
  if (command === 'pick-text') return startPicker(tab);
  let info;
  try { info = await readSelectionInfo(tab.id); } catch { return toast(tab.id, 'Marginalia can’t read this page.'); }
  if (!info.text && info.iframes) return toast(tab.id, 'In an embedded viewer? Right-click the selection → Save to Marginalia.', [], 5000);
  await quickSave(tab, info.text);
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.type === 'open-details') {
    chrome.windows.create({ url: `capture.html?id=${encodeURIComponent(msg.id)}&full=1`, type: 'popup', width: 460, height: 760 });
  } else if (msg?.type === 'save-again' && sender.tab) {
    quickSave(sender.tab, msg.text, { force: true });
  } else if (msg?.type === 'picker-collect' && sender.tab) {
    chrome.scripting.executeScript({
      target: { tabId: sender.tab.id, allFrames: true },
      func: () => (window.__marginaliaText ? window.__marginaliaText() : String(window.getSelection ? window.getSelection() : '').trim()),
    }).then((rs) => reply({ text: [...new Set(rs.map((r) => r.result || '').filter(Boolean))].join('\n\n') })).catch(() => reply({ text: '' }));
    return true;
  } else if (msg?.type === 'picker-save' && sender.tab) {
    quickSave(sender.tab, msg.text);
    chrome.tabs.sendMessage(sender.tab.id, { type: 'picker-stop' }).catch(() => {});
  } else if (msg?.type === 'picker-stop' && sender.tab) {
    chrome.tabs.sendMessage(sender.tab.id, { type: 'picker-stop' }).catch(() => {});
  } else if (msg?.type === 'sync-soon') {
    syncSoon();
  } else if (msg?.type === 'google-signin') {
    sync.googleSignIn().then(() => sync.syncNow()).then(() => reply({ ok: true })).catch((e) => reply({ error: e.message }));
    return true;
  } else if (msg?.type === 'sync-now') {
    sync.syncNow().then(reply);
    return true; // async reply
  }
  reply?.();
});
