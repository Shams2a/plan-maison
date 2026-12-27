import type { Floor, PlanRoof, Point, RoofEdge } from '$lib/models/types';
import { eavesHeight, ridgeAxis, roofFootprint } from '$lib/utils/roofGeometry';
import { pitchSlope, roofOf, SHED_HIGH_SIDE } from '$lib/utils/plotSite';
import { ringArea, ROOF_THICKNESS } from './planRoof';

/** The usual roofs, each one click: what they make of the edges of an outline. Pure. */
export type RoofPreset = 'gable' | 'hip' | 'shed' | 'flat' | 'halfHip' | 'mansard';
export const ROOF_PRESETS: readonly RoofPreset[] = ['gable', 'hip', 'shed', 'flat', 'halfHip', 'mansard'];
/** The usual slope in degrees when a shape is chosen that the current slope does not suit. */
const USUAL_PITCH: Record<RoofPreset, number> = { gable: 35, hip: 35, shed: 15, flat: 0, halfHip: 40, mansard: 70 };
export const USUAL_OVERHANG = 30;

const span = (points: readonly Point[], i: number) => { const p = points[i], q = points[(i + 1) % points.length]; return Math.hypot(q.x - p.x, q.y - p.y); };
/** Whether the outline turns outwards at each corner. */
function outwards(points: readonly Point[]): boolean[] {
  const turns = points.map((p, i) => { const a = points[(i + points.length - 1) % points.length], b = points[(i + 1) % points.length]; return (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x); });
  const way = Math.sign(turns.reduce((sum, turn) => sum + turn, 0));
  return turns.map(turn => turn * way > 0);
}

/** More of its rectangle missing than this makes an outline an L or a T, with a ridge for each wing. */
const RECESS = 0.15;
/** One ridge over an outline with small recesses, along its long side or across: only the outermost sides are low. Null where that does not suit. */
export function oneRidgeEdges(points: readonly Point[], across = false): RoofEdge[] | null {
  const sides = points.map((p, i) => { const q = points[(i + 1) % points.length], length = Math.hypot(q.x - p.x, q.y - p.y) || 1; return { length, dir: { x: (q.x - p.x) / length, y: (q.y - p.y) / length } }; });
  const { dir: ux } = sides.reduce((best, side) => side.length > best.length ? side : best), uy = { x: -ux.y, y: ux.x };
  const skew = (d: Point) => Math.min(Math.abs(d.x * ux.y - d.y * ux.x), Math.abs(d.x * uy.y - d.y * uy.x));
  if (sides.some(({ dir }) => skew(dir) > 0.03)) return null;
  const reach = (n: Point) => { const list = points.map(p => p.x * n.x + p.y * n.y); return [Math.min(...list), Math.max(...list)] as const; }, [x, y] = [reach(ux), reach(uy)];
  const wide = x[1] - x[0], deep = y[1] - y[0];
  if (ringArea(points) < wide * deep * (1 - RECESS)) return null;
  const n = (wide >= deep) !== across ? uy : ux, ends = n === uy ? y : x;
  return points.map((p, i): RoofEdge => { const q = points[(i + 1) % points.length], a = p.x * n.x + p.y * n.y, b = q.x * n.x + q.y * n.y; return ends.some(end => Math.abs(a - end) < 3 && Math.abs(b - end) < 3) ? 'eave' : 'gable'; });
}

/** The sides where the ridge ends: the short ones of a rectangle, the end of each wing of an L or a T. */
function ends(points: readonly Point[], walls: readonly boolean[]): boolean[] {
  const n = points.length, out = outwards(points);
  if (n === 4) {
    // Against the house, the ridge runs up to its wall.
    const held = walls.findIndex(Boolean), first = held >= 0 ? held % 2 : span(points, 0) + span(points, 2) < span(points, 1) + span(points, 3) ? 0 : 1;
    return points.map((_, i) => i % 2 === first);
  }
  return points.map((_, i) => out[i] && out[(i + 1) % n] && (!out[(i + n - 1) % n] || !out[(i + 2) % n]));
}

