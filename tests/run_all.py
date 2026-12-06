"""
SHM Billing — run every test suite on THIS LAPTOP (local server http://127.0.0.1:8090 + MariaDB 3317 must be running:
bash dev/start-server.sh). The suites write test bills straight into the local database, so they are never run on the live site;
for the live site use tests/live_check.py.

Usage:  python tests/run_all.py
At the end the demo data is reset (tests leave attack-text bills behind).
"""
import os, re, sys, time, subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PY = sys.executable
ENV = {**os.environ, 'PYTHONIOENCODING': 'utf-8'}
SUITES = ['e2e_test', 'buttons_test', 'products_crud_test', 'print_test', 'gst_test', 'gst_bill_test', 'security_test', 'license_test', 'fresh_shop_test', 'attack_v2_test', 'dues_test', 'session_test', 'phone_ui_test', 'custom_bill_test']
APACHE = [r'C:\xampp\apache\bin\httpd.exe', '-f', os.path.join(ROOT, 'dev', 'apache-test.conf')]

def run(name):
    t = time.time()
    p = subprocess.run([PY, os.path.join(ROOT, 'tests', name + '.py')], cwd=ROOT, env=ENV, capture_output=True, text=True, encoding='utf-8', errors='replace')
    out = p.stdout + p.stderr
    m = re.findall(r'(\d+) passed, (\d+) failed', out)
    ok, bad = (int(m[-1][0]), int(m[-1][1])) if m else (0, 1)
    fails = [l.strip() for l in out.splitlines() if l.strip().startswith('FAIL')][:10]
    print(f'  {"OK  " if p.returncode == 0 and bad == 0 else "FAIL"}  {name:<20} {ok:>4} passed  {bad:>3} failed  ({time.time() - t:.0f}s)')
    for f in fails: print('        ' + f)
    return p.returncode == 0 and bad == 0

print('Resetting demo data first…')
subprocess.run([PY, os.path.join(ROOT, 'tests', 'reset_demo.py')], cwd=ROOT, env=ENV, capture_output=True)
results = [run(s) for s in SUITES]

# .htaccess rules need a real Apache: start the local test Apache on :8091, run, stop
ap = subprocess.Popen(APACHE, cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) if os.path.exists(APACHE[0]) else None
time.sleep(3)
results.append(run('apache_rules_test'))
if ap: ap.kill()
pid = os.path.join(ROOT, '.dev', 'apache-test.pid')
if os.path.exists(pid): subprocess.run(['taskkill', '/F', '/PID', open(pid).read().strip()], capture_output=True)

print('Resetting demo data…')
subprocess.run([PY, os.path.join(ROOT, 'tests', 'reset_demo.py')], cwd=ROOT, env=ENV, capture_output=True)
print(f'\n{"ALL SUITES PASSED" if all(results) else "SOME SUITES FAILED"} ({sum(results)}/{len(results)})')
sys.exit(0 if all(results) else 1)
