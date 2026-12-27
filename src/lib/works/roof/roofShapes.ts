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

export function presetEdges(preset: RoofPreset, points: readonly Point[], current: readonly RoofEdge[] = []): RoofEdge[] {
  const walls = points.map((_, i) => current[i] === 'wall'), n = points.length;
  let gables = points.map(() => false);
  if (preset === 'gable' || preset === 'halfHip') gables = ends(points, walls);
  else if (preset === 'shed') {
    // Down from the wall of the house, else to the longest side.
    const held = walls.findIndex(Boolean), order = points.map((_, i) => i).filter(i => !walls[i]).sort((a, b) => span(points, b) - span(points, a));
    const low = held >= 0 && n === 4 && !walls[(held + 2) % 4] ? (held + 2) % 4 : order[0] ?? 0;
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
  const alike = (edges: readonly RoofEdge[]) => edges.every((edge, i) => edge === roof.edges[i]);
  if (roof.style) return roof.style;
  const count = roof.edges.filter(edge => edge === 'eave').length, n = roof.points.length;
  if (!roof.edges.includes('gable')) return count > 1 || !roof.edges.includes('wall') ? 'hip' : 'shed';
  if (count === 1) return 'shed';
  const turned = n === 4 && roof.edges.every((edge, i) => edge === 'wall' || edge === roof.edges[(i + 2) % 4] || roof.edges[(i + 2) % 4] === 'wall');
  return turned || alike(presetEdges('gable', roof.points, roof.edges)) ? 'gable' : null;
}

export function withPreset(roof: PlanRoof, preset: RoofPreset): PlanRoof {
  const now = presetOf(roof), alike = now && USUAL_PITCH[now] === USUAL_PITCH[preset];
  const { style: _style, ...rest } = roof, style = styleOf(preset);
  return { ...rest, edges: presetEdges(preset, roof.points, roof.edges), pitch: alike ? roof.pitch : USUAL_PITCH[preset], ...style && { style } };
}

/** Whether the roof can be turned: a shed falls the other way, a gable roof on a rectangle has its ridge across. */
export const canTurn = (roof: PlanRoof) => { const preset = presetOf(roof); return preset === 'shed' || (preset === 'gable' || preset === 'halfHip') && roof.points.length === 4 && !roof.edges.includes('wall'); };
export function turnRoof(roof: PlanRoof): RoofEdge[] {
  const { edges } = roof, n = edges.length;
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
