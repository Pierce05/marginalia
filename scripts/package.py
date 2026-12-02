#!/usr/bin/env python3
"""Check everything and build the two upload packages into dist/.
  dist/marginalia-extension-<version>.zip   -> Chrome Web Store
  dist/marginalia-web.zip                   -> drag onto Netlify / any static host
"""
import json, pathlib, re, sys, zipfile
root = pathlib.Path(__file__).resolve().parent.parent
if len(sys.argv) > 2 and sys.argv[1] == '--root': root = pathlib.Path(sys.argv[2])
problems, warnings = [], []

man = json.loads((root / 'extension/manifest.json').read_text(encoding='utf-8'))
for p in ('web/config.js', 'extension/config.js'):
    t = (root / p).read_text(encoding='utf-8')
    if "supabaseUrl: ''" in t or "supabaseAnonKey: ''" in t: problems.append(f'{p} is not configured (run scripts/configure.py)')
    code = '\n'.join(l for l in t.splitlines() if not l.strip().startswith('//'))   # ignore comments
    if re.search(r'service_role|sb_secret_', code): problems.append(f'{p} contains a secret key!')
if (root / 'web/config.js').read_text(encoding='utf-8') != (root / 'extension/config.js').read_text(encoding='utf-8'): problems.append('web/config.js and extension/config.js differ')
pp = (root / 'web/privacy.html').read_text(encoding='utf-8')
if re.search(r'\[(DATE|YOUR [A-Z /]+)\]', pp): problems.append('web/privacy.html still has [PLACEHOLDERS]')
for icon in man['icons'].values():
    if not (root / 'extension' / icon).exists(): problems.append(f'missing icon {icon}')
for f in ('background.js', 'capture.html', 'capture.js', 'sync.js', 'db.js', 'picker.js', 'config.js'):
    if not (root / 'extension' / f).exists(): problems.append(f'missing extension/{f}')
bad = [l for l in (root / 'extension/background.js').read_text(encoding='utf-8').splitlines() if '__t=' in l]
if bad: problems.append('test hook found in background.js')
if 'host_permissions' in man: warnings.append('manifest has required host_permissions (store review will be stricter)')
if 'localhost' in (root / 'extension/capture.js').read_text(encoding='utf-8'): warnings.append('extension/capture.js default archive address is localhost: set it to your hosted site (DEFAULT_ARCHIVE)')

if problems:
    print('Cannot package yet:'); [print('  x', p) for p in problems]; sys.exit(1)
[print('  ! warning:', w) for w in warnings]

dist = root / 'dist'; dist.mkdir(exist_ok=True)
def build(src, out, skip=()):
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for f in sorted(src.rglob('*')):
            if f.is_file() and f.name not in skip and not f.name.startswith('.'):
                z.write(f, f.relative_to(src).as_posix())   # manifest.json ends up at the zip's top level
    print('built', out.relative_to(root), f'({out.stat().st_size // 1024} KB)')
build(root / 'extension', dist / f"marginalia-extension-{man['version']}.zip")
build(root / 'web', dist / 'marginalia-web.zip')
print('\nExtension zip -> https://chrome.google.com/webstore/devconsole\nWeb zip -> any static host')