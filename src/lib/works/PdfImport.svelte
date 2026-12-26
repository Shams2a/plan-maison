<script lang="ts">
  import { onDestroy } from 'svelte';
  import { pdfProgress, placePdfPage, resetPdfImport } from './planImport';
  import { w } from './messages';

  // What happens to a PDF being imported, over the plan it will land on.
  let page = $state(1);
  onDestroy(resetPdfImport);
</script>

{#if $pdfProgress.step !== 'idle'}
  <div class="absolute inset-x-0 top-24 z-[27] mx-auto w-max max-w-[calc(100%-1rem)] rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-700 shadow-lg">
    {#if $pdfProgress.step === 'reading'}
      <p role="status" class="m-0">{$w('pdfReading')}</p>
    {:else if $pdfProgress.step === 'choose'}
      <form class="flex flex-wrap items-center gap-2" onsubmit={(event) => { event.preventDefault(); void placePdfPage(page); }}>
        <label class="flex items-center gap-1">{$w('pdfPage')}
          <input type="number" min="1" max={$pdfProgress.pages} required bind:value={page} class="w-16 rounded border border-gray-300 px-1.5 py-1" /> / {$pdfProgress.pages}</label>
        <button type="submit" class="rounded bg-blue-600 px-2.5 py-1 text-white hover:bg-blue-700">{$w('pdfOpen')}</button>
        <button type="button" class="px-1 text-gray-600 underline" onclick={resetPdfImport}>{$w('pdfCancel')}</button>
      </form>
    {:else}
      <p role="alert" class="m-0 flex items-center gap-3 text-red-800">{$w('pdfFailed')}
        <button type="button" class="px-1 text-gray-600 underline" onclick={resetPdfImport}>{$w('close')}</button></p>
    {/if}
  </div>
{/if}
