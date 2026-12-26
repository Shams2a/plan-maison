import type { Floor, Pipe, PipePoint, Point, Wall } from '$lib/models/types';
import { canJoin } from '../status';
import { FIXTURES, evenSlope, onSegment, slopesEvenly } from './pipes';

/**
 * Pipes go with the house: when an edit moved a wall, what runs along it keeps its distance from the wall's face; when
 * it moved a sink, the pipe that ends there still does. Runs stay square, and pipes that were joined stay joined.
 */

/** A pipe this close (cm) to a wall's face runs along that wall. */
const BESIDE = 25;
const TOUCH = 0.25;
const round = (value: number) => Math.round(value * 10) / 10;
const place = (p: Point): Point => ({ x: round(p.x), y: round(p.y) });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (a: Point, b: Point) => distance(a, b) <= TOUCH;

/** Points in one place on the plan (a vertical part) move as one. `at` is where it was. */
interface Node { at: Point; points: PipePoint[] }
const nodesOf = (pipe: Pipe): Node[] => {
  const nodes: Node[] = [];
  for (const p of pipe.points) {
    const last = nodes.at(-1);
    if (last && distance(last.at, p) < 0.01) last.points.push(p); else nodes.push({ at: { x: p.x, y: p.y }, points: [p] });
  }
  return nodes;
};

interface Line { from: Point; dir: Point; n: Point; length: number; half: number }
function lineOf(wall: Pick<Wall, 'start' | 'end' | 'thickness'>): Line | null {
  const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy);
  return length < 1 ? null : { from: wall.start, dir: { x: dx / length, y: dy / length }, n: { x: -dy / length, y: dx / length }, length, half: wall.thickness / 2 };
}
interface WallMove { wall: Wall; was: Line; now: Line; startStayed: boolean; endStayed: boolean; turned: boolean; changed: boolean }

function wallMoves(floor: Floor, previous: Floor): WallMove[] {
  const now = new Map(floor.walls.map(wall => [wall.id, wall]));
  return previous.walls.flatMap(before => {
    const wall = now.get(before.id);
    if (!wall || wall.curvePoint || before.curvePoint) return [];
    // A wall drawn the other way round is the same wall.
    const flipped = near(wall.start, before.end) && near(wall.end, before.start), ends = flipped ? { ...wall, start: wall.end, end: wall.start } : wall;
    const was = lineOf(before), line = lineOf(ends);
    if (!was || !line) return [];
    const turned = Math.abs(was.dir.x * line.dir.y - was.dir.y * line.dir.x) > 1e-4 || was.dir.x * line.dir.x + was.dir.y * line.dir.y < 0;
    const shift = (line.from.x - was.from.x) * was.n.x + (line.from.y - was.from.y) * was.n.y;
    return [{ wall: before, was, now: line, startStayed: near(before.start, ends.start), endStayed: near(before.end, ends.end), turned,
      changed: turned || Math.abs(shift) > 0.01 || Math.abs(was.half - line.half) > 0.01 }];
  });
}

/** Where a place beside walls goes with them; null when none of its walls changed. */
function besideMoved(p: Point, moves: readonly WallMove[]): Point | null {
  const held: { move: WallMove; off: number; along: number }[] = [];
  const close = moves.map(move => {
    const { was } = move, dx = p.x - was.from.x, dy = p.y - was.from.y;
    const off = dx * was.n.x + dy * was.n.y, along = dx * was.dir.x + dy * was.dir.y;
    return { move, off, along, gap: Math.abs(off) - was.half };
  }).filter(({ move, along, gap }) => gap <= BESIDE && along >= -BESIDE && along <= move.was.length + BESIDE).sort((a, b) => a.gap - b.gap);
  for (const item of close) {
    if (held.length < 2 && !held.some(other => Math.abs(other.move.was.dir.x * item.move.was.dir.y - other.move.was.dir.y * item.move.was.dir.x) < 0.5)) held.push(item);
  }
  if (!held.some(({ move }) => move.changed)) return null;
  // The line each wall holds the pipe on: as far from its face as before.
  const lanes = held.map(({ move: { was, now }, off }) => {
    const d = Math.abs(off) <= was.half ? off : off + Math.sign(off) * (now.half - was.half);
    return { n: now.n, d: now.from.x * now.n.x + now.from.y * now.n.y + d };
  });
  if (lanes.length === 2) {
    const [a, b] = lanes, det = a.n.x * b.n.y - a.n.y * b.n.x;
    if (Math.abs(det) > 0.2) return { x: (a.d * b.n.y - b.d * a.n.y) / det, y: (a.n.x * b.d - b.n.x * a.d) / det };
  }
  const lead = held.find(({ move }) => move.changed)!, lane = lanes[held.indexOf(lead)], { was, now, turned, startStayed, endStayed } = lead.move;
  let from = p;
  if (turned) {
    // Turned about one end, or moved as a whole: as far along from the end that stayed.
    const along = endStayed && !startStayed ? now.length - (was.length - lead.along) : lead.along;
    from = { x: now.from.x + now.dir.x * along, y: now.from.y + now.dir.y * along };
  }
  const off = lane.d - (from.x * lane.n.x + from.y * lane.n.y);
  return { x: from.x + lane.n.x * off, y: from.y + lane.n.y * off };
}

