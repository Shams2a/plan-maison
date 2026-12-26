import type { Point } from '$lib/models/types';
import { distance, project, type DraftOpening, type DraftWall } from './draft';
import { inkAt, isOnSheet, type Ink } from './ink';

/** A proposed wall laid on the ink of the sheet, and what the sheet shows along it. */
export interface FittedWall {
  start: Point; end: Point; thickness: number;
  /** Share of its length, openings aside, where the sheet shows the wall. */
  seen: number;
  /** Filled on the sheet, rather than drawn with two lines. */
  solid: boolean;
  /** Drawn as one line: the sheet does not say how thick it is. */
  single: boolean;
  /** Breaks in the wall: centimetres from `start`. */
  breaks: { from: number; to: number }[];
  /** Strokes that cross the whole wall, as the sides of a window do: centimetres from `start`. */
  crossings: number[];
  /** Where the wall stops on the sheet near each end, if it does. */
  inkStart: number; inkEnd: number;
}

const REACH = 35, THINNEST = 4, THICKEST = 75, STRAIGHTEN = 3;

const wallTurn = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x);

/** A wall within three degrees of level or upright is meant to be so. */
export function straighten(start: Point, end: Point): { start: Point; end: Point; square: boolean } {
  const angle = wallTurn(start, end) * 180 / Math.PI, off = Math.abs(((angle % 90) + 135) % 90 - 45);
  if (off > STRAIGHTEN) return { start, end, square: false };
  const mx = (start.x + end.x) / 2, my = (start.y + end.y) / 2;
  return Math.abs(end.x - start.x) > Math.abs(end.y - start.y)
    ? { start: { x: start.x, y: my }, end: { x: end.x, y: my }, square: true } : { start: { x: mx, y: start.y }, end: { x: mx, y: end.y }, square: true };
}

interface Band { lo: number; hi: number; score: number }

/** A wall drawn as one line: the clear line nearest to what was proposed, in centimetres across it. */
function oneLine(mean: Float32Array, step: number, zero: number): number | null {
  let best: number | null = null;
  for (let k = 1; k < mean.length - 1; k++) {
    const off = (k - zero) * step;
    if (mean[k] > 0.4 && mean[k] >= mean[k - 1] && mean[k] > mean[k + 1] && Math.abs(off) <= REACH && (best === null || Math.abs(off) < Math.abs(best))) best = off;
  }
  return best;
}

/** The pair of faces nearest to what was proposed: ink on both, paper outside both. */
function bestBand(mean: Float32Array, step: number, zero: number, proposed: number | undefined): Band | null {
  const wide = Math.max(1, Math.round(2.5 / step)), n = mean.length;
  const peak = (from: number, to: number) => { let v = 0; for (let i = Math.max(0, from); i <= Math.min(n - 1, to); i++) v = Math.max(v, mean[i]); return v; };
  const level = (from: number, to: number) => { let v = 0, k = 0; for (let i = Math.max(0, from); i <= Math.min(n - 1, to); i++) { v += mean[i]; k++; } return k ? v / k : 0; };
  const low = new Float32Array(n), high = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    low[i] = peak(i, i + wide) - level(i - 2 * wide, i - wide) - (mean[i] < 0.12 ? 0.3 : 0);
    high[i] = peak(i - wide, i) - level(i + wide, i + 2 * wide) - (mean[i] < 0.12 ? 0.3 : 0);
  }
  const sums = new Float32Array(n + 1); for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + mean[i];
  let best: Band | null = null;
  for (let i = 0; i < n; i++) {
    if (low[i] < 0.12) continue;
    for (let j = i + Math.ceil(THINNEST / step); j < n && (j - i) * step <= THICKEST; j++) {
      if (high[j] < 0.12) continue;
      const t = (j - i) * step, off = ((i + j) / 2 - zero) * step;
      if (Math.abs(off) > REACH) continue;
      const score = Math.min(low[i], high[j]) * 0.6 + (low[i] + high[j]) * 0.2 + (sums[j + 1] - sums[i]) / (j - i + 1) * 0.35
        - 0.25 * (off / REACH) ** 2 - (proposed ? 0.3 * Math.abs(Math.log(t / proposed)) : 0.08 * Math.abs(Math.log(t / 15)));
      if (!best || score > best.score) best = { lo: (i - zero) * step, hi: (j - zero) * step, score };
    }
  }
  return best;
}

