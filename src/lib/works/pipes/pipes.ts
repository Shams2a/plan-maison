import type { Floor, Pipe, PipeFluid, PipePoint, Point, Wall } from '$lib/models/types';
import type { WorkStatus } from '../status';

/** A simple plumbing layer: where pipes run, not whether they are the right size. Everything here is pure. */
export const PIPE_FLUIDS: readonly PipeFluid[] = ['cold', 'hot', 'waste'];
export const PIPE_COLORS: Record<PipeFluid, string> = { cold: '#2563eb', hot: '#ef4444', waste: '#854d0e' };
/** Outside diameters in millimetres offered in the editor. A plan may hold any other. */
export const PIPE_DIAMETERS: Record<PipeFluid, readonly number[]> = {
  cold: [12, 14, 16, 18, 20, 22, 25, 26, 32], hot: [12, 14, 16, 18, 20, 22, 25, 26, 32], waste: [32, 40, 50, 75, 80, 100, 110, 125],
};
export const PIPE_DEFAULTS: Record<PipeFluid, { diameter: number; z: number }> = {
  cold: { diameter: 16, z: 15 }, hot: { diameter: 16, z: 20 }, waste: { diameter: 40, z: 8 },
};
/** Distance from the wall face in cm, one lane per fluid, so pipes along one wall stay apart. */
const LANE: Record<PipeFluid, number> = { cold: 4, hot: 9, waste: 16 };
/** Objects a pipe is usually drawn to: it catches their centre. */
export const FIXTURES: ReadonlySet<string> = new Set(['sink_k', 'sink_b', 'dishwasher', 'toilet', 'bathtub', 'shower', 'washer_dryer',
  'sym_water_supply', 'sym_drain', 'sym_water_heater', 'sym_washer_hookup']);

/** Developed length in cm, vertical parts included. */
export function pipeLength(pipe: Pick<Pipe, 'points'>): number {
  return pipe.points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - pipe.points[i].x, p.y - pipe.points[i].y, p.z - pipe.points[i].z), 0);
}
const samePlace = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 0.01;
export const isRiser = (pipe: Pick<Pipe, 'points'>) => pipe.points.every(p => samePlace(p, pipe.points[0]));

/** Closest place on the segment a-b in plan; `t` runs from 0 to 1. */
export function onSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  const x = a.x + dx * t, y = a.y + dy * t;
  return { x, y, t, distance: Math.hypot(p.x - x, p.y - y) };
}

/** The pipe under a point of the plan: a vertical one, which is a mere ring at the end of others, then the closest, and of equals the one drawn last. */
export function pipeAt(pipes: readonly Pipe[], p: Point, tolerance: number): Pipe | null {
  let best: Pipe | null = null, distance = Infinity;
  const riser = pipes.findLast(pipe => isRiser(pipe) && Math.hypot(pipe.points[0].x - p.x, pipe.points[0].y - p.y) <= tolerance + pipe.diameter / 20);
  if (riser) return riser;
  for (const pipe of pipes) for (let i = 1; i < pipe.points.length; i++) {
    const d = onSegment(p, pipe.points[i - 1], pipe.points[i]).distance;
    if (d <= tolerance + pipe.diameter / 20 && d <= distance) { best = pipe; distance = d; }
  }
  return best;
}

/** A place on another pipe of the same fluid, with its height there: a corner or an end first, then anywhere along. */
function joinPipe(pipes: readonly Pipe[], p: Point, z: number, reach: number): PipePoint | null {
  let corner: PipePoint | null = null, along: PipePoint | null = null, cornerAt = reach, alongAt = reach;
  for (const pipe of pipes) for (let i = 1; i < pipe.points.length; i++) {
    const a = pipe.points[i - 1], b = pipe.points[i];
    if (samePlace(a, b)) {
      // A vertical pipe is joined at the height the new one runs at.
      const d = Math.hypot(p.x - a.x, p.y - a.y);
      if (d <= cornerAt) { cornerAt = d; corner = { x: a.x, y: a.y, z: Math.max(Math.min(a.z, b.z), Math.min(Math.max(a.z, b.z), z)) }; }
      continue;
    }
    for (const end of [a, b]) { const d = Math.hypot(p.x - end.x, p.y - end.y); if (d < cornerAt) { cornerAt = d; corner = { ...end }; } }
    const near = onSegment(p, a, b);
    if (near.distance < alongAt) { alongAt = near.distance; along = { x: near.x, y: near.y, z: a.z + (b.z - a.z) * near.t }; }
  }
  return corner ?? along;
}

