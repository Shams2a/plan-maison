// `node tooling/claude-desktop/pack.mjs`, with the editor running: rebuilds "Plan maison.mcpb", the Claude Desktop
// extension, after a change to the tools of the connector.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const here = path.dirname(fileURLToPath(import.meta.url)), address = `http://localhost:${process.env.PLAN_MAISON_PORT || '47300'}/agent-bridge/mcp`;
const ask = async method => (await (await fetch(address, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {} }) })).json()).result;

const initialize = await ask('initialize');
initialize.serverInfo.version = '0.1.0'; // a running editor says there which build it is
writeFileSync(path.join(here, 'server/offline.json'), `${JSON.stringify({ initialize, tools: (await ask('tools/list')).tools }, null, 1)}\n`);
const zip = new JSZip(), date = new Date('2026-01-01T00:00:00Z');
for (const name of ['manifest.json', 'server/index.cjs', 'server/offline.json']) zip.file(name, readFileSync(path.join(here, name)), { date, createFolders: false });
writeFileSync(path.join(here, 'Plan maison.mcpb'), await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
console.log('Plan maison.mcpb');
