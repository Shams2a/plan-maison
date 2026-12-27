<script lang="ts">
  import { activeFloor, currentProject, selectedElementId, selectedElementIds, selectedRoomId, selectedTool } from '$lib/stores/project';
  import { workPhase } from './phase';
  import { hasWorks, WORK_COLORS, type WorkPhase } from './status';
  import { w } from './messages';
  import { chatOpen } from './localEditor';
  import PipeBar from './pipes/PipeBar.svelte';
  import { PIPE_COLORS, PIPE_FLUIDS } from './pipes/pipes';
  import { sectionStart } from './section/sectionTool';
  import SlabBar from './slabs/SlabBar.svelte';
  import RoofBar from './roof/RoofBar.svelte';
  import { roofDraft, roofOpen } from './roof/roofTool';
  import { pipesShown } from './pipes/pipeTool';
  import QuantitiesPanel from './QuantitiesPanel.svelte';

  /** `beside`: a section stands on the right, so the bar keeps to the plan. */
  let { chat = false, plan = true, beside = false }: { chat?: boolean; plan?: boolean; beside?: boolean } = $props();
  let open = $state(false);
  const phases: WorkPhase[] = ['before', 'works', 'after'];
  const marked = $derived(!!$activeFloor && hasWorks($activeFloor));

  const pipes = $derived(!!$currentProject?.floors.some(floor => floor.pipes?.length));

  function choose(phase: WorkPhase) {
    if (phase === $workPhase) return;
    // What is selected may not be there in the other state.
    selectedElementId.set(null); selectedElementIds.set(new Set()); selectedRoomId.set(null);
    workPhase.set(phase);
  }
</script>

<div data-phase-bar class="pointer-events-none absolute inset-x-0 top-9 z-[26] flex flex-col items-center gap-1.5 px-2 {beside ? 'md:top-12 xl:right-[58%]' : ''}">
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
    {#if pipes}<button type="button" aria-pressed={$pipesShown} title={$w($pipesShown ? 'pipesHide' : 'pipesShow')} onclick={() => { selectedElementId.set(null); pipesShown.update(on => !on); }}
      class="rounded-full border-l border-gray-200 px-3 py-1.5 hover:bg-gray-100 {$pipesShown ? 'text-gray-600' : 'text-gray-400 line-through'}">{$w('pipes')}</button>{/if}
    {#if chat}<button type="button" aria-expanded={$chatOpen} onclick={() => chatOpen.update(on => !on)}
      class="rounded-full bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700">{$w('chatOpen')}</button>{/if}
  </div>
  {#if plan && $selectedTool === 'section'}<p class="m-0 rounded-full bg-white px-3 py-1.5 text-xs text-gray-700 shadow-md">{$w($sectionStart ? 'sectionEnd' : 'sectionStart')}</p>{/if}
  {#if plan && $selectedTool === 'pipe'}<PipeBar />{:else if plan && $selectedTool === 'slab' && !$roofDraft}<SlabBar />{:else if $roofOpen || $roofDraft}<RoofBar />{/if}
  {#if ($workPhase === 'works' && marked) || (pipes && $pipesShown)}
    <div class="flex gap-3 rounded-full bg-white/90 px-3 py-1 text-[11px] text-gray-700 shadow-sm">
      {#if $workPhase === 'works' && marked}{#each ['demolish', 'new'] as const as status (status)}
        <span class="flex items-center gap-1.5"><span class="h-2.5 w-2.5 rounded-sm" style="background:{WORK_COLORS[status].fill}"></span>{$w(status)}</span>
      {/each}{/if}
      {#if pipes && $pipesShown && !(plan && $selectedTool === 'pipe')}{#each PIPE_FLUIDS as fluid (fluid)}
        <span class="flex items-center gap-1.5"><span class="h-0.5 w-4" style="background:{PIPE_COLORS[fluid]}"></span>{$w(fluid)}</span>
      {/each}{/if}
    </div>
  {/if}
  {#if open && $currentProject}
    <div class="pointer-events-auto"><QuantitiesPanel project={$currentProject} onClose={() => open = false} /></div>
  {/if}
</div>
