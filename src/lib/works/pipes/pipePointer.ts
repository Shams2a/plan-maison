import { get } from 'svelte/store';
import type { PipePoint, Point } from '$lib/models/types';
import { addPipe, beginUndoGroup, endUndoGroup, currentProject, selectedElementId, selectedElementIds, selectedRoomId, updatePipe } from '$lib/stores/project';
import type { Editor2D } from '$lib/utils/editor2d/context';
import { angleSnap } from '$lib/utils/editor2d/snapping';
import { workPhase } from '../phase';
import { floorAtPhase } from '../status';
import { drainSlope, slopeDrain } from './pipeChecks';
import { fixtureBend, pipeAt, snapPipe } from './pipes';
import { riserHeight } from './pipeStoreys';
import { arrivingPipes, nextPipe, pipeDraft, pipeOptions } from './pipeTool';

const SNAP_PX = 14, HIT_PX = 5, HANDLE_PX = 9;
const place = (point: Point) => ({ x: Math.round(point.x * 10) / 10, y: Math.round(point.y * 10) / 10 });

/** The points drawn so far on this floor. */
export const draftPoints = (ed: Editor2D): PipePoint[] => { const draft = get(pipeDraft); return draft && draft.floorId === ed.currentFloor?.id ? draft.points : []; };

/** Where the next click lands. */
export function pipeTarget(ed: Editor2D, p: Point): PipePoint {
  const { fluid, z: usual } = nextPipe(), previous = draftPoints(ed).at(-1), z = previous?.z ?? usual;
  const caught = ed.currentFloor && ed.currentSnapEnabled ? snapPipe(ed.currentFloor, p, fluid, z, SNAP_PX / ed.zoom, previous, undefined, get(arrivingPipes)) : null;
  if (caught) return { ...place(caught), z: caught.z };
  const free = { x: ed.snap(p.x), y: ed.snap(p.y) };
  return { ...place(previous ? angleSnap(ed, previous, free) : free), z };
}

/** What the next click adds: the place itself, after a bend when it is needed to reach a fixture squarely. */
export function pipeStep(ed: Editor2D, p: Point): PipePoint[] {
  const target = pipeTarget(ed, p), previous = draftPoints(ed).at(-1);
  const bend = previous && ed.currentFloor && ed.currentSnapEnabled ? fixtureBend(ed.currentFloor, previous, target) : null;
  return bend ? [bend, target] : [target];
}

/** A click with the pipe tool. `last` is the second press of a double-click: it ends the pipe. */
export function pressPipeTool(ed: Editor2D, p: Point, last: boolean): void {
  const floor = ed.currentFloor;
  if (!floor) return;
  if (last) { if (!get(pipeOptions).vertical) finishPipe(); return; }
  const step = pipeStep(ed, p), target = step.at(-1)!, { fluid, diameter } = nextPipe();
  ed.initialFitDone = true; // a first element must not move the view under the pointer
  if (get(pipeOptions).vertical) {
    addPipe({ fluid, diameter, points: [{ ...target, z: 0 }, { ...target, z: riserHeight(get(currentProject)!, floor.id, get(workPhase)) }] });
    return;
  }
  const points = draftPoints(ed), previous = points.at(-1);
  if (previous && Math.hypot(previous.x - target.x, previous.y - target.y) < 1) return;
  pipeDraft.set({ floorId: floor.id, points: [...points, ...step] });
}

/** Keep what is drawn; one point alone is not a pipe. A drain drawn level gets the usual slope. */
export function finishPipe(): void {
  const draft = get(pipeDraft);
  pipeDraft.set(null);
  if (!draft || draft.points.length < 2) return;
  const { fluid, diameter } = nextPipe(), floor = get(currentProject)?.floors.find(item => item.id === draft.floorId), pipe = { fluid, diameter, points: draft.points };
  if (fluid === 'waste' && floor && drainSlope(pipe) === 0) pipe.points = slopeDrain(floorAtPhase(floor, get(workPhase) === 'before' ? 'before' : 'after'), { id: '', ...pipe });
  addPipe(pipe, draft.floorId);
}

/** Keys while a pipe is being drawn. True when the key was used. */
export function pipeKey(ed: Editor2D, e: KeyboardEvent): boolean {
  const points = draftPoints(ed);
  if (ed.currentTool !== 'pipe' || !points.length || e.ctrlKey || e.metaKey) return false;
  if (e.key === 'Escape' || (e.key === 'Enter' && !ed.keyCursorOn)) finishPipe();
  else if (e.key === 'Backspace') pipeDraft.set(points.length > 1 ? { floorId: ed.currentFloor!.id, points: points.slice(0, -1) } : null);
  else return false;
  e.preventDefault(); ed.markDirty();
  return true;
}

/** Whether a place is on a pipe, so a double-click there does not reach the room or wall behind. */
export const onPipe = (ed: Editor2D, p: Point) => !!pipeAt(ed.currentFloor?.pipes ?? [], p, HIT_PX / ed.zoom);

/** A press with the Select tool: pick a pipe, then drag it or, on a selected one, a corner. True when it was on a pipe. */
export function pressPipe(ed: Editor2D, e: MouseEvent, p: Point): boolean {
  const pipes = ed.currentFloor?.pipes;
  if (!pipes?.length || e.ctrlKey || e.metaKey || ed.currentSelectedIds.size > 1) return false;
  const selected = pipes.find(pipe => pipe.id === ed.currentSelectedId);
  const corner = selected ? selected.points.findIndex(point => Math.hypot(point.x - p.x, point.y - p.y) <= HANDLE_PX / ed.zoom) : -1;
  const pipe = corner >= 0 ? selected! : pipeAt(pipes, p, HIT_PX / ed.zoom);
  if (!pipe) return false;
  selectedElementIds.set(new Set()); selectedRoomId.set(null); selectedElementId.set(pipe.id);

  const start = pipe.points.map(point => ({ ...point })), grabbed = start[Math.max(corner, 0)], floor = ed.currentFloor!;
  // Both ends of a vertical pipe are one place on the plan, and move together.
  const together = (point: Point) => corner >= 0 && Math.hypot(point.x - grabbed.x, point.y - grabbed.y) < 0.01;
  let moving = false;
  const move = (event: MouseEvent) => {
    // Selecting opens the properties, which resizes the plan under the pointer: only the pointer's own travel counts.
    const dx = (event.clientX - e.clientX) / ed.zoom, dy = (event.clientY - e.clientY) / ed.zoom;
    if (!moving) {
      if (Math.hypot(dx, dy) * ed.zoom < 4) return;
      moving = true; beginUndoGroup();
    }
    let points: PipePoint[];
    if (corner >= 0) {
      const wanted = { x: grabbed.x + dx, y: grabbed.y + dy };
      const to = place((ed.currentSnapEnabled && snapPipe(floor, wanted, pipe.fluid, grabbed.z, SNAP_PX / ed.zoom, undefined, pipe.id, get(arrivingPipes))) || { x: ed.snap(wanted.x), y: ed.snap(wanted.y) });
      points = start.map(point => together(point) ? { ...point, ...to } : point);
    } else points = start.map(point => ({ ...point, ...place({ x: point.x + dx, y: point.y + dy }) }));
    updatePipe(pipe.id, { points }); ed.markDirty();
  };
  const end = () => {
    window.removeEventListener('mousemove', move, true); window.removeEventListener('mouseup', end, true); window.removeEventListener('blur', end);
    if (moving) endUndoGroup('Changed pipes');
  };
  window.addEventListener('mousemove', move, true); window.addEventListener('mouseup', end, true); window.addEventListener('blur', end);
  return true;
}
