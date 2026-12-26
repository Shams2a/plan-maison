// Claude Desktop speaks to local tools over stdin and stdout; the editor answers over HTTP on this computer.
// This passes each message from one to the other. The answers in offline.json let Claude Desktop start first.
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { createInterface } = require('node:readline');

const address = `http://localhost:${process.env.PLAN_MAISON_PORT || '47300'}/agent-bridge/mcp`;
const CLOSED = 'Plan maison is not running. Ask the user to open it with the "Plan maison" shortcut on the Desktop, then try again.';
const offline = () => JSON.parse(readFileSync(path.join(__dirname, 'offline.json'), 'utf8'));
const send = message => process.stdout.write(`${JSON.stringify(message)}\n`);

function closedAnswer({ id, method, params }) {
  const result = method === 'initialize' ? { ...offline().initialize, ...(params?.protocolVersion ? { protocolVersion: params.protocolVersion } : {}) }
    : method === 'tools/list' ? { tools: offline().tools }
    : method === 'tools/call' ? { isError: true, content: [{ type: 'text', text: CLOSED }] }
    : method === 'ping' ? {} : null;
  return result ? { jsonrpc: '2.0', id, result } : { jsonrpc: '2.0', id, error: { code: -32000, message: CLOSED } };
}

async function pass(line) {
  let message;
  try { message = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
  const wantsAnswer = message.id !== undefined && message.id !== null;
  try {
    const answer = await fetch(address, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message), signal: AbortSignal.timeout(90_000) });
    const text = await answer.text();
    if (!wantsAnswer) return;
    const reply = JSON.parse(text);
    if (reply?.jsonrpc !== '2.0') throw new Error('Another program answered.');
    send(reply);
  } catch { if (wantsAnswer) send(closedAnswer(message)); }
}

const waiting = new Set();
createInterface({ input: process.stdin }).on('line', line => {
  if (!line.trim()) return;
  const job = pass(line).finally(() => waiting.delete(job));
  waiting.add(job);
}).on('close', async () => { await Promise.all(waiting); process.exit(0); });
