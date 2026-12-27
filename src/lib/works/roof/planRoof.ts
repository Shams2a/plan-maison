import type { PlanRoof, Point, RoofEdge } from '$lib/models/types';
import { cutRegion } from '$lib/utils/polygonCut';
import { insideOutline } from '../slabs/slabs';
import { HALF_HIP_SHARE, MANSARD_BREAK_HEIGHT, MANSARD_MAX_RUN_SHARE, MANSARD_TOP_PITCH, pitchSlope } from '$lib/utils/plotSite';

/**
 * The shape of a roof drawn on an outline (`floor.roofs`). Pure; plan centimetres, heights from the storey's floor.
 *
 * Every low edge carries a slope that rises inwards. Over a convex outline the roof is the lowest of its slopes; over
 * one with only right angles (an L, a T, a U) it is the highest of the roofs over the largest rectangles inside, which
 * puts the hips and the valleys where a carpenter does. Any other outline cannot be closed this way: `problem` says so.
 */
export const ROOF_THICKNESS = 20;
/** Sides this close to square, in radians, are square. */
const SQUARE = 0.03;
const EPS = 0.01;

/** z = x·a + y·b + c, the underside of the roof. */
interface Plane { a: number; b: number; c: number }
export interface RoofPiece { ring: Point[]; plane: Plane }
export interface RoofShell {
  roof: PlanRoof;
  /** Flat convex parts of the roof seen from above, overhang included. Together they are the whole roof. */
  pieces: RoofPiece[];
  /** Ridges, hips and valleys on the plan. */
  folds: [Point, Point][];
  /** 'shape': its outline has slanted sides and a corner that goes in. 'open': a part has no low edge to rise from. */
  problem?: 'shape' | 'open';
  /** The underside over a place, or null beside the roof. */
  under(p: Point): number | null;
}

export const heightOn = (plane: Plane, p: Point) => plane.a * p.x + plane.b * p.y + plane.c;
const signedArea = (ring: readonly Point[]) => ring.reduce((sum, p, i) => { const q = ring[(i + 1) % ring.length]; return sum + p.x * q.y - q.x * p.y; }, 0) / 2;
export const ringArea = (ring: readonly Point[]) => Math.abs(signedArea(ring));

/** The part of a convex ring where `value` is not negative; `value` is linear. */
export function clip(ring: readonly Point[], value: (p: Point) => number): Point[] {
  return ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length], vp = value(p), vq = value(q), keep = vp >= 0 ? [p] : [];
    if ((vp >= 0) === (vq >= 0)) return keep;
    const t = vp / (vp - vq);
    return [...keep, { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }];
  });
}
const worth = (ring: readonly Point[]) => ring.length > 2 && ringArea(ring) > 1;

/** Convex parts of `ring` outside the convex `hole`. */
function subtract(ring: Point[], hole: readonly Point[]): Point[][] {
  const turn = Math.sign(signedArea(hole)), parts: Point[][] = [];
  let rest = ring;
  for (let i = 0; i < hole.length && worth(rest); i++) {
    const p = hole[i], q = hole[(i + 1) % hole.length];
    if (Math.hypot(q.x - p.x, q.y - p.y) < EPS) continue;
    const inside = (at: Point) => turn * ((q.x - p.x) * (at.y - p.y) - (q.y - p.y) * (at.x - p.x));
    const out = clip(rest, at => -inside(at));
    if (worth(out)) parts.push(out);
    rest = clip(rest, inside);
  }
  return worth(rest) ? parts : [ring];
}

/** A side of the outline: its line `n·p = at` with `n` pointing inwards, where the roof ends, and what stands there. */
interface Side { n: Point; at: number; end: number; kind: RoofEdge; from: Point; to: Point }

