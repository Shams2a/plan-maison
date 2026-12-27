<script lang="ts">
  import { locale } from '$lib/i18n';
  import type { Project } from '$lib/models/types';
  import { selectedElementId, setActiveFloor } from '$lib/stores/project';
  import { formatArea, formatLength, projectSettings } from '$lib/stores/settings';
  import { hasWorks } from './status';
  import { workQuantities, type WorkTotals } from './quantities';
  import { w } from './messages';
  import { pipeAlertList } from './pipes/pipeChecks';

  let { project, onClose }: { project: Project; onClose: () => void } = $props();
  let floorId = $state('');
  let copied = $state<'copied' | 'copyFailed' | null>(null);

  const result = $derived(workQuantities(project));
  const shown = $derived<WorkTotals>(result.floors.find(floor => floor.floorId === floorId) ?? result.totals);
  const alerts = $derived(pipeAlertList(project).filter(alert => !floorId || alert.floorId === floorId));
  const units = $derived($projectSettings.units);
  const area = (value: number | null) => value === null ? $w('unknown') : formatArea(value, units);
  const volume = (value: number) => `${value.toFixed(1)} m³`;
  const rows = $derived.by(() => {
    const { demolished: down, built: up, closed, cut, floorBefore, floorAfter } = shown;
    const list: [string, string][] = [];
    if (down.count) list.push([$w('wallsDown'), `${formatLength(down.length * 100, units)} · ${area(down.area)}`], [$w('rubble'), volume(down.volume)]);
    if (up.count) list.push([$w('wallsUp'), `${formatLength(up.length * 100, units)} · ${area(up.area)}`], [$w('faces'), area(up.faces)]);
    if (up.doors) list.push([$w('newDoors'), String(up.doors)]);
    if (up.windows) list.push([$w('newWindows'), String(up.windows)]);
    if (closed.count) list.push([$w('closed'), `${closed.count} · ${area(closed.area)}`]);
    if (cut.count) list.push([$w('cut'), `${cut.count} · ${area(cut.area)}`]);
    for (const key of ['stairs', 'columns'] as const) {
      if (shown[key].demolished) list.push([$w(`${key}Down`), String(shown[key].demolished)]);
      if (shown[key].built) list.push([$w(`${key}Up`), String(shown[key].built)]);
    }
    const { roof } = shown;
    if (roof.demolished) list.push([$w('roofDown'), area(roof.demolished)]);
    if (roof.built) list.push([$w('roofUp'), area(roof.built)]);
    for (const slab of shown.slabs) {
      const name = slab.kind === 'void' ? $w(({ new: 'slabVoidNew', demolish: 'slabVoidGone', existing: 'slabVoidKept' } as const)[slab.work])
        : `${$w(`slab_${slab.kind}`)} (${$w(`slab_${slab.build!}`).toLowerCase()}), ${$w(({ new: 'slabNew', demolish: 'slabGone', existing: 'slabKept' } as const)[slab.work])}`;
      list.push([name, `${area(slab.area)}${slab.volume === null ? '' : ` · ${slab.volume.toFixed(2)} m³`}`]);
    }
    for (const pipe of shown.pipes) list.push([`${$w(pipe.fluid)} Ø ${pipe.diameter}, ${$w(({ new: 'pipeLay', demolish: 'pipeRemove', existing: 'pipeKept' } as const)[pipe.work])}`, formatLength(pipe.length * 100, units)]);
    list.push([$w('floorBefore'), area(floorBefore)], [$w('floorAfter'), area(floorAfter)]);
    if (roof.before) list.push([$w('roofBefore'), area(roof.before)]);
    if (roof.after) list.push([$w('roofAfter'), area(roof.after)]);
    // The house formats use a point; French writes a comma.
    return $locale === 'fr' ? list.map(([name, value]): [string, string] => [name, value.replace(/(\d)\.(\d)/g, '$1,$2')]) : list;
  });

  function show(alert: { floorId: string; pipeId: string }) { setActiveFloor(alert.floorId); selectedElementId.set(alert.pipeId); }

  async function copy() {
    const text = [[$w('item'), $w('quantity')], ...rows].map(row => row.join('\t')).join('\n');
    try { await navigator.clipboard.writeText(text); copied = 'copied'; } catch { copied = 'copyFailed'; }
  }
</script>

<section aria-label={$w('quantities')} class="w-80 max-w-[calc(100vw-1rem)] rounded-xl border border-gray-200 bg-white p-3 text-xs text-gray-700 shadow-lg">
  <div class="mb-2 flex items-center gap-2">
    <h2 class="text-sm font-semibold">{$w('quantities')}</h2>
    {#if result.floors.length > 1}
      <select bind:value={floorId} aria-label={$w('allFloors')} class="ml-auto rounded border border-gray-200 px-1 py-0.5">
        <option value="">{$w('allFloors')}</option>
        {#each result.floors as floor (floor.floorId)}<option value={floor.floorId}>{floor.name}</option>{/each}
      </select>
    {/if}
    <button type="button" class="{result.floors.length > 1 ? '' : 'ml-auto'} px-1 text-gray-500 hover:text-gray-800" aria-label={$w('close')} onclick={onClose}>✕</button>
  </div>
  {#if !project.floors.some(hasWorks)}<p class="mb-2 text-gray-500">{$w('noWorks')}</p>{/if}
  <dl class="m-0">
    {#each rows as [name, value] (name)}
      <div class="flex justify-between gap-3 border-t border-gray-100 py-1.5"><dt>{name}</dt><dd class="m-0 whitespace-nowrap font-semibold tabular-nums">{value}</dd></div>
    {/each}
  </dl>
  {#if alerts.length}
    <div data-pipe-alerts class="mt-2 rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-amber-900">
      <p class="m-0 font-semibold">{$w('alerts')}</p>
      <ul class="m-0 list-none p-0">
        {#each alerts as alert, i (i)}<li><button type="button" class="py-0.5 text-left underline" onclick={() => show(alert)}>{$w('pipe')}, {$w(alert.fluid)} : {$w(`short_${alert.kind}`)}{result.floors.length > 1 && !floorId ? ` (${alert.floor})` : ''}</button></li>{/each}
      </ul>
    </div>
  {/if}
  <p class="my-2 text-gray-500">{$w('note')}</p>
  <button type="button" class="rounded border border-gray-200 px-2 py-1 hover:bg-gray-50" onclick={copy}>{$w('copy')}</button>
  <span role="status" class="ml-2">{copied ? $w(copied) : ''}</span>
</section>