/** Across from the longest side that leans on the house, the side furthest out. */
function opposite(points: readonly Point[], walls: readonly boolean[]): number | null {
  const n = points.length, all = points.map((_, i) => i), held = all.filter(i => walls[i]).sort((a, b) => span(points, b) - span(points, a))[0];
  const dir = (i: number) => { const p = points[i], q = points[(i + 1) % n], length = span(points, i) || 1; return { x: (q.x - p.x) / length, y: (q.y - p.y) / length }; }, along = dir(held);
  const reach = (i: number) => Math.abs((points[i].x - points[held].x) * along.y - (points[i].y - points[held].y) * along.x);
  return all.filter(i => !walls[i] && dir(i).x * along.x + dir(i).y * along.y < -0.99).sort((a, b) => reach(b) - reach(a))[0] ?? null;
}

export function presetEdges(preset: RoofPreset, points: readonly Point[], current: readonly RoofEdge[] = []): RoofEdge[] {
  const walls = points.map((_, i) => current[i] === 'wall'), n = points.length;
  let gables = points.map(() => false);
  const single = n > 4 && !walls.some(Boolean) ? oneRidgeEdges(points) : null;
  if (single && (preset === 'gable' || preset === 'halfHip')) return single;
  if (preset === 'gable' || preset === 'halfHip') gables = ends(points, walls);
  else if (preset === 'shed') {
    // Down from the wall of the house, else to the longest side.
    const outer = single && [single, oneRidgeEdges(points, true)], held = walls.findIndex(Boolean), order = points.map((_, i) => i).filter(i => !walls[i] && (!outer || outer.some(edges => edges?.[i] === 'eave'))).sort((a, b) => span(points, b) - span(points, a));
    const low = held >= 0 && n === 4 && !walls[(held + 2) % 4] ? (held + 2) % 4 : held >= 0 ? opposite(points, walls) ?? order[0] ?? 0 : order[0] ?? 0;
    gables = points.map((_, i) => i !== low);
  }
  const edges = points.map((_, i): RoofEdge => walls[i] ? 'wall' : gables[i] ? 'gable' : 'eave');
  // A roof with nothing to rise from is no roof.
  return edges.includes('eave') ? edges : edges.map(edge => edge === 'wall' ? edge : 'eave');
}

const styleOf = (preset: RoofPreset) => preset === 'halfHip' || preset === 'mansard' ? preset : undefined;
/** Which of the usual roofs this is; null for one with edges of its own. */
export function presetOf(roof: PlanRoof): RoofPreset | null {
  if (roof.pitch < 0.5) return 'flat';
  const alike = (edges: readonly RoofEdge[]) => edges.length > 0 && edges.every((edge, i) => edge === roof.edges[i]);
  if (roof.style) return roof.style;
  const count = roof.edges.filter(edge => edge === 'eave').length, n = roof.points.length;
  if (!roof.edges.includes('gable')) return count > 1 || !roof.edges.includes('wall') ? 'hip' : 'shed';
  if (count === 1) return 'shed';
  const turned = n === 4 && roof.edges.every((edge, i) => edge === 'wall' || edge === roof.edges[(i + 2) % 4] || roof.edges[(i + 2) % 4] === 'wall');
  return turned || alike(presetEdges('gable', roof.points, roof.edges)) || (n > 4 && alike(oneRidgeEdges(roof.points, true) ?? [])) ? 'gable' : null;
}

export function withPreset(roof: PlanRoof, preset: RoofPreset): PlanRoof {
  const now = presetOf(roof), alike = now && USUAL_PITCH[now] === USUAL_PITCH[preset];
  const { style: _style, ...rest } = roof, style = styleOf(preset);
  return { ...rest, edges: presetEdges(preset, roof.points, roof.edges), pitch: alike ? roof.pitch : USUAL_PITCH[preset], ...style && { style } };
}

