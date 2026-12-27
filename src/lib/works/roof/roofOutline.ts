import { getWallEndHeight, getWallStartHeight, type Floor, type PlanRoof, type Point, type Wall } from '$lib/models/types';
import { cutArea } from '$lib/utils/polygonCut';
import { wallPathSpans } from '$lib/utils/wallProfiles';
import { eavesHeight } from '$lib/utils/roofGeometry';
import { insideOutline } from '../slabs/slabs';
import { ringArea } from './planRoof';

/**
 * What the walls of a house ask to be covered. On every storey that is the inside of its outer walls less what a higher
 * storey stands on, so a house with a mezzanine floor or a lower extension gets an outline for each part. Pure.
 */
export interface RoofZone { floor: Floor; points: Point[]; /** Sides where a higher part of the house stands. */ walls: boolean[]; /** The top of the walls above the storey's floor. */ z: number }
interface Level { floor: Floor; elevation: number }

const SQUARE = 0.02;
/** Steps smaller than this (cm) between two storeys are drawing slips, not roofs. */
const SLIVER = 20;
/** Smaller than this, in cm², is not worth a roof. */
const SMALL = 15_000;

/** A wall lower than this is a garden wall, a parapet or the edge of a terrace: no roof stands on it. */
const LOW_WALL = 150;
export const bearing = (walls: readonly Wall[]) => walls.filter(wall => Math.max(getWallStartHeight(wall), getWallEndHeight(wall)) >= LOW_WALL);

interface Bar { from: Point; to: Point; half: number }
const barsOf = (walls: readonly Wall[]): Bar[] => walls.flatMap(wall => wallPathSpans(wall).map(({ start, end }) => ({ from: start, to: end, half: wall.thickness / 2 })))
  .filter(({ from, to }) => Math.hypot(to.x - from.x, to.y - from.y) >= 1);
const angleOf = ({ from, to }: Bar) => Math.atan2(to.y - from.y, to.x - from.x);

/** The direction most of the walls follow, between 0 and a quarter turn. */
function mainAngle(bars: readonly Bar[]): number {
  const long = [...bars].sort((a, b) => Math.hypot(b.to.x - b.from.x, b.to.y - b.from.y) - Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y))[0];
  return long ? angleOf(long) : 0;
}
const square = (bar: Bar, angle: number) => { const turn = Math.abs((angleOf(bar) - angle) % (Math.PI / 2)); return Math.min(turn, Math.PI / 2 - turn) < SQUARE; };

interface Box { x0: number; x1: number; y0: number; y1: number }
/** Straight walls as rectangles in the main direction, long enough to close their corners. */
function boxes(bars: readonly Bar[], turned: (p: Point) => Point): Box[] {
  const met = (p: Point, self: Bar) => Math.max(0, ...bars.filter(bar => bar !== self && [bar.from, bar.to].some(q => Math.hypot(p.x - q.x, p.y - q.y) < 3)).map(bar => bar.half));
  return bars.map(bar => {
    const a = turned(bar.from), b = turned(bar.to), level = Math.abs(b.x - a.x) > Math.abs(b.y - a.y), [low, high, atLow, atHigh] = (level ? a.x < b.x : a.y < b.y) ? [a, b, met(bar.from, bar), met(bar.to, bar)] : [b, a, met(bar.to, bar), met(bar.from, bar)];
    return level ? { x0: low.x - atLow, x1: high.x + atHigh, y0: Math.min(a.y, b.y) - bar.half, y1: Math.max(a.y, b.y) + bar.half }
      : { x0: Math.min(a.x, b.x) - bar.half, x1: Math.max(a.x, b.x) + bar.half, y0: low.y - atLow, y1: high.y + atHigh };
  });
}

function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y), half = (list: readonly Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const a = out[out.length - 2], b = out[out.length - 1];
        // A corner that is hardly one is left out.
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > Math.hypot(p.x - a.x, p.y - a.y)) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}
/** Around walls that are not all square to each other. */
function around(bars: readonly Bar[]): Point[] {
  return hull(bars.flatMap(({ from, to, half }) => {
    const length = Math.hypot(to.x - from.x, to.y - from.y), n = { x: -(to.y - from.y) / length * half, y: (to.x - from.x) / length * half };
    return [from, to].flatMap(p => [{ x: p.x + n.x, y: p.y + n.y }, { x: p.x - n.x, y: p.y - n.y }]);
  }));
}

