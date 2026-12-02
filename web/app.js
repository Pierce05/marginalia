import * as S from './store.js';
import * as Sync from './sync.js';

const $ = (s, r = document) => r.querySelector(s);
const main = $('#main');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fmt = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const rel = (d) => {
  const n = Math.floor((Date.now() - new Date(d)) / 864e5);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 30 ? `${n} days ago` : fmt(d);
};
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

// ---------- ui state ----------
const F = { q: '', book: '', tag: '', col: '', when: '', sort: 'recent', view: 'grid', seed: 1 };
let editing = false;
let todayShift = 0;
let lastRandom = null;
let backTo = '#/';

// ---------- small pieces ----------
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1800);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch { const a = document.createElement('textarea'); a.value = text; document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); }
  toast('Copied.');
}
const cite = (p) => {
  const b = S.getBook(p.bookId);
  const bits = b ? [b.author, b.title, p.chapter && `ch. ${p.chapter}`, p.page && `p. ${p.page}`].filter(Boolean).join(', ') : (p.sourceTitle || p.sourceUrl);
  return `“${p.text}”\n— ${bits}`;
};

function cover(b, cls = '') {
  if (b.coverUrl) return `<div class="cover ${cls}" style="--c:${esc(b.color)}"><img src="${esc(b.coverUrl)}" alt="" loading="lazy"></div>`;
  return `<div class="cover ${cls}" style="--c:${esc(b.color || '#713B45')}" aria-hidden="true">
    <div><div class="ct">${esc(b.title)}</div><div class="orn"></div></div><div class="ca">${esc(b.author)}</div></div>`;
}

function card(p, i = 0) {
  const b = S.getBook(p.bookId);
  const src = b ? `<em>${esc(b.title)}</em>${b.author ? ' · ' + esc(b.author) : ''}` : esc(p.sourceTitle || hostOf(p.sourceUrl) || 'Unattributed');
  return `<article class="card" style="--d:${Math.min(i, 12) * 45}ms" data-open="${p.id}" tabindex="0" role="link" aria-label="Open passage from ${esc(b ? b.title : 'your archive')}">
    <blockquote class="q" style="margin:0">${esc(p.text)}</blockquote>
    ${p.note ? `<p class="margin-note">${esc(p.note)}</p>` : ''}
    <footer><span>${p.syncState === 'local' ? '<span class="pending" title="Saved on this device"></span>' : ''}${src}</span>
    ${p.tags.length ? `<span class="tags">${p.tags.slice(0, 4).map((t) => `<a href="#/passages?tag=${enc(t)}">${esc(t)}</a>`).join('')}</span>` : ''}</footer></article>`;
}
function rowItem(p) {
  const b = S.getBook(p.bookId);
  return `<div class="row" data-open="${p.id}" tabindex="0" role="link"><span class="t">${esc(p.text)}</span>
    <span class="s">${b ? esc(b.title) + (b.author ? ' · ' + esc(b.author) : '') : esc(hostOf(p.sourceUrl))}</span><span class="d">${rel(p.capturedAt)}</span></div>`;
}
const empty = (big, small, action = '') => `<div class="empty"><div class="big">${big}</div><p>${small}</p>${action}</div>`;