/** Lay one proposed wall on the sheet. Null when the sheet shows no wall within 35 cm of it. */
export function fitWall(ink: Ink, wall: DraftWall, openings: readonly DraftOpening[]): FittedWall | null {
  const straight = straighten(wall.start, wall.end), length = distance(straight.start, straight.end);
  if (length < 5) return null;
  const step = Math.max(0.5, Math.min(2, ink.cmPerPixel)), stride = Math.max(1, Math.min(4, length / 60));
  const holes = openings.map(o => [project(o.from, straight.start, straight.end), project(o.to, straight.start, straight.end)])
    .filter(([a, b]) => Math.abs(a.across) < REACH + 10 && Math.abs(b.across) < REACH + 10).map(([a, b]) => [Math.min(a.along, b.along) - 6, Math.max(a.along, b.along) + 6]);
  const margin = Math.min(25, length * 0.2);
  let spots: number[] = [];
  for (let s = margin; s <= length - margin; s += stride) if (!holes.some(([a, b]) => s > a && s < b)) spots.push(s);
  if (spots.length < 6) { spots = []; for (let s = margin; s <= length - margin; s += stride) spots.push(s); }
  const half = Math.ceil((REACH + THICKEST / 2 + 8) / step), count = half * 2 + 1, middle = { x: (straight.start.x + straight.end.x) / 2, y: (straight.start.y + straight.end.y) / 2 };

  let found: { band: Band; angle: number } | null = null;
  const base = wallTurn(straight.start, straight.end);
  let line: { off: number; angle: number } | null = null;
  // A square wall keeps its direction; a slanted one was only pointed at, so its angle is searched too.
  for (const turn of straight.square ? [0] : [0, -0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2, -3, 3]) {
    const angle = base + turn * Math.PI / 180, ux = Math.cos(angle), uy = Math.sin(angle), mean = new Float32Array(count);
    for (const s of spots) { const x = middle.x + (s - length / 2) * ux, y = middle.y + (s - length / 2) * uy; for (let k = 0; k < count; k++) { const o = (k - half) * step; mean[k] += inkAt(ink, x - uy * o, y + ux * o); } }
    for (let k = 0; k < count; k++) mean[k] /= 255 * spots.length;
    const band = bestBand(mean, step, half, wall.thickness);
    if (band && (!found || band.score > found.band.score + 0.01)) found = { band, angle };
    const off: number | null = line ? null : oneLine(mean, step, half);
    if (off !== null) line = { off, angle };
  }
  // A heavy stroke has two edges too, but nobody means a wall that is several times thicker than what is there.
  const stroke = !!found && !!wall.thickness && found.band.hi - found.band.lo < Math.min(8, wall.thickness / 2);
  const single = (!found || found.band.score < 0.12 || stroke) && !!line;
  if (single) { const t = (wall.thickness ?? 15) / 2; found = { band: { lo: line!.off - t, hi: line!.off + t, score: 1 }, angle: line!.angle }; }
  if (!found || found.band.score < 0.12) return null;

  const { band, angle } = found, ux = Math.cos(angle), uy = Math.sin(angle), centre = (band.lo + band.hi) / 2, thickness = band.hi - band.lo;
  const at = (s: number, o = 0): Point => ({ x: middle.x + (s - length / 2) * ux - uy * (centre + o), y: middle.y + (s - length / 2) * uy + ux * (centre + o) });
  // Along the wall: is each face there, and is the inside dark?
  const fine = Math.max(1, step), from = -45, cells = Math.ceil((length + 90) / fine), faces = new Uint8Array(cells), inside = new Float32Array(cells);
  const near = Math.max(2, step * 1.5);
  for (let i = 0; i < cells; i++) {
    const s = from + i * fine;
    for (const side of [-1, 1]) { let dark = 0; for (let o = -near; o <= near; o += step) { const p = at(s, single ? o : side * (thickness / 2) - side * o * 0.8); dark = Math.max(dark, inkAt(ink, p.x, p.y)); } if (dark > 85) faces[i]++; }
    let sum = 0; for (let k = -2; k <= 2; k++) { const p = at(s, k * thickness * 0.12); sum += inkAt(ink, p.x, p.y); } inside[i] = sum / 5 / 255;
  }
  const free = (s: number) => s >= 0 && s <= length && !holes.some(([a, b]) => s > a && s < b);
  const dark = [...inside.keys()].filter(i => free(from + i * fine)).map(i => inside[i]).sort((a, b) => a - b);
  const solid = !single && (dark[dark.length >> 1] ?? 0) > 0.45;
  // A solid wall is missing where its inside is white (a door, a window); a hollow one where both faces stop.
  const missing = (i: number) => solid ? inside[i] < 0.3 : faces[i] === 0;
  let total = 0, good = 0;
  for (let i = 0; i < cells; i++) if (free(from + i * fine)) { total++; good += solid ? (inside[i] >= 0.3 ? 1 : 0) : faces[i] / 2; }
  const breaks: { from: number; to: number }[] = [];
  let open = -1, lastGap = -99;
  for (let i = 0; i <= cells; i++) {
    const s = from + i * fine, gone = i < cells && s >= 0 && s <= length && missing(i);
    if (gone) { if (open < 0) { const last = breaks[breaks.length - 1]; if (last && s - last.to < 6) { breaks.pop(); open = last.from; } else open = s; } lastGap = s; }
    else if (open >= 0) { breaks.push({ from: open, to: lastGap + fine }); open = -1; }
  }
  const crossings: number[] = [];
  if (!solid && !single) {
    const across = new Float32Array(cells);
    for (let i = 0; i < cells; i++) { let least = 255; for (let k = -3; k <= 3; k++) { const p = at(from + i * fine, k * thickness * 0.13); least = Math.min(least, inkAt(ink, p.x, p.y)); } across[i] = least; }
    for (let i = 1; i < cells - 1; i++) if (across[i] > 70 && across[i] >= across[i - 1] && across[i] > across[i + 1]) crossings.push(from + i * fine);
  }
  const present = (i: number) => solid ? inside[i] >= 0.3 : faces[i] === 2;
  let first = -1, last = -1;
  for (let i = 0; i < cells && first < 0; i++) if (present(i) && present(Math.min(cells - 1, i + Math.ceil(4 / fine)))) first = i;
  for (let i = cells - 1; i >= 0 && last < 0; i--) if (present(i) && present(Math.max(0, i - Math.ceil(4 / fine)))) last = i;
  return {
    start: at(0), end: at(length), thickness, seen: total ? good / total : 0, solid, single, breaks: breaks.filter(b => b.to - b.from >= 40), crossings,
    inkStart: first < 0 ? 0 : from + first * fine, inkEnd: last < 0 ? length : from + last * fine,
  };
}

/** True when the wall lies on the sheet at all. */
export const onSheet = (ink: Ink, wall: DraftWall) => isOnSheet(ink, wall.start) && isOnSheet(ink, wall.end);
