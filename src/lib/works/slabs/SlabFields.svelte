<script lang="ts">
  import { locale, t } from '$lib/i18n';
  import { floorMaterialLabels } from '$lib/i18n/roomPropertyLabels';
  import type { Slab, SlabKind } from '$lib/models/types';
  import { activeFloor, chooseTool, removeElement, selectedElementId, updateSlab, viewMode } from '$lib/stores/project';
  import { formatArea, projectSettings } from '$lib/stores/settings';
  import { floorMaterials } from '$lib/utils/materials';
  import WorkStatusField from '../WorkStatusField.svelte';
  import { w } from '../messages';
  import { floorAtPhase } from '../status';
  import { OVERHEAD } from './slabDraw';
  import { SLAB_DEFAULTS, SLAB_KINDS, slabOutlineArea, slabQuantities } from './slabs';
  import { slabKind } from './slabTool';

  let { slab }: { slab: Slab } = $props();
  const inch = $derived($projectSettings.units === 'imperial' ? 2.54 : 1), unit = $derived(inch === 1 ? 'cm' : 'in');
  const shown = (cm: number) => Math.round(cm / inch * 10) / 10;
  const local = (text: string) => $locale === 'fr' ? text.replace('.', ',') : text;
  const hole = $derived(slab.kind === 'void');
  /** Its own size, with the voids taken off. */
  const size = $derived.by(() => {
    const floor = $activeFloor;
    if (!floor || hole) return { area: slabOutlineArea(slab.points) / 1e4, volume: null };
    return slabQuantities([{ floor: { ...floor, slabs: [slab] }, before: floorAtPhase(floor, 'before'), after: floorAtPhase(floor, 'after'), stairs: { before: [], after: [] } }])[0];
  });

  function setKind(kind: SlabKind) {
    // A height or a make the user chose stays; the usual ones follow the kind.
    const was = SLAB_DEFAULTS[slab.kind], usual = SLAB_DEFAULTS[kind], updates: Partial<Slab> = { kind };
    if (slab.z === was.z) updates.z = usual.z;
    if (slab.thickness === was.thickness) updates.thickness = usual.thickness;
    if (slab.build === was.build) updates.build = usual.build;
    if (slab.texture === was.texture) updates.texture = usual.texture;
    updateSlab(slab.id, updates);
  }
  function setNumber(event: Event, key: 'z' | 'thickness') {
    const input = event.currentTarget as HTMLInputElement, value = input.valueAsNumber;
    if (!Number.isFinite(value) || (key === 'thickness' && value <= 0)) input.value = String(shown(slab[key]));
    else if (value !== shown(slab[key])) updateSlab(slab.id, { [key]: value * inch });
  }
  function cut() { slabKind.set('void'); viewMode.set('2d'); chooseTool('slab'); }
</script>

<h3 class="mb-3 text-sm font-semibold text-gray-700">{$w(hole ? 'slab_void' : 'slab')}</h3>
<div class="space-y-3" data-slab-fields>
  <WorkStatusField item={slab} labels={hole ? { existing: 'existing', demolish: 'slabFill', new: 'slabOpen' } : undefined} />
  {#if !hole}
    <label class="block"><span class="text-xs text-gray-500">{$w('slabKind')}</span>
      <select value={slab.kind} onchange={(event) => setKind(event.currentTarget.value as SlabKind)} class="w-full rounded border border-gray-200 px-2 py-1 text-sm">
        {#each SLAB_KINDS as kind (kind)}{#if kind !== 'void'}<option value={kind}>{$w(`slab_${kind}`)}</option>{/if}{/each}
      </select></label>
    <label class="block"><span class="text-xs text-gray-500">{$w('slabThickness')} ({unit})</span>
      <input type="number" step="any" min="0" value={shown(slab.thickness)} onchange={(event) => setNumber(event, 'thickness')} class="w-full rounded border border-gray-200 px-2 py-1 text-sm" /></label>
    <label class="block"><span class="text-xs text-gray-500">{$w('slabHeight')} ({unit})</span>
      <input type="number" step="any" value={shown(slab.z)} onchange={(event) => setNumber(event, 'z')} class="w-full rounded border border-gray-200 px-2 py-1 text-sm" /></label>
    {#if slab.z >= OVERHEAD}<p class="flex justify-between text-sm"><span class="text-gray-500">{$w('slabUnder')}</span><strong>{shown(slab.z - slab.thickness)} {unit}</strong></p>{/if}
    <label class="block"><span class="text-xs text-gray-500">{$w('slabBuild')}</span>
      <select value={slab.build ?? 'concrete'} onchange={(event) => updateSlab(slab.id, { build: event.currentTarget.value as Slab['build'] })} class="w-full rounded border border-gray-200 px-2 py-1 text-sm">
        {#each ['concrete', 'wood'] as const as build (build)}<option value={build}>{$w(`slab_${build}`)}</option>{/each}
      </select></label>
    <label class="block"><span class="text-xs text-gray-500">{$w('slabFinish')}</span>
      <select value={slab.texture ?? 'concrete'} onchange={(event) => updateSlab(slab.id, { texture: event.currentTarget.value })} class="w-full rounded border border-gray-200 px-2 py-1 text-sm">
        {#each floorMaterials as material (material.id)}{#if material.id !== 'none'}<option value={material.id}>{$t(floorMaterialLabels[material.id])}</option>{/if}{/each}
      </select></label>
  {/if}
  <p class="flex justify-between text-sm"><span class="text-gray-500">{$w('slabArea')}</span><strong>{local(formatArea(size.area, $projectSettings.units))}</strong></p>
  {#if size.volume !== null}<p class="flex justify-between text-sm"><span class="text-gray-500">{$w('slabVolume')}</span><strong>{local(size.volume.toFixed(2))} m³</strong></p>{/if}
  {#if !hole}<button type="button" class="w-full rounded border border-gray-200 px-2 py-1.5 text-sm hover:bg-gray-50" onclick={cut}>{$w('slabCut')}</button>{/if}
  <p class="text-xs text-gray-500">{$w(hole ? 'slabVoidNote' : 'slabNote')}</p>
  <button type="button" class="w-full rounded border border-red-200 px-2 py-1.5 text-sm text-red-700 hover:bg-red-50" onclick={() => { removeElement(slab.id); selectedElementId.set(null); }}>{$w('slabDelete')}</button>
</div>