/** Grid lines, those of the lower storey first; one that is nearly there already is not added. */
function gridLines(own: number[], above: number[]): number[] {
  const lines: number[] = [];
  for (const [values, gap] of [[own, 2], [above, SLIVER]] as const) for (const v of [...values].sort((a, b) => a - b)) if (!lines.some(line => Math.abs(line - v) < gap)) lines.push(v);
  return lines.sort((a, b) => a - b);
}
const nearest = (lines: readonly number[], v: number) => lines.reduce((best, line, i) => Math.abs(line - v) < Math.abs(lines[best] - v) ? i : best, 0);

/** The cells of a grid inside walls: what cannot be reached from outside without crossing one. */
function enclosed(list: readonly Box[], xs: readonly number[], ys: readonly number[]): boolean[][] {
  const w = xs.length - 1, h = ys.length - 1, wall = Array.from({ length: w }, () => Array<boolean>(h).fill(false)), out = Array.from({ length: w }, () => Array<boolean>(h).fill(false));
  for (const box of list) for (let i = nearest(xs, box.x0); i < nearest(xs, box.x1); i++) for (let j = nearest(ys, box.y0); j < nearest(ys, box.y1); j++) wall[i][j] = true;
  const queue: [number, number][] = [];
  const reach = (i: number, j: number) => { if (i >= 0 && j >= 0 && i < w && j < h && !wall[i][j] && !out[i][j]) { out[i][j] = true; queue.push([i, j]); } };
  for (let i = 0; i < w; i++) { reach(i, 0); reach(i, h - 1); }
  for (let j = 0; j < h; j++) { reach(0, j); reach(w - 1, j); }
  for (let cell = queue.pop(); cell; cell = queue.pop()) { const [i, j] = cell; reach(i + 1, j); reach(i - 1, j); reach(i, j + 1); reach(i, j - 1); }
  return out.map(column => column.map(reached => !reached));
}

/** The outer edge of each connected group of cells, corners only. */
function outlines(cells: boolean[][], xs: readonly number[], ys: readonly number[]): { points: Point[]; steps: { from: [number, number]; to: [number, number] }[] }[] {
  const at = (i: number, j: number) => cells[i]?.[j] ?? false, seen = new Set<string>(), found = [];
  for (let i = 0; i < cells.length; i++) for (let j = 0; j < cells[i].length; j++) {
    if (!cells[i][j] || seen.has(`${i},${j}`)) continue;
    const group = new Set<string>(), queue: [number, number][] = [[i, j]];
    for (let cell = queue.pop(); cell; cell = queue.pop()) {
      const [a, b] = cell, key = `${a},${b}`;
      if (!at(a, b) || group.has(key)) continue;
      group.add(key); seen.add(key); queue.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]);
    }
    const mine = (a: number, b: number) => group.has(`${a},${b}`);
    // Walk round with the group on the right hand, from its first corner at the top left.
    const start: [number, number] = [i, j], ring: [number, number][] = [];
    let [x, y] = start, dir = 0;
    const ways = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    const right = (px: number, py: number, d: number) => [mine(px, py), mine(px - 1, py), mine(px - 1, py - 1), mine(px, py - 1)][d], left = (px: number, py: number, d: number) => [mine(px, py - 1), mine(px, py), mine(px - 1, py), mine(px - 1, py - 1)][d];
    do {
      ring.push([x, y]); x += ways[dir][0]; y += ways[dir][1];
      if (left(x, y, dir)) dir = (dir + 3) % 4; else if (!right(x, y, dir)) dir = (dir + 1) % 4;
    } while (x !== start[0] || y !== start[1] || dir !== 0);
    const steps = ring.map((from, k) => ({ from, to: ring[(k + 1) % ring.length] }));
    found.push({ points: ring.map(([a, b]) => ({ x: xs[a], y: ys[b] })), steps });
  }
  return found;
}