/** Whether the roof can be turned: a shed falls the other way, a gable roof on a rectangle has its ridge across. */
export const canTurn = (roof: PlanRoof) => { const preset = presetOf(roof); return preset === 'shed' || (preset === 'gable' || preset === 'halfHip') && (roof.points.length === 4 || !!oneRidgeEdges(roof.points)) && !roof.edges.includes('wall'); };
export function turnRoof(roof: PlanRoof): RoofEdge[] {
  const { edges } = roof, n = edges.length;
  if (n > 4 && presetOf(roof) !== 'shed') { const along = oneRidgeEdges(roof.points) ?? edges; return along.every((edge, i) => edge === edges[i]) ? oneRidgeEdges(roof.points, true) ?? edges : along; }
  if (presetOf(roof) !== 'shed') return edges.map((_, i) => edges[(i + n - 1) % n]);
  let next = edges.indexOf('eave');
  do next = (next + 1) % n; while (edges[next] === 'wall');
  return edges.map((edge, i) => edge === 'wall' ? edge : i === next ? 'eave' : 'gable');
}

/** A new roof over an outline: two slopes, or one that falls away from the house it leans on. */
export function newRoof(points: Point[], walls: readonly boolean[], z: number): Omit<PlanRoof, 'id'> {
  const lean = walls.some(Boolean), preset = lean ? 'shed' as const : 'gable' as const;
  return { points, edges: presetEdges(preset, points, walls.map(wall => wall ? 'wall' : 'eave')), pitch: USUAL_PITCH[preset], z, overhang: USUAL_OVERHANG };
}

/** The heights of the low edges, highest first. */
export const lowHeights = (roof: PlanRoof): number[] => [...new Set(roof.edges.flatMap((edge, i) => edge === 'eave' && roof.pitch >= 0.5 ? [roof.lows?.[i] ?? roof.z] : []))].sort((a, b) => b - a);
/** Low edges at heights of their own; `z` is the highest of them. */
export function withLows(roof: Omit<PlanRoof, 'id'>, lows: readonly number[]): Pick<PlanRoof, 'z' | 'lows'> {
  const used = lows.filter((_, i) => roof.edges[i] === 'eave'), z = used.length ? Math.max(...used) : roof.z;
  return { z, lows: used.some(low => z - low > 1) && roof.pitch >= 0.5 ? lows.map((low, i) => roof.edges[i] === 'eave' ? low : z) : undefined };
}
/** Move the low edges that are at one height. */
export const moveLow = (roof: PlanRoof, from: number, to: number) => roof.lows ? withLows(roof, roof.lows.map(low => Math.abs(low - from) < 0.5 ? to : low)) : { z: to, lows: undefined };

/** The roof an older plan has (`floor.roof`) as one with an outline: the same covering in the same place. Null without one. */
export function legacyRoof(floor: Floor): Omit<PlanRoof, 'id'> | null {
  const spec = roofOf(floor), rect = spec && roofFootprint(floor.walls), eaves = eavesHeight(floor.walls);
  if (!spec || !rect || eaves === null) return null;
  const { minX, minY, maxX, maxY } = rect, points = [{ x: minX, y: minY }, { x: maxX, y: minY }, { x: maxX, y: maxY }, { x: minX, y: maxY }];
  const alongX = ridgeAxis(spec, roofFootprint(floor.walls, spec.overhang)!) === 'x', slope = spec.shape === 'flat' ? 0 : pitchSlope(spec.pitch);
  const edges = points.map((_, i): RoofEdge => {
    if (spec.shape === 'gable' || spec.shape === 'halfHip') return (i % 2 === 0) === alongX ? 'eave' : 'gable';
    if (spec.shape === 'shed') return i === (SHED_HIGH_SIDE === 'min' ? alongX ? 2 : 1 : alongX ? 0 : 3) ? 'eave' : 'gable';
    return 'eave';
  });
  const style = spec.shape === 'halfHip' || spec.shape === 'mansard' ? spec.shape : undefined;
  return { points, edges, pitch: slope ? spec.pitch : 0, z: slope ? eaves + spec.overhang * slope - ROOF_THICKNESS : eaves, overhang: spec.overhang, ...style && { style } };
}

export const sameOutline = (a: readonly Point[], b: readonly Point[]) => a.length === b.length && a.every(p => b.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 1)) && Math.abs(ringArea(a) - ringArea(b)) < 100;
