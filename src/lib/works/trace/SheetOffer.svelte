<script lang="ts">
  import { activeFloor, currentProject, undo, viewMode } from '$lib/stores/project';
  import { askScale, frameRequest, sheetOffer } from '../planImport';
  import { w } from '../messages';
  import { draftFromSheet, drawDraft, readingOf } from './trace';

  // After a PDF is placed: what was read in it, and the walls it can draw by itself.
  let done = $state<{ walls: number; doors: number; windows: number; loose: number } | null>(null);
  const image = $derived.by(() => { void $currentProject; const bg = $activeFloor?.backgroundImage; return bg && bg.dataUrl === $sheetOffer ? { ...bg } : null; });
  // Not said any more once the user has set another scale by hand.
  const scale = $derived.by(() => { const read = readingOf(image ?? undefined); return image && read?.scale && Math.abs(image.scale * read.zoom / read.scale.cmPerPoint - 1) < 0.002 ? read.scale : null; });
  const bare = $derived.by(() => { void $currentProject; return !$activeFloor?.walls.length; });
  const draft = $derived(image && bare && !done ? draftFromSheet(image) : null);
  const count = $derived(draft ? { walls: draft.walls.length, doors: draft.openings.filter(o => o.kind === 'door').length, windows: draft.openings.filter(o => o.kind === 'window').length } : null);
  const fill = (text: string, values: Record<string, unknown>) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));
  const plain = 'rounded border border-slate-500 px-2.5 py-1 hover:bg-slate-700', main = 'rounded bg-blue-600 px-2.5 py-1 font-medium hover:bg-blue-500';

  function close() { sheetOffer.set(null); done = null; }
  $effect(() => { if (!$sheetOffer) done = null; });
  function draw() {
    const found = draft; // gone once the floor has walls
    if (!found || !$activeFloor) return;
    const report = drawDraft(found, $activeFloor.id, { description: $w('sheetAction') });
    const drawn = (kind: 'door' | 'window') => report.openings.filter(o => found.openings[o.index].kind === kind).length;
    done = { walls: report.walls.length, doors: drawn('door'), windows: drawn('window'), loose: report.looseEnds.length };
    frameRequest.update(n => n + 1);
  }
</script>

{#if image && (done || bare)}
  <div data-sheet-offer role="group" aria-label={$w('importPlan')}
    class="absolute inset-x-0 top-24 z-30 mx-auto flex w-[34rem] max-w-[calc(100%-1rem)] flex-col gap-2 rounded-xl bg-slate-800/95 px-4 py-3 text-sm text-white shadow-xl">
    {#if done}
      <p role="status" class="m-0 font-medium">{fill($w('sheetDone'), done)}</p>
      {#if done.loose}<p class="m-0 text-amber-200">{fill($w('sheetLoose'), { n: done.loose })}</p>{/if}
      <div class="flex flex-wrap gap-2">
        <button type="button" class={main} onclick={() => { close(); viewMode.set('3d'); }}>{$w('sheet3d')}</button>
        <button type="button" class={plain} onclick={close}>{$w('sheetOk')}</button>
        <button type="button" class={plain} onclick={() => { undo(); done = null; }}>{$w('sheetUndo')}</button>
      </div>
    {:else}
      <div role="status">
        {#if scale}<p class="m-0">{fill($w(scale.from === 'dimensions' ? 'sheetScaleDims' : 'sheetScaleTitle'), { ratio: Math.round(scale.ratio * 10) / 10, n: scale.agree })}</p>
          {#if scale.announced}<p class="m-0 text-amber-200">{fill($w('sheetScaleOther'), { ratio: scale.announced })}</p>{/if}{/if}
        <p class="m-0 font-medium">{count?.walls ? fill($w('sheetFound'), count) : $w('sheetNone')}</p>
        {#if draft?.others && count?.walls}<p class="m-0 text-slate-300">{$w('sheetOthers')}</p>{/if}
      </div>
      <div class="flex flex-wrap gap-2">
        {#if count?.walls}<button type="button" class={main} onclick={draw}>{$w('sheetDraw')}</button>{/if}
        <button type="button" class={plain} onclick={askScale}>{$w('sheetFixScale')}</button>
        <button type="button" class={plain} onclick={close}>{count?.walls ? $w('sheetNo') : $w('sheetOk')}</button>
      </div>
    {/if}
  </div>
{/if}
