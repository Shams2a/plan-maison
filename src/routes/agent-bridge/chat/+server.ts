import { json } from '@sveltejs/kit';
import { bridgeGuard } from '$lib/server/agentBridgeGuard';
import { claude, failureOf, forgetConversation, runChat } from '$lib/works/server/chat';
import { deleteApiKey, readApiKey, saveApiKey } from '$lib/works/server/apiKey';
import { CHAT_MODELS, type ChatEvent, type ChatRequest } from '$lib/works/chatTypes';

const headers = { 'Cache-Control': 'no-store' };

/** Whether a Claude API key is saved on this computer; never the key itself. */
export async function GET(event) {
  return bridgeGuard(event) ?? json({ hasKey: !!await readApiKey() }, { headers });
}

/** Save a key, after asking the API whether it works (that check is free). */
export async function PUT(event) {
  const blocked = bridgeGuard(event);
  if (blocked) return blocked;
  const body = await event.request.json().catch(() => null), key = typeof body?.key === 'string' ? body.key.trim() : '';
  if (!key || /\s/.test(key)) return json({ ok: false, reason: 'badKey' }, { headers });
  try { await claude(key).models.retrieve(CHAT_MODELS[0].id); }
  catch (error) { return json({ ok: false, ...failureOf(error) }, { headers }); }
  await saveApiKey(key);
  return json({ ok: true }, { headers });
}

export async function DELETE(event) {
  const blocked = bridgeGuard(event);
  if (blocked) return blocked;
  await deleteApiKey();
  return json({ ok: true }, { headers });
}

/** One chat message; the answer is a stream of ChatEvent lines. */
export async function POST(event) {
  const blocked = bridgeGuard(event);
  if (blocked) return blocked;
  const body = await event.request.json().catch(() => null);
  if (typeof body?.forget === 'string') { forgetConversation(body.forget); return json({ ok: true }, { headers }); }
  if (typeof body?.conversation !== 'string' || typeof body.projectId !== 'string' || typeof body.text !== 'string' || !body.text.trim() || !Array.isArray(body.context?.selected)) return json({ ok: false }, { status: 400 });
  const key = await readApiKey(), stop = new AbortController(), encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (line: ChatEvent) => { try { controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)); } catch { stop.abort(); } };
      if (!key) send({ type: 'error', reason: 'noKey' });
      else await runChat(key, body as ChatRequest, send, stop.signal);
      send({ type: 'done' });
      try { controller.close(); } catch { /* the page already left */ }
    },
    cancel() { stop.abort(); },
  });
  return new Response(stream, { headers: { ...headers, 'Content-Type': 'application/x-ndjson' } });
}
