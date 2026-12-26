import type { Floor, Pipe, PipeFluid, PipePoint, Point, Project } from '$lib/models/types';
import { floorAtPhase } from '../status';
import { openingPoint } from '../wallLine';
import { FIXTURES, isRiser, onSegment } from './pipes';

/** What to look at on a drawn pipe: a door it blocks, a drain that would not drain. Pure; not a check against the plumbing rules. */

/** Usual fall of an indoor drain, in cm per metre: 1 at least, 2 when the editor sets it. */
export const MIN_SLOPE = 1;
export const USUAL_SLOPE = 2;
/** A pipe this close (cm) to the wall is in the way of its door. */
const IN_FRONT = 40;
/** Shorter runs (cm) are elbows: too short to measure a slope on. */
const ELBOW = 20;

export type PipeAlertKind = 'door' | 'window' | 'flat' | 'back';
export interface PipeAlert { pipeId: string; kind: PipeAlertKind; at: Point; openingId?: string }

const run = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** Which end of a drain is the low one, and whether the plan says so: a sink at one end, a pipe to pour into at the other. */
function lowEnd(floor: Floor, pipe: Pipe): { end: 'start' | 'end'; sure: boolean } {
  const others = (floor.pipes ?? []).filter(other => other.id !== pipe.id && other.fluid === 'waste');
  const about = (p: PipePoint) => {
    const fixture = floor.furniture.find(item => FIXTURES.has(item.catalogId) && run(item.position, p) < 0.25);
    // Two pipes end to end say nothing about the way the water goes.
    const pours = others.some(({ points }) => isRiser({ points }) ? run(points[0], p) < 0.25
      : points.some((q, i) => i > 0 && onSegment(p, points[i - 1], q).distance < 0.25) && run(points[0], p) > 1 && run(points.at(-1)!, p) > 1);
    return { out: pours || fixture?.catalogId === 'sym_drain', sink: !!fixture && fixture.catalogId !== 'sym_drain' };
  };
  const start = about(pipe.points[0]), end = about(pipe.points.at(-1)!);
  const back = start.out !== end.out ? start.out : end.sink && !start.sink;
  const high = back ? end : start, low = back ? start : end;
  return { end: back ? 'start' : 'end', sure: high.sink && low.out };
}

/** Fall of a drain over its horizontal length, in cm per metre; null for a vertical pipe. */
export function drainSlope(pipe: Pick<Pipe, 'points'>): number | null {
  let fall = 0, length = 0;
  pipe.points.forEach((p, i) => { const q = pipe.points[i - 1], d = q ? run(q, p) : 0; if (d >= 0.01) { fall += p.z - q.z; length += d; } });
  return length < 1 ? null : Math.round(Math.abs(fall) / length * 1000) / 10;
}

/** The drain with an even fall of `slope` cm per metre towards its low end. Vertical parts keep their height. */
export function slopeDrain(floor: Floor, pipe: Pipe, slope = USUAL_SLOPE): PipePoint[] {
  const { end } = lowEnd(floor, pipe), points = end === 'end' ? [...pipe.points].reverse() : [...pipe.points]; // from the low end up
  const meets = (p: PipePoint, atEnd: boolean) => (floor.pipes ?? []).some(other => other.id !== pipe.id && other.fluid === 'waste' && !isRiser(other)
    && (atEnd ? [other.points[0], other.points.at(-1)!].some(q => run(q, p) < 0.25) : other.points.some((q, i) => i > 0 && onSegment(p, other.points[i - 1], q).distance < 0.25)));
  const z = [points[0].z];
  for (let i = 1; i < points.length; i++) { const d = run(points[i - 1], points[i]); z.push(z[i - 1] + (d < 0.01 ? points[i].z - points[i - 1].z : d * slope / 100)); }
  // What it pours into is where it is; else what pours into it is; else the low end stays.
  const shift = !meets(points[0], false) && meets(points.at(-1)!, true) ? points.at(-1)!.z - z.at(-1)! : 0;
  const next = points.map((p, i) => ({ ...p, z: Math.round((z[i] + shift) * 100) / 100 }));
  return end === 'end' ? next.reverse() : next;
}

