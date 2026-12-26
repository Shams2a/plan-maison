// `npm run maison`: the editor for private use on this computer (docs/plan-maison.md). It builds the editor when its
// source changed, serves it to this computer only, opens it, and on a Mac leaves a double-click launcher on the Desktop.
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// A fixed port of its own: the browser keeps the plans under this address, and 5173 is every Vite project's.
const port = process.env.PLAN_MAISON_PORT || '47300', home = `http://localhost:${port}`, editor = `${home}/editor`;
const connector = `${home}/agent-bridge/mcp`;
const plans = process.env.OPENPLAN3D_MIRROR_DIR || path.join(root, 'mes-plans');

function open(url) {
  if (process.env.PLAN_MAISON_NO_OPEN) return;
  const [command, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

/** 'ours' when this editor already runs on the port, 'other' for another program, 'free' otherwise. */
async function whoHasPort() {
  try {
    const answer = await fetch(connector, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }), signal: AbortSignal.timeout(3000) });
    return (await answer.json())?.result?.serverInfo?.name === 'openplan3d-local' ? 'ours' : 'other';
  } catch (error) { return error?.cause?.code === 'ECONNREFUSED' || error?.cause?.errors?.every?.(e => e.code === 'ECONNREFUSED') ? 'free' : 'other'; }
}

function newest(target) {
  const info = statSync(target);
  return info.isDirectory() ? Math.max(info.mtimeMs, ...readdirSync(target).map(name => newest(path.join(target, name)))) : info.mtimeMs;
}
function buildIfNeeded() {
  const built = path.join(root, 'build/index.js');
  const source = Math.max(...['src', 'static', 'package-lock.json', 'vite.config.ts'].map(name => newest(path.join(root, name))));
  if (existsSync(built) && statSync(built).mtimeMs > source) return;
  console.log('Préparation de l’éditeur, environ une minute…');
  const done = spawnSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error'], { cwd: root, stdio: 'inherit', env: { ...process.env, NODE_ENV: 'production' } });
  if (done.status !== 0) { console.error('La préparation a échoué. Relancez « npm ci », puis « npm run maison ».'); process.exit(1); }
}

/** Written here rather than shipped: macOS blocks scripts that come from a download, not those made on the Mac. */
export function launcherScript(node, folder) {
  const quote = text => `'${text.replaceAll("'", `'\\''`)}'`;
  return `#!/bin/sh\ncd ${quote(folder)} || { echo "Le dossier de Plan maison a été déplacé. Ouvrez-le dans un terminal et relancez : npm run maison"; exit 1; }\nnode=${quote(node)}\n# An update of Node can remove that exact version: take the current one then.\n[ -x "$node" ] || node=$(PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" command -v node) || { echo "Node.js est introuvable. Installez-le depuis https://nodejs.org, puis relancez."; exit 1; }\nexec "$node" tooling/maison.mjs\n`;
}
function addLauncher() {
  if (process.platform !== 'darwin') return;
  const script = launcherScript(process.execPath, root);
  for (const folder of [path.join(homedir(), 'Desktop'), root]) {
    const file = path.join(folder, 'Plan maison.command');
    try { writeFileSync(file, script); chmodSync(file, 0o755); console.log(`La prochaine fois, double-cliquez sur : ${file}`); return; } catch { /* the Desktop may be refused; the project folder is next */ }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const holder = await whoHasPort();
  if (holder === 'ours') { console.log(`Plan maison tourne déjà : ${editor}`); open(editor); process.exit(0); }
  if (holder === 'other') { console.error(`Un autre programme occupe le port ${port}. Fermez-le, puis relancez.`); process.exit(1); }
  buildIfNeeded();
  addLauncher();
  mkdirSync(plans, { recursive: true });
  Object.assign(process.env, {
    HOST: '127.0.0.1', PORT: port, ORIGIN: home, BODY_SIZE_LIMIT: '100M', // a plan carries its imported sheet
    OPENPLAN3D_AGENT_BRIDGE: '1', OPENPLAN3D_MIRROR_DIR: plans, PUBLIC_LOCAL_BRIDGE: 'true', PUBLIC_ENABLE_ANALYTICS: 'false',
    SHUTDOWN_TIMEOUT: '1',
  });
  await import(pathToFileURL(path.join(root, 'build/index.js')).href);
  console.log(`\nPlan maison est ouvert : ${editor}\nPlans copiés dans : ${plans}\nConnecteur MCP : ${connector}\nPour arrêter, fermez cette fenêtre.\n`);
  open(editor);
}
