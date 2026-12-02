// "Pick text" mode, for pages that block text selection (user-select: none, selectstart/contextmenu
// blockers, transparent overlays). It is injected ONLY when you ask for it (popup button, context menu
// or shortcut), and it only ever reads what you drag-select or click. It never selects the whole page.
//
// NOTE: this function is serialised and injected with chrome.scripting.executeScript, so it must stay
// fully self-contained (no references to anything outside its own body).
export function pickerMain() {
  if (window.__marginaliaPicker) return;
  window.__marginaliaPicker = true;

  const picked = new Set();
  let hover = null, host = null, label = null, down = null, raf = 0, labelTimer = 0;

  const style = document.createElement('style');
  style.textContent = `
    *, *::before, *::after { -webkit-user-select: text !important; user-select: text !important; -webkit-touch-callout: default !important; }
    .marginalia-hover { outline: 2px dashed #B76E79 !important; outline-offset: 2px !important; cursor: copy !important; }
    .marginalia-picked { background: rgba(183,110,121,.28) !important; outline: 2px solid #713B45 !important; outline-offset: 2px !important; }`;
  (document.head || document.documentElement).append(style);

  const isOurs = (t) => host && (t === host || host.contains(t));
  const BLOCKS = 'p,blockquote,li,h1,h2,h3,h4,h5,h6,figcaption,dd,dt,pre';
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);

  // Look through transparent overlays: take the first element under the pointer that really holds text.
  function blockAt(x, y) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (isOurs(el) || el === document.documentElement || el === document.body) continue;
      const b = el.closest(BLOCKS) || (ownText(el) ? el : null);
      if (b && b !== document.body && (b.innerText || b.textContent || '').trim().length > 0 && (b.textContent || '').length < 8000) return b;
    }
    return null;
  }
  function setHover(el) {
    if (hover === el) return;
    if (hover) hover.classList.remove('marginalia-hover');
    hover = el;
    if (hover && !picked.has(hover)) hover.classList.add('marginalia-hover');
  }
  const selText = () => String(window.getSelection ? window.getSelection() : '').trim();
  function currentText() {
    const sel = selText();
    if (sel) return sel;
    return [...picked]
      .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
      .map((e) => (e.innerText || e.textContent || '').trim()).filter(Boolean).join('\n\n');
  }
  window.__marginaliaText = currentText;   // lets the background gather text from every frame we're running in
  function toggle(el) {
    if (picked.has(el)) { picked.delete(el); el.classList.remove('marginalia-picked'); return; }
    for (const p of [...picked]) {
      if (p.contains(el)) return;                                   // already covered by a bigger pick
      if (el.contains(p)) { picked.delete(p); p.classList.remove('marginalia-picked'); }
    }
    el.classList.remove('marginalia-hover');
    el.classList.add('marginalia-picked');
    picked.add(el);
  }

  // ---------- control bar (shadow DOM so the page's CSS can't touch it) ----------
  function say(msg, ms) {
    if (!label) return;
    label.textContent = msg;
    clearTimeout(labelTimer);
    if (ms) labelTimer = setTimeout(updateLabel, ms);
  }
  function updateLabel() {
    if (!label) return;
    const s = selText();
    label.textContent = s ? `Selection ready (${s.length} characters)` : picked.size ? `${picked.size} paragraph${picked.size > 1 ? 's' : ''} picked` : 'Drag to select, or click paragraphs';
  }
  function ensureBar() {
    if (host) return;
    host = document.createElement('div');
    host.id = 'marginalia-picker-host';
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:14px;left:50%;transform:translateX(-50%)';
    const root = host.attachShadow({ mode: 'closed' });
    const css = document.createElement('style');
    css.textContent = `
      .bar{display:flex;align-items:center;flex-wrap:wrap;max-width:92vw;gap:10px 14px;background:#49352E;color:#F4EEE5;padding:9px 16px;border-radius:999px;
        font:italic 400 17px/1.2 'Cormorant Garamond','Iowan Old Style',Georgia,serif;box-shadow:0 14px 32px -14px rgba(0,0,0,.6);user-select:none}
      .bar b{font:500 12px/1 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#E3B1B8;font-style:normal}
      button{all:unset;cursor:pointer;font:500 12.5px/1 system-ui,sans-serif;padding:6px 12px;border-radius:999px;border:1px solid rgba(244,238,229,.45);color:#F4EEE5}
      button:hover{background:rgba(244,238,229,.15)} button.p{background:#B76E79;border-color:#B76E79;color:#fff} button.p:hover{background:#c8808a}
      button:focus-visible{outline:2px solid #E3B1B8;outline-offset:2px}`;
    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.setAttribute('role', 'toolbar');
    const mark = document.createElement('b'); mark.textContent = 'Marginalia';
    label = document.createElement('span');
    const mk = (txt, cls, fn) => { const b = document.createElement('button'); b.textContent = txt; if (cls) b.className = cls; b.addEventListener('click', fn); return b; };
    bar.append(mark, label,
      mk('Save', 'p', save), mk('Copy', '', copy),
      mk('Clear', '', () => { clearAll(); updateLabel(); }), mk('Done', '', stop));
    root.append(css, bar);
    document.documentElement.append(host);
    updateLabel();
  }

  function clearAll() {
    picked.forEach((p) => p.classList.remove('marginalia-picked'));
    picked.clear();
    try { window.getSelection().removeAllRanges(); } catch { /* ignore */ }
  }
  const NOTHING = 'Nothing picked. In an embedded viewer? Right-click the text → Save to Marginalia';
  // The bar lives in one frame, but the text may be in another (embedded viewers). Ask the background to gather it.
  async function gather() {
    const here = currentText();
    if (here) return here;
    try { const r = await chrome.runtime.sendMessage({ type: 'picker-collect' }); return (r && r.text) || ''; } catch { return ''; }
  }
  async function save() {
    const text = await gather();
    if (!text) return say(NOTHING, 5000);
    chrome.runtime.sendMessage({ type: 'picker-save', text });
    stop();
  }
  async function copy() {
    const text = await gather();
    if (!text) return say(NOTHING, 5000);
    try { await navigator.clipboard.writeText(text); }
    catch {
      const t = document.createElement('textarea');
      t.value = text; t.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.documentElement.append(t); t.select(); document.execCommand('copy'); t.remove();
    }
    say('Copied.', 1500);
  }

  // ---------- events: capture phase on window, so they run before the page's own handlers ----------
  const swallow = (e) => e.stopImmediatePropagation();   // let the browser act, hide the event from the page
  const passThrough = ['selectstart', 'contextmenu', 'dragstart', 'copy', 'cut', 'pointerdown', 'pointerup', 'touchstart', 'auxclick'];
  const onDown = (e) => {
    if (isOurs(e.target) || e.button !== 0) return;
    ensureBar();
    down = { x: e.clientX, y: e.clientY };
    e.stopImmediatePropagation();
  };
  const onUp = (e) => {
    if (isOurs(e.target) || !down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5;
    down = null;
    e.stopImmediatePropagation();
    if (!moved && !selText()) { const b = blockAt(e.clientX, e.clientY); if (b) toggle(b); }
    updateLabel();
  };
  const onClick = (e) => { if (isOurs(e.target)) return; e.preventDefault(); e.stopImmediatePropagation(); };  // don't follow links while picking
  const onMove = (e) => {
    if (down || isOurs(e.target) || raf) return;
    raf = requestAnimationFrame(() => { raf = 0; setHover(blockAt(e.clientX, e.clientY)); });
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); stop(); } };
  const onSel = () => updateLabel();
  const onMsg = (m) => { if (m && m.type === 'picker-stop') stop(); };

  window.addEventListener('mousedown', onDown, true);
  window.addEventListener('mouseup', onUp, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('mousemove', onMove, true);
  window.addEventListener('keydown', onKey, true);
  document.addEventListener('selectionchange', onSel);
  passThrough.forEach((t) => window.addEventListener(t, swallow, true));
  chrome.runtime.onMessage.addListener(onMsg);
  if (window === window.top) ensureBar();

  function stop() {
    window.removeEventListener('mousedown', onDown, true);
    window.removeEventListener('mouseup', onUp, true);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('keydown', onKey, true);
    document.removeEventListener('selectionchange', onSel);
    passThrough.forEach((t) => window.removeEventListener(t, swallow, true));
    chrome.runtime.onMessage.removeListener(onMsg);
    cancelAnimationFrame(raf); clearTimeout(labelTimer);
    picked.forEach((p) => p.classList.remove('marginalia-picked'));
    if (hover) hover.classList.remove('marginalia-hover');
    style.remove(); if (host) host.remove();
    window.__marginaliaPicker = false; delete window.__marginaliaText;
    chrome.runtime.sendMessage({ type: 'picker-stop' }).catch?.(() => {});   // tell the other frames
  }
}
