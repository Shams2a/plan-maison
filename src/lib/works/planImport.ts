import { get, writable } from 'svelte/store';
import type { BackgroundImage } from '$lib/models/types';
import { activeFloor, calibrationMode, calibrationPoints, placingFurnitureId, selectedTool, setBackgroundImage } from '$lib/stores/project';
import type { PdfPlan } from './pdfPlan';

/** Where a PDF import stands: `choose` while the user picks one of several pages. */
export type PdfProgress = { step: 'idle' | 'reading' | 'failed' } | { step: 'choose'; pages: number };
export const pdfProgress = writable<PdfProgress>({ step: 'idle' });

/** The file pickers of the Import buttons, offered again on an empty plan. Set while those buttons exist. */
export const importChoices = writable<{ plan: () => void; scan: () => void } | null>(null);

/** Set while a sheet that was just imported asks for one known distance; holds the image it asks about. */
export const askingScale = writable<string | null>(null);
/** Raised to have the canvas show the whole plan, once the image behind it is loaded. */
export const frameRequest = writable(0);

let plan: PdfPlan | null = null;
let run = 0;

function release() { plan?.close(); plan = null; }

export function resetPdfImport() { run++; release(); pdfProgress.set({ step: 'idle' }); }

/** One page is placed at once; of several, the user picks one. */
export async function openPdf(file: File) {
  const ticket = ++run;
  release(); pdfProgress.set({ step: 'reading' });
  try {
    const opened = await (await import('./pdfPlan')).openPdfPlan(file);
    if (ticket !== run) { opened.close(); return; }
    plan = opened;
    if (opened.pages === 1) await placePdfPage(1); else pdfProgress.set({ step: 'choose', pages: opened.pages });
  } catch { if (ticket === run) { release(); pdfProgress.set({ step: 'failed' }); } }
}

export async function placePdfPage(page: number) {
  if (!plan) return;
  const ticket = run;
  pdfProgress.set({ step: 'reading' });
  try {
    const { dataUrl, scale } = await plan.render(page);
    if (ticket !== run) return;
    release(); pdfProgress.set({ step: 'idle' });
    placeSheet(dataUrl, scale);
  } catch { if (ticket === run) { release(); pdfProgress.set({ step: 'failed' }); } }
}

/** Put a sheet behind the drawing, show all of it, then ask for a distance the user knows. */
export function placeSheet(dataUrl: string, scale: number) {
  const image: BackgroundImage = { dataUrl, position: { x: 0, y: 0 }, scale, opacity: 0.4, rotation: 0, locked: false };
  setBackgroundImage(image);
  if (get(activeFloor)?.backgroundImage?.dataUrl !== dataUrl) return; // refused, in Look for one
  placingFurnitureId.set(null);
  selectedTool.set('select');
  calibrationPoints.set([]);
  calibrationMode.set(true);
  askingScale.set(dataUrl);
  frameRequest.update(n => n + 1);
}

// The question goes away with the fit it belongs to: answered, cancelled, or left by changing floor or plan.
calibrationMode.subscribe(on => { if (!on) askingScale.set(null); });