// ---------- pages ----------
function home() {
  const all = S.passages();
  if (!all.length) {
    return `<p class="eyebrow">An empty archive</p><h1>Nothing filed <em>yet.</em></h1>
      <p class="muted" style="max-width:52ch;margin-top:14px">Highlight a sentence on any page and save it with the Marginalia extension, then bring it in from <a href="#/settings">Import &amp; export</a>. Or add one by hand.</p>
      <p style="margin-top:22px"><a class="btn" href="#/new">Add a passage</a> <a class="btn ghost" href="#/settings">Import captures</a></p>`;
  }
  const day = Math.floor(Date.now() / 864e5);
  const sorted = [...all].sort((a, b) => a.id.localeCompare(b.id));
  const pick = sorted[(day + todayShift) % sorted.length];
  const b = S.getBook(pick.bookId);
  const recent = S.query({ sort: 'recent' }).slice(0, 9);
  const month = all.filter((p) => Date.now() - new Date(p.capturedAt) < 30 * 864e5).length;
  const last = [...all].sort((a, b) => new Date(b.capturedAt) - new Date(a.capturedAt))[0];
  return `
  <section class="hero" aria-labelledby="hero-t">
    <p class="eyebrow" id="hero-t">A passage, saved · for today</p>
    <blockquote><p class="text">${esc(pick.text)}</p></blockquote>
    <p class="by">— ${b ? `${esc(b.author)}, <em>${esc(b.title)}</em>` : esc(pick.sourceTitle || hostOf(pick.sourceUrl))}${pick.chapter ? `, chapter ${esc(pick.chapter)}` : ''}</p>
    <div class="acts"><a class="btn" href="#/p/${pick.id}">Open this page</a>
      <button class="btn quiet" data-act="reroll">Another</button></div>
  </section>
  <div class="statline" aria-label="Archive statistics">
    <span><b>${all.length}</b>${all.length === 1 ? 'fragment' : 'fragments'}</span>
    <span><b>${S.books().length}</b>books</span>
    <span><b>${S.collections().length}</b>collections</span>
    <span><b>${month}</b>filed this month</span>
    <span>last filed ${rel(last.capturedAt)}</span>
  </div>
  <div class="tagrow"><span class="lbl">Wander by feeling</span>
    ${S.tags().slice(0, 10).map((t) => `<a class="chip" href="#/passages?tag=${enc(t.name)}">${esc(t.name)} <small>${t.count}</small></a>`).join('')}</div>
  <div class="sechead"><h2>Recently <em>filed</em></h2><a href="#/passages">All ${all.length} passages →</a></div>
  <div class="masonry">${recent.map(card).join('')}</div>`;
}

function library() {
  const bs = S.books().map((b) => ({ b, n: S.bookPassages(b.id).length })).sort((a, b) => b.n - a.n || a.b.title.localeCompare(b.b.title));
  return `<div class="pagehead"><div><p class="eyebrow">Library</p><h1>Books I’ve <em>kept from</em></h1>
    <p>${plural(bs.length, 'book')}, each one a small shelf of lines worth keeping.</p></div></div>
    ${bs.length ? `<div class="shelf">${bs.map(({ b, n }, i) => `<a class="book" style="--d:${Math.min(i, 14) * 40}ms" href="#/library/${b.id}">${cover(b)}
      <div class="meta"><b>${esc(b.title)}</b><span>${esc(b.author)} · ${plural(n, 'passage')}</span></div></a>`).join('')}</div>`
      : empty('No books yet', 'Books appear here when a passage is filed under a title.')}`;
}

function bookPage(id) {
  const b = S.getBook(id);
  if (!b) return notFound();
  const ps = S.bookPassages(id).sort((a, c) => (parseFloat(a.chapter) || 0) - (parseFloat(c.chapter) || 0) || new Date(a.capturedAt) - new Date(c.capturedAt));
  return `<p class="crumb"><a href="#/library">← Library</a></p>
  <div class="bookhead">${cover(b, 'lg')}
    <div class="info"><p class="eyebrow">${plural(ps.length, 'passage')} kept</p><h1>${esc(b.title)}</h1><div class="by">${esc(b.author)}</div>
      ${b.description ? `<p class="muted">${esc(b.description)}</p>` : ''}
      ${b.note ? `<div class="bnote">${esc(b.note)}</div>` : ''}
      <p><button class="btn ghost" data-act="edit-book" data-id="${b.id}">Edit book &amp; notes</button></p></div></div>
  <div class="quotes">${ps.length ? ps.map((p, i) => `<div class="quote" style="--d:${i * 50}ms" data-open="${p.id}" tabindex="0" role="link">
      <span class="loc">${p.chapter ? 'Ch. ' + esc(p.chapter) : p.page ? 'p. ' + esc(p.page) : '·'}</span><p class="t">${esc(p.text)}</p>
      ${p.note ? `<p class="margin-note">${esc(p.note)}</p>` : ''}</div>`).join('') : empty('Nothing from this book yet', 'Passages filed under it will appear here.')}</div>`;
}

const tints = ['#F0E3DC', '#EFE6D6', '#E9E0E3', '#EDE4D9'];
function collectionsPage() {
  const cs = S.collections();
  return `<div class="pagehead"><div><p class="eyebrow">Collections</p><h1>Piles, <em>by temperament</em></h1>
    <p>Gather passages by mood, purpose or private joke. A passage can live in as many piles as it likes.</p></div>
    <button class="btn" data-act="new-collection">New collection</button></div>
    ${cs.length ? `<div class="stackgrid">${cs.map((c, i) => {
      const n = S.collectionPassages(c.id).length;
      const bg = c.coverUrl ? `background-image:url('${esc(c.coverUrl)}')` : `background-color:${tints[i % tints.length]}`;
      return `<a class="stack" style="--d:${i * 50}ms" href="#/collections/${c.id}"><div class="face ${c.coverUrl ? 'cov' : ''}" style="${bg}">
        <span class="num">${plural(n, 'passage')}</span><div><h3>${esc(c.name)}</h3>${c.description ? `<p>${esc(c.description)}</p>` : ''}</div></div></a>`;
    }).join('')}</div>` : empty('No collections yet', 'Start one for the lines that wrecked you.', '<p><button class="btn" data-act="new-collection">New collection</button></p>')}`;
}

