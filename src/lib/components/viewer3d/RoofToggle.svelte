<script lang="ts">
  import { t } from '$lib/i18n';
  import { currentProject } from '$lib/stores/project';
  import { viewOnly } from '$lib/stores/viewOnly';
  import { w } from '$lib/works/messages';
  import { editRoof, roofList, roofOpen } from '$lib/works/roof/roofTool';
  import { roofsShown } from '$lib/stores/roofView';
  import { hasRoofs } from '$lib/utils/roofGeometry';

  // "Roofs" beside the other switches of the 3D view of all floors. Offered only in a project file that
  // gives a floor a roof the view can draw (utils/plotSite.ts); with the roofs off, the rooms under them show.
  let { onchange }: { onchange: () => void } = $props();
  const offered = $derived(hasRoofs($currentProject) || !!$currentProject?.floors.some(floor => floor.roofBefore || floor.roofs?.length));
</script>

{#if offered}
  <div class="pointer-events-auto rounded bg-black/70 p-1 text-xs text-white">
    <button type="button" aria-pressed={$roofsShown} onclick={() => { roofsShown.update(shown => !shown); onchange(); }}
      class="rounded px-2 py-1 transition-colors {$roofsShown ? 'bg-purple-600 text-white' : 'hover:bg-white/15'}"
    >{$t('viewerNav.roofs')}</button>
    {#if $roofList.length && !$roofOpen && !$viewOnly}<button type="button" class="rounded px-2 py-1 hover:bg-white/15"
      onclick={() => { if (!$roofsShown) { roofsShown.set(true); onchange(); } editRoof(); }}>{$w('roofEdit')}</button>{/if}
  </div>
{/if}