/** An outline along the axes without steps too small to be meant: the longer neighbour carries on. */
function evened(points: Point[], walls: boolean[]): { points: Point[]; walls: boolean[] } {
  let list = points, held = walls;
  while (list.length > 4) {
    const n = list.length, length = (i: number) => { const p = list[i % n], q = list[(i + 1) % n]; return Math.hypot(q.x - p.x, q.y - p.y); };
    const k = list.reduce((best, _, i) => length(i) < length(best) ? i : best, 0);
    if (length(k) > SLIVER) break;
    const last = (k + n - 1) % n, next = (k + 1) % n, keep = length(last) >= length(next) ? last : next, upright = Math.abs(list[last].x - list[k].x) < 1e-6, line = upright ? list[keep].x : list[keep].y;
    const on = (p: Point): Point => upright ? { x: line, y: p.y } : { x: p.x, y: line }, moved = list.map((p, i) => i === last || i === (next + 1) % n ? on(p) : p), kind = held.map((wall, i) => i === last ? held[keep] : wall);
    const stays = (_: unknown, i: number) => i !== k && i !== next;
    list = moved.filter(stays); held = kind.filter(stays);
  }
  return { points: list, walls: held };
}

/**
 * The parts of the house to cover, largest first. `levels` are the storeys of one building with their heights; `done` are
 * the outlines of the roofs there already, with the height of their storey.
 */
export function roofZones(levels: readonly Level[], done: readonly { points: Point[]; elevation: number }[] = []): RoofZone[] {
  const sorted = levels.map(({ floor, elevation }) => ({ floor: { ...floor, walls: bearing(floor.walls) }, own: floor, elevation })).filter(({ floor }) => floor.walls.length).sort((a, b) => a.elevation - b.elevation);
  return sorted.flatMap(({ floor: { walls: standing }, own: floor, elevation }, k): RoofZone[] => {
    const covers = done.filter(item => item.elevation >= elevation - 1).map(item => item.points);
    const own = barsOf(standing), above = sorted.slice(k + 1).flatMap(level => barsOf(level.floor.walls)), z = eavesHeight(standing);
    if (!own.length || z === null) return [];
    const angle = mainAngle(own), c = Math.cos(angle), s = Math.sin(angle);
    const turned = (p: Point): Point => ({ x: p.x * c + p.y * s, y: p.y * c - p.x * s }), back = (p: Point): Point => ({ x: Math.round((p.x * c - p.y * s) * 10) / 10, y: Math.round((p.x * s + p.y * c) * 10) / 10 });
    const straight = own.filter(bar => square(bar, angle)), list = boxes(straight, turned), upper = boxes(above.filter(bar => square(bar, angle)), turned);
    const xs = gridLines(list.flatMap(box => [box.x0, box.x1]), [...upper.flatMap(box => [box.x0, box.x1]), ...covers.flat().map(p => turned(p).x)]), ys = gridLines(list.flatMap(box => [box.y0, box.y1]), [...upper.flatMap(box => [box.y0, box.y1]), ...covers.flat().map(p => turned(p).y)]);
    const mine = enclosed(list, xs, ys), taken = enclosed(upper, xs, ys);
    if (covers.length) taken.forEach((column, i) => column.forEach((held, j) => { const p = back({ x: (xs[i] + xs[i + 1]) / 2, y: (ys[j] + ys[j + 1]) / 2 }); column[j] = held || covers.some(ring => insideOutline(p, ring)); }));
    const at = (p: Point) => { const q = turned(p), i = xs.findIndex((x, n) => q.x >= x - 1 && q.x <= xs[n + 1] + 1), j = ys.findIndex((y, n) => q.y >= y - 1 && q.y <= ys[n + 1] + 1); return mine[i]?.[j] ?? false; };
    // A slanted partition changes nothing; a slanted or curved outer wall does.
    if (own.some(bar => !square(bar, angle) && !(at(bar.from) && at(bar.to))) || (own.length !== straight.length && !mine.flat().some(Boolean))) {
      const points = around(own);
      if (above.length && cutArea(points, [], [around(above)]) > ringArea(points) / 2 || covers.some(ring => coverShare(points, ring) > 0.5)) return [];
      return points.length > 2 ? [{ floor, points: points.map(({ x, y }) => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 })), walls: points.map(() => false), z }] : [];
    }
    return outlines(mine.map((column, i) => column.map((inside, j) => inside && !taken[i][j])), xs, ys).map(({ points, steps }) => {
      // A side stands against the house where the higher storey is right behind most of it.
      const sides = steps.map(({ from: [a, b], to: [i, j] }) => {
        const dx = Math.sign(i - a), dy = Math.sign(j - b), count = Math.max(Math.abs(i - a), Math.abs(j - b));
        const behind = dx ? taken[Math.min(a, i)]?.[dx > 0 ? b - 1 : b] : taken[dy > 0 ? a : a - 1]?.[Math.min(b, j)];
        return { behind: !!behind, count };
      });
      const corners = points.map((p, i) => i).filter(i => {
        const before = steps[(i + steps.length - 1) % steps.length], next = steps[i];
        return (before.to[0] - before.from[0]) * (next.to[1] - next.from[1]) - (before.to[1] - before.from[1]) * (next.to[0] - next.from[0]) !== 0;
      });
      const walls = corners.map((from, i) => {
        const to = corners[(i + 1) % corners.length];
        let held = 0, whole = 0;
        for (let n = from; n !== to; n = (n + 1) % steps.length) {
          const p = points[n], q = points[(n + 1) % points.length], length = Math.hypot(q.x - p.x, q.y - p.y);
          whole += length; if (sides[n].behind) held += length;
        }
        return held > whole / 2;
      });
      const even = evened(corners.map(i => points[i]), walls);
      return { floor, points: even.points.map(back), walls: even.walls, z };
    }).filter(zone => ringArea(zone.points) > SMALL && Math.min(...zone.points.map((p, i) => { const q = zone.points[(i + 1) % zone.points.length]; return Math.hypot(q.x - p.x, q.y - p.y); })) > SLIVER);
  }).sort((a, b) => ringArea(b.points) - ringArea(a.points));
}

