import type { Door, Floor, Project, Wall, Window } from '$lib/models/types';
import { getWallEndHeight, getWallStartHeight } from '$lib/models/types';
import { resolveRoomGeometry } from '$lib/utils/roomDetection';
import { roomHoles } from '$lib/utils/roomNesting';
import { interiorRoomArea } from '$lib/utils/interiorArea';
import { wallPathProfile } from '$lib/utils/wallProfiles';
import { pipeQuantities, type PipeQuantity } from './pipes/pipes';
import { floorAtPhase, openingWork, projectAtPhase, type WorkPhase, type WorkStatus } from './status';
import { worksFloor } from './worksFloor';
import { hasRoofWorks } from './roof/roof';
import { roofArea, roofParts } from './roof/roofParts';
import { roofsArea } from './roof/houseRoofs';
import { slabQuantities, type SlabQuantity } from './slabs/slabs';
import { openingOutlines, slabOpenings } from '$lib/utils/stairOpenings';
import { floorsOfBuilding } from '$lib/utils/buildings';
import { overlapping } from '$lib/utils/polygonCut';

/** Metres, m² and m³. Wall areas are one face, openings taken off. */
export interface WallQuantities { count: number; length: number; area: number; volume: number; doors: number; windows: number }
export interface ObjectQuantities { demolished: number; built: number }
export interface OpeningQuantities { count: number; area: number }
export interface FloorQuantities {
  floorId: string; name: string;
  /** Walls to take down, with the doors and windows in them. */
  demolished: WallQuantities;
  /** Walls to build, with the doors and windows in them. `faces` is both sides: plaster and paint. */
  built: WallQuantities & { faces: number };
  /** In walls that stay: openings to wall up, and openings to cut. */
  closed: OpeningQuantities; cut: OpeningQuantities;
  /** Floor area between the wall faces; null when a room could not be measured. */
  floorBefore: number | null; floorAfter: number | null;
  roomsBefore: number; roomsAfter: number;
  /** Pieces, not measured. */
  stairs: ObjectQuantities; columns: ObjectQuantities;
  /** Covering of the roof in m², slopes measured along the slope: as it is, when finished, to take off and to build. */
  roof: { before: number; after: number; demolished: number; built: number };
  /** Metres of pipe by fluid, diameter in mm and works status, vertical parts included. */
  pipes: PipeQuantity[];
  /** Drawn slabs, and the voids to open or fill in. */
  slabs: SlabQuantity[];
}
export type WorkTotals = Omit<FloorQuantities, 'floorId' | 'name'>;
export interface WorkQuantities { units: 'metres'; floors: FloorQuantities[]; totals: WorkTotals }

const round = (value: number) => Math.round(value * 100) / 100;

function wallQuantities(floor: Floor, status: WorkStatus): WallQuantities {
  const total: WallQuantities = { count: 0, length: 0, area: 0, volume: 0, doors: 0, windows: 0 };
  for (const wall of floor.walls) {
    if (wall.work !== status) continue;
    const length = wallPathProfile(wall).length, height = (getWallStartHeight(wall) + getWallEndHeight(wall)) / 2;
    // An opening of the other status is not in this wall as it is built or taken down.
    const inWall = (items: (Door | Window)[]) => items.filter(item => item.wallId === wall.id && (!item.work || item.work === status));
    const doors = inWall(floor.doors), windows = inWall(floor.windows);
    const area = Math.max(0, length * height - [...doors, ...windows].reduce((sum, item) => sum + openingArea(item, wall), 0));
    total.count++; total.length += length / 100; total.area += area / 1e4; total.volume += area * wall.thickness / 1e6;
    total.doors += doors.length; total.windows += windows.length;
  }
  return total;
}

/** The hole in cm², cut off at the top of a lower wall. */
function openingArea(opening: Door | Window, wall: Wall): number {
  const height = (getWallStartHeight(wall) + getWallEndHeight(wall)) / 2, sill = 'sillHeight' in opening ? opening.sillHeight : 0;
  return opening.width * Math.max(0, Math.min(opening.height, height - sill));
}

const objects = (items: { work?: WorkStatus }[] = []): ObjectQuantities => ({
  demolished: items.filter(item => item.work === 'demolish').length, built: items.filter(item => item.work === 'new').length });

function openingQuantities(floor: Floor, status: WorkStatus): OpeningQuantities {
  const walls = new Map(floor.walls.map(wall => [wall.id, wall]));
  const items = [...floor.doors, ...floor.windows].filter(item => !walls.get(item.wallId)?.work && openingWork(item, walls) === status);
  return { count: items.length, area: items.reduce((sum, item) => sum + openingArea(item, walls.get(item.wallId)!) / 1e4, 0) };
}

/** Each storey as it stands before and after, with the openings of its stairs, to measure its slabs. */
function slabFloors(project: Project, floors: readonly Floor[]) {
  if (!floors.some(floor => floor.slabs?.length)) return [];
  const states = { before: projectAtPhase(project, 'before'), after: projectAtPhase(project, 'after') };
  const stairs = (state: 'before' | 'after', id: string) => slabOpenings(floorsOfBuilding(states[state], id), id).map(opening => opening.polygon);
  return floors.map(floor => ({ floor, before: states.before.floors.find(item => item.id === floor.id)!, after: states.after.floors.find(item => item.id === floor.id)!,
    stairs: { before: stairs('before', floor.id), after: stairs('after', floor.id) } }));
}