function slopeAlert(floor: Floor, pipe: Pipe): PipeAlert | null {
  const parts = pipe.points.slice(1).map((p, i) => ({ from: pipe.points[i], to: p, length: run(pipe.points[i], p) })).filter(part => part.length >= ELBOW)
    .map(part => ({ ...part, fall: (part.from.z - part.to.z) / part.length * 100 }));
  if (!parts.length) return null;
  const middle = (part: typeof parts[number]) => ({ x: (part.from.x + part.to.x) / 2, y: (part.from.y + part.to.y) / 2 });
  const { end, sure } = lowEnd(floor, pipe), total = parts.reduce((sum, part) => sum + part.fall * part.length, 0);
  const way = sure ? (end === 'end' ? 1 : -1) : Math.sign(total) || 1;
  const back = parts.find(part => part.fall * way < -0.1), flat = parts.find(part => part.fall * way < MIN_SLOPE - 0.05), found = back ?? flat;
  return found ? { pipeId: pipe.id, kind: back ? 'back' : 'flat', at: middle(found) } : null;
}

/** The part of a-b inside |u| <= halfU, |v| <= halfV, as shares of the way; null outside. */
function inside(a: { u: number; v: number }, b: { u: number; v: number }, halfU: number, halfV: number): [number, number] | null {
  let from = 0, to = 1;
  for (const [p, q, half] of [[a.u, b.u, halfU], [a.v, b.v, halfV]] as const) {
    if (Math.abs(q - p) < 1e-9) { if (Math.abs(p) > half) return null; continue; }
    const s = (-half - p) / (q - p), t = (half - p) / (q - p);
    from = Math.max(from, Math.min(s, t)); to = Math.min(to, Math.max(s, t));
  }
  return from < to ? [from, to] : null;
}

function openingAlerts(floor: Floor, pipe: Pipe): PipeAlert[] {
  const alerts: PipeAlert[] = [], radius = pipe.diameter / 20;
  for (const [kind, openings] of [['door', floor.doors], ['window', floor.windows]] as const) for (const item of openings) {
    const wall = floor.walls.find(other => other.id === item.wallId);
    if (!wall) continue;
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy) || 1, dir = { x: dx / length, y: dy / length };
    const centre = openingPoint(item, wall), bottom = 'sillHeight' in item ? item.sillHeight : 0, top = bottom + item.height;
    const local = (p: Point) => ({ u: (p.x - centre.x) * dir.x + (p.y - centre.y) * dir.y, v: (p.y - centre.y) * dir.x - (p.x - centre.x) * dir.y });
    // A pipe that turns up against the frame does not block the way.
    const halfU = Math.max(1, item.width / 2 - 2), halfV = wall.thickness / 2 + IN_FRONT;
    for (let i = 1; i < pipe.points.length; i++) {
      const a = pipe.points[i - 1], b = pipe.points[i], part = inside(local(a), local(b), halfU, halfV);
      if (!part) continue;
      const z = part.map(t => a.z + (b.z - a.z) * t), low = Math.min(...z) - radius, high = Math.max(...z) + radius, t = (part[0] + part[1]) / 2;
      if (high <= bottom + 0.5 || low >= top - 0.5) continue;
      alerts.push({ pipeId: pipe.id, kind, openingId: item.id, at: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t } });
      break;
    }
  }
  return alerts;
}

/** Everything to look at on one floor. Give the floor as one state of the house (`floorAtPhase`), not with what goes and comes at once. */
export function pipeAlerts(floor: Floor): PipeAlert[] {
  return (floor.pipes ?? []).flatMap(pipe => [...openingAlerts(floor, pipe), ...pipe.fluid === 'waste' ? [slopeAlert(floor, pipe)].filter(alert => alert !== null) : []]);
}

/** The alerts of the finished house, floor by floor, for the quantities and for an agent. */
export function pipeAlertList(project: Project): (PipeAlert & { floorId: string; floor: string; fluid: PipeFluid })[] {
  return project.floors.flatMap(floor => floor.pipes?.length ? pipeAlerts(floorAtPhase(floor, 'after')).map(alert =>
    ({ ...alert, floorId: floor.id, floor: floor.name, fluid: floor.pipes!.find(pipe => pipe.id === alert.pipeId)!.fluid })) : []);
}
