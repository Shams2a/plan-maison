import { getWallEndHeight, getWallStartHeight, type Floor, type PlanRoof, type Point } from '$lib/models/types';
import { ringArea, ridgeHeight, roofShell } from './planRoof';
import { bearing, coverShare, roofZones, wallTops, wholeHouse, type RoofZone } from './roofOutline';
import { newRoof, oneRidgeEdges, presetEdges, withLows, withPreset, type RoofPreset } from './roofShapes';

/**
 * The roofs a whole house gets at once. Where a storey covers only a part of it, as a mezzanine does, one roof goes from the
 * walls of that storey down to those of the lower part. Where no slope does that, each part gets its own. Pure.
 */
interface Level { floor: Floor; elevation: number }
type BareRoof = Omit<PlanRoof, 'id'>;
export interface Covering { floor: Floor; roof: BareRoof }

/** Steeper than this, two roofs are better than one. */
const STEEPEST = 50;

/** The usual roof of a part of the house, its low edges on the walls that stand there. */
export function zoneRoof(zone: RoofZone, levels: readonly Level[], preset?: RoofPreset): BareRoof {
  const base = levels.find(({ floor }) => floor.id === zone.floor.id)?.elevation ?? 0, lean = zone.walls.some(Boolean), usual = newRoof(zone.points, zone.walls, zone.z);
  const shaped: BareRoof = preset && (!lean || preset === 'flat') ? withPreset({ ...usual, id: '' }, preset) : usual;
  const { id: _id, ...roof } = shaped as PlanRoof, own = levels.filter(({ elevation }) => elevation <= base + 1);
  const made: BareRoof = { ...roof, ...withLows(roof, wallTops(zone.points, own, base, zone.z)) };
  if (!lean || !made.pitch) return made;
  // Leaning on the house, it stays below the top of the wall it leans on.
  const held = wallTops(zone.points, levels.filter(({ elevation }) => elevation > base + 1), base, Infinity), limit = Math.min(...held.filter((_, i) => zone.walls[i]));
  while (made.pitch > 5 && ridgeHeight(roofShell({ ...made, id: '' })) > limit) made.pitch -= 1;
  return made;
}

/** One roof over the whole house, or null where it would have to cut through the upper storey or be too steep. */
export function singleRoof(levels: readonly Level[], points: Point[], preset: RoofPreset): Covering | null {
  const stack = levels.filter(({ floor }) => bearing(floor.walls).length).sort((a, b) => a.elevation - b.elevation), top = stack.at(-1);
  if (!top) return null;
  const usual = withPreset({ id: '', ...newRoof(points, points.map(() => false), 0) }, preset), tops = wallTops(points, stack, top.elevation, 0);
  const shapes = preset === 'gable' || preset === 'halfHip' ? [oneRidgeEdges(points), oneRidgeEdges(points, true)].filter(edges => edges !== null)
    : preset === 'shed' ? points.map((_, i) => points.map((_, k) => k === i ? 'eave' as const : 'gable' as const)) : [];
  if (!shapes.length) shapes.push(presetEdges(preset, points));
  // What must stay under it: the walls of every storey but the lowest.
  const upper = stack.slice(1).flatMap(({ floor, elevation }) => bearing(floor.walls).flatMap(wall => [{ p: wall.start, z: elevation - top.elevation + getWallStartHeight(wall) }, { p: wall.end, z: elevation - top.elevation + getWallEndHeight(wall) }]));
  // One slope falls to the lowest walls.
  const lowOf = (edges: PlanRoof['edges']) => Math.min(...tops.filter((_, i) => edges[i] === 'eave'));
  if (preset === 'shed') shapes.sort((a, b) => lowOf(a) - lowOf(b));
  let best: PlanRoof | null = null;
  for (const edges of shapes) {
    if (best && preset === 'shed' && lowOf(edges) > lowOf(best.edges) + 1) break;
    const { id: _id, ...bare } = usual, shape = { ...bare, edges }, roof: PlanRoof = { ...shape, ...withLows(shape, tops), id: '' };
    if (!roof.pitch && Math.max(...tops) - Math.min(...tops) > 5) continue;
    const limit = !roof.pitch || preset === 'mansard' ? roof.pitch : STEEPEST;
    for (let pitch = roof.pitch; pitch <= limit && (!best || pitch < best.pitch); pitch++) {
      const shell = roofShell({ ...roof, pitch });
      if (shell.problem) break;
      if (upper.every(({ p, z }) => (shell.under(p) ?? Infinity) > z - 5)) { best = { ...roof, pitch }; break; }
    }
  }
  if (!best) return null;
  const { id: _id, ...roof } = best;
  return { floor: top.floor, roof };
}

/** Whether a storey covers only a part of the house, so that a choice of roof concerns all of it. */
export const stepped = (levels: readonly Level[]) => new Set(roofZones(levels).map(zone => zone.floor.id)).size > 1;

/** Every roof the house needs. */
export function houseCover(levels: readonly Level[], preset: RoofPreset = 'gable'): Covering[] {
  const zones = roofZones(levels), points = stepped(levels) ? wholeHouse(levels) : null, one = points && singleRoof(levels, points, preset);
  if (!points || !one) return zones.map(zone => ({ floor: zone.floor, roof: zoneRoof(zone, levels, preset) }));
  return [one, ...zones.filter(zone => coverShare(zone.points, points) < 0.5).map(zone => ({ floor: zone.floor, roof: zoneRoof(zone, levels, preset) }))];
}

/** The share of the house that has no roof, by area. */
export function openShare(open: readonly RoofZone[], levels: readonly Level[]): number {
  const area = (zones: readonly RoofZone[]) => zones.reduce((sum, zone) => sum + ringArea(zone.points), 0);
  return area(open) / Math.max(1, area(roofZones(levels)));
}
