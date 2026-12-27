<script lang="ts">
  import { selectedTool } from '$lib/stores/project';
  import { w } from '../messages';
  import { SLAB_KINDS } from './slabs';
  import { slabKind } from './slabTool';
</script>

<div data-slab-bar class="pointer-events-auto max-w-full rounded-2xl border border-gray-200 bg-white p-1 text-xs text-gray-700 shadow-md">
  <div class="flex flex-wrap items-center justify-center gap-1">
    <div role="group" aria-label={$w('slabKind')} class="flex flex-wrap justify-center">
      {#each SLAB_KINDS as kind (kind)}
        <button type="button" aria-pressed={$slabKind === kind} title={$w(`slabHelp_${kind}`)} onclick={() => slabKind.set(kind)}
          class="rounded-full px-2.5 py-1.5 font-semibold {$slabKind === kind ? 'bg-slate-700 text-white' : 'hover:bg-gray-100'}">{$w(`slab_${kind}`)}</button>
      {/each}
    </div>
    <button type="button" class="rounded-full px-3 py-1.5 text-gray-600 hover:bg-gray-100" onclick={() => selectedTool.set('select')}>{$w('close')}</button>
  </div>
  <p class="px-2 pb-0.5 pt-1 text-center text-[11px] text-gray-500">{$w($slabKind === 'void' ? 'slabVoidHint' : 'slabHint')}</p>
</div>