/** The whole house from above: every storey under one roof. */
export function wholeHouse(levels: readonly Level[]): Point[] | null {
  const walls = levels.flatMap(({ floor }) => bearing(floor.walls));
  return walls.length ? roofZones([{ floor: { ...levels[0].floor, walls }, elevation: 0 }])[0]?.points ?? null : null;
}

/** The share of a zone that a roof's outline covers. */
export const coverShare = (zone: readonly Point[], roof: readonly Point[]) => cutArea([...zone], [], [[...roof]]) / Math.max(1, ringArea(zone));

/** How high the walls under each side of an outline go, in the terms of a storey `base` cm up; `other` where none stands there. */
export function wallTops(points: readonly Point[], levels: readonly Level[], base: number, other: number): number[] {
  const down = [...levels].sort((a, b) => b.elevation - a.elevation);
  return points.map((p, i) => {
    const q = points[(i + 1) % points.length], length = Math.hypot(q.x - p.x, q.y - p.y) || 1, dir = { x: (q.x - p.x) / length, y: (q.y - p.y) / length };
    const found = down.map(({ floor, elevation }) => bearing(floor.walls).flatMap(wall => {
      const ends = [wall.start, wall.end].map(at => ({ along: (at.x - p.x) * dir.x + (at.y - p.y) * dir.y, off: Math.abs((at.x - p.x) * dir.y - (at.y - p.y) * dir.x) }));
      const under = Math.min(length, Math.max(ends[0].along, ends[1].along)) - Math.max(0, Math.min(ends[0].along, ends[1].along));
      return under > 1 && ends.every(({ off }) => off < wall.thickness / 2 + 15) ? [{ under, top: elevation - base + Math.max(getWallStartHeight(wall), getWallEndHeight(wall)) }] : [];
    }).sort((a, b) => b.under - a.under));
    // The highest storey that stands under most of the side.
    return (found.find(list => list.reduce((sum, { under }) => sum + under, 0) > length / 2) ?? found.findLast(list => list.length))?.[0].top ?? other;
  });
}

// ── Roofs go with their walls ─────────────────────────────────────────────────────────────────────

const FACE = 2;
interface Line { n: Point; at: number; dir: Point; moved?: boolean }
const facesOf = (wall: Wall): Line[] => {
  const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy);
  if (length < 1 || wall.curvePoint) return [];
  const n = { x: -dy / length, y: dx / length }, middle = n.x * wall.start.x + n.y * wall.start.y;
  return [-1, 1].map(side => ({ n, at: middle + side * wall.thickness / 2, dir: { x: dx / length, y: dy / length } }));
};

