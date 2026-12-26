<script lang="ts">
  import { get } from 'svelte/store';
  import { activeFloor, calibrationMode, calibrationPoints, chooseTool, updateBackgroundImage } from '$lib/stores/project';
  import { parseLengthInput, projectSettings } from '$lib/stores/settings';
  import { scaleForDistance } from '$lib/utils/backgroundImageFit';
  import { askingScale, frameRequest, sheetOffer } from './planImport';
  import { readingOf } from './trace/trace';
  import { w } from './messages';

  // Asked right after a sheet is imported: two clicks on a known dimension, then its real length.
  let distance = $state('');
  let invalid = $state(false);
  const step = $derived(Math.min($calibrationPoints.length, 2));

  function finish() { calibrationMode.set(false); calibrationPoints.set([]); }
  $effect(() => { if ($activeFloor?.backgroundImage?.dataUrl !== $askingScale) finish(); });
  function again() { calibrationPoints.set([]); distance = ''; invalid = false; }

  function apply(event: Event) {
    event.preventDefault();
    const image = $activeFloor?.backgroundImage, points = $calibrationPoints;
    // Rooms are spoken of in metres: a bare "3,50" is 3.50 m here. Any unit typed after it is followed.
    const metres = get(projectSettings).units === 'metric' && /^[\s\d.,]+$/.test(distance) ? `${distance} m` : distance;
    const cm = parseLengthInput(metres, get(projectSettings).units);
    const scale = image && points.length >= 2 && cm !== null ? scaleForDistance(image, [points[0], points[1]], cm) : null;
    invalid = scale === null;
    if (scale === null) return;
    const first = !$activeFloor?.walls.length;
    finish();
    updateBackgroundImage({ scale });
    frameRequest.update(n => n + 1);
    // Nothing is drawn yet: the next thing to do is to follow the walls of the sheet.
    if (first && image && readingOf(image)) sheetOffer.set(image.dataUrl); else if (first) chooseTool('wall');
  }
  /** The press of the second click still gives the focus to the canvas after the field appears: take it back then. */
  function focus(node: HTMLInputElement) {
    const timer = setTimeout(() => node.focus());
    return { destroy: () => clearTimeout(timer) };
  }
</script>

<div data-scale-question role="group" aria-label={$w('scaleApply')}
  class="absolute inset-x-0 top-24 z-30 mx-auto flex w-max max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-slate-800/95 px-4 py-3 text-sm text-white shadow-xl">
  <span role="status" class="font-medium">{$w(`scale${step + 1 as 1 | 2 | 3}`)}</span>
  {#if step === 2}
    <form class="flex items-center gap-2" onsubmit={apply}>
      <label class="flex items-center gap-2">
        <input type="text" inputmode="decimal" autocomplete="off" placeholder="3,50" bind:value={distance} use:focus
          oninput={() => invalid = false} onkeydown={(event) => { if (event.key === 'Escape') { event.preventDefault(); finish(); } }}
          aria-invalid={invalid} aria-describedby={invalid ? 'scale-error' : undefined}
          class="w-24 rounded border bg-slate-700 px-2 py-1 text-white {invalid ? 'border-red-400' : 'border-slate-500'}" />
        {#if $projectSettings.units === 'metric'}<span>{$w('scaleUnit')}</span>{:else}<span>in</span>{/if}
      </label>
      <button type="submit" class="rounded bg-blue-600 px-2.5 py-1 font-medium hover:bg-blue-500">{$w('scaleApply')}</button>
    </form>
  {/if}
  {#if step > 0}<button type="button" class="rounded border border-slate-500 px-2 py-1 hover:bg-slate-700" onclick={again}>{$w('scaleRedo')}</button>{/if}
  <button type="button" class="rounded border border-slate-500 px-2 py-1 hover:bg-slate-700" onclick={finish}>{$w('scaleLater')}</button>
  {#if invalid}<span id="scale-error" role="alert" class="basis-full text-red-300">{$w('scaleBad')}</span>{/if}
</div>
