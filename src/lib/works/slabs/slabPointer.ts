import { get } from 'svelte/store';
import type { Point, Slab } from '$lib/models/types';
import { addSlab, beginUndoGroup, chooseTool, endUndoGroup, selectedElementId, selectedElementIds, selectedRoomId, updateSlab } from '$lib/stores/project';
import type { Editor2D } from '$lib/utils/editor2d/context';
import { applyTypedWallLength, magneticSnap, snapWallEndPoint, typedWallLengthCm } from '$lib/utils/editor2d/snapping';
import { SLAB_DEFAULTS, slabAt, slabOutlineArea, voidLevel } from './slabs';
import { finishRoofDraft, roofDraft } from '../roof/roofTool';
import { draftCorners, setDraftCorners, slabKind } from './slabTool';

const HANDLE_PX = 9, CLOSE = 20;
/** Smaller than this, in cm², is a slip of the hand. */
const MIN_AREA = 500;
const place = (p: Point): Point => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function stop(ed: Editor2D) { setDraftCorners([]); ed.wallStart = null; ed.wallSequenceFirst = null; ed.typedWallLength = ''; ed.markDirty(); }

function corner(ed: Editor2D, at: Point): void {
  const points = draftCorners(ed), next = place(at);
  if (points.length > 2 && far(next, points[0]) < CLOSE) { closeSlab(ed); return; }
  if (points.length && far(next, points[points.length - 1]) < 5) return;
  if (!points.length) { ed.wallSequenceFirst = next; ed.initialFitDone = true; } // a first element must not move the view under the pointer
  setDraftCorners([...points, next]);
  ed.wallStart = next; ed.typedWallLength = ''; ed.markDirty();
}

/** The outline is complete: the zone becomes a slab, selected so that its settings show. */
export function closeSlab(ed: Editor2D): void {
  const points = draftCorners(ed), kind = get(slabKind);
  if (points.length < 3 || slabOutlineArea(points) < MIN_AREA) return;
  stop(ed);
  if (get(roofDraft)) { finishRoofDraft(points); return; }
  const usual = SLAB_DEFAULTS[kind], id = addSlab({ kind, points, ...usual, ...kind === 'void' && { z: voidLevel(points, ed.currentFloor?.slabs) } });
  chooseTool('select');
  selectedRoomId.set(null); selectedElementIds.set(new Set()); selectedElementId.set(id);
}

/** A click with the slab tool, drawn like a chain of walls. `last` is the second press of a double-click: it closes the outline. */
export function pressSlabTool(ed: Editor2D, p: Point, last: boolean): void {
  if (!ed.currentFloor) return;
  if (last) { closeSlab(ed); return; }
  corner(ed, applyTypedWallLength(ed, snapWallEndPoint(ed, p)));
}

/** Keys while a slab is drawn. True when the key was used. */
export function slabKey(ed: Editor2D, e: KeyboardEvent): boolean {
  const points = draftCorners(ed);
  if (!points.length || e.ctrlKey || e.metaKey || e.altKey) return false;
  if (/^[0-9.,]$/.test(e.key)) ed.typedWallLength += e.key;
  else if (e.key === 'Escape') stop(ed);
  else if (e.key === 'Backspace' && ed.typedWallLength) ed.typedWallLength = ed.typedWallLength.slice(0, -1);
  else if (e.key === 'Backspace') {
    const rest = points.slice(0, -1);
    if (rest.length) { setDraftCorners(rest); ed.wallStart = rest[rest.length - 1]; } else stop(ed);
  } else if (e.key === 'Enter' && typedWallLengthCm(ed) !== null) corner(ed, applyTypedWallLength(ed, snapWallEndPoint(ed, ed.mousePos)));
  else if (e.key === 'Enter' || e.key.toLowerCase() === 'c') closeSlab(ed);
  else return false;
  e.preventDefault(); ed.markDirty();
  return true;
}

export const onSlab = (ed: Editor2D, p: Point) => !!slabAt(ed.currentFloor?.slabs, p);

const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const chosen = (ed: Editor2D) => ed.currentSelectedIds.size > 1 ? undefined : ed.currentFloor?.slabs?.find(slab => slab.id === ed.currentSelectedId);

/** Follow the pointer from a press; `at` gives the outline for a travel in cm. One Undo step. */
function drag(ed: Editor2D, e: MouseEvent, slab: Slab, at: (travel: Point) => Point[]) {
  let moving = false;
  const move = (event: MouseEvent) => {
    // Selecting opens the properties, which resizes the plan under the pointer: only the pointer's own travel counts.
    const travel = { x: (event.clientX - e.clientX) / ed.zoom, y: (event.clientY - e.clientY) / ed.zoom };
    if (!moving) {
      if (Math.hypot(travel.x, travel.y) * ed.zoom < 4) return;
      moving = true; beginUndoGroup();
    }
    updateSlab(slab.id, { points: at(travel) }); ed.markDirty();
  };
  const end = () => {
    window.removeEventListener('mousemove', move, true); window.removeEventListener('mouseup', end, true); window.removeEventListener('blur', end);
    if (moving) endUndoGroup('Changed slabs');
  };
  window.addEventListener('mousemove', move, true); window.addEventListener('mouseup', end, true); window.addEventListener('blur', end);
}

/** A press on a corner of the selected slab, or on the middle of a side, which becomes a new corner. */
export function pressSlabHandle(ed: Editor2D, e: MouseEvent, p: Point): boolean {
  const slab = chosen(ed), reach = HANDLE_PX / ed.zoom;
  if (!slab || e.ctrlKey || e.metaKey) return false;
  const start = slab.points.map(point => ({ ...point }));
  let index = start.findIndex(point => far(point, p) <= reach);
  if (index < 0) {
    const side = start.findIndex((point, i) => far(middle(point, start[(i + 1) % start.length]), p) <= reach);
    if (side < 0) return false;
    index = side + 1;
    start.splice(index, 0, middle(start[side], start[index % start.length]));
  }
  const grabbed = start[index];
  drag(ed, e, slab, travel => {
    const to = place(magneticSnap(ed, { x: grabbed.x + travel.x, y: grabbed.y + travel.y }));
    return start.map((point, i) => i === index ? to : point);
  });
  return true;
}

/** A press inside a slab: select it, or move it once it is selected. */
export function pressSlab(ed: Editor2D, e: MouseEvent, p: Point): boolean {
  const slab = slabAt(ed.currentFloor?.slabs, p);
  if (!slab) return false;
  const already = chosen(ed)?.id === slab.id;
  selectedElementIds.set(new Set()); selectedRoomId.set(null); selectedElementId.set(slab.id);
  if (!already) return true;
  const start = slab.points.map(point => ({ ...point }));
  drag(ed, e, slab, travel => {
    // The first corner lands where a corner would: on the grid, on a wall's end or on its line.
    const to = place(magneticSnap(ed, { x: start[0].x + travel.x, y: start[0].y + travel.y })), dx = to.x - start[0].x, dy = to.y - start[0].y;
    return start.map(point => ({ x: point.x + dx, y: point.y + dy }));
  });
  return true;
}
