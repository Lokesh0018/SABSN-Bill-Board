/**
 * Builds deploy/shm-billing-node.zip for Hostinger (Node.js app): server/ + the built web app (client/dist) + package files.
 * No tests, no local data, no secrets, no node_modules (Hostinger runs `npm ci --omit=dev` itself).
 * Run from anywhere:  node deploy/build.mjs            (add --no-build to pack an existing client/dist)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { zipSync } from 'fflate';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'deploy', 'shm-billing-node.zip');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'tests', '.dev', 'uploads', 'shm-logs', 'shm-data']);
const SKIP_FILE = /(^|\/)(shm-config\.json|\.env.*)$|\.(log|bak|map|zip)$/;

if (!process.argv.includes('--no-build')) execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
if (!fs.existsSync(path.join(ROOT, 'client', 'dist', 'index.html'))) { console.error('client/dist/index.html missing: run `npm run build` first'); process.exit(1); }

const files = {};
function add(rel) {
  const abs = path.join(ROOT, rel);
  if (fs.statSync(abs).isDirectory()) {
    if (SKIP_DIRS.has(path.basename(rel))) return;
    for (const n of fs.readdirSync(abs)) add(path.posix.join(rel, n));
  } else if (!SKIP_FILE.test(rel)) files[rel] = fs.readFileSync(abs);
}
for (const r of ['package.json', 'package-lock.json', 'server', 'client/dist']) add(r);
files['server/uploads/products/.keep'] = new Uint8Array();   // the photo folder (its contents stay on the server)
for (const f of Object.keys(files)) if (/shm-config\.json|^tests\//.test(f)) throw new Error('secret or test file in the zip: ' + f);

const zip = zipSync(files, { level: 9 });
fs.writeFileSync(OUT, zip);
console.log(`built ${path.relative(ROOT, OUT)}  (${Object.keys(files).length} files, ${Math.round(zip.length / 1024)} KB, sha256 ${crypto.createHash('sha256').update(zip).digest('hex').slice(0, 16)}…)`);
