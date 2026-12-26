<script lang="ts">
  import { selectedTool } from '$lib/stores/project';
  import { w } from '../messages';
  import { PIPE_COLORS, PIPE_DIAMETERS, PIPE_FLUIDS } from './pipes';
  import { finishPipe } from './pipePointer';
  import { pipeDraft, pipeOptions } from './pipeTool';

  const drawn = $derived($pipeDraft?.points.length ?? 0);
  /** What is drawn so far belongs to the options it was drawn with. */
  function set(change: Partial<typeof $pipeOptions>) { finishPipe(); pipeOptions.update(options => ({ ...options, ...change })); }
</script>

<div data-pipe-bar class="pointer-events-auto max-w-full rounded-2xl border border-gray-200 bg-white p-1 text-xs text-gray-700 shadow-md">
  <div class="flex flex-wrap items-center justify-center gap-1">
  <div role="group" aria-label={$w('pipes')} class="flex">
    {#each PIPE_FLUIDS as fluid (fluid)}
      <button type="button" aria-pressed={$pipeOptions.fluid === fluid} onclick={() => set({ fluid })}
        class="flex items-center gap-1.5 rounded-full px-2.5 py-1.5 font-semibold {$pipeOptions.fluid === fluid ? 'bg-slate-700 text-white' : 'hover:bg-gray-100'}">
        <span class="h-2.5 w-2.5 rounded-full ring-1 ring-white" style="background:{PIPE_COLORS[fluid]}"></span>{$w(fluid)}</button>
    {/each}
  </div>
  <label class="flex items-center gap-1 px-1">Ø
    <select aria-label={$w('pipeDiameter')} class="rounded border border-gray-200 bg-white px-1 py-1" value={$pipeOptions.diameters[$pipeOptions.fluid]}
      onchange={(event) => set({ diameters: { ...$pipeOptions.diameters, [$pipeOptions.fluid]: Number(event.currentTarget.value) } })}>
      {#each PIPE_DIAMETERS[$pipeOptions.fluid] as size (size)}<option value={size}>{size} mm</option>{/each}
    </select>
  </label>
  <label class="flex items-center gap-1 px-1" title={$w('pipeVerticalHelp')}>
    <input type="checkbox" checked={$pipeOptions.vertical} onchange={(event) => set({ vertical: event.currentTarget.checked })} />{$w('pipeVertical')}</label>
  {#if drawn > 1}<button type="button" class="rounded-full bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700" onclick={finishPipe}>{$w('pipeFinish')}</button>
  {:else}<button type="button" class="rounded-full px-3 py-1.5 text-gray-600 hover:bg-gray-100" onclick={() => selectedTool.set('select')}>{$w('close')}</button>{/if}
  </div>
  <p class="px-2 pb-0.5 pt-1 text-center text-[11px] text-gray-500">{$w($pipeOptions.vertical ? 'pipeVerticalHint' : drawn ? 'pipeNextHint' : 'pipeStartHint')}</p>
</div>