/** After an edit of the walls: the sides of a roof that stood on a wall's outer face still do, and its low edge on their top. True when a roof changed. */
export function followRoofs(floor: Floor, previous: Floor): boolean {
  if (!floor.roofs?.length) return false;
  const now = new Map(floor.walls.map(wall => [wall.id, wall])), key = (walls: readonly Wall[]) => JSON.stringify(walls.map(({ id, start, end, thickness, height, startHeight, endHeight }) => [id, start, end, thickness, height, startHeight, endHeight]));
  if (key(floor.walls) === key(previous.walls)) return false;
  const top = eavesHeight(bearing(previous.walls).filter(wall => wall.work !== 'demolish')), next = eavesHeight(bearing(floor.walls).filter(wall => wall.work !== 'demolish'));
  let changed = false;
  floor.roofs = floor.roofs.map(roof => {
    const before = previous.roofs?.find(item => item.id === roof.id);
    // A roof changed by the same edit is where the edit put it.
    if (!before || roof.work === 'demolish' || JSON.stringify(before.points) !== JSON.stringify(roof.points)) return roof;
    const count = roof.points.length;
    const lines = roof.points.map((p, i): Line => {
      const q = roof.points[(i + 1) % count], length = Math.hypot(q.x - p.x, q.y - p.y) || 1, dir = { x: (q.x - p.x) / length, y: (q.y - p.y) / length }, n = { x: -dir.y, y: dir.x };
      const own: Line = { n, dir, at: n.x * p.x + n.y * p.y };
      for (const wall of previous.walls) {
        const moved = now.get(wall.id);
        if (!moved) continue;
        const face = facesOf(wall).findIndex(line => Math.abs(line.n.x * p.x + line.n.y * p.y - line.at) < FACE && Math.abs(line.n.x * q.x + line.n.y * q.y - line.at) < FACE);
        // The part of the side this wall stands under.
        const along = [wall.start, wall.end].map(at => (at.x - p.x) * dir.x + (at.y - p.y) * dir.y);
        if (face < 0 || Math.min(length, Math.max(...along)) - Math.max(0, Math.min(...along)) < 10) continue;
        const line = facesOf(moved)[face], was = facesOf(wall)[face];
        if (!line || Math.abs(line.dir.x * was.dir.x + line.dir.y * was.dir.y) < 0.5 || (Math.abs(line.at - was.at) < 0.01 && Math.abs(line.n.x - was.n.x) + Math.abs(line.n.y - was.n.y) < 1e-4)) continue;
        const way = Math.sign(line.n.x * n.x + line.n.y * n.y) || 1;
        return { n: { x: line.n.x * way, y: line.n.y * way }, dir, at: line.at * way, moved: true };
      }
      return own;
    });
    const points = lines.map((line, i): Point => {
      const last = lines[(i + count - 1) % count], det = last.n.x * line.n.y - last.n.y * line.n.x;
      return Math.abs(det) < 1e-3 || (!line.moved && !last.moved) ? roof.points[i] : { x: Math.round((last.at * line.n.y - last.n.y * line.at) / det * 10) / 10, y: Math.round((last.n.x * line.at - last.at * line.n.x) / det * 10) / 10 };
    });
    const z = top !== null && next !== null && before.z === roof.z && Math.abs(roof.z - top) < 1 ? next : roof.z;
    const lows = top !== null && next !== null && next !== top && roof.lows && JSON.stringify(before.lows) === JSON.stringify(roof.lows) ? roof.lows.map(low => Math.abs(low - top) < 1 ? next : low) : roof.lows;
    if (ringArea(points) < SMALL || (z === roof.z && lows === roof.lows && points.every((p, i) => p.x === roof.points[i].x && p.y === roof.points[i].y))) return roof;
    changed = true;
    return { ...roof, points, z, ...lows && { lows } };
  });
  return changed;
}

// ── Walls go up to their roof ─────────────────────────────────────────────────────────────────────

/** A part of a wall between its own top and the roof: an upright block, with a height for each corner of its ring. */
export interface RisenWall { wall: Wall; ring: (Point & { top: number })[]; bottom: [number, number]; /** The edge of a floor between two storeys, there whatever the roof. */ band?: true }

/** A gap up to this between two storeys is the thickness of a floor. */
const MAX_FLOOR = 60;
/** The part of `wall` another one stands on, from its start. */
function stoodOn(wall: Wall, other: Wall): [number, number] | null {
  const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy) || 1, ends = [other.start, other.end].map(p => ({ along: ((p.x - wall.start.x) * dx + (p.y - wall.start.y) * dy) / length, off: Math.abs((p.x - wall.start.x) * dy - (p.y - wall.start.y) * dx) / length }));
  if (ends.some(({ off }) => off > 20)) return null;
  const half = other.thickness / 2, low = Math.min(ends[0].along, ends[1].along), high = Math.max(ends[0].along, ends[1].along);
  return high - low < 1 ? null : [low - half, high + half];
}