function sidesOf(roof: PlanRoof): Side[] {
  const turn = Math.sign(signedArea(roof.points)) || 1;
  return roof.points.flatMap((p, i) => {
    const q = roof.points[(i + 1) % roof.points.length], length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length < 1) return [];
    const n = { x: -(q.y - p.y) / length * turn, y: (q.x - p.x) / length * turn }, kind = roof.edges[i] ?? 'eave', at = n.x * p.x + n.y * p.y;
    return [{ n, at, end: at - (kind === 'wall' ? 0 : Math.max(0, roof.overhang)), kind, from: p, to: q }];
  });
}
const corner = (a: Side, b: Side): Point | null => {
  const det = a.n.x * b.n.y - a.n.y * b.n.x;
  return Math.abs(det) < 1e-4 ? null : { x: (a.end * b.n.y - a.n.y * b.end) / det, y: (a.n.x * b.end - a.end * b.n.x) / det };
};
/** The outline with its overhang. */
function grown(sides: readonly Side[]): Point[] {
  return sides.flatMap((side, i) => {
    const before = sides[(i + sides.length - 1) % sides.length], met = corner(before, side);
    if (met) return [met];
    // Two sides in one line, of a different kind: each ends where they meet.
    return [before, side].map(({ n, at, end }) => ({ x: side.from.x + n.x * (end - at), y: side.from.y + n.y * (end - at) }));
  });
}
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
/** Every corner turns the same way. */
const isConvex = (sides: readonly Side[]) => {
  const turns = sides.map((side, i) => cross(side.n, sides[(i + 1) % sides.length].n)), way = Math.sign(turns.reduce((sum, turn) => sum + turn, 0));
  return turns.every(turn => turn * way > -1e-3);
};

/** A convex part of the plan with the sides that bear on it. */
interface Bay { ring: Point[]; sides: Side[] }

/** The largest rectangles inside an outline with right angles only; null for any other. */
function rectangles(sides: readonly Side[], ring: readonly Point[]): Bay[] | null {
  const long = [...sides].sort((a, b) => Math.hypot(b.to.x - b.from.x, b.to.y - b.from.y) - Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y))[0], ux = { x: -long.n.y, y: long.n.x }, uy = long.n;
  if (sides.some(({ n }) => Math.min(Math.abs(cross(n, ux)), Math.abs(cross(n, uy))) > SQUARE)) return null;
  const local = (p: Point): Point => ({ x: p.x * ux.x + p.y * ux.y, y: p.x * uy.x + p.y * uy.y }), world = (x: number, y: number): Point => ({ x: x * ux.x + y * uy.x, y: x * ux.y + y * uy.y });
  const own = ring.map(local), lines = (values: number[]) => [...values].sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1] > 0.5);
  const xs = lines(own.map(p => p.x)), ys = lines(own.map(p => p.y)), near = (list: number[], v: number) => list.reduce((best, item, i) => Math.abs(item - v) < Math.abs(list[best] - v) ? i : best, 0);
  const inside = xs.slice(1).map((x, i) => ys.slice(1).map((y, j) => {
    const p = { x: (x + xs[i]) / 2, y: (y + ys[j]) / 2 };
    let odd = false;
    own.forEach((a, k) => { const b = own[(k + 1) % own.length]; if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + (b.x - a.x) * (p.y - a.y) / (b.y - a.y)) odd = !odd; });
    return odd;
  }));
  const full = (i0: number, i1: number, j0: number, j1: number) => {
    if (i0 < 0 || j0 < 0 || i1 > xs.length - 1 || j1 > ys.length - 1) return false;
    for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) if (!inside[i][j]) return false;
    return true;
  };
  // Where each side lies among the grid lines.
  const placed = sides.map(side => {
    const n = local(side.n), upright = Math.abs(n.x) > 0.5, mid = local(side.from), end = local(side.to), shift = side.end - side.at, line = (upright ? mid.x + n.x * shift : mid.y + n.y * shift);
    const [a, b] = upright ? [mid.y, end.y] : [mid.x, end.x];
    return { side, upright, inward: Math.sign(upright ? n.x : n.y), index: near(upright ? xs : ys, line), low: Math.min(a, b), high: Math.max(a, b) };
  });
  const bays: Bay[] = [];
  for (let i0 = 0; i0 < xs.length; i0++) for (let i1 = i0 + 1; i1 < xs.length; i1++) for (let j0 = 0; j0 < ys.length; j0++) for (let j1 = j0 + 1; j1 < ys.length; j1++) {
    if (!full(i0, i1, j0, j1) || full(i0 - 1, i1, j0, j1) || full(i0, i1 + 1, j0, j1) || full(i0, i1, j0 - 1, j1) || full(i0, i1, j0, j1 + 1)) continue;
    const along = (upright: boolean, inward: number, index: number, low: number, high: number) => {
      const found = placed.filter(item => item.upright === upright && item.inward === inward && item.index === index && Math.min(item.high, high) - Math.max(item.low, low) > 1).map(item => item.side);
      return found.find(side => side.kind === 'eave') ?? found[0];
    };
    const around = [along(true, 1, i0, ys[j0], ys[j1]), along(true, -1, i1, ys[j0], ys[j1]), along(false, 1, j0, xs[i0], xs[i1]), along(false, -1, j1, xs[i0], xs[i1])].filter(side => side !== undefined);
    bays.push({ ring: [world(xs[i0], ys[j0]), world(xs[i1], ys[j0]), world(xs[i1], ys[j1]), world(xs[i0], ys[j1])], sides: around });
  }
  return bays;
}

