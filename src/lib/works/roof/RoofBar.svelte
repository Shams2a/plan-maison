<script lang="ts">
  import { currentProject, setRoof } from '$lib/stores/project';
  import { ridgeAxis, roofFootprint } from '$lib/utils/roofGeometry';
  import { RIDGE_SHAPES, roofOf, type RoofShape, type RoofSpec } from '$lib/utils/plotSite';
  import { w } from '../messages';
  import { workPhase } from '../phase';
  import { floorAtPhase } from '../status';
  import { NEW_ROOF, OFFERED_SHAPES, USUAL_PITCH } from './roof';
  import { roofFloor } from './roofParts';
  import { roofOpen } from './roofTool';

  const phase = $derived($workPhase === 'before' ? 'before' : 'after');
  const source = $derived($currentProject && roofFloor($currentProject, $currentProject.activeFloorId, phase));
  // An edit changes the floor in place: read it again whenever the project says it changed.
  const roof = $derived($currentProject && source ? roofOf(floorAtPhase(source, phase)) : null);
  const shapes = $derived(roof && !OFFERED_SHAPES.includes(roof.shape) ? [...OFFERED_SHAPES, roof.shape] : OFFERED_SHAPES);

  function set(change: Partial<RoofSpec>) { if (source) setRoof(source.id, { ...roof ?? NEW_ROOF, ...change }); }
  function choose(shape: RoofShape) {
    if (shape === roof?.shape) return;
    // Two and four slopes share a slope; the others have their own usual one.
    const alike = roof && USUAL_PITCH[shape] === USUAL_PITCH[roof.shape];
    set({ shape, pitch: alike ? roof.pitch : USUAL_PITCH[shape] ?? 0 });
  }
  function turn() {
    const rect = source && roof && roofFootprint(floorAtPhase(source, phase).walls, roof.overhang);
    if (rect) set({ ridge: ridgeAxis(roof!, rect) === 'x' ? 'y' : 'x' });
  }
  function number(event: Event, key: 'pitch' | 'overhang', low: number, high: number) {
    const input = event.currentTarget as HTMLInputElement, value = input.valueAsNumber;
    if (Number.isFinite(value)) set({ [key]: Math.min(high, Math.max(low, value)) });
    input.value = String(roof?.[key] ?? '');
  }
  function remove() { if (source) setRoof(source.id, null); roofOpen.set(false); }
</script>

<div data-roof-bar class="pointer-events-auto max-w-full rounded-2xl border border-gray-200 bg-white p-1 text-xs text-gray-700 shadow-md">
  {#if !source}
    <p class="m-0 flex items-center gap-2 px-2 py-1">{$w('roofNoWalls')}
      <button type="button" class="rounded-full px-3 py-1.5 text-gray-600 hover:bg-gray-100" onclick={() => roofOpen.set(false)}>{$w('close')}</button></p>
  {:else}
    <div role="group" aria-label={$w('roof')} class="flex flex-wrap items-center justify-center">
      {#each shapes as shape (shape)}
        <button type="button" aria-pressed={roof?.shape === shape} onclick={() => choose(shape)}
          class="rounded-full px-2.5 py-1.5 font-semibold {roof?.shape === shape ? 'bg-slate-700 text-white' : 'hover:bg-gray-100'}">{$w(`shape_${shape}`)}</button>
      {/each}
    </div>
    <div class="flex flex-wrap items-center justify-center gap-1">
      {#if roof && roof.shape !== 'flat'}
        <label class="flex items-center gap-1 px-1">{$w('roofPitch')}
          <input type="number" min="1" max="80" step="1" value={roof.pitch} onchange={(event) => number(event, 'pitch', 1, 80)} class="w-14 rounded border border-gray-200 px-1 py-1" />°</label>
      {/if}
      {#if roof}
        <label class="flex items-center gap-1 px-1">{$w('roofOverhang')}
          <input type="number" min="0" max="200" step="5" value={roof.overhang} onchange={(event) => number(event, 'overhang', 0, 200)} class="w-14 rounded border border-gray-200 px-1 py-1" />cm</label>
        {#if RIDGE_SHAPES.includes(roof.shape)}<button type="button" class="rounded-full px-2.5 py-1.5 hover:bg-gray-100" onclick={turn}>{$w('roofTurn')}</button>{/if}
        <button type="button" class="rounded-full px-2.5 py-1.5 text-red-700 hover:bg-red-50" onclick={remove}>{$w('roofRemove')}</button>
      {/if}
      <button type="button" class="rounded-full px-2.5 py-1.5 text-gray-600 hover:bg-gray-100" onclick={() => roofOpen.set(false)}>{$w('close')}</button>
    </div>
    <p class="m-0 px-2 pb-0.5 pt-1 text-center text-[11px] text-gray-500">{$w('roofHint')}</p>
  {/if}
</div>
