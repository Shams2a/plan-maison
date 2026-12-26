<script lang="ts">
  import { locale } from '$lib/i18n';
  import type { Pipe, PipeFluid } from '$lib/models/types';
  import { activeFloor, currentProject, removeElement, selectedElementId, updatePipe } from '$lib/stores/project';
  import { formatLength, projectSettings } from '$lib/stores/settings';
  import WorkStatusField from '../WorkStatusField.svelte';
  import { w } from '../messages';
  import { workPhase } from '../phase';
  import { floorAtPhase } from '../status';
  import { drainSlope, pipeAlerts, slopeDrain } from './pipeChecks';
  import { ceilingHeight, riserHeight } from './pipeStoreys';
  import { isRiser, PIPE_COLORS, PIPE_DEFAULTS, PIPE_DIAMETERS, PIPE_FLUIDS, pipeLength, withEndHeight } from './pipes';

  let { pipe }: { pipe: Pipe } = $props();
  const inch = $derived($projectSettings.units === 'imperial' ? 2.54 : 1), unit = $derived(inch === 1 ? 'cm' : 'in');
  const shown = (cm: number) => Math.round(cm / inch * 10) / 10;
  const length = $derived(formatLength(pipeLength(pipe), $projectSettings.units));
  const sizes = $derived([...new Set([...PIPE_DIAMETERS[pipe.fluid], pipe.diameter])].sort((a, b) => a - b));
  const ends = $derived([['start', isRiser(pipe) ? 'pipeBottom' : 'pipeStart', pipe.points[0].z], ['end', isRiser(pipe) ? 'pipeTop' : 'pipeEnd', pipe.points.at(-1)!.z]] as const);
  // What goes with the works is judged on the house as it is; everything else on the finished house.
  const phase = $derived($workPhase === 'before' || pipe.work === 'demolish' ? 'before' : 'after');
  // An edit changes the floor in place: read it again whenever the project says it changed.
  const now = () => $currentProject && $activeFloor ? floorAtPhase($activeFloor, phase) : null;
  const alerts = $derived.by(() => { const floor = now(); return floor ? [...new Set(pipeAlerts(floor).filter(alert => alert.pipeId === pipe.id).map(alert => alert.kind))] : []; });
  const slope = $derived(pipe.fluid === 'waste' ? drainSlope(pipe) : null);
  /** The storey above, for a vertical pipe that stops at the ceiling. */
  const up = $derived.by(() => {
    const floor = now();
    if (!isRiser(pipe) || !$currentProject || !floor) return null;
    const top = Math.max(...pipe.points.map(p => p.z)), above = riserHeight($currentProject, floor.id, phase);
    return top >= ceilingHeight(floor) - 1 && top < above - 1 ? above : null;
  });
  function runUp(z: number) {
    const top = Math.max(...pipe.points.map(p => p.z));
    updatePipe(pipe.id, { points: pipe.points.map(p => p.z === top ? { ...p, z } : p) });
  }
  function slopeTo(value?: number) { const floor = now(); if (floor) updatePipe(pipe.id, { points: slopeDrain(floor, pipe, value) }); }
  function setSlope(event: Event) {
    const input = event.currentTarget as HTMLInputElement, value = input.valueAsNumber;
    if (!Number.isFinite(value) || value < 0 || value > 100) input.value = String(slope);
    else if (value !== slope) slopeTo(value);
  }

  function setFluid(fluid: PipeFluid) {
    // A size that the other fluid is not sold in would be a mistake: take its usual one.
    updatePipe(pipe.id, { fluid, ...(PIPE_DIAMETERS[fluid].includes(pipe.diameter) ? {} : { diameter: PIPE_DEFAULTS[fluid].diameter }) });
  }
  function setHeight(event: Event, end: 'start' | 'end', current: number) {
    const input = event.currentTarget as HTMLInputElement, value = input.valueAsNumber;
    if (!Number.isFinite(value)) { input.value = String(shown(current)); return; }
    if (value !== shown(current)) updatePipe(pipe.id, { points: withEndHeight(pipe.points, end, value * inch) });
  }
</script>

<h3 class="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-700">
  <span class="h-3 w-3 rounded-full" style="background:{PIPE_COLORS[pipe.fluid]}"></span>{$w('pipe')}
</h3>
<div class="space-y-3" data-pipe-fields>
  <WorkStatusField item={pipe} />
  {#each alerts as kind (kind)}
    <p data-pipe-alert={kind} class="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-900">{$w(`alert_${kind}`)}</p>
  {/each}
  {#if alerts.some(kind => kind === 'flat' || kind === 'back')}
    <button type="button" class="w-full rounded bg-blue-600 px-2 py-1.5 text-sm font-semibold text-white hover:bg-blue-700" onclick={() => slopeTo()}>{$w('pipeSetSlope')}</button>
  {/if}
  {#if up !== null}<button type="button" class="w-full rounded bg-blue-600 px-2 py-1.5 text-sm font-semibold text-white hover:bg-blue-700" onclick={() => runUp(up)}>{$w('pipeUp')}</button>{/if}
  <label class="block"><span class="text-xs text-gray-500">{$w('pipeFluid')}</span>
    <select value={pipe.fluid} onchange={(event) => setFluid(event.currentTarget.value as PipeFluid)} class="w-full rounded border border-gray-200 px-2 py-1 text-sm">
      {#each PIPE_FLUIDS as fluid (fluid)}<option value={fluid}>{$w(fluid)}</option>{/each}
    </select></label>
  <label class="block"><span class="text-xs text-gray-500">{$w('pipeDiameter')}</span>
    <select value={pipe.diameter} onchange={(event) => updatePipe(pipe.id, { diameter: Number(event.currentTarget.value) })} class="w-full rounded border border-gray-200 px-2 py-1 text-sm">
      {#each sizes as size (size)}<option value={size}>{size} mm</option>{/each}
    </select></label>
  {#if slope !== null}
    <label class="block"><span class="text-xs text-gray-500">{$w('pipeSlope')}</span>
      <input type="number" step="0.5" min="0" value={slope} onchange={setSlope} class="w-full rounded border border-gray-200 px-2 py-1 text-sm" /></label>
  {/if}
  {#each ends as [end, label, z] (end)}
    <label class="block"><span class="text-xs text-gray-500">{$w(label)} ({unit})</span>
      <input type="number" step="any" value={shown(z)} onchange={(event) => setHeight(event, end, z)} class="w-full rounded border border-gray-200 px-2 py-1 text-sm" /></label>
  {/each}
  <p class="flex justify-between text-sm"><span class="text-gray-500">{$w('pipeLength')}</span><strong>{$locale === 'fr' ? length.replace('.', ',') : length}</strong></p>
  <p class="text-xs text-gray-500">{$w('pipeNote')}</p>
  <button type="button" class="w-full rounded border border-red-200 px-2 py-1.5 text-sm text-red-700 hover:bg-red-50" onclick={() => { removeElement(pipe.id); selectedElementId.set(null); }}>{$w('pipeDelete')}</button>
</div>
