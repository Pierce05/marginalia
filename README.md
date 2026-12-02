# Marginalia

*For the things you don't want to forget you read.*

A personal literary archive: a Chrome extension that captures the passage you select, and a website where you revisit it.

> **Publishing?** Follow `SETUP.md` (Supabase, Google sign-in, hosting, Chrome Web Store) in order. `scripts/configure.py` and `scripts/package.py` do the fiddly parts, and `store-assets/` has screenshots and the promo tile.

## What's here

```
web/         The archive website (Phase 1, complete, runs with mock data)
extension/   Chrome Manifest V3 extension (Phase 2, complete, saves locally to IndexedDB)
supabase/    schema.sql: tables, indexes, Row Level Security (Phase 3 groundwork)
```

### Stack note

The brief asked for Next.js, TypeScript and Tailwind. This build environment had no network access for installing packages, so I couldn't build or test that stack. Instead everything is **dependency-free**: plain ES modules and CSS, nothing to install or build. That also makes the Chrome extension simple to load. The data model (`web/store.js`), the design tokens (`web/styles.css`) and the schema port directly to Next.js + Tailwind when you're ready.

## Run the website

```bash
cd web
python3 -m http.server 8080      # or: npx serve -l 8080
```

Open http://localhost:8080. It starts with a sample archive of public-domain passages. Use **Import & export → Clear everything** when you want to start your own.

Keyboard: `/` search · `r` random page · `Space`/`→` on the random page for another.

## Load the extension

1. Open `chrome://extensions`, switch on **Developer mode**.
2. **Load unpacked** and choose the `extension/` folder.
3. Pin it from the puzzle-piece menu.

Three ways to save, all explicit:

| Action | What happens |
| --- | --- |
| Select text, right-click, **Save to Marginalia** | Saved instantly. A toast says "Filed away." with an **Add details** link. Works in PDFs too. |
| Select text, press **Alt+Shift+S** | Same quick save. Change keys at `chrome://extensions/shortcuts`. |
| Select text, click the toolbar icon (or **Alt+Shift+M**) | Capture popup: edit the text, add a note, tags, book, collection. **Save**, **Save & edit** or **Cancel**. |

**Pages that block selecting or copying** (some reading sites do): use **Pick text**. Click the toolbar icon → *Pick text on this page*, or right-click → *Pick text to save*, or press **Alt+Shift+P**. A small bar appears. Then either:
- click a paragraph to pick it (click more to add, click again to remove). This works even when an invisible overlay sits on top of the text, or
- drag across text to select it normally. Marginalia switches off the page's `user-select: none` and its selection, copy and right-click blockers while the bar is open.

The bar has **Save**, **Copy** (puts the text on your clipboard), **Clear** and **Done** (or press Esc). Nothing is read until you pick it, and everything is undone when you close the bar. It deliberately has no "select the whole page" button. It limits itself to what you choose.

**Embedded viewers (iframes).** Many study and reading sites show the document inside a frame. The bar gathers your selection from every frame it can reach, so Save and Copy work even when the text is in a frame on the same site. If the viewer comes from a *different* site, Chrome blocks extensions from reading it by default. Then you have two options: (1) in the popup tap **Allow embedded viewer (site name)**, which asks Chrome for permission for just that one site, or (2) select the text and **right-click → Save to Marginalia**, which works in any frame without extra permission. (Reopen the popup after granting permission.)

Limits of pick mode: it can't read text drawn as an image or on a `<canvas>` (that would need OCR), and Chrome's built-in PDF viewer doesn't expose its text to extensions (use right-click there). Respect the terms of the sites you read on: this is for keeping lines you want to remember, not for copying whole works.

Details: duplicates trigger a warning, never a block. If you're re-capturing from the same page, the book carries over. The popup offers "Continue with *last book*". If a page blocks extensions, the popup says so and lets you paste instead.

## Moving captures to the website (until Phase 3)

Extension popup → **Export archive** → website **Import & export → Choose export file**. Duplicates are skipped and nothing is overwritten. Both sides use the same hash function so this matches reliably.

## Privacy

- No content scripts and no host permissions. The extension never runs on a page by itself.
- Permissions: `activeTab`, `scripting` (to read **your selection** at the moment you invoke it), `contextMenus`, `storage`.
- Only the text you select and save is stored: text, page title, URL, timestamp, and what you add.
- Data stays in your browser's IndexedDB. Nothing is transmitted until you wire up Supabase.

## Limits, stated plainly