const planeFrom = (side: Side, slope: number, z: number): Plane => ({ a: side.n.x * slope, b: side.n.y * slope, c: z - side.at * slope });
const lowest = (planes: readonly Plane[], p: Point) => Math.min(...planes.map(plane => heightOn(plane, p)));

/** The slopes over one bay; the roof there is the lowest of them. */
function slopes(roof: PlanRoof, bay: Bay): Plane[] {
  const slope = pitchSlope(roof.pitch), low = bay.sides.filter(side => side.kind === 'eave');
  if (slope < 0.01) return [{ a: 0, b: 0, c: roof.z }];
  const planes = low.map(side => planeFrom(side, slope, roof.z));
  if (!planes.length) return [];
  if (roof.style === 'mansard') {
    // How far it is across, between two slopes that face each other.
    const across = Math.min(...low.map(side => Math.max(...bay.ring.map(p => side.n.x * p.x + side.n.y * p.y)) - side.end));
    const run = Math.min(MANSARD_BREAK_HEIGHT / slope, MANSARD_MAX_RUN_SHARE * across / 2), top = Math.min(pitchSlope(MANSARD_TOP_PITCH), slope);
    planes.push(...low.map(side => planeFrom(side, top, roof.z + (slope - top) * (run - side.at + side.end))));
  } else if (roof.style === 'halfHip') {
    const bare = clipped(bay.ring, planes), rise = Math.max(...bare.flatMap(({ ring, plane }) => ring.map(p => heightOn(plane, p))));
    const gutter = roof.z - slope * Math.max(0, roof.overhang), cut = gutter + (1 - HALF_HIP_SHARE) * (rise - gutter);
    planes.push(...bay.sides.filter(side => side.kind === 'gable').map(side => planeFrom(side, slope, cut + slope * (side.at - side.end))));
  }
  return planes;
}
const samePlane = (p: Plane, q: Plane) => Math.abs(p.a - q.a) < 1e-4 && Math.abs(p.b - q.b) < 1e-4 && Math.abs(p.c - q.c) < 0.5;

/** Cut a convex ring into the parts where each plane is the lowest. */
function clipped(ring: Point[], planes: readonly Plane[]): RoofPiece[] {
  const own = planes.filter((plane, i) => !planes.slice(0, i).some(other => samePlane(plane, other)));
  return own.flatMap(plane => {
    const part = own.reduce((rest, other) => other === plane || rest.length < 3 ? rest : clip(rest, p => heightOn(other, p) - heightOn(plane, p)), ring);
    return worth(part) ? [{ ring: part, plane }] : [];
  });
}

