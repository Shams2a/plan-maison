import { derived, get, writable } from 'svelte/store';
import type { PlanRoof, Point } from '$lib/models/types';
import { addRoof, beginUndoGroup, chooseTool, currentProject, endUndoGroup, raiseRoof, removeRoof, selectedElementId, selectedElementIds, selectedRoomId, selectedTool, setActiveFloor, updateRoof, viewMode } from '$lib/stores/project';
import { roofsShown } from '$lib/stores/roofView';
import { viewOnly } from '$lib/stores/viewOnly';
import { eavesHeight } from '$lib/utils/roofGeometry';
import { workPhase } from '../phase';
import { houseRoofs, levelsAt, openZones, type HouseRoof } from './houseRoofs';
import { houseCover, openShare, stepped, zoneRoof, type Covering } from './roofLayout';
import { coverShare, wallTops, wholeHouse } from './roofOutline';
import { newRoof, withLows, type RoofPreset } from './roofShapes';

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
function place({ floor, roof }: Covering): void {
  setActiveFloor(floor.id);
  chosenId.set(addRoof(floor.id, roof));
}
/** Cover the whole house at once, in the place of the roofs over it. One Undo step. */
export function coverHouse(preset?: RoofPreset): void {
  const project = get(currentProject), levels = project ? levelsAt(project, phase()) : [], cover = houseCover(levels, preset);
  if (!cover.length) return;
  beginUndoGroup();
  for (const { floor, roof } of get(roofList)) if (cover.some(item => coverShare(roof.points, item.roof.points) > 0.5)) removeRoof(floor.id, roof.id);
  // The first one, the largest or the one over everything, is the one being set.
  for (const item of [...cover].reverse()) place(item);
  endUndoGroup('Changed roof');
}
function show3d() { roofsShown.set(true); viewMode.set('3d'); }

/**
 * Open the bar. A house without a roof gets a usual one at once, over all of its parts; one whose top storey came after
 * its roof has the roof brought up. In 3D, where a roof is seen.
 */
export function openRoof(): void {
  const project = get(currentProject);
  chooseTool('select');
  selectedElementId.set(null); selectedElementIds.set(new Set()); selectedRoomId.set(null);
  roofOpen.set(true);
  if (!project) return;
  const zones = openZones(project, phase()), list = get(roofList);
  if (!list.length) { if (!zones.length) return; coverHouse(); show3d(); return; }
  const height = new Map(levelsAt(project, phase()).map(({ floor, elevation }) => [floor.id, elevation]));
  const higher = zones.find(zone => list.some(({ floor, roof }) => height.get(floor.id)! < height.get(zone.floor.id)! && coverShare(zone.points, roof.points) > 0.5));
  if (higher && raiseRoof(higher.floor.id)) setActiveFloor(higher.floor.id);
  const id = get(chosenId);
  chooseRoof(get(roofList).find(item => item.roof.id === id)?.roof.id ?? get(roofList)[0].roof.id);
  show3d();
}

/** Open the bar on a roof that is there, and change nothing. */
export function editRoof(id?: string): void {
  if (get(viewOnly) || !get(roofList).length) return;
  chooseTool('select');
  selectedElementId.set(null); selectedElementIds.set(new Set()); selectedRoomId.set(null);
  chooseRoof(get(roofList).find(item => item.roof.id === id)?.roof.id ?? get(chosenRoof)!.roof.id);
  roofOpen.set(true);
}

/** One more roof: over the next part of the house without one, else drawn by hand. */
export function anotherRoof(): void {
  const project = get(currentProject), zone = project && openZones(project, phase())[0];
  if (project && zone) { place({ floor: zone.floor, roof: zoneRoof(zone, levelsAt(project, phase())) }); return; }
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

/** Change what stands at the sides. A side that becomes a low edge starts on the wall under it. */
export function setRoofEdges(item: HouseRoof, edges: PlanRoof['edges']): void {
  const project = get(currentProject), levels = project ? levelsAt(project, phase()) : [], base = levels.find(({ floor }) => floor.id === item.floor.id)?.elevation ?? 0, { roof } = item;
  const tops = wallTops(roof.points, levels.filter(({ elevation }) => elevation <= base + 1), base, roof.z);
  setRoofPlan(item, { edges, ...withLows({ ...roof, edges }, edges.map((edge, i) => edge === 'eave' && roof.edges[i] !== 'eave' ? tops[i] : roof.lows?.[i] ?? roof.z)) });
}

/** Part of the house has no roof: a storey was added or a wall moved since. */
export const uncovered = derived([currentProject, workPhase, roofList], ([project, state, list]) => {
  if (!project || !list.length) return false;
  const at = state === 'before' ? 'before' : 'after';
  return openShare(openZones(project, at), levelsAt(project, at)) > 0.05;
});
/** One roof covers a house whose storeys are not alike: another shape is another way to cover all of it. */
export function coversAll(item: HouseRoof): boolean {
  const project = get(currentProject), levels = project ? levelsAt(project, phase()) : [], points = stepped(levels) ? wholeHouse(levels) : null;
  return !!points && coverShare(points, item.roof.points) > 0.95;
}
/** The height of a storey above the ground floor: roofs are set in heights from there. */
export function storeyHeight(floorId: string): number {
  const project = get(currentProject);
  return project ? levelsAt(project, phase()).find(({ floor }) => floor.id === floorId)?.elevation ?? 0 : 0;
}
