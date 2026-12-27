<script lang="ts">
  import { locale } from '$lib/i18n';
  import { currentProject, removeRoof, selectedTool, viewMode } from '$lib/stores/project';
  import { projectSettings } from '$lib/stores/settings';
  import type { PlanRoof } from '$lib/models/types';
  import { w } from '../messages';
  import { pitchForRidge, ridgeHeight, roofShell, ROOF_THICKNESS } from './planRoof';
  import { canTurn, lowHeights, moveLow, presetOf, ROOF_PRESETS, turnRoof, withPreset, type RoofPreset } from './roofShapes';
  import { anotherRoof, chooseRoof, chosenRoof, coverHouse, coversAll, drawRoof, roofDraft, roofList, roofOpen, setRoofEdges, setRoofPlan, storeyHeight, uncovered } from './roofTool';

  const item = $derived($chosenRoof), roof = $derived(item?.roof ?? null), shell = $derived(roof && roofShell(roof)), preset = $derived(roof && presetOf(roof));
  const inch = $derived($projectSettings.units === 'imperial' ? 2.54 : 1), unit = $derived(inch === 1 ? 'cm' : 'in');
  const shown = (cm: number) => Math.round(cm / inch);
  /** Heights are shown from the ground floor, as in a section. */
  const base = $derived.by(() => { void $currentProject; return item ? storeyHeight(item.floor.id) : 0; });
  const lows = $derived(roof ? lowHeights(roof) : []);
  const drawing = $derived($roofDraft && $selectedTool === 'slab');

  function set(updates: Partial<Omit<PlanRoof, 'id'>>) { if (item) setRoofPlan(item, updates); }
  function choose(next: RoofPreset) {
    if (!roof || !item || next === preset) return;
    if (coversAll(item)) { coverHouse(next); return; }
    const { edges, pitch, style } = withPreset(roof, next);
    set({ edges, pitch, style, z: roof.z, ...roof.lows && { lows: undefined } });
  }
  function number(event: Event, value: number, low: number, high: number, apply: (value: number) => void) {
    const input = event.currentTarget as HTMLInputElement, typed = input.valueAsNumber;
    if (Number.isFinite(typed) && typed !== value) apply(Math.min(high, Math.max(low, typed)));
    input.value = String(value);
  }
  function setRidge(cm: number) {
    const pitch = roof && pitchForRidge(roof, cm - base - ROOF_THICKNESS);
    if (pitch) set({ pitch });
  }
  function done() { roofOpen.set(false); if ($roofDraft) selectedTool.set('select'); }
  const plain = 'rounded-full px-2.5 py-1.5 hover:bg-gray-100', field = 'w-16 rounded border border-gray-200 px-1 py-1';
  const local = (value: number) => $locale === 'fr' ? String(value).replace('.', ',') : String(value);
</script>

