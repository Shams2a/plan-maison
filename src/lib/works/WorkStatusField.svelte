<script lang="ts">
  import type { Wall } from '$lib/models/types';
  import { setWorkStatus } from '$lib/stores/project';
  import { WORK_COLORS, type WorkStatus } from './status';
  import { w, type WorkText } from './messages';

  /** `wall` is the wall an opening sits in: with a mark of its own, it decides for the opening. */
  type Labels = Record<'existing' | WorkStatus, WorkText>;
  let { item, wall, labels = { existing: 'existing', demolish: 'demolish', new: 'new' } }: { item: { id: string; work?: WorkStatus }; wall?: Wall; labels?: Labels } = $props();
  const follows = $derived(!!wall?.work);
  const shown = $derived(wall?.work ?? item.work ?? null);
  const choices = [[null, 'existing'], ['demolish', 'demolish'], ['new', 'new']] as const;
</script>

<fieldset disabled={follows} class="m-0 min-w-0 border-0 p-0" data-work-status>
  <legend class="text-xs text-gray-500 p-0 mb-1">{$w('status')}</legend>
  <div class="flex rounded-lg border border-gray-200 overflow-hidden {follows ? 'opacity-60' : ''}">
    {#each choices as [status, label] (label)}
      <button
        type="button" aria-pressed={shown === status}
        onclick={() => setWorkStatus(new Set([item.id]), status)}
        class="flex-1 px-1 py-1.5 text-xs border-r border-gray-200 last:border-r-0 {shown === status ? 'bg-slate-700 text-white font-semibold' : 'bg-white text-gray-600 hover:bg-gray-50'}"
      >{#if status}<span aria-hidden="true" class="inline-block w-2 h-2 rounded-sm mr-1" style="background:{WORK_COLORS[status].fill}"></span>{/if}{$w(labels[label])}</button>
    {/each}
  </div>
  {#if follows}<p class="mt-1 text-xs text-gray-500">{$w('followsWall')}</p>{/if}
</fieldset>
