"""Builds deploy/shm-billing-upload.zip for Hostinger: the PHP API (server/) + the built web app (client/dist).
No tests, no local data, no secrets. Run from anywhere: python deploy/build.py  (needs Node.js for the web build)."""
import os, sys, zipfile, hashlib, subprocess, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER = os.path.join(ROOT, 'server')
CLIENT = os.path.join(ROOT, 'client')
DIST = os.path.join(CLIENT, 'dist')
OUT = os.path.join(ROOT, 'deploy', 'shm-billing-upload.zip')
SKIP_DIRS = {'.git', 'tests', '.dev', 'node_modules', '__pycache__'}

# 1. build the web app (skip with --no-build to package an existing client/dist)
if '--no-build' not in sys.argv:
    npm = shutil.which('npm') or shutil.which('npm.cmd')
    if not npm: sys.exit('npm not found: install Node.js, or run with --no-build after `npm run build` in client/')
    if not os.path.isdir(os.path.join(CLIENT, 'node_modules')): subprocess.run([npm, 'ci'], cwd=CLIENT, check=True)
    subprocess.run([npm, 'run', 'build'], cwd=CLIENT, check=True)
if not os.path.isfile(os.path.join(DIST, 'index.html')): sys.exit('client/dist/index.html missing: build the web app first')

def walk(base, skip_uploads=False):
    out = []
    for d, dirs, names in os.walk(base):
        dirs[:] = [x for x in dirs if x not in SKIP_DIRS]
        rel = os.path.relpath(d, base).replace(os.sep, '/')
        for n in names:
            r = n if rel == '.' else f'{rel}/{n}'
            if skip_uploads and r.startswith('uploads/products/'): continue        # local test photos stay here
            if n in ('config.php', 'shm-config.php') or n.endswith(('.log', '.bak', '.py', '.map')): continue
            out.append(r)
    return out

server_files, web_files = walk(SERVER, True), walk(DIST)
clash = set(server_files) & set(web_files)
if clash: sys.exit(f'same file in server/ and client/dist: {sorted(clash)}')

with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
    for r in sorted(server_files): z.write(os.path.join(SERVER, r), r)
    for r in sorted(web_files): z.write(os.path.join(DIST, r), r)
    z.writestr('uploads/products/.keep', '')
for r in server_files + web_files: assert 'shm-config' not in r and not r.startswith(('tests/', '.dev/')), r
h = hashlib.sha256(open(OUT, 'rb').read()).hexdigest()[:16]
print(f'built {OUT}  ({len(server_files) + len(web_files) + 1} files, {os.path.getsize(OUT) // 1024} KB, sha256 {h}…)')