- It reads selectable text. It cannot extract text from DRM readers that block selection, and does no OCR.
- Chrome's built-in PDF viewer doesn't expose selection to extensions, so for PDFs use the right-click menu.
- `chrome://` pages and the Web Store block all extensions.

## Phase status

| Phase | Status |
| --- | --- |
| 1. Website with mock data | Done |
| 2. Chrome extension, local-first | Done |
| 3. Supabase auth, schema, RLS, sync | Done on the website (`web/sync.js`) and the extension (`extension/sync.js`) |
| 4. Website and extension sharing a backend | Done: both sign in to the same account and sync through Supabase. File import/export still works as a backup path |
| 5. Testing | Website, extension capture/edit/dedupe/export, and sync (two simulated devices, offline, conflicts, deletes) were tested in Chromium. Sync ran against a **mock** Supabase, not a real project. Right-click and shortcut paths need a manual pass |

## Accounts & Google sign-in (for publishing)

For a public product, users shouldn't have to know what Supabase is. Put **your** project's URL and **anon** key in `web/config.js` and `extension/config.js` (both are public by design; Row Level Security protects the data; never use the service-role key). With those set, the sign-in screens hide the URL/key fields and just offer **Continue with Google** or email + password, plus password reset and **Delete account & cloud data**.

Set up Google sign-in once, in your Supabase project:
1. **Google Cloud Console** → APIs & Services → Credentials → *Create OAuth client ID* (type: **Web application**). Add the authorised redirect URI `https://<your-project>.supabase.co/auth/v1/callback`. Copy the client ID and secret.
2. **Supabase → Authentication → Providers → Google**: enable it and paste the client ID and secret.
3. **Supabase → Authentication → URL Configuration**: set *Site URL* to your hosted website, and add to *Redirect URLs*: your website address (e.g. `https://yourname.netlify.app/`) and the extension's redirect `https://<extension-id>.chromiumapp.org/`. Find the extension ID on `chrome://extensions`. Note that an unpacked extension's ID differs from the published one, so add both.
4. Run the updated `supabase/schema.sql` (it now includes the `delete_my_account` function the delete button calls).

The extension signs in through `chrome.identity` (the `identity` permission). Because the Google window takes focus, the popup may close; just reopen it and you'll be signed in. See `STORE.md` for the Web Store checklist, listing text and permission justifications, and `web/privacy.html` for the privacy policy page you need to host (fill in the bracketed placeholders).

## Cloud sync (Phase 3, website)

1. Create a Supabase project and run `supabase/schema.sql` in the SQL editor.
2. In Supabase: Authentication → enable email sign-in. For quick testing, turn off "Confirm email".
3. Website → **Import & export → Sign in**: if you haven't filled in `config.js`, paste the Project URL and the **anon** key (Project Settings → API; never the service-role key), then sign in or create an account.
4. If the sample passages are still there you'll be asked to remove them first so they don't land in your account.

How it behaves:
- Edits sync in the background (a few seconds after a change, on reconnect, and every minute). Footer shows the status.
- Pull happens before push, so a stale device can't overwrite newer edits. Conflicts: the latest edit wins per passage.
- Deletes are soft in the cloud (`deleted_at`) and propagate to other devices.
- Offline edits stay marked "on this device" (a rose dot) until the server accepts them. A failed sync changes nothing and retries.
- The same book or collection created separately on two devices is merged into one.
- RLS is in the schema: each user can only read and write their own rows.

Known limits: conflict resolution compares the device's clock with the server's, so badly wrong device clocks can pick the wrong winner. Two devices capturing the same passage offline produce two entries (you get the duplicate warning when it happens on one device).

## Cloud sync in the extension

Open the toolbar popup → **Settings & cloud sync**, enter the same Project URL, anon key and account you use on the website. After that:
- Each capture syncs within moments (the extension service worker pushes it), and every 5 minutes it pulls changes made elsewhere.
- Books, collections and tags are matched by name to the cloud's rows, so the website and the extension agree on one "Moby-Dick".
- The extension only ever sends passages you saved. Credentials are kept in `chrome.storage.local` on this device.
- It adds the `alarms` permission for the 5-minute pull.

## Before you rely on it

I tested both sync clients against a **mock** of Supabase's API, not a real project, so run through this once on a throwaway account: capture on the extension, see it on the website, edit it there, check it comes back. If anything differs from real Supabase behaviour (most likely spot: the book/collection unique-conflict handling), `sync.js` in each folder is where to look.
