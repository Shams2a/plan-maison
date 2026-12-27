<script lang="ts">
  import { activeFloor, chooseTool, currentProject, placingFurnitureId, selectedTool } from '$lib/stores/project';
  import { hasPlanContent } from '$lib/utils/planContentBounds';
  import { importChoices, pdfProgress } from './planImport';
  import { w } from './messages';

  // The three ways to begin, shown while the whole house is still empty and nothing is in hand.
  // It leaves while a room or an object is dragged from the side panel, or it would catch the drop on the plan under it.
  let dragging = $state(false);
  const empty = $derived(!!$currentProject && !!$activeFloor && $currentProject.floors.every(floor => !hasPlanContent(floor)));
  const shown = $derived(empty && !!$importChoices && $selectedTool === 'select' && !$placingFurnitureId && $pdfProgress.step === 'idle' && !dragging);
  const choice = 'flex w-full items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 text-left hover:border-blue-400 hover:bg-blue-50';
</script>

<svelte:window ondragstart={() => dragging = true} ondragend={() => dragging = false} ondrop={() => dragging = false} />

{#snippet option(icon: string, name: string, help: string, act: () => void)}
  <button type="button" class={choice} onclick={act}>
    <span class="text-2xl" aria-hidden="true">{icon}</span>
    <span><span class="block text-sm font-semibold text-gray-800">{name}</span><span class="block text-xs text-gray-500">{help}</span></span>
  </button>
{/snippet}

{#if shown}
  <div class="pointer-events-none absolute inset-0 z-[25] flex items-center justify-center p-3">
    <section data-start-panel aria-labelledby="start-title" class="pointer-events-auto w-[22rem] max-w-full rounded-2xl border border-gray-200 bg-white/95 p-4 shadow-xl">
      <h2 id="start-title" class="mb-3 text-base font-bold text-gray-800">{$w('startTitle')}</h2>
      <div class="flex flex-col gap-2">
        {@render option('📄', $w('startPlan'), $w('startPlanHelp'), () => $importChoices?.plan())}
        {@render option('📱', $w('startScan'), $w('startScanHelp'), () => $importChoices?.scan())}
        {@render option('✏️', $w('startDraw'), $w('startDrawHelp'), () => chooseTool('wall'))}
      </div>
    </section>
  </div>
{/if}
