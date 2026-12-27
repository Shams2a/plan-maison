import { writable } from 'svelte/store';
import type { Point, SlabKind } from '$lib/models/types';
import type { Editor2D } from '$lib/utils/editor2d/context';

/** What the slab tool draws next. */
export const slabKind = writable<SlabKind>('ground');

/**
 * The corners drawn so far. The outline is drawn with the wall's own gesture (`wallStart`, typed lengths, angles), so
 * whatever ends a chain of walls ends the outline too: without a `wallStart` there is no draft.
 */
let drawn: Point[] = [];
export const draftCorners = (ed: Editor2D): Point[] => ed.currentTool === 'slab' && ed.wallStart ? drawn : [];
export const setDraftCorners = (points: Point[]) => { drawn = points; };

/** Corners the next one can catch or line up with, while a slab is drawn. */
export function slabCorners(ed: Editor2D): Point[] {
  if (ed.currentTool !== 'slab') return [];
  return [...draftCorners(ed).slice(0, -1), ...(ed.currentFloor?.slabs ?? []).flatMap(slab => slab.points)];
}
