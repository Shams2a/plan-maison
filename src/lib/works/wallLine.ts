import type { Door, Floor, Point, Wall, Window } from '$lib/models/types';
import { getWallEndHeight, getWallStartHeight } from '$lib/models/types';

/** Straight walls compared along their line: what two states of a house have in common. Pure. */
export type Span = [number, number];
export type Opening = Door | Window;
/** Closer than this (cm) is the same place. */
export const NEAR = 0.5;

export const near = (a: number, b: number) => Math.abs(a - b) <= NEAR;
export const samePlace = (a: Point, b: Point) => near(a.x, b.x) && near(a.y, b.y);

/** Two walls built alike: one can be a part of the other. */
export function sameBuild(a: Wall, b: Wall): boolean {
  const flat = (wall: Wall) => near(getWallStartHeight(wall), getWallEndHeight(wall));
  return near(a.thickness, b.thickness) && flat(a) && flat(b) && near(getWallStartHeight(a), getWallStartHeight(b));
}

/** The line a straight wall is on, as an origin and a direction; null for a curved or a tiny wall. */
export function lineOf(wall: Wall): { from: Point; dir: Point; length: number } | null {
  const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy);
  return wall.curvePoint || length < 1 ? null : { from: wall.start, dir: { x: dx / length, y: dy / length }, length };
}

/** Where `wall` lies along the line of `base`, or null when it is on another line. */
export function spanOn(base: Wall, wall: Wall): Span | null {
  const line = lineOf(base);
  if (!line || !lineOf(wall)) return null;
  const at = (p: Point) => ({ u: (p.x - line.from.x) * line.dir.x + (p.y - line.from.y) * line.dir.y, v: (p.y - line.from.y) * line.dir.x - (p.x - line.from.x) * line.dir.y });
  const a = at(wall.start), b = at(wall.end);
  return near(a.v, 0) && near(b.v, 0) ? [Math.min(a.u, b.u), Math.max(a.u, b.u)] : null;
}

export function union(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, b] of [...spans].sort((p, q) => p[0] - q[0])) {
    const last = out.at(-1);
    if (last && a <= last[1] + NEAR) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}
export const sameSpans = (a: Span[], b: Span[]) => a.length === b.length && a.every((span, i) => near(span[0], b[i][0]) && near(span[1], b[i][1]));

/** The parts of `span` that `spans` cover. */
export function common(span: Span, spans: Span[]): Span[] {
  return union(spans).map(([a, b]): Span => [Math.max(a, span[0]), Math.min(b, span[1])]).filter(([a, b]) => b - a > NEAR);
}

/** The middle of an opening on the plan. */
export function openingPoint(opening: Opening, wall: Wall): Point {
  const t = opening.position, m = 1 - t, { start: a, end: b, curvePoint: c } = wall;
  const at = (k: 'x' | 'y') => c ? m * m * a[k] + 2 * m * t * c[k] + t * t * b[k] : a[k] + (b[k] - a[k]) * t;
  return { x: at('x'), y: at('y') };
}

/** The same hole in the same place, whichever wall object holds it. */
export function sameOpening(a: Opening, inA: Wall, b: Opening, inB: Wall): boolean {
  return a.type === b.type && near(a.width, b.width) && near(a.height, b.height) && samePlace(openingPoint(a, inA), openingPoint(b, inB))
    && near('sillHeight' in a ? a.sillHeight : 0, 'sillHeight' in b ? b.sillHeight : 0);
}

export const openingsOf = (floor: Pick<Floor, 'doors' | 'windows'>): Opening[] => [...floor.doors, ...floor.windows];
