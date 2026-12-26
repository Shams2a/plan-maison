import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChatEvent, ChatRequest } from '$lib/works/chatTypes';
import { connectTab, reply, tabHello } from '$lib/server/agentBridge';

/** A stand-in for the Claude API: each request takes the next scripted answer. No key and no money involved. */
type Block = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown };
type Answer = { status: number; error: { type: string; message: string } } | { stop: string; blocks: Block[] };
let api: Server, script: Answer[] = [], seen: any[] = [];

const sse = (name: string, data: object) => `event: ${name}\ndata: ${JSON.stringify({ type: name, ...data })}\n\n`;
function stream({ stop, blocks }: { stop: string; blocks: Block[] }) {
  const usage = { input_tokens: 1000, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  return sse('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage } })
    + blocks.map((block, index) => sse('content_block_start', { index, content_block: block.type === 'text' ? { type: 'text', text: '' } : { ...block, input: {} } })
      + sse('content_block_delta', { index, delta: block.type === 'text' ? { type: 'text_delta', text: block.text } : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
      + sse('content_block_stop', { index })).join('')
    + sse('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 500 } }) + sse('message_stop', {});
}

beforeAll(async () => {
  api = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => body += chunk).on('end', () => {
      seen.push({ ...JSON.parse(body), key: req.headers['x-api-key'] });
      const next = script.shift()!;
      if ('error' in next) { res.writeHead(next.status, { 'content-type': 'application/json', 'x-should-retry': 'false' }).end(JSON.stringify({ type: 'error', error: next.error })); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' }).end(stream(next));
    });
  });
  await new Promise<void>(done => api.listen(0, '127.0.0.1', done));
  vi.stubEnv('ANTHROPIC_BASE_URL', `http://127.0.0.1:${(api.address() as AddressInfo).port}`);
});
afterAll(() => { api.close(); vi.unstubAllEnvs(); });
beforeEach(() => { script = []; seen = []; });

const ask = (conversation: string, over: Partial<ChatRequest> = {}): ChatRequest => ({ conversation, projectId: 'p1', text: 'Démolis ce mur', model: 'claude-opus-5-6', language: 'fr',
  context: { floorId: 'f1', phase: 'works', selected: ['w1'] }, ...over });
async function run(request: ChatRequest, signal = new AbortController().signal) {
  const { runChat } = await import('$lib/works/server/chat');
  const events: ChatEvent[] = [];
  await runChat('sk-test', request, event => events.push(event), signal);
  return events;
}
function openTab(answer: (request: any) => unknown) {
  const calls: any[] = [];
  const close = connectTab('tab-chat-1', (event, data: any) => { if (event === 'request') { calls.push(data); queueMicrotask(() => reply('tab-chat-1', data.requestId, true, answer(data))); } });
  tabHello('tab-chat-1', 'p1');
  return { calls, close };
}

describe('Claude chat', () => {
  it('edits the plan with a tool, then answers, and keeps the conversation append-only', async () => {
    const tab = openTab(() => ({ applied: true, changed: ['w1'] }));
    script = [
      { stop: 'tool_use', blocks: [{ type: 'text', text: 'Je marque le mur.' }, { type: 'tool_use', id: 'toolu_1', name: 'set_work', input: { ids: ['w1'], status: 'demolish' } }] },
      { stop: 'end_turn', blocks: [{ type: 'text', text: 'C’est fait.' }] },
      { stop: 'end_turn', blocks: [{ type: 'text', text: 'De rien.' }] },
    ];
    const events = await run(ask('c1'));
    await run(ask('c1', { text: 'Merci' }));
    tab.close();
    expect(events.filter(e => e.type !== 'cost')).toEqual([{ type: 'text', text: 'Je marque le mur.' }, { type: 'tool', name: 'set_work' }, { type: 'text', text: 'C’est fait.' }]);
    expect(tab.calls[0]).toMatchObject({ kind: 'apply', args: { projectId: 'p1', ops: [{ op: 'update', id: 'w1', set: { work: 'demolish' } }] } });
    expect(seen[1].messages[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_1', is_error: false });
    expect(seen[2].messages.slice(0, 3)).toEqual(seen[1].messages);
    expect(seen[0].messages[0].content[0].text).toContain('"selectedIds":["w1"]');
  });

  it('offers only tools for the open plan and never the choice of another one', async () => {
    script = [{ stop: 'end_turn', blocks: [{ type: 'text', text: 'ok' }] }];
    await run(ask('c2'));
    expect(seen[0].tools.map((t: any) => t.name)).toEqual(['get_project', 'list_elements', 'edit_project', 'get_works', 'view_plan', 'set_plan_scale', 'trace_plan', 'set_work']);
    expect(JSON.stringify(seen[0].tools)).not.toContain('"projectId"');
  });

  it('adds up the cost of a conversation', async () => {
    script = [{ stop: 'end_turn', blocks: [{ type: 'text', text: 'ok' }] }];
    // 1000 tokens in at $4 and 500 out at $20 per million
    expect((await run(ask('c3'))).find(e => e.type === 'cost')).toEqual({ type: 'cost', dollars: 0.014 });
  });

  it('does not run a call that was cut off', async () => {
    const tab = openTab(() => ({}));
    script = [{ stop: 'max_tokens', blocks: [{ type: 'tool_use', id: 'toolu_2', name: 'edit_project', input: { ops: [] } }] }];
    const events = await run(ask('c4'));
    tab.close();
    expect(tab.calls).toEqual([]);
    expect(events.at(-1)).toEqual({ type: 'error', reason: 'tooLong' });
  });

  it('hands a refused edit back to Claude instead of stopping', async () => {
    script = [{ stop: 'tool_use', blocks: [{ type: 'tool_use', id: 'toolu_3', name: 'delete_projects', input: { ids: ['p1'] } }] }, { stop: 'end_turn', blocks: [{ type: 'text', text: 'Impossible.' }] }];
    await run(ask('c5'));
    expect(seen[1].messages[2].content[0]).toMatchObject({ is_error: true, content: 'Unknown tool: delete_projects' });
  });

  it.each([
    [401, 'authentication_error', 'invalid x-api-key', 'badKey'],
    [400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.', 'noCredit'],
    [429, 'rate_limit_error', 'slow down', 'busy'],
    [400, 'invalid_request_error', 'something else', 'failed'],
  ])('names the problem behind a %i %s', async (status, type, message, reason) => {
    script = [{ status, error: { type, message } }];
    expect((await run(ask(`e-${reason}`))).at(-1)).toMatchObject({ type: 'error', reason });
  });
});

describe('API key', () => {
  it('is kept in a file only its user can read', async () => {
    vi.stubEnv('PLAN_MAISON_KEY_FILE', join(mkdtempSync(join(tmpdir(), 'cle-')), 'dossier', 'cle'));
    const { deleteApiKey, keyFile, readApiKey, saveApiKey } = await import('$lib/works/server/apiKey');
    expect(await readApiKey()).toBeNull();
    await saveApiKey('sk-1');
    expect(await readApiKey()).toBe('sk-1');
    expect(statSync(keyFile()).mode & 0o777).toBe(0o600);
    await deleteApiKey();
    expect(await readApiKey()).toBeNull();
  });
});

describe('desktop launcher', () => {
  it('survives spaces and quotes in the folder name', async () => {
    const { launcherScript } = await import('../tooling/maison.mjs' as string);
    expect(launcherScript('/n/node', "/Users/a/L'outil 3D")).toContain(`cd '/Users/a/L'\\''outil 3D' ||`);
  });
  it('is written the way Windows reads it', async () => {
    const { windowsLauncher } = await import('../tooling/maison.mjs' as string);
    const script: string = windowsLauncher('C:\\Zoé\\.node\\node.exe', 'C:\\Zoé\\100% maison');
    expect(script).toContain('cd /d "C:\\Zoé\\100%% maison"\r\n');
    expect(script).toContain('"C:\\Zoé\\.node\\node.exe" tooling\\maison.mjs\r\n');
    expect(script.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
  });
});
