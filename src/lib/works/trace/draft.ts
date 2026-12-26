import type { Point } from '$lib/models/types';

/** A wall as it was read on a sheet, by the PDF reader or by an agent. Plan centimetres. */
export interface DraftWall { start: Point; end: Point; thickness?: number; height?: number; /** Draw it even where the sheet shows no wall. */ force?: boolean }
export interface DraftOpening {
  kind: 'door' | 'window';
  /** The two sides of the opening, on the wall. */
  from: Point; to: Point;
  type?: string; height?: number; sillHeight?: number;
  /** Where a door turns, and a point on the side its leaf opens to. */
  hinge?: Point; opensTowards?: Point;
}
export interface DraftRoom { name: string; at: Point }
export interface PlanDraft { walls: DraftWall[]; openings: DraftOpening[]; rooms: DraftRoom[] }

export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
export const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Where `p` falls on the line through `a` and `b`: `along` from `a`, `across` to its left-hand normal (-dy, dx). */
export function project(p: Point, a: Point, b: Point): { along: number; across: number; length: number } {
  const length = distance(a, b) || 1, ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
  return { along: (p.x - a.x) * ux + (p.y - a.y) * uy, across: -(p.x - a.x) * uy + (p.y - a.y) * ux, length };
}
/** The angle between two directions, 0 to 90 degrees. */
export function angleBetween(a: [Point, Point], b: [Point, Point]): number {
  const t = (s: [Point, Point]) => Math.atan2(s[1].y - s[0].y, s[1].x - s[0].x) * 180 / Math.PI;
  const d = Math.abs(t(a) - t(b)) % 180;
  return Math.min(d, 180 - d);
}
export function crossing(a: [Point, Point], b: [Point, Point]): Point | null {
  const dx = a[1].x - a[0].x, dy = a[1].y - a[0].y, ex = b[1].x - b[0].x, ey = b[1].y - b[0].y, det = dx * ey - dy * ex;
  if (Math.abs(det) < 1e-9) return null;
  const t = ((b[0].x - a[0].x) * ey - (b[0].y - a[0].y) * ex) / det;
  return { x: a[0].x + t * dx, y: a[0].y + t * dy };
}