function collectionPage(id) {
  const c = S.getCollection(id);
  if (!c) return notFound();
  const ps = S.collectionPassages(id).sort((a, b) => new Date(b.capturedAt) - new Date(a.capturedAt));
  return `<p class="crumb"><a href="#/collections">← Collections</a></p>
  <div class="pagehead"><div><p class="eyebrow">${plural(ps.length, 'passage')}</p><h1><em>${esc(c.name)}</em></h1>${c.description ? `<p>${esc(c.description)}</p>` : ''}</div>
    <div><button class="btn ghost" data-act="edit-collection" data-id="${c.id}">Edit</button> <button class="btn danger" data-act="delete-collection" data-id="${c.id}">Delete</button></div></div>
  ${ps.length ? `<div class="masonry">${ps.map(card).join('')}</div>` : empty('This pile is empty', 'Open any passage and add it to this collection.')}`;
}

function passagesPage(params) {
  for (const k of ['q', 'book', 'tag', 'col', 'when']) if (params[k] !== undefined) F[k] = params[k];
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(l)}</option>`;
  return `<div class="pagehead"><div><p class="eyebrow">All passages</p><h1>Everything <em>kept</em></h1></div></div>
  <div class="tools" role="search">
    <input type="search" data-f="q" value="${esc(F.q)}" placeholder="Search passages, notes, titles, authors…" aria-label="Search passages">
    <select data-f="book" aria-label="Filter by book"><option value="">All books</option>${S.books().map((b) => opt(b.id, b.title, F.book)).join('')}</select>
    <select data-f="tag" aria-label="Filter by tag"><option value="">All tags</option>${S.tags().map((t) => opt(t.name, `${t.name} (${t.count})`, F.tag)).join('')}</select>
    <select data-f="col" aria-label="Filter by collection"><option value="">All collections</option>${S.collections().map((c) => opt(c.id, c.name, F.col)).join('')}</select>
    <select data-f="when" aria-label="Filter by date saved">${[['', 'Any time'], ['7', 'Past week'], ['30', 'Past month'], ['365', 'Past year']].map(([v, l]) => opt(v, l, F.when)).join('')}</select>
    <select data-f="sort" aria-label="Sort">${[['recent', 'Recently saved'], ['oldest', 'Oldest first'], ['alpha', 'A to Z'], ['shuffle', 'Shuffle']].map(([v, l]) => opt(v, l, F.sort)).join('')}</select>
    <div class="seg" role="group" aria-label="View"><button data-act="view" data-v="grid" aria-pressed="${F.view === 'grid'}">Comfortable</button><button data-act="view" data-v="list" aria-pressed="${F.view === 'list'}">Compact</button></div>
  </div><div id="results">${results()}</div>`;
}
function results() {
  const ps = S.query({ ...F, shuffleSeed: F.seed });
  const active = F.q || F.book || F.tag || F.col || F.when;
  const head = `<p class="count">${plural(ps.length, 'passage')}${active ? ` · <button class="linkbtn" data-act="clear-filters">clear filters</button>` : ''}</p>`;
  if (!ps.length) return head + empty('Nothing matches', 'Try fewer filters, or a different word.');
  return head + (F.view === 'list' ? `<div class="rows">${ps.map(rowItem).join('')}</div>` : `<div class="masonry">${ps.map(card).join('')}</div>`);
}

function detail(id) {
  const p = S.getPassage(id);
  if (!p) return notFound();
  if (editing) return editor(p);
  const b = S.getBook(p.bookId);
  const cols = p.collectionIds.map((c) => S.getCollection(c)).filter(Boolean);
  return `<div class="detail"><p class="crumb"><a href="${esc(backTo)}" data-back>← Back</a></p>
  <article class="sheet">
    <div class="main">
      <p class="eyebrow">${b ? esc(b.title) : 'A saved passage'}${p.chapter ? ` · Chapter ${esc(p.chapter)}` : ''}${p.page ? ` · Page ${esc(p.page)}` : ''}</p>
      <blockquote class="big" style="margin:0">${esc(p.text)}</blockquote>
      <p class="byline">${b ? `— ${esc(b.author)}, <a href="#/library/${b.id}" style="text-decoration:none"><em>${esc(b.title)}</em></a>` : `— ${esc(p.sourceTitle || hostOf(p.sourceUrl) || 'Unattributed')}`}</p>
      <div class="acts"><button class="btn" data-act="copy" data-id="${p.id}">Copy</button><button class="btn quiet" data-act="copy-cite" data-id="${p.id}">Copy with citation</button>
        <button class="btn ghost" data-act="edit">Edit</button><button class="btn danger" data-act="delete" data-id="${p.id}">Delete</button></div>
    </div>
    <aside class="gutter" aria-label="Notes and details">
      <section><h4>In the margin</h4>${p.note ? `<p class="note">${esc(p.note)}</p>` : `<p class="muted">No note yet. <button class="linkbtn" data-act="edit">Write one</button></p>`}</section>
      <section><h4>Tags</h4>${p.tags.length ? `<div class="chips">${p.tags.map((t) => `<a class="chip" href="#/passages?tag=${enc(t)}">${esc(t)}</a>`).join('')}</div>` : '<p class="muted">None</p>'}</section>
      <section><h4>Collections</h4>${cols.length ? `<ul class="cols">${cols.map((c) => `<li><a href="#/collections/${c.id}">${esc(c.name)}</a></li>`).join('')}</ul>` : '<p class="muted">Not in any collection</p>'}</section>
      <section><h4>Provenance</h4><dl><dt>Saved</dt><dd>${fmt(p.capturedAt)}</dd>
        ${p.sourceUrl ? `<dt>Source</dt><dd><a href="${esc(p.sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(hostOf(p.sourceUrl) || p.sourceUrl)}</a></dd>` : ''}
        ${p.syncState === 'local' ? '<dt>Status</dt><dd>On this device only</dd>' : ''}</dl></section>
    </aside>
  </article></div>`;
}

function editor(p) {
  const isNew = !p.id;
  const b = S.getBook(p.bookId);
  const dupe = isNew ? '' : '';
  return `<div class="detail"><p class="crumb"><a href="${esc(backTo)}" data-back>← ${isNew ? 'Cancel' : 'Back'}</a></p>
  <form class="sheet" id="pform" data-id="${p.id || ''}"><div class="main form">
    <p class="eyebrow">${isNew ? 'Add a passage' : 'Edit passage'}</p>
    <div id="dupe"></div>
    <label>The passage<textarea class="passage" name="text" required autofocus>${esc(p.text || '')}</textarea></label>
    <div class="three"><label>Book<input name="bookTitle" list="booklist" value="${esc(b?.title || '')}" placeholder="Title"></label>
      <label>Chapter<input name="chapter" value="${esc(p.chapter || '')}"></label><label>Page<input name="page" value="${esc(p.page || '')}"></label></div>
    <datalist id="booklist">${S.books().map((x) => `<option value="${esc(x.title)}">`).join('')}</datalist>
    <label>Author<input name="bookAuthor" value="${esc(b?.author || '')}" placeholder="Filled automatically for books already in your library"></label>
    <div class="two"><label>Source URL<input name="sourceUrl" type="url" value="${esc(p.sourceUrl || '')}"></label><label>Source title<input name="sourceTitle" value="${esc(p.sourceTitle || '')}"></label></div>
    <div class="btns"><button class="btn" type="submit">${isNew ? 'File it away' : 'Save changes'}</button><a class="btn quiet" href="${esc(backTo)}" data-back>Cancel</a></div>
  </div>
  <aside class="gutter form">
    <section><label>In the margin<textarea name="note" rows="5" placeholder="Why did this one stay with you?">${esc(p.note || '')}</textarea></label></section>
    <section><label>Tags<input name="tags" value="${esc((p.tags || []).join(', '))}" list="taglist" placeholder="yearning, grief, …"></label>
      <datalist id="taglist">${S.tags().map((t) => `<option value="${esc(t.name)}">`).join('')}</datalist></section>
    <section><h4>Collections</h4><div class="pills">${S.collections().map((c) => `<label><input type="checkbox" name="col" value="${c.id}" ${(p.collectionIds || []).includes(c.id) ? 'checked' : ''}><span>${esc(c.name)}</span></label>`).join('') || '<span class="muted">Create a collection first.</span>'}</div></section>
  </aside></form></div>`;
}

function randomPage() {
  const all = S.passages();
  if (!all.length) return empty('Nothing to open yet', 'File a few passages first.', '<p><a class="btn" href="#/new">Add a passage</a></p>');
  let pool = all.filter((p) => p.id !== lastRandom);
  if (!pool.length) pool = all;
  const p = pool[Math.floor(Math.random() * pool.length)];
  lastRandom = p.id;
  const b = S.getBook(p.bookId);
  return `<div class="rand"><p class="eyebrow">A page from your archive · saved ${rel(p.capturedAt)}</p>
    <blockquote><p class="text">${esc(p.text)}</p></blockquote>
    <p class="by">— ${b ? `${esc(b.author)}, <em>${esc(b.title)}</em>` : esc(p.sourceTitle || hostOf(p.sourceUrl))}</p>
    <div class="acts"><button class="btn" data-act="next-random">Turn the page</button><a class="btn quiet" href="#/p/${p.id}">Open details</a></div>
    <p class="hint">Space or → for another</p></div>`;
}


const ago = (d) => { if (!d) return 'never'; const m = Math.round((Date.now() - new Date(d)) / 6e4); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : fmt(d); };
function syncLine() {
  const s = Sync.getStatus();
  if (s.state === 'syncing') return 'Syncing…';
  if (s.state === 'offline') return `Offline. Changes are safe on this device and will sync when you’re back. `;
  if (s.state === 'error') return `Sync problem: ${esc(s.error)}`;
  return `Last synced ${ago(Sync.getConfig().lastSync)}`;
}
function syncPanel() {
  const c = Sync.getConfig(), sess = Sync.getSession(), managed = Sync.isManaged();
  if (sess && c.url) {
    return `<div class="panel"><h3>Account &amp; sync</h3><div><p>Signed in as <b>${esc(sess.user?.email || 'your account')}</b>. Edits sync in the background and merge by most recent change.</p>
      <p id="syncline">${syncLine()}</p><div class="btns"><button class="btn" data-act="sync-now">Sync now</button><button class="btn quiet" data-act="sign-out">Sign out</button>
      <button class="btn danger" data-act="delete-account">Delete account &amp; cloud data</button></div></div></div>`;
  }
  return `<div class="panel"><h3>Sign in</h3><div><p>${managed ? 'Sign in to keep your archive on every device. Marginalia works without an account too.' : 'Optional. Connect your own Supabase project (run <code>supabase/schema.sql</code> first) to sync across devices.'}</p>
    <div class="btns" style="margin-bottom:14px"><button class="btn quiet" type="button" data-act="google">Continue with Google</button></div>
    <form class="form" id="signinform">
      ${managed ? '' : `<label>Project URL<input name="url" type="url" required value="${esc(c.url)}" placeholder="https://xxxx.supabase.co"></label>
      <label>Anon (public) key<input name="key" required value="${esc(c.anonKey)}" autocomplete="off"></label>`}
      <div class="two"><label>Email<input name="email" type="email" required autocomplete="username"></label><label>Password<input name="password" type="password" required minlength="6" autocomplete="current-password"></label></div>
      <p id="syncline" class="muted"></p>
      <div class="btns"><button class="btn" type="submit" value="login">Sign in</button><button class="btn quiet" type="submit" value="create">Create account</button><button class="linkbtn" type="button" data-act="forgot">Forgot password?</button></div></form></div></div>`;
}

function settings() {
  const n = S.passages().length;
  return `<div class="pagehead"><div><p class="eyebrow">Import &amp; export</p><h1>Moving <em>things</em> around</h1>
    <p>Your archive lives in this browser unless you sign in, in which case it also syncs to your account. Files let you move or back it up by hand.</p></div></div>
  <div class="panel"><h3>Bring in captures</h3><div><p>In the extension popup choose “Export archive”, then drop the file here. Duplicates are skipped; nothing is overwritten.</p>
    <div class="btns"><label class="btn" style="cursor:pointer">Choose export file<input id="importfile" type="file" accept="application/json,.json" hidden></label></div></div></div>
  ${syncPanel()}
  <div class="panel"><h3>Take a copy</h3><div><p>Download all ${plural(n, 'passage')} as JSON. The same format the extension reads and writes.</p><div class="btns"><button class="btn quiet" data-act="export">Export archive</button></div></div></div>
  <div class="panel"><h3>Start over</h3><div><p>The sample archive is public-domain passages so you can see how things look. Clear it when you’re ready for your own.</p>
    <div class="btns"><button class="btn quiet" data-act="reset">Restore sample archive</button><button class="btn danger" data-act="clear">Clear everything</button></div></div></div>
  <div class="panel"><h3>Privacy</h3><div><p>Marginalia only ever stores text you explicitly select and save. No browsing history, no page scraping. <a href="privacy.html">Read the privacy policy</a>.</p></div></div>`;
}

const notFound = () => empty('That page isn’t here', 'It may have been deleted.', '<p><a class="btn" href="#/">Back to the archive</a></p>');

// ---------- dialogs ----------
const dlg = $('#dlg');
function openDialog(html, onSubmit) {
  dlg.innerHTML = html;
  dlg.onclose = null;
  dlg.querySelector('form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const submitter = e.submitter;
    if (submitter && submitter.value === 'cancel') return dlg.close();
    onSubmit(new FormData(e.target)); dlg.close();
  });
  dlg.querySelector('[data-close]')?.addEventListener('click', () => dlg.close());
  dlg.showModal();
}
const collectionDialog = (c) => openDialog(`<form class="form"><h2>${c ? 'Edit collection' : 'New collection'}</h2>
  <label>Name<input name="name" required value="${esc(c?.name || '')}" placeholder="e.g. Lines that wrecked me" autofocus></label>
  <label>Description<textarea name="description" rows="2">${esc(c?.description || '')}</textarea></label>
  <label>Cover image URL (optional)<input name="coverUrl" type="url" value="${esc(c?.coverUrl || '')}" placeholder="https://…"></label>
  <div class="btns"><button class="btn" type="submit">${c ? 'Save' : 'Create'}</button><button class="btn quiet" type="button" data-close>Cancel</button></div></form>`,
(fd) => { const saved = S.saveCollection({ id: c?.id, name: fd.get('name'), description: fd.get('description'), coverUrl: fd.get('coverUrl') }); toast('Filed away.'); if (!c) location.hash = `#/collections/${saved.id}`; });

