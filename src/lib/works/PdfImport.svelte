<script lang="ts">
  import { onDestroy } from 'svelte';
  import { setBackgroundImage } from '$lib/stores/project';
  import type { PdfPlan } from './pdfPlan';
  import { w } from './messages';

  let plan = $state.raw<PdfPlan | null>(null);
  let page = $state(1);
  let progress = $state<'idle' | 'reading' | 'failed' | 'placed'>('idle');
  let run = 0;

  /** One page is placed at once; of several, the user picks one. */
  export async function open(file: File) {
    const ticket = ++run;
    release(); page = 1; progress = 'reading';
    try {
      const opened = await (await import('./pdfPlan')).openPdfPlan(file);
      if (ticket !== run) { opened.close(); return; }
      plan = opened;
      if (opened.pages === 1) await place(); else progress = 'idle';
    } catch { if (ticket === run) { release(); progress = 'failed'; } }
  }
  async function place() {
    if (!plan) return;
    const ticket = run;
    progress = 'reading';
    try {
      const { dataUrl, scale } = await plan.render(page);
      if (ticket !== run) return;
      setBackgroundImage({ dataUrl, position: { x: 0, y: 0 }, scale, opacity: 0.4, rotation: 0, locked: false });
      release(); progress = 'placed';
    } catch { if (ticket === run) { release(); progress = 'failed'; } }
  }
  function release() { plan?.close(); plan = null; }
  export function reset() { run++; release(); progress = 'idle'; }
  onDestroy(reset);
</script>

{#if progress === 'reading'}
  <p role="status" class="mb-1 px-3 py-2 text-xs text-gray-600">{$w('pdfReading')}</p>
{:else if plan}
  <form class="mb-1 flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-700" onsubmit={(event) => { event.preventDefault(); void place(); }}>
    <label class="flex items-center gap-1">{$w('pdfPage')}
      <input type="number" min="1" max={plan.pages} required bind:value={page} class="w-14 rounded border border-gray-200 px-1 py-0.5" /> / {plan.pages}</label>
    <button type="submit" class="rounded bg-blue-600 px-2 py-1 text-white hover:bg-blue-700">{$w('pdfOpen')}</button>
    <button type="button" class="px-1 text-gray-600 underline" onclick={reset}>{$w('pdfCancel')}</button>
  </form>
{:else if progress === 'failed'}
  <p role="alert" class="mb-1 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">{$w('pdfFailed')}</p>
{:else if progress === 'placed'}
  <p role="status" class="mb-1 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{$w('pdfScale')}</p>
{/if}