/** Between the wall faces, without the holes stairs and voids cut: the area the plan writes in each room. */
function floorArea(project: Project, floorId: string, phase: WorkPhase): { area: number | null; rooms: number } {
  const shown = projectAtPhase(project, phase), floor = shown.floors.find(item => item.id === floorId)!;
  const openings = openingOutlines(floorsOfBuilding(shown, floorId), floorId);
  const faces = resolveRoomGeometry(floor), holes = roomHoles(faces.map(face => face.polygon));
  let area: number | null = 0;
  faces.forEach((face, i) => {
    if (face.room.floorOpening || area === null) return;
    const inside = interiorRoomArea(face.polygon, holes[i], floor.walls, overlapping(face.polygon, openings));
    area = inside === null ? null : area + inside;
  });
  return { area, rooms: faces.length };
}

function roofQuantities(floor: Floor): FloorQuantities['roof'] {
  const area = (shown: Floor) => roofParts(shown).reduce((sum, part) => sum + roofArea(part.solid) / 1e4, 0);
  const before = area(floorAtPhase(floor, 'before')), after = area(floorAtPhase(floor, 'after')), changes = hasRoofWorks(floor);
  return { before: before + roofsArea(floorAtPhase(floor, 'before')), after: after + roofsArea(floorAtPhase(floor, 'after')),
    demolished: (changes ? before : 0) + roofsArea(floor, 'demolish'), built: (changes ? after : 0) + roofsArea(floor, 'new') };
}

function floorQuantities(project: Project, source: Floor): Omit<WorkTotals, 'pipes' | 'slabs'> {
  const floor = worksFloor(source), before = floorArea(project, floor.id, 'before'), after = floorArea(project, floor.id, 'after'), built = wallQuantities(floor, 'new');
  return {
    demolished: wallQuantities(floor, 'demolish'), built: { ...built, faces: built.area * 2 },
    closed: openingQuantities(floor, 'demolish'), cut: openingQuantities(floor, 'new'),
    floorBefore: before.area, floorAfter: after.area, roomsBefore: before.rooms, roomsAfter: after.rooms,
    stairs: objects(floor.stairs), columns: objects(floor.columns), roof: roofQuantities(source),
  };
}

/** Add two results field by field; an unknown area stays unknown. */
function add<T>(a: T, b: T): T {
  if (a === null || b === null) return null as T;
  if (typeof a === 'number') return (a + (b as number)) as T;
  return Object.fromEntries(Object.keys(a as object).map(key => [key, add((a as any)[key], (b as any)[key])])) as T;
}
function rounded<T>(value: T): T {
  if (typeof value === 'number') return round(value) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rounded(item)])) as T;
}

/** What the marked works amount to, per floor and in total. */
export function workQuantities(project: Project): WorkQuantities {
  const floors = project.floors.map(floor => ({ floor, totals: floorQuantities(project, floor) }));
  return {
    units: 'metres',
    floors: floors.map(({ floor, totals }) => ({ floorId: floor.id, name: floor.name, ...rounded(totals), pipes: pipeQuantities([floor]), slabs: slabQuantities(slabFloors(project, [floor])) })),
    totals: { ...rounded(floors.map(item => item.totals).reduce(add)), pipes: pipeQuantities(project.floors), slabs: slabQuantities(slabFloors(project, project.floors)) },
  };
}

/** The marked elements by floor, for an agent. An opening that goes or comes with its wall is listed with that status. */
export function listWorks(project: Project) {
  return project.floors.flatMap(floor => {
    const walls = new Map(floor.walls.map(wall => [wall.id, wall]));
    return [
      ...floor.walls.filter(wall => wall.work).map(wall => ({ floorId: floor.id, kind: 'wall', id: wall.id, work: wall.work! })),
      ...(['stairs', 'columns'] as const).flatMap(key => (floor[key] ?? []).filter(item => item.work).map(item => ({ floorId: floor.id, kind: key.slice(0, -1), id: item.id, work: item.work! }))),
      ...roofParts(floor).filter(part => part.work).map(part => ({ floorId: floor.id, kind: 'roof', id: floor.id, work: part.work! })),
      ...(floor.roofs ?? []).filter(roof => roof.work).map(roof => ({ floorId: floor.id, kind: 'roof', id: roof.id, work: roof.work! })),
      ...(floor.slabs ?? []).filter(slab => slab.work).map(slab => ({ floorId: floor.id, kind: slab.kind === 'void' ? 'void' : 'slab', id: slab.id, work: slab.work! })),
      ...(floor.pipes ?? []).filter(pipe => pipe.work).map(pipe => ({ floorId: floor.id, kind: 'pipe', id: pipe.id, work: pipe.work! })),
      ...(['doors', 'windows'] as const).flatMap(key => (floor[key] as (Door | Window)[]).flatMap(item => {
        const work = openingWork(item, walls);
        return work ? [{ floorId: floor.id, kind: key.slice(0, -1), id: item.id, wallId: item.wallId, work }] : [];
      })),
    ];
  });
}