/** Keep a point next to the walls it is close to, on the side it is on. Two walls make a corner. */
function besideWalls(walls: readonly Wall[], p: Point, lane: number, reach: number, previous?: Point): Point | null {
  let at: Point | null = null;
  const held: { x: number; y: number }[] = [];
  const near = walls.filter(wall => !wall.curvePoint).map(wall => ({ wall, place: onSegment(p, wall.start, wall.end) }))
    .filter(({ wall, place }) => place.distance <= wall.thickness / 2 + lane + reach).sort((a, b) => a.place.distance - b.place.distance);
  for (const { wall } of near) {
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    if (!length || held.length === 2) continue;
    const n = { x: -(wall.end.y - wall.start.y) / length, y: (wall.end.x - wall.start.x) / length };
    if (held.some(other => Math.abs(other.x * n.y - other.y * n.x) < 0.5)) continue; // the same direction again
    const from: Point = at ?? p, off = (from.x - wall.start.x) * n.x + (from.y - wall.start.y) * n.y;
    const side = (p.x - wall.start.x) * n.x + (p.y - wall.start.y) * n.y < 0 ? -1 : 1, move = side * (wall.thickness / 2 + lane) - off;
    if (held.length) {
      // Slide along the first wall until the second is at its distance too.
      const along = { x: -held[0].y, y: held[0].x }, reachAlong = move / (along.x * n.x + along.y * n.y);
      at = { x: from.x + along.x * reachAlong, y: from.y + along.y * reachAlong };
    } else at = { x: from.x + n.x * move, y: from.y + n.y * move };
    held.push(n);
  }
  if (at && previous && held.length === 1) {
    // Opposite the previous point: go straight across.
    const n = held[0], d = (at.x - previous.x) * n.x + (at.y - previous.y) * n.y, foot = { x: previous.x + n.x * d, y: previous.y + n.y * d };
    if (Math.hypot(foot.x - at.x, foot.y - at.y) <= reach) return foot;
  }
  return at;
}

/** Where a click lands: on a pipe of the same fluid, here or `arriving` from the storey below, a fixture, beside a wall; null in the open. `reach` is in cm. */
export function snapPipe(floor: Floor, p: Point, fluid: PipeFluid, z: number, reach: number, previous?: Point, exceptId?: string, arriving: readonly { fluid: PipeFluid; at: PipePoint }[] = []): PipePoint | null {
  const riser = arriving.filter(item => item.fluid === fluid && Math.hypot(item.at.x - p.x, item.at.y - p.y) <= reach)[0];
  if (riser) return { x: riser.at.x, y: riser.at.y, z };
  const joined = joinPipe((floor.pipes ?? []).filter(pipe => pipe.fluid === fluid && pipe.id !== exceptId && pipe.work !== 'demolish'), p, z, reach);
  if (joined) return joined;
  const fixture = floor.furniture.filter(item => FIXTURES.has(item.catalogId))
    .map(item => ({ item, d: Math.hypot(item.position.x - p.x, item.position.y - p.y) })).filter(({ d }) => d <= reach).sort((a, b) => a.d - b.d)[0];
  if (fixture) return { x: fixture.item.position.x, y: fixture.item.position.y, z };
  const beside = besideWalls(floor.walls.filter(wall => wall.work !== 'demolish'), p, LANE[fluid], reach, previous);
  return beside && { ...beside, z };
}

