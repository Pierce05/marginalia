#!/usr/bin/env python3
"""Fill in the project settings in one go.

  python3 scripts/configure.py --url https://abcd.supabase.co --key <anon/publishable key> \
      --name "Your Name" --email you@example.com

Writes web/config.js and extension/config.js, and (optionally) the placeholders in web/privacy.html.
Refuses a service-role / secret key: those must never ship in a browser app.
"""
import argparse, base64, json, pathlib, re, sys, datetime

ap = argparse.ArgumentParser()
ap.add_argument('--url', required=True, help='Supabase Project URL, e.g. https://abcd.supabase.co')
ap.add_argument('--key', required=True, help='the anon (public) or publishable key')
ap.add_argument('--site', help='your hosted website address, e.g. https://yourname.netlify.app (used by the extension\'s Open archive)')
ap.add_argument('--name', help='your name or organisation (privacy page)')
ap.add_argument('--email', help='contact email (privacy page)')
ap.add_argument('--root', default=str(pathlib.Path(__file__).resolve().parent.parent))
a = ap.parse_args()
root = pathlib.Path(a.root)

url = a.url.strip().rstrip('/')
if not re.fullmatch(r'https://[a-z0-9-]+\.supabase\.(co|in)', url):
    sys.exit('That does not look like a Supabase project URL (expected https://<project-ref>.supabase.co).')
key = a.key.strip()
if key.startswith('sb_secret_'):
    sys.exit('STOP: that is a secret key. Use the anon / publishable key. Secret keys must never go in a browser app.')
if key.count('.') == 2:  # legacy JWT keys: check the role claim
    try:
        seg = key.split('.')[1]; seg += '=' * (-len(seg) % 4)
        role = json.loads(base64.urlsafe_b64decode(seg)).get('role')
    except Exception:
        sys.exit('Could not read that key. Paste the anon / publishable key exactly as shown.')
    if role != 'anon':
        sys.exit(f'STOP: that key has role "{role}". Only the anon key is safe to ship. Never use service_role.')
elif not key.startswith('sb_publishable_'):
    sys.exit('Unrecognised key format. Expected the anon JWT or an sb_publishable_... key.')

cfg = ("// Project configuration. The URL and anon key are PUBLIC by design (Row Level Security protects the data).\n"
       "// NEVER put the service_role / secret key here.\n"
       f"export const CONFIG = {{\n  supabaseUrl: '{url}',\n  supabaseAnonKey: '{key}',\n}};\n")
for p in ('web/config.js', 'extension/config.js'):
    (root / p).write_text(cfg, encoding='utf-8'); print('wrote', p)

if a.site:
    site = a.site.strip().rstrip('/')
    if not site.startswith('https://'): sys.exit('--site must start with https://')
    cp = root / 'extension/capture.js'; t = cp.read_text(encoding='utf-8')
    t2 = re.sub(r"const DEFAULT_ARCHIVE = '[^']*';[^\n]*", f"const DEFAULT_ARCHIVE = '{site}';", t, count=1)
    if t2 == t: sys.exit('could not find DEFAULT_ARCHIVE in extension/capture.js')
    cp.write_text(t2, encoding='utf-8'); print('set Open archive address in extension/capture.js')

if a.name or a.email:
    pp = root / 'web/privacy.html'; t = pp.read_text(encoding='utf-8')
    t = t.replace('[DATE]', datetime.date.today().strftime('%d %B %Y'))
    if a.name: t = t.replace('[YOUR NAME / ORGANISATION]', a.name)
    if a.email: t = t.replace('[YOUR CONTACT EMAIL]', a.email)
    pp.write_text(t, encoding='utf-8'); print('updated web/privacy.html')
print('\nNext: python3 scripts/package.py')