// `npm run maison`: the editor for private use on this computer, with the agent connector (docs/plan-maison.md).
// Usage statistics are off, and every save is also written to mes-plans/ as a file.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const plans = process.env.OPENPLAN3D_MIRROR_DIR || path.join(root, 'mes-plans');
mkdirSync(plans, { recursive: true });
console.log(`Plans enregistrés dans ${plans}\nConnecteur MCP : http://localhost:5173/agent-bridge/mcp\n`);
// A fixed port: browser storage and the connector's address both depend on it.
const args = [path.join(root, 'node_modules/vite/bin/vite.js'), 'dev', '--port', '5173', '--strictPort', ...process.argv.slice(2)];
const server = spawn(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, PUBLIC_ENABLE_ANALYTICS: 'false', OPENPLAN3D_MIRROR_DIR: plans } });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
server.on('exit', code => process.exit(code ?? 0));
