import type { Floor, PlanRoof, Project, Wall } from '$lib/models/types';
import { floorsOfBuilding } from '$lib/utils/buildings';
import { floorElevations } from '$lib/utils/floors';
import { floorAtPhase, type WorkStatus } from '../status';
import { roofShell, shellArea, type RoofShell } from './planRoof';
import { coverShare, risenWalls, roofZones, type RisenWall, type RoofZone } from './roofOutline';
import { legacyRoof, sameOutline } from './roofShapes';

/** The roofs of a house, on whatever storey they stand. Pure. */
type Phase = 'before' | 'after';
const LEGACY = 'roof:';
/** A roof written the older way (`floor.roof`) goes by the name of its storey until it is changed. */
export const isLegacyId = (id: string) => id.startsWith(LEGACY);
export const legacyIn = (floor: Floor, phase: Phase): PlanRoof | null => {
  const roof = legacyRoof(floorAtPhase(floor, phase));
  return roof && { id: LEGACY + floor.id, ...roof };
};

export interface HouseRoof { floor: Floor; roof: PlanRoof }
/** Every roof of the building as it stands in `phase`, top storey first. */
export function houseRoofs(project: Project, phase: Phase, floorId = project.activeFloorId): HouseRoof[] {
  return floorElevations(floorsOfBuilding(project, floorId)).sort((a, b) => b.elevation - a.elevation).flatMap(({ floor }) => {
    const old = legacyIn(floor, phase);
    return [...old ? [old] : [], ...floorAtPhase(floor, phase).roofs ?? []].map(roof => ({ floor, roof }));
  });
}

export const levelsAt = (project: Project, phase: Phase, floorId = project.activeFloorId) =>
  floorElevations(floorsOfBuilding(project, floorId)).map(({ floor, elevation }) => ({ floor: floorAtPhase(floor, phase), elevation }));

/** The parts of the house that have no roof yet, largest first. */
export function openZones(project: Project, phase: Phase): RoofZone[] {
  const levels = levelsAt(project, phase), roofs = houseRoofs(project, phase), height = (id: string) => levels.find(level => level.floor.id === id)?.elevation ?? 0;
  // A roof over the whole house covers its lower parts too.
  return roofZones(levels, roofs.map(({ floor, roof }) => ({ points: roof.points, elevation: height(floor.id) })));
}

const same = (a: PlanRoof, b: PlanRoof) => sameOutline(a.points, b.points) && a.edges.join() === b.edges.join() && a.pitch === b.pitch && a.z === b.z && a.lows?.join() === b.lows?.join() && a.overhang === b.overhang && a.style === b.style;

/** Roofs over the walls of `to` go up or down to it: a storey came on top, or the top one went. */
export function handRoofs(from: Floor, to: Floor, phase: Phase): void {
  const after = phase === 'after', walls = roofZones([{ floor: floorAtPhase(to, phase), elevation: 0 }]);
  const left: PlanRoof[] = [];
  for (const roof of from.roofs ?? []) {
    const gone = roof.work === 'demolish' || !walls.some(zone => coverShare(zone.points, roof.points) > 0.5);
    if (gone) { left.push(roof); continue; }
    const twin = after ? to.roofs?.find(other => other.work === 'demolish' && same(other, roof)) : undefined;
    if (after && !roof.work) left.push({ ...roof, id: `${roof.id}~was`, work: 'demolish' });
    if (twin) { delete twin.work; continue; }
    (to.roofs ??= []).push({ ...roof, ...after && { work: 'new' as const } });
  }
  if (from.roofs) from.roofs = left;
}

export interface ShownRoof extends RoofShell { id: string; work?: WorkStatus; walls: RisenWall[] }
/**
 * The roofs drawn on `floor` with the walls that go up to them. `levels` are the storeys shown around it, with their
 * heights: a roof over the whole house also closes the walls of the storeys below.
 */
export function shownRoofs(floor: Floor, levels: readonly { floor: Floor; elevation: number }[] = [{ floor, elevation: 0 }]): ShownRoof[] {
  const base = levels.find(level => level.floor.id === floor.id)?.elevation ?? 0;
  return (floor.roofs ?? []).map(roof => {
    const shell = roofShell(roof), standing = (walls: readonly Wall[]) => walls.filter(wall => roof.work === 'demolish' ? wall.work !== 'new' : wall.work !== 'demolish');
    const walls = shell.pieces.length ? levels.filter(level => level.elevation <= base + 1).flatMap(level => {
      const higher = levels.filter(other => other.elevation > level.elevation + 1).flatMap(other => standing(other.floor.walls).map(wall => ({ wall, floor: other.elevation - base })));
      return risenWalls(roof, shell.folds, shell.under, standing(level.floor.walls), level.elevation - base, higher);
    }) : [];
    return { id: roof.id, ...shell, ...roof.work && { work: roof.work }, walls };
  });
}

/** m² of covering as measured along the slopes. */
export const roofsArea = (floor: Floor, work?: WorkStatus) => (floor.roofs ?? []).filter(roof => !work || roof.work === work).reduce((sum, roof) => sum + shellArea(roofShell(roof)) / 1e4, 0);
