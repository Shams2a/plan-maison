import Anthropic from '@anthropic-ai/sdk';
import { bridgeTools, handleBridgeMcpMessage, BRIDGE_MCP_INSTRUCTIONS } from '$lib/server/agentBridgeMcp';
import { CHAT_MODELS, type ChatEvent, type ChatFailure, type ChatModel, type ChatRequest } from '../chatTypes';

type Message = Anthropic.Beta.BetaMessageParam;

/** The chat works on the open plan only: opening, replacing or deleting plans stays with the user. */
const CHAT_TOOLS = new Set(['get_project', 'list_elements', 'edit_project', 'get_works', 'set_work', 'view_plan']);
const MAX_STEPS = 40, MAX_CONVERSATIONS = 20;

/** Dollars per million tokens, for the running cost shown in the chat. */
const PRICES: Record<ChatModel, { input: number; output: number; read: number; write: number }> = {
  'claude-opus-5-6': { input: 4, output: 20, read: 0.2, write: 5 },
  'claude-sonnet-5-6': { input: 2, output: 10, read: 0.1, write: 2.5 },
};

const SYSTEM = `You are the assistant inside a simple house plan editor. The user is a homeowner preparing renovation works, not an architect. ${BRIDGE_MCP_INSTRUCTIONS}

Do what is asked with the tools, then say in one to three short sentences what changed, in the user's language, in metres and without element ids. Look at the plan before you change it. The message says what the user has selected and which state they are viewing (before, works, after): "this wall" is the selected one, and "this room" is selectedRoom, which its wallIds identify when its id is not in the plan. If "this" could be several elements, or nothing is selected, ask which one before changing anything. When the user describes the house as it stands, or asks you to trace an imported plan, the elements are existing: leave out \`work\`. Use set_work and work:"new" when they describe works, and for any change asked while they view "after".

To trace an imported plan, use view_plan, then zoom in with \`region\` to read the dimensions written on it. Check the scale first: compare a written dimension with its length in plan centimetres. If they differ, tell the user to set the scale with "Fit to plan" ("Ajuster au plan" in French) in the background image properties, and do not trace yet. Draw walls on their centre lines, joined at the corners, then doors and windows. Look again with view_plan and correct what is off. Say what you could not read instead of guessing.

Plumbing: draw pipes in the \`pipes\` collection. First list the furniture and the pipes to find the fixtures (sinks, toilet, shower, bath, dishwasher, washer, and the symbols sym_water_supply, sym_drain, sym_water_heater, sym_washer_hookup) and the risers. Run pipes along walls, about 5 cm off the wall face for cold, 10 for hot and 16 for waste, with square corners, never across a door opening unless they pass at floor level (say so), and let waste fall slightly towards the riser. Usual outside diameters: 16 mm for water, 32 to 50 for waste, 100 for a toilet. A pipe to a fixture ends at its centre. When a source or a riser is needed and none is drawn, ask where it is. Say once, briefly, that a plumber must confirm diameters and slopes. You cannot calculate pressure or check standards: say so if asked.

If a request is ambiguous in a way that changes the result, ask one short question. The user can undo each of your edits with Ctrl+Z (Cmd+Z on a Mac).`;

const chatTools = (): Anthropic.Beta.BetaTool[] => bridgeTools().filter(tool => CHAT_TOOLS.has(tool.name)).map(({ name, description, inputSchema }) => {
  // The chat is tied to the plan it was opened on, so the model is not offered the choice.
  const { projectId: _, ...properties } = inputSchema.properties as Record<string, unknown>;
  return { name, description, input_schema: { ...inputSchema, properties } as Anthropic.Beta.BetaTool.InputSchema };
});

/** Conversations live in this process only, whole and append-only: the API checks replayed thinking against them. */
const conversations = new Map<string, { projectId: string; messages: Message[]; dollars: number; busy: boolean }>();
export const forgetConversation = (id: string) => conversations.delete(id);

