# Publishing Marginalia on the Chrome Web Store

Copy-ready text and a checklist. Items in [BRACKETS] are yours to fill in.

## Before you submit
- [ ] Create a Supabase project, run `supabase/schema.sql`, set up email + Google sign-in (README → "Accounts & Google sign-in").
- [ ] Put the project URL and **anon** key in `web/config.js` **and** `extension/config.js` (public by design; never the service-role key).
- [ ] Host the `web/` folder on HTTPS and fill the placeholders in `web/privacy.html`.
- [ ] Add the final extension redirect URL to Supabase (see README). Once published, the extension ID is fixed.
- [ ] Bundle the fonts instead of loading them from Google Fonts (optional, but better for privacy and offline use).
- [ ] Zip the **contents** of `extension/` (manifest.json at the top level, no `node_modules`, tests or `.git`).
- [ ] Register a Chrome Web Store developer account (small one-time registration fee).
- [ ] Take 1–5 screenshots (1280×800) and a small promo tile (440×280).

## Listing
**Name:** Marginalia
**Summary (≤132 chars):** Save the passages you select on any page into a private, beautiful archive. Sync across devices.
**Category:** Productivity
**Description:**
Marginalia is a personal commonplace book for the web. Select a line you love on any page, save it in a second, and find it again later in a quiet, beautiful archive organised by book, tag and collection.

• Save with a right-click, a shortcut (Alt+Shift+S), or the toolbar popup
• Add a note in the margin, tags, book, chapter and collections: or skip them
• “Pick text” mode for pages that block selecting and copying
• Duplicate warnings, offline saving, export anytime
• Optional account (Google or email) to sync between devices
• Private by design: nothing is read until you select it and choose to save

## Single purpose
Let users save text passages they select on web pages into a personal archive they can search and revisit.

## Permission justifications
| Permission | Why |
| --- | --- |
| `activeTab` | Read the text the user selected on the current tab, only when they invoke the extension. |
| `scripting` | Run a small function in the active tab to read the selection and to show the “Filed away” confirmation and Pick-text bar. |
| `contextMenus` | Adds “Save to Marginalia” to the right-click menu. |
| `storage` | Keeps saved passages on the device and the user’s settings. |
| `alarms` | Periodic background sync with the user’s account (only if signed in). |
| `identity` | “Continue with Google” sign-in (OAuth) for the optional account. |
| Optional host permissions (`http(s)://*/*`) | Not granted by default. Requested at runtime, for one specific site at a time, only when the user taps “Allow embedded viewer” so Marginalia can read a selection inside a document viewer embedded from another site. |
| No required host permissions | The extension has no access to any site until the user acts. |

## Data use disclosures (Privacy tab)
- **Collected:** website content (text the user selects and saves), web history limited to the page title/URL of saved passages, authentication information (email, only if the user signs in).
- **Not collected:** personal communications, location, financial or health data, browsing history.
- **Certify:** data isn’t sold; isn’t used for unrelated purposes; isn’t used for creditworthiness or lending.
- **Privacy policy URL:** [https://your-site/privacy.html]
- **Remote code:** none. (All code ships in the package.)
