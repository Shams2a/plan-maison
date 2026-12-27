// `npm run maison`: the editor for private use on this computer (docs/plan-maison.md). It builds the editor when its
// source changed, serves it to this computer only, opens it, and leaves a double-click launcher on the Desktop.
// "Installer sur Mac.command" and "Installer sur Windows.bat" fetch what it needs, then run it.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// A fixed port of its own: the browser keeps the plans under this address, and 5173 is every Vite project's.
const port = process.env.PLAN_MAISON_PORT || '47300', home = `http://localhost:${port}`, editor = `${home}/editor`;
const connector = `${home}/agent-bridge/mcp`;
const built = path.join(root, 'build/index.js');
const plans = process.env.OPENPLAN3D_MIRROR_DIR || path.join(root, 'mes-plans');

function open(url) {
  if (process.env.PLAN_MAISON_NO_OPEN) return;
  const [command, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

/** Which copy of the editor this is, built when: an older one still running is not the same. */
const buildId = () => existsSync(built) ? createHash('sha256').update(`${root} ${statSync(built).mtimeMs}`).digest('hex').slice(0, 12) : '';

/** 'ours' when this editor already runs on the port, 'old' for another version of it, 'other' for another program, 'free' otherwise. */
async function whoHasPort() {
  try {
    const answer = await fetch(connector, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }), signal: AbortSignal.timeout(3000) });
    const info = (await answer.json())?.result?.serverInfo;
    return info?.name !== 'openplan3d-local' ? 'other' : info.version === buildId() && !outdated() ? 'ours' : 'old';
  } catch (error) { return error?.cause?.code === 'ECONNREFUSED' || error?.cause?.errors?.every?.(e => e.code === 'ECONNREFUSED') ? 'free' : 'other'; }
}

function newest(target) {
  const info = statSync(target);
  return info.isDirectory() ? Math.max(info.mtimeMs, ...readdirSync(target).map(name => newest(path.join(target, name)))) : info.mtimeMs;
}
function outdated() {
  const source = Math.max(...['src', 'static', 'package-lock.json', 'vite.config.ts'].map(name => newest(path.join(root, name))));
  return !existsSync(built) || statSync(built).mtimeMs <= source;
}
/** An update shows only once the version already running has made room, even if its window was left open. */
async function stopOld() {
  console.log('Fermeture de la version précédente…');
  const windows = process.platform === 'win32';
  const said = windows ? spawnSync('powershell', ['-NoProfile', '-Command', `(Get-NetTCPConnection -State Listen -LocalPort ${port}).OwningProcess`], { encoding: 'utf8', windowsHide: true })
    : spawnSync(existsSync('/usr/sbin/lsof') ? '/usr/sbin/lsof' : 'lsof', ['-nP', `-tiTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
  const pids = new Set((said.stdout ?? '').split(/\s+/).filter(Boolean).map(Number));
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    for (const pid of pids) try { process.kill(pid, signal); } catch { /* already gone */ }
    for (let i = 0; i < 20; i++) { if (await whoHasPort() === 'free') return; await new Promise(done => setTimeout(done, 250)); }
  }
  console.error('Une version précédente de Plan maison tourne encore. Fermez toutes les fenêtres de Plan maison, puis relancez.'); process.exit(1);
}
function buildIfNeeded() {
  if (!outdated()) return;
  console.log('Préparation de l’éditeur, environ une minute…');
  const done = spawnSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error'], { cwd: root, stdio: 'inherit', env: { ...process.env, NODE_ENV: 'production' } });
  if (done.status !== 0) { console.error('La préparation a échoué. Relancez le fichier « Installer sur… » du dossier de Plan maison.'); process.exit(1); }
}

/** Written here rather than shipped: macOS blocks scripts that come from a download, not those made on the Mac. */
export function launcherScript(node, folder) {
  const quote = text => `'${text.replaceAll("'", `'\\''`)}'`;
  return `#!/bin/sh\ncd ${quote(folder)} || { echo "Le dossier de Plan maison a été déplacé. Ouvrez-le et double-cliquez sur : Installer sur Mac"; exit 1; }\nnode=${quote(node)}\n# An update of Node can remove that exact version: take the current one then.\n[ -x "$node" ] || node=$(PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" command -v node) || { echo "Node.js est introuvable. Dans le dossier de Plan maison, double-cliquez sur : Installer sur Mac"; exit 1; }\nexec "$node" tooling/maison.mjs\n`;
}
/** The same for Windows, which reads UTF-8 only after chcp and wants CRLF. */
export function windowsLauncher(node, folder) {
  const quote = text => `"${text.replaceAll('%', '%%')}"`;
  return ['@echo off', 'chcp 65001 >nul', 'title Plan maison', `cd /d ${quote(folder)}`, 'if errorlevel 1 goto moved', `if not exist ${quote(node)} goto moved`,
    `${quote(node)} tooling\\maison.mjs`, 'if errorlevel 1 pause', 'exit /b', ':moved',
    'echo Le dossier de Plan maison a été déplacé. Ouvrez-le et double-cliquez sur : Installer sur Windows', 'pause', ''].join('\r\n');
}
/** The Desktop is often moved into OneDrive: Windows knows where it is. */
function desktop() {
  if (process.platform !== 'win32') return path.join(homedir(), 'Desktop');
  const said = spawnSync('powershell', ['-NoProfile', '-Command', "[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')"], { encoding: 'utf8', windowsHide: true });
  return said.stdout?.trim() || path.join(homedir(), 'Desktop');
}
function addLauncher() {
  const windows = process.platform === 'win32';
  if (process.platform !== 'darwin' && !windows) return;
  const script = (windows ? windowsLauncher : launcherScript)(process.execPath, root);
  for (const folder of [desktop(), root]) {
    const file = path.join(folder, windows ? 'Plan maison.bat' : 'Plan maison.command');
    try { writeFileSync(file, script); chmodSync(file, 0o755); console.log(`La prochaine fois, double-cliquez sur : ${file}`); return; } catch { /* the Desktop may be refused; the project folder is next */ }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const holder = await whoHasPort();
  if (holder === 'ours') { console.log(`Plan maison tourne déjà : ${editor}`); open(editor); process.exit(0); }
  if (holder === 'other') { console.error(`Un autre programme occupe le port ${port}. Fermez-le, puis relancez.`); process.exit(1); }
  if (holder === 'old') await stopOld();
  buildIfNeeded();
  addLauncher();
  mkdirSync(plans, { recursive: true });
  Object.assign(process.env, {
    HOST: '127.0.0.1', PORT: port, ORIGIN: home, BODY_SIZE_LIMIT: '100M', // a plan carries its imported sheet
    OPENPLAN3D_AGENT_BRIDGE: '1', OPENPLAN3D_MIRROR_DIR: plans, PUBLIC_LOCAL_BRIDGE: 'true', PUBLIC_ENABLE_ANALYTICS: 'false',
    SHUTDOWN_TIMEOUT: '1', PLAN_MAISON_BUILD: buildId(),
  });
  await import(pathToFileURL(path.join(root, 'build/index.js')).href);
  console.log(`\nPlan maison est ouvert : ${editor}\nPlans copiés dans : ${plans}\nConnecteur MCP : ${connector}\nPour arrêter, fermez cette fenêtre.\n`);
  open(editor);
}
