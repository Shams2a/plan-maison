<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import { get } from 'svelte/store';
  import { resolve } from '$app/paths';
  import { locale, languageTag } from '$lib/i18n';
  import { currentProject, activeFloor, selectedElementId, selectedElementIds, selectedRoomId, detectedRoomsStore } from '$lib/stores/project';
  import { CHAT_MODELS, type ChatEvent, type ChatFailure, type ChatModel, type ChatRequest } from './chatTypes';
  import { chatSelection } from './chatSelection';
  import { workPhase } from './phase';
  import { w, type WorkText } from './messages';

  let { onClose }: { onClose: () => void } = $props();
  type Line = { from: 'user' | 'claude'; text: string } | { from: 'step'; name: string } | { from: 'error'; reason: ChatFailure; detail?: string };

  const url = resolve('/agent-bridge/chat'), MODEL_KEY = 'planMaison.model';
  const newId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  let hasKey = $state<boolean | null>(null), key = $state(''), checking = $state(false), keyError = $state<ChatFailure | null>(null);
  let lines = $state<Line[]>([]), text = $state(''), running = $state(false), dollars = $state(0);
  let model = $state<ChatModel>(CHAT_MODELS[0].id), conversation = newId(), stop: AbortController | null = null;
  let list = $state<HTMLElement>(), input = $state<HTMLTextAreaElement>();

  const send = (method: string, body: unknown, signal?: AbortSignal) =>
    fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  const failure = (reason: ChatFailure) => $w(`chat_${reason}` as WorkText);
  const money = $derived(new Intl.NumberFormat(languageTag($locale), { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(dollars));

  /** What “this” means in the next message; shown above the text box. */
  const selection = $derived(chatSelection($activeFloor, $detectedRoomsStore, $selectedElementId, $selectedElementIds, $selectedRoomId));
  const selectionText = $derived([
    selection.ids.length > 1 ? `${selection.ids.length} ${$w('selMany')}` : selection.kind ? $w(`sel_${selection.kind}`) : '',
    selection.room ? `${$w('sel_room')} ${selection.room.name}`.trim() : '',
  ].filter(Boolean).join(', '));

  onMount(async () => {
    try { const saved = localStorage.getItem(MODEL_KEY); model = CHAT_MODELS.find(m => m.id === saved)?.id ?? model; } catch { /* default model */ }
    try { hasKey = (await (await fetch(url)).json()).hasKey; } catch { hasKey = false; keyError = 'failed'; }
    await tick(); input?.focus();
  });
  onDestroy(() => { stop?.abort(); void send('POST', { forget: conversation }).catch(() => {}); });
  $effect(() => { void lines.length; void lines.at(-1); list?.scrollTo({ top: list.scrollHeight }); });

  function restart() {
    stop?.abort(); void send('POST', { forget: conversation }).catch(() => {});
    conversation = newId(); lines = []; dollars = 0; input?.focus();
  }
  // Claude's tools act on the plan it was asked about: another plan is another conversation.
  let planId = get(currentProject)?.id;
  $effect(() => { const id = $currentProject?.id; if (id !== planId) { planId = id; restart(); } });

  async function saveKey() {
    checking = true; keyError = null;
    try {
      const answer = await (await send('PUT', { key })).json();
      if (answer.ok) { hasKey = true; key = ''; await tick(); input?.focus(); } else keyError = answer.reason;
    } catch { keyError = 'failed'; } finally { checking = false; }
  }
  async function forgetKey() { await send('DELETE', {}).catch(() => {}); hasKey = false; restart(); }

  function show(event: ChatEvent) {
    const last = lines.at(-1);
    if (event.type === 'text') { if (last?.from === 'claude') last.text += event.text; else lines.push({ from: 'claude', text: event.text }); }
    else if (event.type === 'tool') { if (last?.from !== 'step' || last.name !== event.name) lines.push({ from: 'step', name: event.name }); }
    else if (event.type === 'cost') dollars = event.dollars;
    else if (event.type === 'error') lines.push({ from: 'error', reason: event.reason, detail: event.detail });
  }

  async function ask(question = text) {
    const project = get(currentProject);
    if (!question.trim() || running || !project) return;
    const body: ChatRequest = { conversation, projectId: project.id, text: question.trim(), model, language: languageTag(get(locale)),
      context: { floorId: get(activeFloor)?.id, phase: get(workPhase), selected: selection.ids, room: selection.room } };
    try { localStorage.setItem(MODEL_KEY, model); } catch { /* not kept */ }
    lines.push({ from: 'user', text: body.text }); text = ''; running = true;
    const turn = stop = new AbortController();
    try {
      const answer = await send('POST', body, turn.signal);
      if (!answer.ok || !answer.body) throw new Error(String(answer.status));
      const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = '', finished = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const parts = (rest + value).split('\n');
        rest = parts.pop()!;
        for (const part of parts) if (part) { const event = JSON.parse(part) as ChatEvent; if (event.type === 'done') finished = true; else if (turn === stop) show(event); }
      }
      if (!finished) throw new Error('cut off');
    } catch { if (!turn.signal.aborted) lines.push({ from: 'error', reason: 'failed' }); }
    finally { if (turn === stop) { running = false; stop = null; } }
  }
  function halt() { stop?.abort(); stop = null; running = false; }
</script>

<aside data-chat aria-label={$w('chat')} class="flex h-full w-80 shrink-0 flex-col border-l border-gray-200 bg-white text-sm text-gray-700 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-50 max-md:h-[60vh] max-md:w-full">
  <header class="flex items-center gap-2 border-b border-gray-200 px-3 py-2">
    <h2 class="font-semibold">{$w('chat')}</h2>
    {#if lines.length}<button type="button" class="ml-auto text-xs text-gray-500 underline" onclick={restart}>{$w('chatNew')}</button>{/if}
    <button type="button" class="{lines.length ? '' : 'ml-auto'} px-1 text-gray-500 hover:text-gray-800" aria-label={$w('close')} onclick={onClose}>✕</button>
  </header>

  {#if hasKey === false}
    <form class="space-y-3 overflow-y-auto p-3" onsubmit={(event) => { event.preventDefault(); void saveKey(); }}>
      <p>{$w('keyIntro')}</p>
      <ol class="list-decimal space-y-1 pl-5 text-xs text-gray-600">
        <li><a class="text-blue-600 underline" href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">{$w('keyStep1')}</a></li>
        <li>{$w('keyStep2')}</li>
      </ol>
      <label class="block text-xs font-medium">{$w('keyLabel')}
        <input type="password" bind:value={key} autocomplete="off" spellcheck="false" placeholder="sk-ant-…" class="mt-1 w-full rounded-lg border border-gray-300 px-2 py-2 text-sm font-normal" /></label>
      {#if keyError}<p role="alert" class="rounded-lg bg-red-50 px-2 py-1.5 text-xs text-red-800">{failure(keyError)}</p>{/if}
      <button type="submit" disabled={checking || !key.trim()} class="w-full rounded-lg bg-blue-600 px-3 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50">{checking ? $w('keyChecking') : $w('keySave')}</button>
      <p class="text-xs text-gray-500">{$w('keyNote')}</p>
    </form>
  {:else if hasKey}
    <div bind:this={list} aria-live="polite" class="flex-1 space-y-2 overflow-y-auto p-3">
      {#if !lines.length}
        <p class="text-gray-500">{$w('chatIntro')}</p>
        {#each ['chatTry1', 'chatTry2', 'chatTry3'] as const as example (example)}
          <button type="button" class="block w-full rounded-lg border border-gray-200 px-3 py-2 text-left text-xs hover:bg-gray-50" onclick={() => { text = $w(example); input?.focus(); }}>{$w(example)}</button>
        {/each}
        <button type="button" class="text-xs text-gray-500 underline" onclick={forgetKey}>{$w('keyChange')}</button>
      {/if}
      {#each lines as line, i (i)}
        {#if line.from === 'user'}<p class="ml-6 whitespace-pre-wrap rounded-lg bg-blue-50 px-3 py-2 text-slate-800">{line.text}</p>
        {:else if line.from === 'claude'}<p class="whitespace-pre-wrap">{line.text}</p>
        {:else if line.from === 'step'}<p class="text-xs text-gray-400">{$w(['edit_project', 'set_work', 'set_plan_scale', 'trace_plan'].includes(line.name) ? 'stepEdit' : 'stepRead')}</p>
        {:else if line.from === 'error'}<p role="alert" class="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">{failure(line.reason)}{#if line.reason === 'failed' && line.detail}<br />{line.detail}{/if}
          {#if line.reason === 'badKey' || line.reason === 'noKey'}<button type="button" class="mt-1 block font-semibold underline" onclick={forgetKey}>{$w('keyChange')}</button>{/if}</p>{/if}
      {/each}
      {#if running}<p class="animate-pulse text-xs text-gray-500">{$w('chatWorking')}</p>{/if}
    </div>
    <form class="border-t border-gray-200 p-2" onsubmit={(event) => { event.preventDefault(); void ask(); }}>
      <p data-chat-selection class="mb-1 truncate text-xs {selectionText ? 'font-medium text-blue-700' : 'text-gray-500'}">{$w('selection')} : {selectionText || $w('selNone')}</p>
      <textarea bind:this={input} bind:value={text} rows="3" aria-label={$w('chatAsk')} placeholder={$w('chatAsk')} class="w-full resize-none rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
        onkeydown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); void ask(); } }}></textarea>
      <div class="flex items-center gap-2 text-xs text-gray-500">
        <select bind:value={model} disabled={running} aria-label={$w('chatModel')} class="rounded border border-gray-200 bg-transparent px-1 py-1">
          {#each CHAT_MODELS as option (option.id)}<option value={option.id}>{option.name}</option>{/each}
        </select>
        {#if dollars}<span class="whitespace-nowrap" title={$w('chatCost')}>≈ {money}</span>{/if}
        {#if running}<button type="button" class="ml-auto rounded-lg border border-gray-300 px-3 py-1.5 font-medium text-gray-700" onclick={halt}>{$w('chatStop')}</button>
        {:else}<button type="submit" disabled={!text.trim()} class="ml-auto rounded-lg bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50">{$w('chatSend')}</button>{/if}
      </div>
    </form>
  {/if}
</aside>