/** The pipe with some places moved: its other runs stay as square as they were, with a bend where one is needed. */
function reshape(nodes: readonly Node[], moved: ReadonlyMap<number, Point>, held: (index: number) => boolean): { points: PipePoint[]; at: Point[] } {
  const at = nodes.map((node, i) => moved.get(i) ?? node.at), bends = new Map<number, Point>();
  for (const [i, to] of moved) for (const j of [i - 1, i + 1]) {
    if (!nodes[j] || moved.has(j)) continue;
    const a = nodes[i].at, b = nodes[j].at, length = distance(a, b), dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const dx = to.x - a.x, dy = to.y - a.y, along = dx * dir.x + dy * dir.y, side = { x: dx - along * dir.x, y: dy - along * dir.y }, off = Math.hypot(side.x, side.y);
    if (off < 0.05) continue;
    const corner = { x: at[j].x + side.x, y: at[j].y + side.y }, beyond = nodes[j + (j - i)];
    const slides = beyond ? Math.abs((beyond.at.x - b.x) * side.y - (beyond.at.y - b.y) * side.x) < 0.02 * off * distance(beyond.at, b) : !held(j);
    if (slides && !(beyond && moved.has(j + (j - i)))) at[j] = corner; else bends.set(Math.max(i, j), corner);
  }
  const points: PipePoint[] = [];
  nodes.forEach((node, i) => {
    const bend = bends.get(i);
    if (bend) points.push({ ...place(bend), z: points.at(-1)!.z });
    for (const p of node.points) {
      const next = { ...place(at[i]), z: p.z }, last = points.at(-1);
      if (!last || distance(last, next) > 0.05 || last.z !== next.z) points.push(next);
    }
  });
  return { points, at };
}

/** Closest place on a line of points. */
function closest(points: readonly Point[], p: Point) {
  let best = { x: points[0].x, y: points[0].y, distance: distance(points[0], p) };
  for (let i = 1; i < points.length; i++) { const found = onSegment(p, points[i - 1], points[i]); if (found.distance < best.distance) best = found; }
  return best;
}

/** Bring the pipes of `floor` after what moved since `previous`. True when a pipe changed. A pipe moved by the edit itself is left alone. */
export function followPipes(floor: Floor, previous: Floor): boolean {
  const pipes = floor.pipes ?? [], old = new Map((previous.pipes ?? []).map(pipe => [pipe.id, pipe]));
  if (!pipes.length || !old.size) return false;
  const items = new Map(floor.furniture.map(item => [item.id, item]));
  const fixtures = previous.furniture.filter(item => FIXTURES.has(item.catalogId) && items.has(item.id)).map(item => ({ item, from: item.position, to: items.get(item.id)!.position }));
  const walls = wallMoves(floor, previous);
  if (!walls.some(move => move.changed) && !fixtures.some(({ from, to }) => !near(from, to))) return false;

  const runs = pipes.flatMap(pipe => {
    const before = old.get(pipe.id);
    if (!before || JSON.stringify(before.points) !== JSON.stringify(pipe.points)) return [];
    const nodes = nodesOf(pipe), moved = new Map<number, Point>(), pinned = new Set<number>();
    const mine = walls.filter(({ wall }) => canJoin(wall, pipe));
    nodes.forEach((node, i) => {
      const fixture = fixtures.find(({ item, from }) => near(from, node.at) && canJoin(item, pipe));
      if (fixture) pinned.add(i);
      const to = fixture ? fixture.to : besideMoved(node.at, mine);
      if (to && distance(to, node.at) > 0.05) moved.set(i, to);
    });
    return [{ pipe, nodes, moved, pinned, shape: null as ReturnType<typeof reshape> | null }];
  });
  const joins = (pipe: Pipe, p: Point) => runs.filter(other => other.pipe !== pipe && other.pipe.fluid === pipe.fluid && canJoin(other.pipe, pipe) && closest(other.pipe.points, p).distance <= TOUCH);
  const shapeOf = (run: typeof runs[number]) => reshape(run.nodes, run.moved, i => run.pinned.has(i) || joins(run.pipe, run.nodes[i].at).length > 0);

  // An end on another pipe goes where that pipe goes, which may move the next one: a few rounds settle a branch.
  for (let turn = 0; turn < 6; turn++) {
    for (const run of runs) run.shape = run.moved.size ? shapeOf(run) : null;
    let changed = false;
    for (const run of runs) for (const i of new Set([0, run.nodes.length - 1])) {
      if (run.moved.has(i) || run.pinned.has(i)) continue;
      const host = joins(run.pipe, run.nodes[i].at).find(other => other.shape);
      if (!host) continue;
      const corner = host.nodes.findIndex(node => near(node.at, run.nodes[i].at)), to = corner >= 0 ? host.shape!.at[corner] : closest(host.shape!.points, run.nodes[i].at);
      if (distance(to, run.nodes[i].at) <= 0.05) continue;
      run.moved.set(i, { x: to.x, y: to.y });
      changed = true;
    }
    if (!changed) break;
  }

  let any = false;
  for (const { pipe, shape } of runs) {
    if (!shape || shape.points.length < 2) continue;
    pipe.points = slopesEvenly(pipe.points) ? evenSlope(shape.points, shape.points[0].z, shape.points.at(-1)!.z) : shape.points;
    any = true;
  }
  return any;
}
