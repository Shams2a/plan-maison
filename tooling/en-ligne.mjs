// `node tooling/en-ligne.mjs /plan-maison`: builds the copy for a public page into build-en-ligne/ (docs/en-ligne.md).
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, 'build-en-ligne');
const env = { ...process.env, NODE_ENV: 'production', OPENPLAN3D_BASE_PATH: process.argv[2] ?? '', VITE_ONLINE_COPY: 'true', PUBLIC_ENABLE_ANALYTICS: 'false', PUBLIC_LOCAL_BRIDGE: 'false', PUBLIC_EMBED_ALLOWED_ORIGINS: '' };
const done = spawnSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error'], { cwd: root, stdio: 'inherit', env });
if (done.status !== 0) process.exit(1);
rmSync(out, { recursive: true, force: true });
cpSync(path.join(root, 'build'), out, { recursive: true });
rmSync(path.join(root, 'build'), { recursive: true });
// Never publish a page without its rule.
if (!/<meta http-equiv="content-security-policy"[^>]*connect-src 'self' data: blob:/i.test(readFileSync(path.join(out, '404.html'), 'utf8'))) { console.error('The page has no content security policy.'); process.exit(1); }
// One page answers every address; the two people use get a real file, so that they are not served as "not found".
for (const name of ['index.html', 'editor.html']) copyFileSync(path.join(out, '404.html'), path.join(out, name));
writeFileSync(path.join(out, '.nojekyll'), '');
console.log(out);
