"""Build the Chrome Web Store package.

    python scripts/build-store.py            -> dist/grafana-site-watch-<version>.zip

The store package is the extension without the self-update helper: no tools/, no docs, and no
"nativeMessaging" permission (Chrome Web Store installs updates itself). background.js notices the
missing permission and turns its own update checks off.
"""
import json
import pathlib
import re
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
FILES = ['background.js', 'config.js', 'detect.js', 'fetcher.js',
         'popup.html', 'popup.js', 'options.html', 'options.js']
DIRS = ['icons']

manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))
manifest['permissions'] = [p for p in manifest['permissions'] if p != 'nativeMessaging']
for k in ('key', 'update_url'):
    manifest.pop(k, None)

version = manifest['version']
assert re.fullmatch(r'\d+(\.\d+){0,3}', version), version
assert len(manifest['description']) <= 132, 'store limit: description must be at most 132 characters'

out = ROOT / 'dist' / f'grafana-site-watch-{version}.zip'
out.parent.mkdir(exist_ok=True)
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('manifest.json', json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
    for f in FILES:
        z.write(ROOT / f, f)
    for d in DIRS:
        for p in sorted((ROOT / d).rglob('*')):
            if p.is_file():
                z.write(p, p.relative_to(ROOT).as_posix())

with zipfile.ZipFile(out) as z:
    names = z.namelist()
    assert 'nativeMessaging' not in z.read('manifest.json').decode('utf-8')
    assert not any(n.startswith(('tools/', 'scripts/', 'store/')) for n in names)
print(out)
print(f'{len(names)} files, version {version}, permissions {manifest["permissions"]}')
if len(sys.argv) > 1 and sys.argv[1] == '--github-output':
    import os
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as gh:
        gh.write(f'zip={out}\nversion={version}\n')
