import { derived, get, writable } from 'svelte/store';
import type { PlanRoof, Point } from '$lib/models/types';
import { addRoof, beginUndoGroup, chooseTool, currentProject, endUndoGroup, raiseRoof, removeRoof, selectedElementId, selectedElementIds, selectedRoomId, selectedTool, setActiveFloor, updateRoof, viewMode } from '$lib/stores/project';
import { roofsShown } from '$lib/stores/roofView';
import { eavesHeight } from '$lib/utils/roofGeometry';
import { workPhase } from '../phase';
import { houseRoofs, levelsAt, openZones, type HouseRoof } from './houseRoofs';
import { coverShare, wholeHouse, type RoofZone } from './roofOutline';
import { newRoof } from './roofShapes';

/** Whether the bar that sets the roofs is open. */
export const roofOpen = writable(false);
/** The slab's gesture draws the outline of a roof instead. */
export const roofDraft = writable(false);
const chosenId = writable<string | null>(null);

const phase = () => get(workPhase) === 'before' ? 'before' as const : 'after' as const;

/** The roofs of the house in view, top storey first, and the one being set. */
export const roofList = derived([currentProject, workPhase], ([project, state]): HouseRoof[] => project ? houseRoofs(project, state === 'before' ? 'before' : 'after') : []);
export const chosenRoof = derived([roofList, chosenId], ([list, id]) => list.find(item => item.roof.id === id) ?? list[0] ?? null);
export const wallsWaiting = derived([currentProject, workPhase, roofList], ([project, state]) => project ? openZones(project, state === 'before' ? 'before' : 'after').length : 0);

selectedTool.subscribe(tool => { if (tool !== 'slab') roofDraft.set(false); });

export function chooseRoof(id: string): void {
  const item = get(roofList).find(entry => entry.roof.id === id);
  chosenId.set(id);
  if (item) setActiveFloor(item.floor.id);
}
function place(zone: RoofZone): void {
  setActiveFloor(zone.floor.id);
  chosenId.set(addRoof(zone.floor.id, newRoof(zone.points, zone.walls, zone.z)));
}
function show3d() { roofsShown.set(true); viewMode.set('3d'); }

/**
 * Open the bar. A house without a roof gets a usual one at once, over its largest part; one whose top storey came after
 * its roof has the roof brought up. In 3D, where a roof is seen.
 */
export function openRoof(): void {
  const project = get(currentProject);
  chooseTool('select');
  selectedElementId.set(null); selectedElementIds.set(new Set()); selectedRoomId.set(null);
  roofOpen.set(true);
  if (!project) return;
  const zones = openZones(project, phase()), list = get(roofList);
  if (!list.length) { if (!zones.length) return; place(zones[0]); show3d(); return; }
  const height = new Map(levelsAt(project, phase()).map(({ floor, elevation }) => [floor.id, elevation]));
  const higher = zones.find(zone => list.some(({ floor, roof }) => height.get(floor.id)! < height.get(zone.floor.id)! && coverShare(zone.points, roof.points) > 0.5));
  if (higher && raiseRoof(higher.floor.id)) setActiveFloor(higher.floor.id);
  const id = get(chosenId);
  chooseRoof(get(roofList).find(item => item.roof.id === id)?.roof.id ?? get(roofList)[0].roof.id);
  show3d();
}

/** One more roof: over the next part of the house without one, else drawn by hand. */
export function anotherRoof(): void {
  const project = get(currentProject), zone = project && openZones(project, phase())[0];
  if (zone) { place(zone); return; }
  drawRoof();
}
export function drawRoof(): void { viewMode.set('2d'); chooseTool('slab'); roofDraft.set(true); }

/** The outline drawn by hand is complete. */
export function finishRoofDraft(points: Point[]): void {
  const project = get(currentProject), floor = project && levelsAt(project, phase()).find(level => level.floor.id === project.activeFloorId)?.floor;
  chooseTool('select');
  if (!floor) return;
  chosenId.set(addRoof(floor.id, newRoof(points, points.map(() => false), eavesHeight(floor.walls) ?? 250)));
  roofOpen.set(true);
}

/** Change the roof being set. */
export function setRoofPlan(item: HouseRoof, updates: Partial<Omit<PlanRoof, 'id'>>): void {
  chosenId.set(updateRoof(item.floor.id, item.roof.id, updates));
}

/** One roof over the whole house, in the place of those that covered its parts. One Undo step. */
export function coverHouse(item: HouseRoof, points: Point[], edges: PlanRoof['edges']): void {
  beginUndoGroup();
  for (const { floor, roof } of get(roofList)) if (roof.id !== item.roof.id && coverShare(roof.points, points) > 0.5) removeRoof(floor.id, roof.id);
  setRoofPlan(item, { points, edges });
  endUndoGroup('Changed roof');
}

/** The outline of the whole house, for a roof that only covers a part of it; null when there is nothing to add. */
export function wholeOutline(item: HouseRoof | null): Point[] | null {
  const project = get(currentProject), levels = project ? levelsAt(project, phase()) : [], points = levels.length > 1 ? wholeHouse(levels) : null;
  const top = levels.length ? levels.reduce((best, level) => level.floor.walls.length && level.elevation > best.elevation ? level : best) : null;
  return item && points && top?.floor.id === item.floor.id && coverShare(points, item.roof.points) < 0.95 ? points : null;
}
