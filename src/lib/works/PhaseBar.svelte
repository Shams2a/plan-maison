<script lang="ts">
  import { activeFloor, currentProject, selectedElementId, selectedElementIds, selectedRoomId } from '$lib/stores/project';
  import { workPhase } from './phase';
  import { hasWorks, WORK_COLORS, type WorkPhase } from './status';
  import { w } from './messages';
  import { chatOpen } from './localEditor';
  import QuantitiesPanel from './QuantitiesPanel.svelte';

  let { chat = false }: { chat?: boolean } = $props();
  let open = $state(false);
  const phases: WorkPhase[] = ['before', 'works', 'after'];
  const marked = $derived(!!$activeFloor && hasWorks($activeFloor));

  function choose(phase: WorkPhase) {
    if (phase === $workPhase) return;
    // What is selected may not be there in the other state.
    selectedElementId.set(null); selectedElementIds.set(new Set()); selectedRoomId.set(null);
    workPhase.set(phase);
  }
</script>

<div data-phase-bar class="pointer-events-none absolute inset-x-0 top-9 z-20 flex flex-col items-center gap-1.5 px-2">
  <div class="pointer-events-auto flex items-center gap-1 rounded-full border border-gray-200 bg-white p-1 text-xs shadow-md">
    <div role="group" aria-label={$w('view')} class="flex">
      {#each phases as phase (phase)}
        <button
          type="button" aria-pressed={$workPhase === phase} title={$w(`${phase}Help`)} onclick={() => choose(phase)}
          class="rounded-full px-3 py-1.5 font-semibold transition-colors {$workPhase === phase ? 'bg-slate-700 text-white' : 'text-gray-600 hover:bg-gray-100'}"
        >{$w(phase)}</button>
      {/each}
    </div>
    <button type="button" aria-expanded={open} onclick={() => open = !open}
      class="rounded-full border-l border-gray-200 px-3 py-1.5 text-gray-600 hover:bg-gray-100">{$w('quantities')}</button>
    {#if chat}<button type="button" aria-expanded={$chatOpen} onclick={() => chatOpen.update(on => !on)}
      class="rounded-full bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700">{$w('chatOpen')}</button>{/if}
  </div>
  {#if $workPhase === 'works' && marked}
    <div class="flex gap-3 rounded-full bg-white/90 px-3 py-1 text-[11px] text-gray-700 shadow-sm">
      {#each ['demolish', 'new'] as const as status (status)}
        <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm" style="background:{WORK_COLORS[status].fill}"></span>{$w(status)}</span>
      {/each}
    </div>
  {/if}
  {#if open && $currentProject}
    <div class="pointer-events-auto"><QuantitiesPanel project={$currentProject} onClose={() => open = false} /></div>
  {/if}
</div>