<div data-roof-bar class="pointer-events-auto max-w-full rounded-2xl border border-gray-200 bg-white p-1 text-xs text-gray-700 shadow-md">
  {#if drawing}
    <p class="m-0 flex items-center gap-2 px-2 py-1">{$w('roofDrawHint')}<button type="button" class="{plain} text-gray-600" onclick={done}>{$w('close')}</button></p>
  {:else if !item || !roof || !shell}
    <p class="m-0 flex flex-wrap items-center gap-1 px-2 py-1">{$w('roofNoWalls')}
      <button type="button" class="{plain} font-semibold" onclick={drawRoof}>{$w('roofDraw')}</button>
      <button type="button" class="{plain} text-gray-600" onclick={done}>{$w('close')}</button></p>
  {:else}
    {#if $roofList.length > 1}
      <div role="group" aria-label={$w('roof')} class="mb-1 flex flex-wrap items-center justify-center gap-0.5 border-b border-gray-100 pb-1">
        {#each $roofList as entry, i (entry.roof.id)}
          <button type="button" aria-pressed={entry.roof.id === roof.id} onclick={() => chooseRoof(entry.roof.id)}
            class="rounded-full px-2.5 py-1 {entry.roof.id === roof.id ? 'bg-blue-100 font-semibold text-blue-800' : 'hover:bg-gray-100'}">{$w('roofOne').replace('{n}', String(i + 1))}</button>
        {/each}
      </div>
    {/if}
    <div role="group" aria-label={$w('roofShape')} class="flex flex-wrap items-center justify-center">
      {#each ROOF_PRESETS as shape (shape)}
        <button type="button" aria-pressed={preset === shape} onclick={() => choose(shape)}
          class="rounded-full px-2.5 py-1.5 font-semibold {preset === shape ? 'bg-slate-700 text-white' : 'hover:bg-gray-100'}">{$w(`shape_${shape}`)}</button>
      {/each}
      {#if !preset}<span class="rounded-full bg-slate-700 px-2.5 py-1.5 font-semibold text-white">{$w('roofCustom')}</span>{/if}
    </div>
    {#if $viewMode !== '2d'}<div class="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 py-1">
      {#each lows.length ? lows : [roof.z] as low, i (i)}
        <label class="flex items-center gap-1">{$w(lows.length < 2 ? 'roofLow' : i ? 'roofLowDown' : 'roofLowUp')}
          <input type="number" step="1" value={shown(low + base)} onchange={event => number(event, shown(low + base), -1000, 5000, value => set(moveLow(roof, low, value * inch - base)))} class={field} />{unit}</label>
      {/each}
      {#if preset !== 'flat'}
        {#if roof.style !== 'mansard'}<label class="flex items-center gap-1">{$w('roofRidge')}
          <input type="number" step="1" value={shown(ridgeHeight(shell) + ROOF_THICKNESS + base)} onchange={event => number(event, shown(ridgeHeight(shell) + ROOF_THICKNESS + base), -1000, 5000, value => setRidge(value * inch))} class={field} />{unit}</label>{/if}
        <label class="flex items-center gap-1">{$w('roofPitch')}
          <input type="number" min="1" max="75" step="any" title="{local(roof.pitch)}°" value={roof.pitch} onchange={event => number(event, roof.pitch, 1, 75, pitch => set({ pitch }))} class={field} />°</label>
      {/if}
      <label class="flex items-center gap-1">{$w('roofOverhang')}
        <input type="number" min="0" max="200" step="1" value={shown(roof.overhang)} onchange={event => number(event, shown(roof.overhang), 0, 200, value => set({ overhang: value * inch }))} class={field} />{unit}</label>
    </div>{/if}
    <div class="flex flex-wrap items-center justify-center">
      {#if canTurn(roof)}<button type="button" class={plain} onclick={() => setRoofEdges(item, turnRoof(roof))}>{$w(preset === 'shed' ? 'roofTurnShed' : 'roofTurn')}</button>{/if}
      <button type="button" class={plain} onclick={() => viewMode.set($viewMode === '2d' ? '3d' : '2d')}>{$w($viewMode === '2d' ? 'roofBack3d' : 'roofEdges')}</button>
      {#if $uncovered}<button type="button" class="{plain} bg-amber-100 font-semibold text-amber-900 hover:bg-amber-200" onclick={() => coverHouse()}>{$w('roofWhole')}</button>{/if}
      <button type="button" class={plain} onclick={anotherRoof}>{$w('roofOther')}</button>
      <button type="button" class="{plain} text-red-700 hover:bg-red-50" onclick={() => removeRoof(item.floor.id, roof.id)}>{$w('roofRemove')}</button>
      <button type="button" class="rounded-full bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700" onclick={done}>{$w('roofDone')}</button>
    </div>
    <p class="m-0 max-w-xl px-2 pb-0.5 pt-1 text-center text-[11px] {shell.problem || $uncovered ? 'font-medium text-amber-800' : 'text-gray-500'}" role={shell.problem || $uncovered ? 'alert' : undefined}>{$w(shell.problem ? `roofProblem_${shell.problem}` : $uncovered ? 'roofUncovered' : $viewMode === '2d' ? 'roofEdgesHint' : 'roofHint')}</p>
  {/if}
</div>
