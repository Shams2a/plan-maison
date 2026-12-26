<script lang="ts">
  import { languageTag, locale } from '$lib/i18n';
  import { currentProject, selectedTool } from '$lib/stores/project';
  import { formatLength, projectSettings } from '$lib/stores/settings';
  import { viewOnly } from '$lib/stores/viewOnly';
  import { floorsOfBuilding } from '$lib/utils/buildings';
  import { hasOpenModal, popupOwnsEscape } from '$lib/utils/modalDialog';
  import { isEditingField } from '$lib/utils/shortcuts';
  import { w } from '../messages';
  import { workPhase } from '../phase';
  import { sectionFrame, slideRange } from './section';
  import { sectionSheet, sheetSvg } from './sectionSheet';
  import { changeSection, deleteSection, openSection, sectionDrawing, sectionFurniture, showSection } from './sectionTool';

  let wide = $state(0), high = $state(0), zoom = $state(1), failed = $state(false);

  const line = $derived($openSection), drawing = $derived($sectionDrawing), lines = $derived($currentProject?.sections ?? []);
  const local = (text: string) => $locale === 'fr' ? text.replace(/(\d)\.(\d)/g, '$1,$2') : text;
  const measures = $derived.by(() => {
    const units = $projectSettings.units, length = (cm: number) => local(formatLength(cm, units));
    // Heights are written in metres with two decimals, as on every section.
    const level = (cm: number) => (Math.abs(cm) < 0.5 ? '±' : cm > 0 ? '+' : '−') + (units === 'metric' ? local((Math.abs(cm) / 100).toFixed(2)) : length(Math.abs(cm)));
    return { length, level };
  });
  const empty = $derived(!drawing || (!drawing.cut.length && !drawing.seen.length));
  /** On screen a "millimetre" is about four pixels, whatever the size of the house; it settles in a few rounds because the marks take room too. */
  const sheet = $derived.by(() => {
    if (!drawing || empty || wide < 50 || high < 50) return null;
    let mm = 5, result = sectionSheet(drawing, mm, measures);
    for (let i = 0; i < 6; i++) {
      mm = 4.4 * Math.max((result.box.right - result.box.left) / wide, (result.box.top - result.box.bottom) / high);
      result = sectionSheet(drawing, mm, measures);
    }
    return result;
  });
  const svg = $derived(sheet && sheetSvg(sheet));
  const scale = $derived(svg ? Math.min(wide / svg.width, high / svg.height) * zoom : 1);

  // The slider holds how far the line went from where it was when the section opened, or was last turned.
  let origin = $state.raw<{ id: string; flipped: boolean; angle: number; start: { x: number; y: number }; end: { x: number; y: number } } | null>(null);
  const angle = $derived(line ? Math.atan2(line.end.y - line.start.y, line.end.x - line.start.x) : 0);
  $effect(() => {
    if (!line) return;
    if (origin?.id !== line.id || origin.flipped !== !!line.flipped || Math.abs(origin.angle - angle) > 1e-3) origin = { id: line.id, flipped: !!line.flipped, angle, start: line.start, end: line.end };
  });
  const range = $derived(line && origin && $currentProject ? slideRange({ ...line, start: origin.start, end: origin.end }, floorsOfBuilding($currentProject, $currentProject.activeFloorId)) : { min: 0, max: 0 });
  const slid = $derived.by(() => {
    if (!line || !origin) return 0;
    const { into } = sectionFrame(line);
    return (line.start.x - origin.start.x) * into.x + (line.start.y - origin.start.y) * into.y;
  });
  function slide(value: number) {
    if (!line || !origin) return;
    const { into } = sectionFrame(line), move = (p: { x: number; y: number }) => ({ x: p.x + into.x * value, y: p.y + into.y * value });
    changeSection(line.id, { start: move(origin.start), end: move(origin.end) }, 'slide');
  }

  const title = $derived(line ? `${$w('section')} ${line.name}-${line.name}` : '');
  const fileName = $derived(`${$currentProject?.name || 'plan'}-${$w('section')}-${line?.name ?? ''}-${$w($workPhase)}`.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}-]+/gu, '-'));
  function save(blob: Blob, extension: string) {
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = `${fileName}.${extension}`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  async function make(kind: 'pdf' | 'png') {
    if (!drawing || !sheet) return;
    failed = false;
    try {
      const files = await import('./sectionFile');
      if (kind === 'png') { save(await files.sectionPng(sheet), 'png'); return; }
      const lang = languageTag($locale);
      save(files.sectionPdf(drawing, measures, {
        project: $currentProject?.name ?? '', title, state: $w($workPhase), date: new Date().toLocaleDateString(lang), note: $w('sectionPrintNote'), scale: n => $w('sectionScale').replace('{n}', String(n)), lang,
      }).output('blob'), 'pdf');
    } catch (error) { console.error(error); failed = true; }
  }

  // The line is gone (deleted, undone, another plan): back to the plan.
  $effect(() => { if (!line) showSection(null); });
  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || hasOpenModal() || isEditingField(e.target) || popupOwnsEscape(e.target)) return;
      e.preventDefault(); e.stopImmediatePropagation(); showSection(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  const button = 'rounded-md px-2 py-1 text-gray-700 hover:bg-gray-200';
</script>

{#if line}
  <section data-section-view aria-label={title} class="absolute inset-0 z-[25] flex flex-col bg-white text-xs text-gray-700">
    <div class="flex h-9 shrink-0 items-center gap-1 border-b border-gray-200 bg-slate-50 px-2">
      <button type="button" class="rounded-md px-2 py-1 font-semibold text-blue-700 hover:bg-blue-50" onclick={() => showSection(null)}>‹ {$w('sectionBack')}</button>
      <div role="group" aria-label={$w('sectionDraw')} class="flex gap-0.5 border-l border-gray-200 pl-2">
        {#each lines as item (item.id)}<button type="button" aria-pressed={item.id === line.id} onclick={() => showSection(item.id)}
          class="rounded-md px-2 py-1 font-semibold {item.id === line.id ? 'bg-slate-700 text-white' : 'hover:bg-gray-200'}">{$w('section')} {item.name}</button>{/each}
        {#if !$viewOnly}<button type="button" class={button} title={$w('sectionNew')} aria-label={$w('sectionNew')} onclick={() => { showSection(null); selectedTool.set('section'); }}>+</button>{/if}
      </div>
      <div class="flex-1"></div>
      {#if failed}<span role="alert" class="text-red-700">{$w('sectionFailed')}</span>{/if}
      <button type="button" class={button} disabled={empty} onclick={() => make('pdf')}>{$w('sectionPdf')}</button>
      <button type="button" class={button} disabled={empty} onclick={() => make('png')}>{$w('sectionImage')}</button>
      {#if !$viewOnly}<button type="button" class="rounded-md px-2 py-1 text-red-700 hover:bg-red-50" onclick={() => deleteSection(line.id)}>{$w('sectionDelete')}</button>{/if}
    </div>
    <!-- The bar with Before, Works and After lies over the top of the drawing. -->
    <div class="min-h-0 flex-1 px-4 pt-20">
      <div class="h-full overflow-auto" bind:clientWidth={wide} bind:clientHeight={high}>
        {#if svg}
          <!-- eslint-disable-next-line svelte/no-at-html-tags -- built from numbers, and text that sheetSvg escapes -->
          <svg role="img" aria-label={title} class="mx-auto block" width={svg.width * scale} height={svg.height * scale} viewBox={svg.viewBox}>{@html svg.inner}</svg>
        {:else if empty}<p class="pt-16 text-center text-sm text-gray-500">{$w('sectionEmpty')}</p>{/if}
      </div>
    </div>
    <div class="flex min-h-11 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-gray-200 px-4 py-1.5">
      {#if !$viewOnly}
        <label class="flex items-center gap-2">{$w('sectionSlide')}
          <input type="range" class="w-48" min={range.min} max={range.max} step="any" value={slid} oninput={event => slide(Number(event.currentTarget.value))} /></label>
        <button type="button" class={button} onclick={() => changeSection(line.id, { flipped: !line.flipped })}>⇄ {$w('sectionFlip')}</button>
      {/if}
      <label class="flex items-center gap-1.5"><input type="checkbox" bind:checked={$sectionFurniture} />{$w('sectionFurniture')}</label>
      <div class="flex items-center gap-0.5">
        <button type="button" class={button} aria-label={$w('sectionZoomOut')} onclick={() => zoom = Math.max(1, zoom / 1.4)}>−</button>
        <button type="button" class={button} onclick={() => zoom = 1}>{$w('sectionFit')}</button>
        <button type="button" class={button} aria-label={$w('sectionZoomIn')} onclick={() => zoom = Math.min(8, zoom * 1.4)}>+</button>
      </div>
      {#if drawing && !empty && (!drawing.extent || drawing.guessedFloors)}<p class="m-0 text-gray-500">{$w(drawing.extent ? 'sectionGuess' : 'sectionBeside')}</p>{/if}
    </div>
  </section>
{/if}
