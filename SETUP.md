# Publish Marginalia: setup guide

Do these in order. About 1–2 hours of clicking, plus Chrome's review wait. Console screens get renamed now and then, so if a label differs slightly, look for the closest match.

You will create three accounts: **Supabase** (database and sign-in), **Google Cloud** (the "Continue with Google" button) and the **Chrome Web Store** (publishing). A static host (Netlify is used below) serves the website.

---

## 1. Supabase: database and accounts

1. Sign up at supabase.com → **New project**. Pick a name, a strong database password (save it) and the region nearest your users.
2. Open **SQL Editor** → New query → paste the whole of `supabase/schema.sql` → **Run**. You should see "Success". This creates the tables, security rules and the account-deletion function.
3. **Project Settings → API** (or "API Keys"). Copy two values:
   - **Project URL** (looks like `https://abcdxyz.supabase.co`)
   - **anon / publishable key**. This one is safe to ship in the app.
   - **Never** copy the `service_role` / secret key into the app. `configure.py` refuses it.
4. **Authentication → Providers → Email** is on by default. Decide about **Confirm email**: on is safer for a public app; off is easier while testing.
5. **Authentication → Emails / SMTP:** Supabase's built-in email sender is for testing and allows very few emails per hour. Before launch, connect a real sender (Resend, Postmark, SendGrid, etc.) or confirmation and reset emails will not arrive reliably.

## 2. Google sign-in

1. console.cloud.google.com → create a **new project** (e.g. "Marginalia").
2. **Google Auth Platform** (older name: *APIs & Services → OAuth consent screen*) → set it up:
   - App name **Marginalia**, your support email, **External**.
   - Authorized domains: `supabase.co` and the domain of your website (e.g. `netlify.app` or your own).
   - Scopes: keep the defaults (`openid`, `email`, `profile`). These are non-sensitive, so no Google verification is needed.
   - **Publish the app** ("In production"). If you leave it in *Testing*, only test users you list can sign in.
3. **Credentials → Create credentials → OAuth client ID → Web application.**
   - **Authorized redirect URI:** `https://<your-project-ref>.supabase.co/auth/v1/callback`
   - Create, then copy the **Client ID** and **Client secret**.
4. Back in Supabase: **Authentication → Providers → Google** → enable → paste the Client ID and secret → Save.

## 3. Fill in the project settings (one command)

You need Python 3 on your computer. From the project folder:

```bash
python3 scripts/configure.py \
  --url https://abcdxyz.supabase.co \
  --key <your anon key> \
  --site https://yourname.netlify.app \
  --name "Your Name" \
  --email you@example.com
```

This writes `web/config.js` and `extension/config.js`, sets the extension's "Open archive" address, and fills the placeholders in `web/privacy.html`. (If you don't know your site address yet, run it once without `--site`, host the site, then run it again.)

Read `web/privacy.html` once to make sure it describes what you actually do.

## 4. Host the website

1. Run `python3 scripts/package.py`. It checks everything and creates `dist/marginalia-web.zip` and `dist/marginalia-extension-0.1.0.zip`.
2. Netlify (free): sign up → **Add new site → Deploy manually** → drag the unzipped `web` folder in (or its contents). You get `https://something.netlify.app`; rename it under *Site configuration*. Your own domain works too.
3. In Supabase: **Authentication → URL Configuration**
   - **Site URL:** your website address (`https://yourname.netlify.app`)
   - **Redirect URLs:** add `https://yourname.netlify.app/` (with the trailing slash).
4. Test it: open the site → *Import & export → Continue with Google*. You should come back signed in. Then create an email account too, with a second browser or a private window.

## 5. Connect the extension to Google sign-in

The extension signs in through a special address: `https://<EXTENSION-ID>.chromiumapp.org/`. Supabase must allow it.

- **To test now (unpacked):** `chrome://extensions` → Developer mode → Load unpacked → pick the `extension` folder → copy its ID. Add `https://<that-id>.chromiumapp.org/` to Supabase **Redirect URLs**.
- **For the store version:** the ID changes once it's published. Add that one too (see step 6.5). Keep both in the list.

Then open the extension popup → *Settings & cloud sync* → **Continue with Google**. The popup may close while the Google window is open; reopen it and you'll be signed in.

## 6. Publish on the Chrome Web Store

1. Register a developer account at the Chrome Web Store Developer Dashboard (a small one-time fee, around US$5 at the time of writing) and verify your contact email.
2. **Add new item** → upload `dist/marginalia-extension-0.1.0.zip`.
3. **Store listing:** paste the summary and description from `STORE.md`; category *Productivity*; upload the five 1280×800 screenshots and the promo tile from `store-assets/`.
4. **Privacy practices:** paste the single purpose and each permission's justification from `STORE.md`; answer the data-use questions as listed there; enter the privacy policy URL (`https://yourname.netlify.app/privacy.html`).
5. Once the item exists, its **item ID** is shown in the dashboard. Add `https://<item-id>.chromiumapp.org/` to Supabase **Redirect URLs** so Google sign-in works for store installs. (If the ID turns out to differ from what you added, the sign-in error message will tell you the redirect address it was refused.)
6. **Distribution:** *Public* (or *Unlisted* to try it with friends first) → **Submit for review**. Reviews usually take from a day to a couple of weeks. The extension uses `scripting` plus optional host permissions, which reviewers look at closely. The justifications in `STORE.md` are written for that.

To release an update later: raise `"version"` in `extension/manifest.json`, run `scripts/package.py`, and upload the new zip.

---

## Before you tell people about it

- [ ] Sign up two different accounts and confirm neither can see the other's passages (security rules working).
- [ ] Capture on the extension → appears on the website → edit there → edit appears in the extension.
- [ ] Delete account works and the data disappears from Supabase (*Table Editor*).
- [ ] Real emails arrive (confirmation, password reset) after you set up SMTP.
- [ ] Supabase's free plan **pauses projects after a period of inactivity** and has usage limits. For real users, look at the paid plan and turn on backups.
- [ ] Optional polish: bundle the fonts into the extension instead of loading them from Google Fonts (faster, works offline, nothing leaves the user's machine).

## If something goes wrong

| Symptom | Likely cause |
| --- | --- |
| Google says "redirect_uri_mismatch" | Step 2.3: the redirect URI must be exactly `https://<ref>.supabase.co/auth/v1/callback`. |
| Supabase says "requested path is invalid" after Google | The address you came from isn't in Supabase **Redirect URLs** (step 4.3 / step 5). |
| Only you can sign in with Google | The Google consent screen is still in *Testing*. Publish it (step 2.2). |
| "Invalid API key" | A wrong or truncated key in `config.js`. Run `configure.py` again. |
| Signed in but nothing syncs | `schema.sql` wasn't run, or ran with errors. Re-run it in the SQL Editor. |
| Confirmation emails don't arrive | Built-in sender limits; set up SMTP (step 1.5). |