/**
 * The bend between a fixture and the wall its pipe runs along: straight along the wall, then square to it. Null when the
 * run is already straight or touches no fixture.
 */
export function fixtureBend(floor: Floor, from: PipePoint, to: PipePoint): PipePoint | null {
  const isFixture = (p: Point) => floor.furniture.some(item => FIXTURES.has(item.catalogId) && Math.hypot(item.position.x - p.x, item.position.y - p.y) < 0.2);
  const atEnd = isFixture(to), fixture = atEnd ? to : isFixture(from) ? from : null, other = atEnd ? from : to;
  const wall = fixture && floor.walls.filter(item => !item.curvePoint)
    .map(item => ({ item, d: onSegment(fixture, item.start, item.end).distance })).sort((a, b) => a.d - b.d)[0]?.item;
  if (!fixture || !wall) return null;
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y), n = { x: -(wall.end.y - wall.start.y) / length, y: (wall.end.x - wall.start.x) / length };
  const away = (other.x - fixture.x) * n.x + (other.y - fixture.y) * n.y, along = (other.x - fixture.x) * n.y - (other.y - fixture.y) * n.x;
  if (!length || Math.abs(away) < 1 || Math.abs(along) < 1) return null;
  const round = (value: number) => Math.round(value * 10) / 10;
  return { x: round(fixture.x + n.x * away), y: round(fixture.y + n.y * away), z: from.z };
}

/** Share of the way from start to end at each point, measured on the plan. */
function shares(points: readonly PipePoint[]): number[] {
  const last = points.length - 1, run = [0];
  for (let i = 1; i <= last; i++) run.push(run[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  return run.map((value, i) => run[last] ? value / run[last] : i / last);
}
/** Whether the height changes evenly from one end to the other; a level pipe does. */
export function slopesEvenly(points: readonly PipePoint[]): boolean {
  const share = shares(points), first = points[0].z, rise = points.at(-1)!.z - first;
  return points.every((p, i) => Math.abs(p.z - (first + rise * share[i])) < 0.1);
}
/** The same way on the plan, at these heights at its ends and evenly between them. */
export function evenSlope(points: readonly PipePoint[], from: number, to: number): PipePoint[] {
  const share = shares(points), last = points.length - 1;
  return points.map((p, i) => ({ ...p, z: i === 0 ? from : i === last ? to : Math.round((from + (to - from) * share[i]) * 100) / 100 }));
}
/** Set the height of one end. A pipe that slopes evenly keeps doing so; any other keeps its inner heights. */
export function withEndHeight(points: readonly PipePoint[], end: 'start' | 'end', z: number): PipePoint[] {
  const last = points.length - 1;
  if (slopesEvenly(points)) return evenSlope(points, end === 'start' ? z : points[0].z, end === 'end' ? z : points[last].z);
  return points.map((p, i) => ({ ...p, ...i === (end === 'start' ? 0 : last) && { z } }));
}

export interface PipeQuantity { fluid: PipeFluid; diameter: number; work: WorkStatus | 'existing'; length: number }
/** Metres by fluid, diameter and works status. */
export function pipeQuantities(floors: readonly Pick<Floor, 'pipes'>[]): PipeQuantity[] {
  const rows = new Map<string, PipeQuantity>();
  for (const pipe of floors.flatMap(floor => floor.pipes ?? [])) {
    const work = pipe.work ?? 'existing', key = `${pipe.fluid}:${pipe.diameter}:${work}`;
    const row = rows.get(key) ?? { fluid: pipe.fluid, diameter: pipe.diameter, work, length: 0 };
    row.length += pipeLength(pipe) / 100;
    rows.set(key, row);
  }
  const order = ['new', 'demolish', 'existing'];
  return [...rows.values()].map(row => ({ ...row, length: Math.round(row.length * 100) / 100 }))
    .sort((a, b) => order.indexOf(a.work) - order.indexOf(b.work) || PIPE_FLUIDS.indexOf(a.fluid) - PIPE_FLUIDS.indexOf(b.fluid) || a.diameter - b.diameter);
}
