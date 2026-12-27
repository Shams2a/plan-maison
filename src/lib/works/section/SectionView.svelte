<script lang="ts">
  import { languageTag, locale } from '$lib/i18n';
  import { furnitureCaption, furnitureName } from '$lib/i18n/furnitureNames';
  import { currentProject, selectedElementId, selectedElementIds, selectedRoomId, selectedTool, setActiveFloor } from '$lib/stores/project';
  import { formatLength, projectSettings } from '$lib/stores/settings';
  import { viewOnly } from '$lib/stores/viewOnly';
  import { floorsOfBuilding } from '$lib/utils/buildings';
  import { hasOpenModal, popupOwnsEscape } from '$lib/utils/modalDialog';
  import { isEditingField } from '$lib/utils/shortcuts';
  import { w } from '../messages';
  import { workPhase } from '../phase';
  import { pipesShown } from '../pipes/pipeTool';
  import { PIPE_COLORS } from '../pipes/pipes';
  import { FACADES, sectionWay } from './section';
  import { pipeFacts, pipeLabels, pipeTable, type PipeText, type PipeWords } from './sectionPipes';
  import { sectionSheet, sheetSvg, withPipeTable, type Shape } from './sectionSheet';
  import { pullRoof } from '../roof/roofPull';
  import { changeSection, deleteSection, facadeOf, openSection, sectionDrawing, sectionFloors, sectionFurniture, sectionHover, showFacade, showSection, showWay } from './sectionTool';

  let wide = $state(0), high = $state(0), zoom = $state(1), failed = $state(false);

  const line = $derived($openSection), drawing = $derived($sectionDrawing), lines = $derived($currentProject?.sections ?? []), side = $derived(facadeOf(line?.id ?? null));
  const local = (text: string) => $locale === 'fr' ? text.replace(/(\d)\.(\d)/g, '$1,$2') : text;
  const measures = $derived.by(() => {
    const units = $projectSettings.units, length = (cm: number) => local(formatLength(cm, units));
    // Heights are written in metres with two decimals, as on every section.
    const level = (cm: number) => (Math.abs(cm) < 0.5 ? '±' : cm > 0 ? '+' : '−') + (units === 'metric' ? local((Math.abs(cm) / 100).toFixed(2)) : length(Math.abs(cm)));
    return { length, level };
  });
  const empty = $derived(!drawing || (!drawing.cut.length && !drawing.seen.length));
  const facts = $derived(pipeFacts($sectionFloors)), inView = $derived(new Set(drawing?.pipes.map(pipe => pipe.id)));
  const text = $derived<PipeText>({
    words: new Proxy({}, { get: (_, key: Parameters<typeof $w>[0]) => $w(key) }) as PipeWords, length: measures.length,
    percent: value => `${local(value.toFixed(1)).replace(/[.,]0$/, '')} %`, fixture: id => furnitureName(id, $locale),
  });
  const shownFacts = $derived(facts.filter(fact => inView.has(fact.id)));
  const table = $derived(pipeTable(shownFacts, text)), plumbing = $derived({ labels: pipeLabels(shownFacts, text), fixture: text.fixture });
  /** On screen a "millimetre" is about four pixels, whatever the size of the house; it settles in a few rounds because the marks take room too. */
  const made = $derived.by(() => {
    if (!drawing || empty || wide < 50 || high < 50) return null;
    let mm = 5, { box } = sectionSheet(drawing, mm, measures);
    for (let i = 0; i < 6; i++) {
      // Enlarged, the letters keep their size and the numbers of the pipes come apart.
      mm = 4.4 * Math.max((box.right - box.left) / wide, (box.top - box.bottom) / high) / zoom;
      ({ box } = sectionSheet(drawing, mm, measures));
    }
    return { mm, sheet: sectionSheet(drawing, mm, measures, plumbing) };
  });
  const sheet = $derived(made?.sheet ?? null), mm = $derived(made?.mm ?? 1);
  const svg = $derived(sheet && sheetSvg(sheet, 2.5 * mm));
  const scale = $derived(svg ? Math.min(wide / svg.width, high / svg.height) * zoom : 1);

  /** The same thing under the pointer, here and on the plan; else what is selected. */
  const lit = $derived.by(() => {
    const id = $sectionHover ?? $selectedElementId;
    return id && sheet ? sheet.shapes.flatMap((shape): Shape[] => shape.id !== id || shape.type === 'text' ? []
      : [{ ...shape, stroke: '#2563eb', width: Math.max(shape.width ?? 0, 0) + 0.6 * mm, ...shape.type === 'path' && !shape.closed ? { opacity: 0.55, dash: undefined } : { fill: 'rgba(37,99,235,0.22)' } }]) : [];
  });
  const litSvg = $derived(sheet && lit.length ? sheetSvg({ shapes: lit, box: sheet.box }).inner : '');
  const elementUnder = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-el]')?.dataset.el ?? null;

  const floors = $derived($currentProject ? floorsOfBuilding($currentProject, $currentProject.activeFloorId) : []);
  const way = $derived(line && !side ? sectionWay(line, floors) : null);
  /** The two ready-made sections have their buttons; any other line is named here. */
  const others = $derived.by(() => {
    const found = new Set<string>();
    return lines.filter(item => { const at = sectionWay(item, floors); if (!at || found.has(at) || $viewOnly) return true; found.add(at); return false; });
  });
  /** A few words on what the pointer is on. */
  const caption = $derived.by(() => {
    const id = $sectionHover;
    if (!id) return '';
    const row = table.rows.find(item => item.id === id);
    if (row) return row.cells.map((cell, i) => cell && (i === 0 ? `${cell}` : `${table.header[i]} ${cell}`)).filter(Boolean).slice(1).join(' · ').replace(`${table.header[1]} `, '');
    for (const floor of $sectionFloors) {
      const wall = floor.walls.find(item => item.id === id), door = floor.doors.find(item => item.id === id), window = floor.windows.find(item => item.id === id), item = floor.furniture.find(other => other.id === id), opening = door ?? window;
      const name = wall ? `${$w('wall')} ${measures.length(wall.thickness)}` : opening ? `${$w(door ? 'door' : 'window')} ${measures.length(opening.width)} × ${measures.length(opening.height)}`
        : item ? furnitureCaption(item, $currentProject, $locale) : floor.stairs?.some(other => other.id === id) ? $w('stair') : floor.columns?.some(other => other.id === id) ? $w('column') : '';
      if (name) return $sectionFloors.length > 1 ? `${name} · ${floor.name}` : name;
    }
    return '';
  });
  /** A click picks the thing on the plan too, on its own storey. */
  function pick(id: string | null) {
    const floor = id && $sectionFloors.find(item => [item.walls, item.doors, item.windows, item.furniture, item.stairs, item.columns, item.pipes].some(list => list?.some(other => other.id === id)));
    if (floor) setActiveFloor(floor.id);
    selectedElementIds.set(new Set()); selectedRoomId.set(null); selectedElementId.set(floor ? id : null);
  }
  /** A pinch on the trackpad enlarges the drawing, not the page. */
  function pinch(node: HTMLElement) {
    const onWheel = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom = Math.min(8, Math.max(1, zoom * Math.exp(-e.deltaY * 0.01))); };
    node.addEventListener('wheel', onWheel, { passive: false });
    return { destroy: () => node.removeEventListener('wheel', onWheel) };
  }

  const title = $derived(!line ? '' : side ? `${$w('facade')} ${$w(`facade_${side}`).toLowerCase()}` : `${$w('section')} ${line.name}-${line.name}`);
  const fileName = $derived(`${$currentProject?.name || 'plan'}-${title}-${$w($workPhase)}`.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}-]+/gu, '-'));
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
      if (kind === 'png') { save(await files.sectionPng(withPipeTable(sheet, table, mm)), 'png'); return; }
      const lang = languageTag($locale);
      save(files.sectionPdf(drawing, measures, {
        project: $currentProject?.name ?? '', title, state: $w($workPhase), date: new Date().toLocaleDateString(lang), note: $w('sectionPrintNote'), scale: n => $w('sectionScale').replace('{n}', String(n)), lang,
      }, plumbing, table).output('blob'), 'pdf');
    } catch (error) { console.error(error); failed = true; }
  }

  // The line is gone (deleted, undone, another plan): back to the plan.
  $effect(() => { if (!line) showSection(null); });
  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || $selectedTool !== 'select' || $selectedElementId || $selectedElementIds.size || $selectedRoomId || hasOpenModal() || isEditingField(e.target) || popupOwnsEscape(e.target)) return;
      e.preventDefault(); e.stopImmediatePropagation(); showSection(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  const button = 'rounded-md px-2 py-1 text-gray-700 hover:bg-gray-200';
  const choice = (on: boolean) => `whitespace-nowrap rounded-md px-2 py-1 font-semibold ${on ? 'bg-slate-700 text-white' : 'hover:bg-gray-200'}`;
</script>

{#if line}
  <div data-section-view class="pointer-events-none absolute inset-0 z-[25] text-xs text-gray-700">
    <div class="pointer-events-auto absolute inset-x-0 top-0 flex h-9 items-center gap-1 overflow-x-auto border-b border-gray-200 bg-slate-50 px-2">
      <button type="button" class="whitespace-nowrap rounded-md px-2 py-1 font-semibold text-blue-700 hover:bg-blue-50" onclick={() => showSection(null)}>‹ {$w('sectionBack')}</button>
      {#if !$viewOnly}<div role="group" aria-label={$w('sectionDraw')} class="flex gap-0.5 border-l border-gray-200 pl-2">
        <button type="button" aria-pressed={way === 'length' && !others.includes(line)} title={$w('sectionLengthHelp')} class={choice(way === 'length' && !others.includes(line))} onclick={() => showWay('length')}>{$w('sectionLength')}</button>
        <button type="button" aria-pressed={way === 'width' && !others.includes(line)} title={$w('sectionWidthHelp')} class={choice(way === 'width' && !others.includes(line))} onclick={() => showWay('width')}>{$w('sectionWidth')}</button>
      </div>{/if}
      <div role="group" aria-label={$w('facades')} class="flex items-center gap-0.5 border-l border-gray-200 pl-2">
        <span class="px-1 text-gray-500">{$w('facades')}</span>
        {#each FACADES as item (item)}<button type="button" aria-pressed={side === item} title={$w('facadeHelp').replace('{side}', $w(`side_${item}`))} class={choice(side === item)} onclick={() => showFacade(item)}>{$w(`facade_${item}`)}</button>{/each}
      </div>
      <div class="flex gap-0.5 border-l border-gray-200 pl-2">
        {#each others as item (item.id)}<button type="button" aria-pressed={item.id === line.id} class={choice(item.id === line.id)} onclick={() => showSection(item.id)}>{$w('section')} {item.name}</button>{/each}
        {#if !$viewOnly}<button type="button" aria-pressed={$selectedTool === 'section'} class="whitespace-nowrap {button} {$selectedTool === 'section' ? 'bg-blue-100' : ''}" onclick={() => selectedTool.set($selectedTool === 'section' ? 'select' : 'section')}>+ {$w('sectionNew')}</button>{/if}
      </div>
      <div class="flex-1"></div>
      {#if failed}<span role="alert" class="text-red-700">{$w('sectionFailed')}</span>{/if}
      <button type="button" class={button} disabled={empty} onclick={() => make('pdf')}>{$w('sectionPdf')}</button>
      <button type="button" class={button} disabled={empty} onclick={() => make('png')}>{$w('sectionImage')}</button>
      {#if !$viewOnly && !side}<button type="button" class="whitespace-nowrap rounded-md px-2 py-1 text-red-700 hover:bg-red-50" onclick={() => deleteSection(line.id)}>{$w('sectionDelete')}</button>{/if}
    </div>
    <section aria-label={title} class="pointer-events-auto absolute inset-x-0 bottom-0 top-1/2 flex flex-col bg-white max-md:border-t max-md:border-gray-200 md:left-[42%] md:top-9">
      <!-- Where the window is narrow, the bar with Before, Works and After lies over the top of the drawing. -->
      <div class="flex shrink-0 items-baseline gap-3 px-3 pt-2 md:max-xl:pt-20">
        <h2 class="m-0 whitespace-nowrap text-sm font-semibold text-slate-800">{title}</h2>
        <p class="m-0 text-[11px] text-gray-500">
          {#if drawing && !empty && !side && (!drawing.extent || drawing.guessedFloors)}{$w(drawing.extent ? 'sectionGuess' : 'sectionBeside')}{/if}
          {#if !side && drawing?.extent && facts.length > shownFacts.length}{$w('sectionHidden').replace('{n}', facts.filter(fact => !inView.has(fact.id)).map(fact => `${$w('pipeNumber')} ${fact.number}`).join(', '))}{/if}
        </p>
      </div>
      <div class="min-h-0 flex-1 px-3 py-1">
        <div class="h-full overflow-auto" bind:clientWidth={wide} bind:clientHeight={high} use:pinch>
          {#if svg}
            <!-- Everything it tells is also on the plan, where the keyboard reaches it. -->
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
            <svg role="img" aria-label={title} class="mx-auto block" width={svg.width * scale} height={svg.height * scale} viewBox={svg.viewBox}
              onpointermove={e => sectionHover.set(elementUnder(e))} onpointerleave={() => sectionHover.set(null)} onclick={e => pick(elementUnder(e))}>
              <!-- eslint-disable-next-line svelte/no-at-html-tags -- built from numbers, and text that sheetSvg escapes -->
              {@html svg.inner}<g pointer-events="none">{@html litSvg}</g>
              {#if !$viewOnly && sheet && drawing}{#each drawing.grips as grip (grip.roofId + grip.kind + (grip.low ?? ''))}
                <circle data-roof-grip={grip.kind} cx={grip.u - sheet.box.left} cy={sheet.box.top - grip.z} r={2.4 * mm} fill="#2563eb" stroke="#ffffff" stroke-width={0.6 * mm} class="cursor-ns-resize touch-none"
                  onpointerdown={e => pullRoof(e, grip, scale)}><title>{$w(grip.kind === 'eave' ? 'roofPullEave' : 'roofPullRidge')}</title></circle>
              {/each}{/if}
            </svg>
          {:else if empty}<p class="pt-10 text-center text-sm text-gray-500">{$w('sectionEmpty')}</p>{/if}
        </div>
      </div>
      {#if table.rows.length && !empty}
        <div class="max-h-[27%] shrink-0 overflow-auto border-t border-gray-200 px-3 py-1">
          <table aria-label={$w('pipesInSection')} class="w-full border-collapse whitespace-nowrap text-left text-[11px]">
            <thead class="sticky top-0 bg-white text-gray-500"><tr>{#each table.header as title, i (i)}<th scope="col" class="px-1.5 py-1 font-medium">{title}</th>{/each}</tr></thead>
            <tbody>{#each table.rows as row (row.id)}
              <tr class="cursor-pointer border-t border-gray-100 {$sectionHover === row.id || $selectedElementId === row.id ? 'bg-blue-50' : ''}" onpointerenter={() => sectionHover.set(row.id)} onpointerleave={() => sectionHover.set(null)} onclick={() => pick(row.id)}>
                {#each row.cells as cell, i (i)}<td class="px-1.5 py-1">{#if i === 0}<span class="inline-block min-w-4 rounded border bg-white px-1 text-center font-semibold" style="border-color:{PIPE_COLORS[row.fluid]}">{cell}</span>{:else}{cell}{/if}</td>{/each}
              </tr>{/each}</tbody>
          </table>
          {#each table.notes as note (note)}<p class="m-0 px-1.5 text-[11px] text-gray-500">{note}</p>{/each}
        </div>
      {/if}
      <div class="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-200 px-3 py-1">
        {#if !$viewOnly && !side}<button type="button" class={button} onclick={() => changeSection(line.id, { flipped: !line.flipped })}>⇄ {$w('sectionFlip')}</button>{/if}
        <label class="flex items-center gap-1.5"><input type="checkbox" bind:checked={$sectionFurniture} />{$w('sectionFurniture')}</label>
        {#if facts.length || !$pipesShown}<label class="flex items-center gap-1.5"><input type="checkbox" bind:checked={$pipesShown} />{$w('pipes')}</label>{/if}
        <div class="flex items-center gap-0.5">
          <button type="button" class={button} aria-label={$w('sectionZoomOut')} onclick={() => zoom = Math.max(1, zoom / 1.4)}>−</button>
          <button type="button" class={button} onclick={() => zoom = 1}>{$w('sectionFit')}</button>
          <button type="button" class={button} aria-label={$w('sectionZoomIn')} onclick={() => zoom = Math.min(8, zoom * 1.4)}>+</button>
        </div>
        <p aria-live="polite" class="m-0 min-w-0 flex-1 text-gray-500">
          {#if caption}<span class="font-medium text-gray-800">{caption}</span>
          {:else if !side && !$viewOnly}{$w('sectionHint')}{/if}
        </p>
      </div>
    </section>
  </div>
{/if}