export function roofShell(roof: PlanRoof): RoofShell {
  const sides = sidesOf(roof), nothing: RoofShell = { roof, pieces: [], folds: [], problem: 'shape', under: () => null };
  if (sides.length < 3) return nothing;
  const ring = grown(sides), flat = pitchSlope(roof.pitch) < 0.01;
  const bays = isConvex(sides) ? [{ ring, sides }] : rectangles(sides, ring);
  let problem: RoofShell['problem'];
  if (!bays) {
    // Flat over any outline; with a slope asked for, a flat one stands in for it and `problem` says why.
    const plane: Plane = { a: 0, b: 0, c: roof.z }, pieces = cutRegion(ring, [], []).map(({ x0, x1, low0, low1, high0, high1 }) => ({ plane, ring: [{ x: x0, y: low0 }, { x: x1, y: low1 }, { x: x1, y: high1 }, { x: x0, y: high0 }] }));
    return { roof, pieces, folds: [], ...!flat && { problem: 'shape' as const }, under: p => insideOutline(p, ring) ? roof.z : null };
  }
  const covers = bays.map(bay => ({ ...bay, planes: slopes(roof, bay) }));
  const parts = covers.flatMap(cover => cover.planes.length ? clipped(cover.ring, cover.planes) : []);
  const pieces: RoofPiece[] = parts.flatMap((part, i) => {
    let left = [part.ring];
    parts.forEach((other, j) => {
      if (i === j || !left.length) return;
      // Where another bay stands higher it is the roof; where both are the same slope, the first one keeps it.
      const higher = samePlane(part.plane, other.plane) ? j < i ? other.ring : [] : clip(other.ring, p => heightOn(other.plane, p) - heightOn(part.plane, p));
      if (worth(higher)) left = left.flatMap(rest => subtract(rest, higher));
    });
    return left.map(rest => ({ ring: rest, plane: part.plane }));
  });
  if (!flat && ringArea(ring) - pieces.reduce((sum, piece) => sum + ringArea(piece.ring), 0) > 500) problem = 'open';
  const within = (bay: Bay, p: Point) => { const turn = Math.sign(signedArea(bay.ring)); return bay.ring.every((a, i) => { const b = bay.ring[(i + 1) % bay.ring.length]; return turn * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) >= -EPS * Math.hypot(b.x - a.x, b.y - a.y); }); };
  const under = (p: Point) => {
    const heights = covers.filter(cover => cover.planes.length && within(cover, p)).map(cover => lowest(cover.planes, p));
    return heights.length ? Math.max(...heights) : null;
  };
  const planeAt = (p: Point) => pieces.find(piece => within({ ring: piece.ring, sides: [] }, p))?.plane;
  const folds = pieces.flatMap(({ ring: around, plane }) => around.flatMap((p, i): [Point, Point][] => {
    const q = around[(i + 1) % around.length], length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length < 1) return [];
    const turn = Math.sign(signedArea(around)), next = planeAt({ x: (p.x + q.x) / 2 + turn * (q.y - p.y) / length, y: (p.y + q.y) / 2 - turn * (q.x - p.x) / length });
    // Both sides of a fold find it: keep one.
    return next && !samePlane(plane, next) && (plane.a - next.a || plane.b - next.b || plane.c - next.c) > 0 ? [[p, q]] : [];
  }));
  return { roof, pieces, folds, ...problem && { problem }, under };
}

/** The highest point of the underside, above the storey's floor. */
export const ridgeHeight = (shell: RoofShell) => Math.max(shell.roof.z, ...shell.pieces.flatMap(piece => piece.ring.map(p => heightOn(piece.plane, p))));

/** The slope that brings the ridge of a roof to a height (of its underside); null where no slope does. */
export function pitchForRidge(roof: PlanRoof, ridge: number): number | null {
  const trial = ridgeHeight(roofShell({ ...roof, pitch: 45 })) - roof.z;
  if (roof.style === 'mansard' || trial < 1 || ridge <= roof.z) return null;
  return Math.min(75, Math.max(1, Math.round(Math.atan((ridge - roof.z) / trial) * 1800 / Math.PI) / 10));
}

/** cm² of covering, measured along the slopes. */
export const shellArea = (shell: RoofShell) => shell.pieces.reduce((sum, { ring, plane }) => sum + ringArea(ring) * Math.hypot(1, plane.a, plane.b), 0);

/** Every face of the roof as a solid, in plan cm with z above the storey's floor: covering, underside and rims. */
export function shellFaces(shell: RoofShell): { x: number; y: number; z: number }[][] {
  return shell.pieces.flatMap(({ ring, plane }) => {
    const turn = Math.sign(signedArea(ring)), around = turn > 0 ? ring : [...ring].reverse();
    const at = (p: Point, up: number) => ({ x: p.x, y: p.y, z: heightOn(plane, p) + up });
    const rims = around.flatMap((p, i) => {
      const q = around[(i + 1) % around.length], length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 0.5) return [];
      const middle = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, next = shell.under({ x: middle.x + (q.y - p.y) / length * 0.5, y: middle.y - (q.x - p.x) / length * 0.5 }), here = heightOn(plane, middle);
      // The rim of the roof, or a step down to a lower part of it.
      const drop = next === null ? 0 : here - next > 2 ? next - here : null;
      return drop === null ? [] : [[at(p, drop), at(q, drop), at(q, ROOF_THICKNESS), at(p, ROOF_THICKNESS)]];
    });
    return [around.map(p => at(p, ROOF_THICKNESS)), [...around].reverse().map(p => at(p, 0)), ...rims];
  });
}