async function runTool(name: string, input: unknown, projectId: string): Promise<{ content: Anthropic.Beta.BetaToolResultBlockParam['content']; is_error: boolean }> {
  if (!CHAT_TOOLS.has(name)) return { content: `Unknown tool: ${name}`, is_error: true };
  const answer = await handleBridgeMcpMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { ...(input as object), projectId } } });
  if (!answer?.result) return { content: answer?.error?.message ?? 'The editor did not answer.', is_error: true };
  const content = (answer.result.content as any[]).map(block => block.type === 'image'
    ? { type: 'image' as const, source: { type: 'base64' as const, media_type: block.mimeType, data: block.data } }
    : { type: 'text' as const, text: String(block.text) });
  return { content, is_error: !!answer.result.isError };
}

export function failureOf(error: unknown): { reason: ChatFailure; detail?: string } {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return { reason: 'badKey', detail: error.message };
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError) return { reason: 'busy', detail: error.message };
  if (error instanceof Anthropic.APIConnectionError) return { reason: 'offline' };
  // An empty balance is a plain 400 or 402; the API has no code of its own for it.
  if (error instanceof Anthropic.APIError) return { reason: /credit balance/i.test(error.message) ? 'noCredit' : 'failed', detail: error.message };
  return { reason: 'failed', detail: error instanceof Error ? error.message : String(error) };
}

export const claude = (apiKey: string) => new Anthropic({ apiKey, authToken: null });

/** One user message: Claude reads and edits the open plan until it is done. Every edit is its own Undo step. */
export async function runChat(apiKey: string, request: ChatRequest, send: (event: ChatEvent) => void, signal: AbortSignal): Promise<void> {
  const model = CHAT_MODELS.find(m => m.id === request.model)?.id ?? CHAT_MODELS[0].id, price = PRICES[model];
  let chat = conversations.get(request.conversation);
  if (!chat || chat.projectId !== request.projectId) {
    chat = { projectId: request.projectId, messages: [], dollars: 0, busy: false };
    conversations.set(request.conversation, chat);
    for (const id of conversations.keys()) { if (conversations.size <= MAX_CONVERSATIONS) break; if (!conversations.get(id)?.busy) conversations.delete(id); }
  }
  if (chat.busy) { send({ type: 'error', reason: 'busy' }); return; }
  chat.busy = true;
  const { messages } = chat, client = claude(apiKey), tools = chatTools();
  const view = { language: request.language, activeFloorId: request.context.floorId, viewing: request.context.phase, selectedIds: request.context.selected, selectedRoom: request.context.room };
  messages.push({ role: 'user', content: [{ type: 'text', text: `<editor>${JSON.stringify(view)}</editor>` }, { type: 'text', text: request.text }] });
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const stream = client.beta.messages.stream({
        model, max_tokens: 64_000, system: SYSTEM, tools, messages,
        output_config: { effort: 'medium' }, cache_control: { type: 'ephemeral' },
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      }, { signal });
      stream.on('text', text => send({ type: 'text', text }));
      const answer = await stream.finalMessage(), used = answer.usage;
      chat.dollars += (used.input_tokens * price.input + used.output_tokens * price.output
        + (used.cache_read_input_tokens ?? 0) * price.read + (used.cache_creation_input_tokens ?? 0) * price.write) / 1e6;
      send({ type: 'cost', dollars: chat.dollars });
      // A call cut off by any other stop may be incomplete: it is neither kept nor run.
      const calls = answer.content.filter((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === 'tool_use');
      if (answer.stop_reason !== 'tool_use') {
        if (answer.content.length && !calls.length) messages.push({ role: 'assistant', content: answer.content });
        if (answer.stop_reason === 'refusal') send({ type: 'error', reason: 'refused' });
        else if (answer.stop_reason !== 'end_turn') send({ type: 'error', reason: 'tooLong' });
        return;
      }
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const call of calls) {
        send({ type: 'tool', name: call.name });
        // Stopped by the user: what was not run yet is answered as such, so the conversation can go on.
        results.push({ type: 'tool_result', tool_use_id: call.id, ...(signal.aborted ? { content: 'Stopped by the user before it ran.', is_error: true } : await runTool(call.name, call.input, request.projectId)) });
      }
      messages.push({ role: 'assistant', content: answer.content }, { role: 'user', content: results });
      if (signal.aborted) return;
    }
    send({ type: 'error', reason: 'tooManySteps' });
  } catch (error) {
    if (!signal.aborted) send({ type: 'error', ...failureOf(error) });
  } finally { chat.busy = false; }
}