/**
 * The walls under a side of the roof go up to it: gables, and a wall the roof was raised above. `walls` stand `lift` cm
 * above the storey the roof belongs to (less than nothing for a lower one); heights come out in the roof's own terms.
 * Where one of `higher` stands on a wall, that one goes up instead, and only the thickness of its floor is closed.
 */
export function risenWalls(roof: PlanRoof, folds: readonly [Point, Point][], under: (p: Point) => number | null, walls: readonly Wall[], lift = 0, higher: readonly { wall: Wall; floor: number }[] = []): RisenWall[] {
  return walls.flatMap(wall => {
    const { start, end } = wall, dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy), half = wall.thickness / 2;
    if (length < 1 || wall.curvePoint) return [];
    const dir = { x: dx / length, y: dy / length }, n = { x: -dir.y, y: dir.x }, spans: [number, number][] = [];
    roof.points.forEach((p, i) => {
      const q = roof.points[(i + 1) % roof.points.length], off = [p, q].map(at => (at.x - start.x) * n.x + (at.y - start.y) * n.y), along = [p, q].map(at => (at.x - start.x) * dir.x + (at.y - start.y) * dir.y);
      if (off.some(value => Math.abs(value) > half + 10) || Math.abs(along[0] - along[1]) < 1) return;
      const from = Math.max(-half, Math.min(...along)), to = Math.min(length + half, Math.max(...along));
      if (to - from > 1) spans.push([from, to]);
    });
    const open = higher.reduce((left, other) => { const held = stoodOn(wall, other.wall); return held ? left.flatMap(([a, b]): [number, number][] => [[a, Math.min(b, held[0])], [Math.max(a, held[1]), b]]).filter(([a, b]) => b - a > 1) : left; }, spans);
    const at = (t: number, side = 0): Point => ({ x: start.x + dir.x * t + n.x * half * side, y: start.y + dir.y * t + n.y * half * side });
    const foot = (t: number) => { const share = Math.min(1, Math.max(0, t / length)); return lift + getWallStartHeight(wall) + (getWallEndHeight(wall) - getWallStartHeight(wall)) * share; };
    const closed = spans.flatMap(([from, to]) => higher.flatMap((other): RisenWall[] => {
      const held = stoodOn(wall, other.wall), a = Math.max(from, held?.[0] ?? 0), b = held ? Math.min(to, held[1]) : 0, bottom: [number, number] = [foot(a), foot(b)], gaps = bottom.map(z => other.floor - z);
      if (!held || b - a < 1 || gaps.some(gap => gap < 1 || gap > MAX_FLOOR)) return [];
      return [{ wall, band: true, bottom, ring: [at(a, -1), at(b, -1), at(b, 1), at(a, 1)].map(p => ({ ...p, top: other.floor })) }];
    }));
    return [...closed, ...open.flatMap(([from, to]) => {
      // It bends where a ridge or a hip crosses either face.
      const bends = folds.flatMap(([p, q]) => [-1, 0, 1].flatMap(side => {
        const o = at(0, side), d = { x: q.x - p.x, y: q.y - p.y }, det = dir.x * d.y - dir.y * d.x;
        if (Math.abs(det) < 1e-6) return [];
        const t = ((p.x - o.x) * d.y - (p.y - o.y) * d.x) / det, s = ((p.x - o.x) * dir.y - (p.y - o.y) * dir.x) / det;
        return s > -0.01 && s < 1.01 && t > from + 1 && t < to - 1 ? [t] : [];
      }));
      const stops = [from, ...bends.sort((a, b) => a - b).filter((t, i, all) => !i || t - all[i - 1] > 0.5), to];
      return stops.slice(1).flatMap((stop, i): RisenWall[] => {
        const a = stops[i], bottom: [number, number] = [foot(a), foot(stop)], corners = [at(a, -1), at(stop, -1), at(stop, 1), at(a, 1)];
        const ring = corners.map((p, k) => ({ ...p, top: Math.max(under(p) ?? -Infinity, k === 0 || k === 3 ? bottom[0] : bottom[1]) }));
        return ring.some((p, k) => p.top - (k === 0 || k === 3 ? bottom[0] : bottom[1]) > 1) ? [{ wall, ring, bottom }] : [];
      });
    })];
  });
}