const bookDialog = (b) => openDialog(`<form class="form"><h2>Edit book</h2>
  <div class="two"><label>Title<input name="title" required value="${esc(b.title)}"></label><label>Author<input name="author" value="${esc(b.author)}"></label></div>
  <label>Cover image URL (optional)<input name="coverUrl" type="url" value="${esc(b.coverUrl || '')}" placeholder="https://…"></label>
  <label>Description<textarea name="description" rows="2">${esc(b.description || '')}</textarea></label>
  <label>My notes on this book<textarea name="note" rows="3">${esc(b.note || '')}</textarea></label>
  <div class="btns"><button class="btn" type="submit">Save</button><button class="btn quiet" type="button" data-close>Cancel</button></div></form>`,
(fd) => { S.updateBook(b.id, { title: fd.get('title').trim() || b.title, author: fd.get('author').trim(), coverUrl: fd.get('coverUrl').trim(), description: fd.get('description').trim(), note: fd.get('note').trim() }); toast('Saved.'); });

// ---------- router ----------
function parse() {
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  return { seg: path.split('/').filter(Boolean), params: Object.fromEntries(new URLSearchParams(qs || '')) };
}
let lastKey = '';
function render() {
  const { seg, params } = parse();
  const key = seg.join('/');
  if (key !== lastKey) { editing = false; if (!['p', 'new'].includes(seg[0])) backTo = location.hash || '#/'; }
  let html, nav = seg[0] || 'home';
  switch (seg[0]) {
    case undefined: html = home(); break;
    case 'library': html = seg[1] ? bookPage(seg[1]) : library(); break;
    case 'collections': html = seg[1] ? collectionPage(seg[1]) : collectionsPage(); break;
    case 'passages': html = passagesPage(params); break;
    case 'p': html = detail(seg[1]); nav = ''; break;
    case 'new': html = editor({ text: '', tags: [], collectionIds: [] }); nav = ''; break;
    case 'random': html = randomPage(); nav = ''; break;
    case 'settings': html = settings(); nav = ''; break;
    default: html = notFound(); nav = '';
  }
  main.innerHTML = html;
  if (key !== lastKey) { main.style.animation = 'none'; void main.offsetWidth; main.style.animation = ''; window.scrollTo(0, 0); }
  lastKey = key;
  document.querySelectorAll('[data-nav]').forEach((a) => (a.dataset.nav === nav ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const t = { home: 'Archive', library: 'Library', collections: 'Collections', passages: 'All passages' }[nav];
  document.title = `${t ? t + ' · ' : ''}Marginalia`;
}
window.addEventListener('hashchange', render);
S.subscribe(() => { if (!$('#pform')) render(); });

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const t = e.target;
  const act = t.closest('[data-act]');
  if (act) {
    const a = act.dataset.act, id = act.dataset.id;
    if (a === 'reroll') { todayShift++; render(); }
    else if (a === 'next-random') { render(); main.focus(); }
    else if (a === 'copy') copy(S.getPassage(id).text);
    else if (a === 'copy-cite') copy(cite(S.getPassage(id)));
    else if (a === 'edit') { editing = true; render(); }
    else if (a === 'delete') {
      if (confirm('Delete this passage? This can’t be undone.')) { S.deletePassage(id); toast('Removed.'); location.hash = backTo.startsWith('#/p/') ? '#/' : backTo; }
    }
    else if (a === 'new-collection') collectionDialog();
    else if (a === 'edit-collection') collectionDialog(S.getCollection(id));
    else if (a === 'delete-collection') {
      if (confirm('Delete this collection? The passages themselves stay in your archive.')) { S.deleteCollection(id); location.hash = '#/collections'; }
    }
    else if (a === 'edit-book') bookDialog(S.getBook(id));
    else if (a === 'view') { F.view = act.dataset.v; render(); }
    else if (a === 'clear-filters') { Object.assign(F, { q: '', book: '', tag: '', col: '', when: '' }); history.replaceState(null, '', '#/passages'); render(); }
    else if (a === 'sync-now') { const r = await Sync.syncNow(); toast(r.ok ? 'Synced.' : r.error || 'Sync failed.'); }
    else if (a === 'google') {
      if (!Sync.getConfig().url) { const u = prompt('Paste your Supabase project URL (https://xxxx.supabase.co)'); if (!u) return; Sync.setConfig({ url: u.trim() }); }
      try { Sync.googleSignIn(); } catch (err) { toast(err.message); }
    }
    else if (a === 'forgot') {
      const email = prompt('Email for your Marginalia account:'); if (!email) return;
      try { await Sync.resetPassword(email.trim()); toast('If that account exists, a reset link is on its way.'); } catch (err) { toast(err.message); }
    }
    else if (a === 'delete-account') {
      if (confirm('Permanently delete your Marginalia account and ALL passages stored in the cloud? Copies on this device stay. This cannot be undone.') && confirm('Really delete the cloud account?')) {
        try { await Sync.deleteAccount(); render(); toast('Cloud account deleted.'); } catch (err) { toast(err.message); }
      }
    }
    else if (a === 'sign-out') { Sync.signOut(); render(); toast('Signed out. Your archive stays on this device.'); }
    else if (a === 'export') {
      const url = URL.createObjectURL(new Blob([S.exportJSON()], { type: 'application/json' }));
      const l = Object.assign(document.createElement('a'), { href: url, download: `marginalia-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(l); l.click(); l.remove(); URL.revokeObjectURL(url);
    }
    else if (a === 'reset') { if (confirm('Replace your archive with the sample archive?')) { S.resetToSample(); toast('Sample archive restored.'); } }
    else if (a === 'clear') { if (confirm('Delete every passage, book and collection from this browser? Export first if unsure.')) { S.clearAll(); toast('Cleared.'); } }
    return;
  }
  if (t.closest('[data-back]')) { e.preventDefault(); location.hash = backTo; return; }
  if (t.closest('a, button, input, select, textarea, label')) return;
  const open = t.closest('[data-open]');
  if (open) location.hash = `#/p/${open.dataset.open}`;
});

document.addEventListener('keydown', (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || dlg.open;
  if (e.key === '/' && !typing) { e.preventDefault(); $('#q-top').focus(); return; }
  if (typing) return;
  if ((e.key === 'Enter') && document.activeElement?.dataset?.open) location.hash = `#/p/${document.activeElement.dataset.open}`;
  if (parse().seg[0] === 'random' && (e.key === ' ' || e.key === 'ArrowRight')) { e.preventDefault(); render(); }
  if (e.key === 'r' && !e.metaKey && !e.ctrlKey) location.hash = '#/random';
});

document.addEventListener('input', (e) => {
  const f = e.target.dataset?.f;
  if (f) { F[f] = e.target.value; if (f === 'sort' && e.target.value === 'shuffle') F.seed++; const r = $('#results'); if (r) r.innerHTML = results(); }
  if (e.target.name === 'text' && $('#pform')) {
    const d = S.duplicateOf(e.target.value, $('#pform').dataset.id);
    $('#dupe').innerHTML = d ? `<p class="dupe">You saved something very like this on ${fmt(d.capturedAt)}. <a href="#/p/${d.id}">Open it</a>. You can still save this one.</p>` : '';
  }
});
document.addEventListener('change', (e) => {
  const f = e.target.dataset?.f;
  if (f && e.target.tagName === 'SELECT') {
    F[f] = e.target.value; if (f === 'sort' && F.sort === 'shuffle') F.seed++;
    const r = $('#results'); if (r) r.innerHTML = results();
  }
  if (e.target.id === 'importfile' && e.target.files[0]) {
    e.target.files[0].text().then((txt) => {
      try { const r = S.importJSON(txt); toast(`Filed ${plural(r.added, 'passage')}${r.skipped ? `, skipped ${r.skipped} already here` : ''}.`); }
      catch (err) { toast(err.message || 'Could not read that file.'); }
    });
  }
  // author auto-fill when picking an existing book
  if (e.target.name === 'bookTitle') {
    const b = S.books().find((x) => x.title.toLowerCase() === e.target.value.trim().toLowerCase());
    const a = $('#pform [name=bookAuthor]');
    if (b && a && !a.value) a.value = b.author;
  }
});

document.addEventListener('submit', (e) => {
  if (e.target.id === 'topsearch') {
    e.preventDefault();
    Object.assign(F, { q: $('#q-top').value, book: '', tag: '', col: '', when: '' });
    location.hash = '#/passages' + (location.hash.startsWith('#/passages') ? '?q=' + enc(F.q) : '');
    if (location.hash === '#/passages' || location.hash.startsWith('#/passages?')) render();
    $('#q-top').blur();
  }
  if (e.target.id === 'signinform') {
    e.preventDefault();
    const fd = new FormData(e.target), create = e.submitter?.value === 'create', line = () => $('#syncline') || {};
    if (S.hasSample() && !confirm('Your archive still holds the sample passages. Remove them before syncing so they don’t land in your account?')) return;
    if (S.hasSample()) S.dropSample();
    if (!Sync.isManaged()) Sync.setConfig({ url: fd.get('url').trim(), anonKey: fd.get('key').trim() });
    line().textContent = 'Connecting…';
    Sync.signIn(fd.get('email').trim(), fd.get('password'), { create })
      .then(() => Sync.syncNow()).then((r) => { render(); toast(r.ok ? 'Synced.' : r.error || 'Sync failed.'); })
      .catch((err) => { line().textContent = err.message; });
    return;
  }
  if (e.target.id === 'pform') {
    e.preventDefault();
    const fd = new FormData(e.target);
    const p = S.savePassage({
      id: e.target.dataset.id || undefined, text: fd.get('text'), bookTitle: fd.get('bookTitle'), bookAuthor: fd.get('bookAuthor'),
      chapter: fd.get('chapter'), page: fd.get('page'), sourceUrl: fd.get('sourceUrl'), sourceTitle: fd.get('sourceTitle'), note: fd.get('note'),
      tags: String(fd.get('tags') || '').split(','), collectionIds: fd.getAll('col'),
    });
    editing = false; toast('Filed away.'); location.hash = `#/p/${p.id}`; lastKey = ''; render();
  }
});

function paintSync() {
  const el = $('#syncstat'); if (!el) return;
  el.textContent = Sync.isSignedIn() ? ({ syncing: 'Syncing…', offline: 'Offline', error: 'Sync problem' }[Sync.getStatus().state] || `Synced ${ago(Sync.getConfig().lastSync)}`) : '';
  const l = $('#syncline'); if (l && Sync.isSignedIn()) l.innerHTML = syncLine();
}
Sync.onStatus(() => { paintSync(); if (Sync.getStatus().state === 'idle' && Sync.isSignedIn() && !$('#pform') && !dlg.open) render(); });
const redirected = await Sync.handleAuthRedirect();
if (redirected?.ok) {
  if (S.hasSample()) { S.dropSample(); }          // sample passages must not be uploaded to a real account
  S.markAllDirty();
  if (redirected.recovery) { const pw = prompt('Choose a new password (6+ characters):'); if (pw && pw.length >= 6) { try { await Sync.setPassword(pw); } catch (err) { setTimeout(() => toast(err.message), 300); } } }
}
Sync.startAuto();
render();
paintSync();
if (redirected?.ok) { setTimeout(() => toast('Signed in. Syncing…'), 200); Sync.syncNow().then((r) => { render(); toast(r.ok ? 'Synced.' : r.error || 'Sync failed.'); }); }
else if (redirected?.error) setTimeout(() => toast(redirected.error), 300);
