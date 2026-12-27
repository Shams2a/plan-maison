import { getWallEndHeight, getWallStartHeight, type Floor, type Pipe, type Point, type Project, type SectionLine, type Stair, type Wall } from '$lib/models/types';
import { floorElevations } from '$lib/utils/floors';
import { getFurnitureSize } from '$lib/utils/furnitureCatalog';
import { furnitureElevation } from '$lib/utils/furnitureElevation';
import { FIXTURES } from '../pipes/pipes';
import { roofParts } from '../roof/roofParts';
import { shownRoofs, type ShownRoof } from '../roof/houseRoofs';
import { heightOn, ROOF_THICKNESS, shellFaces, type RoofPiece } from '../roof/planRoof';
import { belowRoof } from '../roof/roofTrim';
import { ceilingHeightAt, roomCeilingPlane } from '$lib/utils/roomCeilingPlane';
import { resolveRoomGeometry } from '$lib/utils/roomDetection';
import { roomHoles } from '$lib/utils/roomNesting';
import { stairRises, stairSpan } from '$lib/utils/stairLevels';
import { slabCuts } from '../slabs/slabs';
import { slabOpenings, stairCuts, stairOutline } from '$lib/utils/stairOpenings';
import { stairFlights, stairIsFlipped } from '$lib/utils/stairPlanGeometry';
import { winderLayout } from '$lib/utils/stairWinder';
import { pathOpening, roomCeilingHeight, wallPathProfile, wallProfileSpans, type WallOpening } from '$lib/utils/wallProfiles';
import { openingWork, standingWalls, type WorkStatus } from '../status';

/**
 * A vertical section of the house: what a plane through a line of the plan cuts, and what stands behind it.
 * Everything here is pure. The drawing's own axes are `u`, centimetres to the viewer's right along the line,
 * and `z`, centimetres above the ground; `v` is the depth behind the plane.
 */
export interface UZ { u: number; z: number }
interface UV { u: number; v: number }
type Solid = 'wall' | 'slab' | 'column' | 'stair' | 'furniture' | 'roof';
/** `id` is the element of the plan that a shape stands for. */
export interface CutPiece { kind: Solid; id?: string; points: UZ[]; work?: WorkStatus }
export interface CutOpening { kind: 'door' | 'window'; id: string; from: number; to: number; bottom: number; top: number; /** The plane runs along the wall, so the opening is seen from the front. */ along: boolean; work?: WorkStatus }
export interface SeenFace { kind: Solid | 'door' | 'window'; id?: string; points: UZ[]; /** Facets of a curve join without a line. */ facet?: boolean; work?: WorkStatus }
export interface SectionRoom { name: string; from: number; to: number; floor: number; ceiling?: number; level: number }
export interface SectionPipe { id: string; fluid: Pipe['fluid']; diameter: number; work?: WorkStatus; /** One point: the pipe crosses the plane. */ points: UZ[]; hidden: boolean }
/** A sink, a shower, a toilet: what pipes lead to. */
export interface SectionFixture { id: string; catalogId: string; from: number; to: number; bottom: number; top: number }
/** `under` follows the slope; `low` are the zones without LOW_HEADROOM; `high` is the clearest place. */
export interface SectionHeadroom { floor: number; low: UZ[][]; high: { u: number; height: number } | null }
/** `kind` is what moves. The roof's own heights are counted from `base`, the floor of its storey. */
export interface RoofGrip extends UZ { roofId: string; floorId: string; kind: 'eave' | 'ridge'; base: number; /** The low edges that move with an 'eave'. */ low?: number }
export interface SectionDrawing {
  cut: CutPiece[]; openings: CutOpening[];
  /** Behind the plane, farthest first. */
  seen: SeenFace[]; pipes: SectionPipe[]; rooms: SectionRoom[]; ceilings: UZ[][];
  /** The plumbing fixtures in view. */
  fixtures: SectionFixture[];
  /** Under a slope: the clear height over a floor or a mezzanine, and where it is too low to stand. */
  headroom: SectionHeadroom[];
  /** Where a roof can be pulled: its low edge and its ridge. */
  grips: RoofGrip[];
  /** Heights worth a mark, lowest first. */
  levels: number[];
  bounds: { left: number; right: number; bottom: number; top: number };
  /** What the plane cuts, for the ground line and the overall width. Null when it passes beside the house. */
  extent: { left: number; right: number } | null;
  /** The thickness of a floor is not in the file, so the space down to the walls below was used. */
  guessedFloors: boolean;
}

/** Less than this over a floor does not count as living space (loi Carrez). */
export const LOW_HEADROOM = 180;
/** Thickness of a floor when neither the file nor the walls below say it: the 3D view's own. */
const DEFAULT_SLAB = 5;
/** More than this between two storeys is a void, not the thickness of a floor. */
const MAX_GUESSED_SLAB = 60;
const LINE_MARGIN = 60;

interface Corner extends UV { top: number; bottom: number }
interface P3 extends UV { z: number }
interface Face extends SeenFace { plane: { u: number; z: number; c: number }; over: SeenFace[]; box: [number, number, number, number] }

/** The line's axes: `right` for the viewer, who looks along `into`. */
export function sectionFrame(line: Pick<SectionLine, 'start' | 'end' | 'flipped'>) {
  const length = Math.hypot(line.end.x - line.start.x, line.end.y - line.start.y) || 1, sign = line.flipped ? -1 : 1;
  const right = { x: (line.end.x - line.start.x) / length * sign, y: (line.end.y - line.start.y) / length * sign };
  // The plan's y points down the screen: looking up the screen, the right hand is +x.
  const into = { x: right.y, y: -right.x };
  return { right, into, at: (p: Point): UV => ({ u: (p.x - line.start.x) * right.x + (p.y - line.start.y) * right.y, v: (p.x - line.start.x) * into.x + (p.y - line.start.y) * into.y }) };
}

/** The rectangle around the walls of every floor, grown a little. Null without walls. */
function houseBox(floors: readonly Floor[]) {
  const points = floors.flatMap(floor => floor.walls.flatMap(wall => [wall.start, wall.end, ...wall.curvePoint ? [wall.curvePoint] : []]));
  if (!points.length) return null;
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  return { minX: Math.min(...xs) - LINE_MARGIN, maxX: Math.max(...xs) + LINE_MARGIN, minY: Math.min(...ys) - LINE_MARGIN, maxY: Math.max(...ys) + LINE_MARGIN };
}

/** The line as the plan shows it: right across the house, whatever short stroke it was drawn with. */
export function shownLine(line: Pick<SectionLine, 'start' | 'end'>, floors: readonly Floor[]): [Point, Point] {
  const box = houseBox(floors), { start, end } = line, dx = end.x - start.x, dy = end.y - start.y;
  if (!box || (!dx && !dy)) return [start, end];
  let from = -Infinity, to = Infinity;
  for (const [origin, step, low, high] of [[start.x, dx, box.minX, box.maxX], [start.y, dy, box.minY, box.maxY]]) {
    if (Math.abs(step) < 1e-9) continue;
    const a = (low - origin) / step, b = (high - origin) / step;
    from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b));
  }
  // Beside the house, the stroke itself is all there is to show.
  if (!(to > from)) return [start, end];
  return [from, to].map(t => ({ x: start.x + dx * t, y: start.y + dy * t })) as [Point, Point];
}

/** How far the line can slide each way before it leaves the house, along the viewer's gaze. */
export function slideRange(line: SectionLine, floors: readonly Floor[]): { min: number; max: number } {
  const box = houseBox(floors), { into } = sectionFrame(line);
  if (!box) return { min: 0, max: 0 };
  const depths = [[box.minX, box.minY], [box.maxX, box.minY], [box.maxX, box.maxY], [box.minX, box.maxY]].map(([x, y]) => (x - line.start.x) * into.x + (y - line.start.y) * into.y);
  return { min: Math.min(0, ...depths), max: Math.max(0, ...depths) };
}

/** The next free letter: A, B … Z, then A2. */
export function nextSectionName(lines: readonly Pick<SectionLine, 'name'>[]): string {
  const taken = new Set(lines.map(line => line.name));
  for (let round = 1; ; round++) for (let i = 0; i < 26; i++) {
    const name = String.fromCharCode(65 + i) + (round > 1 ? round : '');
    if (!taken.has(name)) return name;
  }
}

/** Where a ring crosses the plane, in pairs: inside from the first to the second, and so on. */
function crossings(ring: readonly UV[]): [number, number][] {
  const at: number[] = [];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length];
    if ((p.v >= 0) !== (q.v >= 0)) at.push(p.u + (q.u - p.u) * p.v / (p.v - q.v));
  });
  at.sort((a, b) => a - b);
  const pairs: [number, number][] = [];
  for (let i = 0; i + 1 < at.length; i += 2) if (at[i + 1] - at[i] > 0.05) pairs.push([at[i], at[i + 1]]);
  return pairs;
}
function without(spans: [number, number][], holes: readonly [number, number][]): [number, number][] {
  for (const [a, b] of holes) spans = spans.flatMap(([from, to]): [number, number][] => b <= from || a >= to ? [[from, to]] : [[from, a], [b, to]].filter(([x, y]) => y - x > 0.05) as [number, number][]);
  return spans;
}

/** The slice through an upright convex solid. */
function slice(ring: readonly Corner[]): UZ[] | null {
  const ends = ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length];
    if ((p.v >= 0) === (q.v >= 0)) return [];
    const t = p.v / (p.v - q.v), mix = (a: number, b: number) => a + (b - a) * t;
    return [{ u: mix(p.u, q.u), top: mix(p.top, q.top), bottom: mix(p.bottom, q.bottom) }];
  }).sort((a, b) => a.u - b.u);
  if (ends.length < 2) return null;
  const a = ends[0], b = ends[ends.length - 1];
  return b.u - a.u < 0.05 || Math.max(a.top - a.bottom, b.top - b.bottom) < 0.05 ? null
    : [{ u: a.u, z: a.bottom }, { u: b.u, z: b.bottom }, { u: b.u, z: b.top }, { u: a.u, z: a.top }];
}

/** The part of a polygon behind the plane. */
function behind(points: readonly P3[]): P3[] {
  return points.flatMap((p, i) => {
    const q = points[(i + 1) % points.length], keep = p.v >= 0 ? [p] : [];
    if ((p.v >= 0) === (q.v >= 0)) return keep;
    const t = p.v / (p.v - q.v);
    return [...keep, { u: p.u + (q.u - p.u) * t, v: 0, z: p.z + (q.z - p.z) * t }];
  });
}
const flat = (points: readonly P3[]): UZ[] => points.map(({ u, z }) => ({ u, z }));
const clockwise = (ring: readonly UV[]) => ring.reduce((sum, p, i) => { const q = ring[(i + 1) % ring.length]; return sum + p.u * q.v - q.u * p.v; }, 0) < 0;

/** A face seen from the front, or null when it is edge-on, in front of the plane or too small to see. */
function face(solid: P3[], look: Pick<SeenFace, 'kind' | 'id' | 'work' | 'facet'>): Face | null {
  const points = behind(solid);
  if (points.length < 3) return null;
  let nu = 0, nv = 0, nz = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    nu += (p.v - q.v) * (p.z + q.z); nv += (p.z - q.z) * (p.u + q.u); nz += (p.u - q.u) * (p.v + q.v);
  });
  if (Math.abs(nv) < 0.2) return null;
  const p = points[0], us = points.map(q => q.u), zs = points.map(q => q.z);
  return { ...look, points: flat(points), over: [], plane: { u: -nu / nv, z: -nz / nv, c: p.v + (nu * p.u + nz * p.z) / nv }, box: [Math.min(...us), Math.max(...us), Math.min(...zs), Math.max(...zs)] };
}
const depth = (f: Face, u: number, z: number) => f.plane.c + f.plane.u * u + f.plane.z * z;

/** The faces of an upright solid that look at the viewer; `edge` is the side of the ring each one stands on. */
function sides(ring: Corner[], look: Pick<SeenFace, 'kind' | 'id' | 'work' | 'facet'>): (Face & { edge: number })[] {
  const turned = clockwise(ring);
  return ring.flatMap((from, edge) => {
    const to = ring[(edge + 1) % ring.length], [p, q] = turned ? [to, from] : [from, to];
    if (q.u - p.u < 0.1) return []; // seen from the back, or edge-on
    const seen = face([{ ...p, z: p.bottom }, { ...q, z: q.bottom }, { ...q, z: q.top }, { ...p, z: p.top }], look);
    return seen ? { ...seen, edge } : [];
  });
}

/** Farthest first. Upright faces that do not cross always have such an order; if two do cross, either may win. */
function farFirst(faces: Face[]): Face[] {
  const state = new Uint8Array(faces.length), order: Face[] = [];
  const visit = (i: number) => {
    state[i] = 1;
    const a = faces[i];
    for (let j = 0; j < faces.length; j++) {
      if (state[j]) continue;
      const b = faces[j], left = Math.max(a.box[0], b.box[0]), right = Math.min(a.box[1], b.box[1]), low = Math.max(a.box[2], b.box[2]), high = Math.min(a.box[3], b.box[3]);
      if (right - left < 0.2 || high - low < 0.2) continue;
      const u = (left + right) / 2, z = (low + high) / 2;
      if (depth(b, u, z) > depth(a, u, z) + 0.01) visit(j);
    }
    order.push(a);
  };
  faces.forEach((_, i) => { if (!state[i]) visit(i); });
  return order;
}

/** The steps, winders and landings of a stair as upright blocks, in plan coordinates. */
function stairBlocks(stair: Stair, base: number, rise: number): { ring: Point[]; top: number; bottom: number }[] {
  const angle = stair.rotation * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle), step = rise / Math.max(1, stair.riserCount);
  const place = (p: Point): Point => ({ x: stair.position.x + p.x * c - p.y * s, y: stair.position.y + p.x * s + p.y * c });
  const block = (ring: Point[], risers: number) => {
    const top = base + risers * step;
    return { ring: ring.map(place), top, bottom: Math.max(base, top - step - 10) };
  };
  if (stair.stairType === 'spiral') return [{ ring: stairOutline(stair), top: base + rise, bottom: base }];
  const { runs, landings } = stairFlights(stair), blocks = [];
  for (const run of runs) for (let i = 0; i < run.risers; i++) {
    const side = { x: -run.dir.y * run.width / 2, y: run.dir.x * run.width / 2 }, going = run.length / run.risers;
    const at = (along: number, across: number) => ({ x: run.start.x + run.dir.x * along + side.x * across, y: run.start.y + run.dir.y * along + side.y * across });
    blocks.push(block([at(i * going, -1), at((i + 1) * going, -1), at((i + 1) * going, 1), at(i * going, 1)], run.firstRiser + i + 1));
  }
  for (const r of landings) blocks.push(block([{ x: r.x, y: r.y }, { x: r.x + r.width, y: r.y }, { x: r.x + r.width, y: r.y + r.height }, { x: r.x, y: r.y + r.height }], r.atRiser));
  const mirror = stairIsFlipped(stair) ? -1 : 1;
  if (stair.stairType === 'winder') for (const tread of winderLayout(stair).winders) blocks.push(block(tread.polygon.map(p => ({ x: mirror * p.x, y: p.y })), tread.atRiser + 1));
  return blocks;
}

function hull(points: UZ[]): UZ[] {
  const sorted = [...points].sort((a, b) => a.u - b.u || a.z - b.z);
  const half = (list: UZ[]) => {
    const out: UZ[] = [];
    for (const p of list) {
      while (out.length > 1 && (out[out.length - 1].u - out[out.length - 2].u) * (p.z - out[out.length - 2].z) - (out[out.length - 1].z - out[out.length - 2].z) * (p.u - out[out.length - 2].u) <= 1e-9) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** Sections follow the house, facades look at it from outside. Front is the side at the bottom of the plan. */
export type FacadeSide = 'front' | 'back' | 'left' | 'right';
export const FACADES: readonly FacadeSide[] = ['front', 'back', 'left', 'right'];
export type SectionWay = 'length' | 'width';

/** The house without the margin of its lines. */
function bareBox(floors: readonly Floor[]) {
  const box = houseBox(floors);
  return box && { minX: box.minX + LINE_MARGIN, maxX: box.maxX - LINE_MARGIN, minY: box.minY + LINE_MARGIN, maxY: box.maxY - LINE_MARGIN };
}

/** A line beside the house, looking at it; far enough to have the eaves behind it. */
export function facadeLine(floors: readonly Floor[], side: FacadeSide): Pick<SectionLine, 'start' | 'end'> | null {
  const box = bareBox(floors);
  if (!box) return null;
  const covered = floors.flatMap(floor => [...roofParts(floor).flatMap(roof => roof.solid.points), ...shownRoofs(floor).flatMap(roof => roof.pieces.flatMap(piece => piece.ring))]);
  const eaves = Math.max(0, ...covered.flatMap(p => [box.minX - p.x, p.x - box.maxX, box.minY - p.y, p.y - box.maxY]));
  const away = eaves + LINE_MARGIN, minX = box.minX - away, maxX = box.maxX + away, minY = box.minY - away, maxY = box.maxY + away;
  return {
    front: { start: { x: minX, y: maxY }, end: { x: maxX, y: maxY } }, back: { start: { x: maxX, y: minY }, end: { x: minX, y: minY } },
    left: { start: { x: minX, y: minY }, end: { x: minX, y: maxY } }, right: { start: { x: maxX, y: maxY }, end: { x: maxX, y: minY } },
  }[side];
}

const lengthwise = (box: { minX: number; maxX: number; minY: number; maxY: number }) => box.maxX - box.minX >= box.maxY - box.minY;

/** Right through the middle of the house, along it or across it, and beside a wall rather than inside one. */
export function middleLine(floors: readonly Floor[], way: SectionWay): Pick<SectionLine, 'start' | 'end'> | null {
  const box = bareBox(floors);
  if (!box) return null;
  const level = lengthwise(box) === (way === 'length'), middle = level ? (box.minY + box.maxY) / 2 : (box.minX + box.maxX) / 2;
  const inWall = (at: number) => floors.some(floor => floor.walls.some(({ start, end, thickness }) => {
    const [a, b] = level ? [start.y, end.y] : [start.x, end.x], run = level ? Math.abs(end.x - start.x) : Math.abs(end.y - start.y);
    return Math.abs(a - b) < run * 0.1 && Math.min(a, b) - thickness / 2 - 5 < at && at < Math.max(a, b) + thickness / 2 + 5;
  }));
  const reach = (level ? box.maxY - box.minY : box.maxX - box.minX) / 4;
  let at = middle;
  for (let off = 0; off <= reach; off += 10) {
    const free = [middle + off, middle - off].find(place => !inWall(place));
    if (free !== undefined) { at = free; break; }
  }
  at = Math.round(at * 10) / 10;
  return level ? { start: { x: box.minX - LINE_MARGIN, y: at }, end: { x: box.maxX + LINE_MARGIN, y: at } } : { start: { x: at, y: box.minY - LINE_MARGIN }, end: { x: at, y: box.maxY + LINE_MARGIN } };
}

/** Whether a line cuts the house along or across it; null for one at an angle or beside it. */
export function sectionWay(line: Pick<SectionLine, 'start' | 'end'>, floors: readonly Floor[]): SectionWay | null {
  const box = bareBox(floors), dx = Math.abs(line.end.x - line.start.x), dy = Math.abs(line.end.y - line.start.y);
  if (!box || Math.min(dx, dy) > Math.max(dx, dy) * 0.05) return null;
  const level = dx > dy, at = level ? line.start.y : line.start.x;
  if (at < (level ? box.minY : box.minX) || at > (level ? box.maxY : box.maxX)) return null;
  return level === lengthwise(box) ? 'length' : 'width';
}

/** A line drawn beside the house would look away from it half of the time: which way shows the house. */
export function looksAway(line: Pick<SectionLine, 'start' | 'end' | 'flipped'>, floors: readonly Floor[]): boolean {
  const { at } = sectionFrame(line), points = floors.flatMap(floor => floor.walls.flatMap(wall => [wall.start, wall.end]));
  return points.length > 0 && points.every(p => at(p).v < 0);
}

/** `floors` are the floors of one building, as the chosen state of the works shows them. */
export function drawSection(floors: Floor[], line: SectionLine, show: { furniture?: boolean } = {}): SectionDrawing {
  const { at, right: along } = sectionFrame(line);
  const cut: CutPiece[] = [], openings: CutOpening[] = [], faces: Face[] = [], rooms: SectionRoom[] = [], ceilings: UZ[][] = [], levels = new Set<number>(), basins: (SectionFixture & { eye: P3 })[] = [];
  const runs: { pipe: Pipe; points: P3[] }[] = [];
  const undersides: { ends: [UZ, UZ][]; work?: WorkStatus }[] = [], grips: RoofGrip[] = [], storeys: { from: number; to: number; z: number; mezzanine: boolean }[] = [];
  const levelled = floorElevations(floors);
  let guessedFloors = false, below: { top: number } | null = null;

  // The roofs in the drawing's own terms: they end the walls under them.
  const covers = levelled.flatMap(({ floor, elevation }) => shownRoofs(floor).filter(({ work }) => work !== 'demolish').map(({ pieces }) => ({ elevation, pieces: pieces.map(({ ring, plane }): RoofPiece => ({
    ring: ring.map(p => { const { u, v } = at(p); return { x: u, y: v }; }),
    plane: { a: plane.a * along.x + plane.b * along.y, b: plane.a * along.y - plane.b * along.x, c: heightOn(plane, line.start) + elevation },
  })) })));
  const trimmed = (points: P3[], elevation: number): P3[][] => covers.filter(cover => cover.elevation >= elevation - 1).reduce((parts, { pieces }) => parts.flatMap(item => belowRoof(item.map(p => [p.u, p.v, p.z]), pieces).map(part => part.map(([u, v, z]) => ({ u, v, z })))), [points]);

  const partsOf = (seen: Face, elevation: number): Face[] => {
    const parts = trimmed(seen.points.map(p => ({ ...p, v: depth(seen, p.u, p.z) })), elevation);
    if (parts.length === 1 && parts[0].length === seen.points.length) return [seen];
    return parts.map(part => { const us = part.map(p => p.u), zs = part.map(p => p.z); return { ...seen, over: [], points: flat(part), box: [Math.min(...us), Math.max(...us), Math.min(...zs), Math.max(...zs)] }; });
  };

  const add = (kind: Solid, id: string, ring: Corner[], work?: WorkStatus, base = 0) => {
    const points = slice(ring), wall = kind === 'wall';
    if (points) for (const part of wall ? trimmed(points.map(p => ({ ...p, v: 0.01 })), base).map(flat) : [points]) cut.push({ kind, id, points: part, ...work && { work } });
    for (const seen of sides(ring, { kind, id, ...work && { work } })) faces.push(...wall ? partsOf(seen, base) : [seen]);
  };
  const upright = (ring: Point[], bottom: number, top: number): Corner[] => ring.map(p => ({ ...at(p), top, bottom }));

  for (const { floor, elevation } of levelled) {
    // A storey that is not there in this state of the house has no floor level to show.
    if (![floor.walls, floor.stairs, floor.columns, floor.furniture, floor.pipes, floor.slabs, floor.roofs].some(items => items?.length)) continue;
    levels.add(elevation);
    const gap = below ? elevation - below.top : NaN;
    let slab = floor.slabThickness ?? DEFAULT_SLAB;
    if (!floor.slabThickness && gap > 0 && gap <= MAX_GUESSED_SLAB) { slab = gap; guessedFloors = true; }
    const walls = new Map(floor.walls.map(wall => [wall.id, wall])), standing = standingWalls(floor.walls);

    const spansOfWalls: [number, number][] = [];
    for (const wall of floor.walls) addWall(wall, floor, elevation, slab, walls, spansOfWalls);

    const geometry = resolveRoomGeometry(floor), holes = roomHoles(geometry.map(item => item.polygon)), stairs = stairCuts(floors, floor.id).floor.map(ring => crossings(ring.map(at))).flat();
    const slabs = floor.slabs ?? [], laid: [number, number][] = [], stairRings = slabOpenings(floors, floor.id).map(opening => opening.polygon);
    for (const item of slabs) {
      if (item.kind === 'void') continue;
      const cuts = slabCuts(item, slabs, stairRings).map(ring => crossings(ring.map(at))).flat(), top = elevation + item.z, bottom = top - item.thickness, spans = crossings(item.points.map(at));
      for (const [from, to] of without(spans, cuts)) cut.push({ kind: 'slab', id: item.id, points: [{ u: from, z: bottom }, { u: to, z: bottom }, { u: to, z: top }, { u: from, z: top }], ...item.work && { work: item.work } });
      if (!item.z) laid.push(...spans);
      if (item.z >= 100 && item.work !== 'demolish') for (const [from, to] of without(spans, cuts)) storeys.push({ from, to, z: top, mezzanine: true });
      faces.push(...sides(upright(item.points, bottom, top), { kind: 'slab', id: item.id, ...item.work && { work: item.work } }));
      if (item.z) levels.add(top);
    }
    geometry.forEach(({ room, polygon }, i) => {
      const spans = without(crossings(polygon.map(at)), holes[i].flatMap(hole => crossings(hole.map(at))));
      // Where a slab was drawn, it is the floor.
      if (!room.floorOpening) for (const [from, to] of without(without(spans, stairs), laid)) {
        cut.push({ kind: 'slab', points: [{ u: from, z: elevation - slab }, { u: to, z: elevation - slab }, { u: to, z: elevation }, { u: from, z: elevation }] });
      }
      const level = roomCeilingHeight(room.walls, standing), plane = level === undefined ? roomCeilingPlane(room.walls, standing) : undefined;
      for (const [from, to] of without(spans, spansOfWalls)) {
        if (to - from < 20) continue;
        const height = (u: number) => {
          if (level !== undefined || !plane) return level;
          return ceilingHeightAt(plane, line.start.x + along.x * u, line.start.y + along.y * u);
        };
        storeys.push({ from, to, z: elevation, mezzanine: false });
        // Under a roof with a mezzanine, the room goes up to the slopes.
        const lofty = !!floor.roofs?.length && slabs.some(item => item.kind === 'mezzanine' && item.work !== 'demolish');
        const a = lofty ? undefined : height(from), b = lofty ? undefined : height(to), middle = lofty ? undefined : height((from + to) / 2);
        if (a !== undefined && b !== undefined) ceilings.push([{ u: from, z: elevation + a }, { u: to, z: elevation + b }]);
        rooms.push({ name: room.name, from, to, floor: elevation, ...middle !== undefined && { ceiling: elevation + middle }, level: elevation });
      }
    });

    for (const column of floor.columns ?? []) {
      const r = (column.diameter || 30) / 2, turn = column.rotation * Math.PI / 180, count = column.shape === 'round' ? 16 : 4, reach = count === 4 ? r * Math.SQRT2 : r;
      const ring = Array.from({ length: count }, (_, i) => { const a = turn + (i + 0.5) * 2 * Math.PI / count; return { x: column.position.x + reach * Math.cos(a), y: column.position.y + reach * Math.sin(a) }; });
      const corners = upright(ring, elevation, elevation + (column.height || 280)), points = slice(corners);
      if (points) cut.push({ kind: 'column', id: column.id, points, ...column.work && { work: column.work } });
      faces.push(...sides(corners, { kind: 'column', id: column.id, facet: count > 4, ...column.work && { work: column.work } }));
    }
    const rises = stairRises(floors, floor.id);
    for (const stair of floor.stairs ?? []) {
      const { base, rise } = stairSpan(stair, rises);
      for (const block of stairBlocks(stair, elevation + base, rise)) add('stair', stair.id, upright(block.ring, block.bottom, block.top), stair.work);
    }
    for (const item of floor.furniture) {
      // What the pipes lead to stays when the rest of the furniture goes.
      const fixture = FIXTURES.has(item.catalogId);
      if (!fixture && !show.furniture) continue;
      const { width, depth: deep, height } = getFurnitureSize(item), a = item.rotation * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), low = elevation + furnitureElevation(item);
      const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: item.position.x + (x * width * c - y * deep * s) / 2, y: item.position.y + (x * width * s + y * deep * c) / 2 }));
      const corners = upright(ring, low, low + height), behind = corners.filter(p => p.v >= 0);
      add('furniture', item.id, corners);
      if (fixture && behind.length) {
        const us = corners.map(p => p.u), from = Math.min(...us), to = Math.max(...us);
        basins.push({ id: item.id, catalogId: item.catalogId, from, to, bottom: low, top: low + height, eye: { u: (from + to) / 2, v: Math.min(...behind.map(p => p.v)), z: low + height / 2 } });
      }
    }
    for (const roof of roofParts(floor)) {
      const mark = roof.work && { work: roof.work };
      const base = elevation + roof.eaves, points = roof.solid.points.map(p => ({ ...at(p), z: base + p.z }));
      const slices = roof.solid.faces.flatMap(ring => ring.flatMap((index, i) => {
        const p = points[index], q = points[ring[(i + 1) % ring.length]];
        if ((p.v >= 0) === (q.v >= 0)) return [];
        const t = p.v / (p.v - q.v);
        return [{ u: p.u + (q.u - p.u) * t, z: p.z + (q.z - p.z) * t }];
      }));
      const outline = hull(slices);
      if (outline.length > 2) cut.push({ kind: 'roof', points: outline, ...mark });
      const seen = roof.solid.faces.flatMap(ring => face(ring.map(index => points[index]), { kind: 'roof', ...mark }) ?? []);
      faces.push(...seen);
      // The highest point in view: the ridge may stand in front of the plane.
      const heights = [...outline, ...seen.flatMap(part => part.points)].map(p => p.z);
      if (heights.length) levels.add(Math.max(...heights));
    }
    for (const roof of shownRoofs(floor, levelled)) addRoof(roof, floor.id, elevation);
    for (const pipe of floor.pipes ?? []) runs.push({ pipe, points: pipe.points.map(p => ({ ...at(p), z: elevation + p.z })) });

    const tops = standing.map(wall => Math.max(getWallStartHeight(wall), getWallEndHeight(wall)));
    below = tops.length ? { top: elevation + Math.max(...tops) } : null;
  }
  if (below) levels.add(below.top);

  function addRoof(roof: ShownRoof, floorId: string, base: number) {
    const mark = roof.work && { work: roof.work }, id = roof.roof.id, ends: [UZ, UZ][] = [];
    for (const { ring, plane } of roof.pieces) {
      const cutAt = ring.flatMap((p, i) => {
        const q = ring[(i + 1) % ring.length], a = at(p), b = at(q);
        if ((a.v >= 0) === (b.v >= 0)) return [];
        const t = a.v / (a.v - b.v), on = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
        return [{ u: at(on).u, z: base + heightOn(plane, on) }];
      }).sort((a, b) => a.u - b.u);
      if (cutAt.length > 1 && cutAt[cutAt.length - 1].u - cutAt[0].u > 0.05) ends.push([cutAt[0], cutAt[cutAt.length - 1]]);
    }
    ends.sort((a, b) => a[0].u - b[0].u);
    // Parts that follow each other are one piece of roof.
    const bands: UZ[][] = [];
    for (const [a, b] of ends) {
      const last = bands.at(-1), tail = last?.at(-1);
      if (last && tail && Math.abs(tail.u - a.u) < 0.5 && Math.abs(tail.z - a.z) < 0.5) last.push(b); else bands.push([a, b]);
    }
    for (const band of bands) cut.push({ kind: 'roof', id, points: [...band, ...[...band].reverse().map(({ u, z }) => ({ u, z: z + ROOF_THICKNESS }))], ...mark });
    if (roof.work !== 'demolish') undersides.push({ ends });
    const seen = shellFaces(roof).flatMap(ring => face(ring.map(p => ({ ...at(p), z: base + p.z })), { kind: 'roof', id, ...mark }) ?? []);
    faces.push(...seen);
    const heights = [...bands.flat().map(p => p.z + ROOF_THICKNESS), ...seen.flatMap(part => part.points.map(p => p.z))];
    if (heights.length) levels.add(Math.max(...heights));
    for (const { wall, ring, bottom, band } of roof.walls) add('wall', wall.id, ring.map((p, i) => ({ ...at(p), top: base + p.top, bottom: base + (i === 0 || i === 3 ? bottom[0] : bottom[1]) })), band ? wall.work : roof.work ?? wall.work, base);
    if (roof.work === 'demolish' || !ends.length) return;
    const all = bands.flat(), ridge = all.reduce((best, p) => p.z > best.z + 0.1 ? p : best), eave = all.reduce((best, p) => p.z < best.z - 0.1 ? p : best);
    // One for each height of its low edges, where the plane crosses them.
    const { points, edges, lows, z } = roof.roof, crossed = new Map<number, number>();
    if (lows) points.forEach((p, i) => {
      const a = at(p), b = at(points[(i + 1) % points.length]), low = lows[i] ?? z;
      if (edges[i] === 'eave' && (a.v >= 0) !== (b.v >= 0) && !crossed.has(low)) crossed.set(low, a.u + (b.u - a.u) * a.v / (a.v - b.v));
    });
    if (crossed.size) for (const [low, u] of crossed) grips.push({ u, z: base + low + ROOF_THICKNESS / 2, roofId: id, floorId, kind: 'eave', base, low });
    else grips.push({ u: eave.u, z: eave.z + ROOF_THICKNESS / 2, roofId: id, floorId, kind: 'eave', base });
    if (ridge.z - eave.z > 5) grips.push({ u: ridge.u, z: ridge.z + ROOF_THICKNESS, roofId: id, floorId, kind: 'ridge', base });
  }

  /** The slope over a floor, where no other floor hangs between them. */
  const headroom = storeys.flatMap(({ from, to, z, mezzanine }): SectionHeadroom[] => {
    const under = undersides.flatMap(({ ends }) => ends).flatMap(([a, b]): [UZ, UZ][] => {
      const low = Math.max(a.u, from), high = Math.min(b.u, to), on = (u: number) => ({ u, z: a.z + (b.z - a.z) * (u - a.u) / (b.u - a.u) });
      const free = without(high - low > 1 ? [[low, high]] : [], storeys.filter(other => other.z > z + 1).map(other => [other.from, other.to] as [number, number]));
      return free.map(([p, q]) => [on(p), on(q)] as [UZ, UZ]).filter(([p, q]) => p.z > z || q.z > z);
    });
    if (!under.length) return [];
    const top = under.flat().reduce((best, p) => p.z > best.z ? p : best), limit = z + LOW_HEADROOM;
    const low = under.flatMap(([p, q]): UZ[][] => {
      if (p.z >= limit && q.z >= limit) return [];
      const cross = p.u + (q.u - p.u) * (limit - p.z) / (q.z - p.z || 1), mid = { u: cross, z: limit }, [a, b] = p.z >= limit ? [mid, q] : q.z >= limit ? [p, mid] : [p, q];
      return b.u - a.u < 1 ? [] : [[{ u: a.u, z }, { u: b.u, z }, { u: b.u, z: Math.max(z, b.z) }, { u: a.u, z: Math.max(z, a.z) }]];
    });
    // On an ordinary storey the ceiling height says enough, unless one cannot stand everywhere.
    return low.length || mezzanine ? [{ floor: z, low, high: { u: Math.min(to - 25, Math.max(from + 25, top.u)), height: top.z - z } }] : [];
  });

  function addWall(wall: Wall, floor: Floor, elevation: number, slab: number, walls: ReadonlyMap<string, Wall>, crossed: [number, number][]) {
    const half = wall.thickness / 2, doors = floor.doors.filter(door => door.wallId === wall.id), windows = floor.windows.filter(window => window.wallId === wall.id);
    const path = wallPathProfile(wall), work = wall.work, curved = path.spans.length > 1;
    const holes = [...doors.map(item => ({ item, kind: 'door' as const, hole: pathOpening(path, path.distanceAt(item.position), item.width, 0, item.height ?? 210) })),
      ...windows.map(item => ({ item, kind: 'window' as const, hole: pathOpening(path, path.distanceAt(item.position), item.width, item.sillHeight ?? 90, item.height) }))]
      .filter((entry): entry is typeof entry & { hole: WallOpening } => entry.hole !== null);
    const spans = wallProfileSpans(wall, doors, windows);
    spans.forEach((span, index) => {
      const dx = (span.end.x - span.start.x) / span.length, dy = (span.end.y - span.start.y) / span.length;
      const place = (along: number, across: number) => at({ x: span.start.x + dx * along - dy * across, y: span.start.y + dy * along + dx * across });
      const block = (from: number, to: number, bottom: number, topFrom: number, topTo: number): Corner[] => [
        { ...place(from, -half), top: topFrom, bottom }, { ...place(to, -half), top: topTo, bottom }, { ...place(to, half), top: topTo, bottom }, { ...place(from, half), top: topFrom, bottom }];
      // The wall also closes the edge of the floor it stands on.
      const whole = block(0, span.length, elevation - slab, elevation + span.startHeight, elevation + span.endHeight);
      crossed.push(...crossings(whole));
      for (const part of span.segments) {
        const points = slice(block(part.offsetX - part.width / 2, part.offsetX + part.width / 2, elevation + (part.bottomY || -slab), elevation + part.topYLeft, elevation + part.topYRight));
        if (points) for (const piece of trimmed(points.map(p => ({ ...p, v: 0.01 })), elevation)) cut.push({ kind: 'wall', id: wall.id, points: flat(piece), ...work && { work } });
      }
      const middle = place(0, 0), far = place(span.length, 0);
      for (const { item, kind, hole } of holes) {
        const from = Math.max(0, hole.left - span.from), to = Math.min(span.length, hole.right - span.from), state = openingWork(item, walls);
        if (to - from < 0.05) continue;
        const bottom = elevation + hole.bottom, top = elevation + hole.top, points = slice(block(from, to, bottom, top, top));
        if (points) openings.push({ kind, id: item.id, from: points[0].u, to: points[1].u, bottom, top, along: Math.abs(far.u - middle.u) > 0.7 * span.length, ...state && { work: state } });
        // Under a door, the floor's edge goes on.
        const edge = !hole.bottom && slice(block(from, to, elevation - slab, elevation, elevation));
        if (edge) cut.push({ kind: 'slab', points: edge });
      }
      for (const seen of sides(whole, { kind: 'wall', id: wall.id, facet: curved, ...work && { work } })) {
        // Between two facets of a curve there is no end to see.
        if ((seen.edge === 1 && index < spans.length - 1) || (seen.edge === 3 && index > 0)) continue;
        const shown = partsOf(seen, elevation);
        faces.push(...shown);
        if (seen.edge % 2 || !shown.length) continue;
        // On the long faces, the openings are drawn with their wall, so nothing comes between them.
        const across = seen.edge ? half : -half;
        for (const { item, kind, hole } of holes) {
          const from = Math.max(0, hole.left - span.from), to = Math.min(span.length, hole.right - span.from), state = openingWork(item, walls);
          if (to - from < 0.05) continue;
          const a = place(from, across), b = place(to, across);
          const points = behind([{ ...a, z: elevation + hole.bottom }, { ...b, z: elevation + hole.bottom }, { ...b, z: elevation + hole.top }, { ...a, z: elevation + hole.top }]);
          if (points.length > 2) shown[shown.length - 1].over.push({ kind, id: item.id, points: flat(points), ...state && { work: state } });
        }
      }
    });
  }

  const ordered = farFirst(faces);
  const covered = (p: P3) => ordered.some(f => p.u > f.box[0] && p.u < f.box[1] && p.z > f.box[2] && p.z < f.box[3] && depth(f, p.u, p.z) < p.v - 0.5);
  const allPipes = runs.flatMap(({ pipe, points }) => pipePieces(points, covered).map(piece => ({ id: pipe.id, fluid: pipe.fluid, diameter: pipe.diameter, ...pipe.work && { work: pipe.work }, ...piece })));
  const seen = ordered.flatMap(({ kind, id, points, facet, work, over }): SeenFace[] => [{ kind, ...id && { id }, points, ...facet && { facet }, ...work && { work } }, ...over]);
  const solid = cut.filter(piece => piece.kind === 'wall' || piece.kind === 'slab').flatMap(piece => piece.points.map(p => p.u));
  // From beside the house, the pipes inside are nobody's concern.
  const pipes = solid.length ? allPipes : allPipes.filter(pipe => !pipe.hidden), all = [...cut, ...seen, ...pipes].flatMap(item => item.points);
  const range = (values: number[], fallback: [number, number]): [number, number] => values.length ? [Math.min(...values), Math.max(...values)] : fallback;
  const [left, right] = range(all.map(p => p.u), [0, 100]), [bottom, top] = range([0, ...all.map(p => p.z)], [0, 100]);
  return {
    cut, openings, seen, pipes, rooms, ceilings, headroom, grips, guessedFloors, fixtures: basins.filter(({ eye }) => !covered(eye)).map(({ eye: _, ...fixture }) => fixture), bounds: { left, right, bottom, top },
    levels: [...levels].sort((a, b) => a - b), extent: solid.length ? { left: Math.min(...solid), right: Math.max(...solid) } : null,
  };
}

/** A pipe behind the plane, in runs that are in view or hidden, and a point where it crosses the plane. */
function pipePieces(points: readonly P3[], covered: (p: P3) => boolean): { points: UZ[]; hidden: boolean }[] {
  const pieces: { points: UZ[]; hidden: boolean }[] = [], crossed: { points: UZ[]; hidden: boolean }[] = [];
  for (let i = 1; i < points.length; i++) {
    let p = points[i - 1], q = points[i];
    if ((p.v >= 0) !== (q.v >= 0)) {
      const t = p.v / (p.v - q.v), at = { u: p.u + (q.u - p.u) * t, v: 0, z: p.z + (q.z - p.z) * t };
      crossed.push({ points: [{ u: at.u, z: at.z }], hidden: false });
      if (p.v < 0) p = at; else q = at;
    } else if (p.v < 0) continue;
    const count = Math.max(1, Math.ceil(Math.hypot(q.u - p.u, q.v - p.v, q.z - p.z) / 15));
    const mid = (t: number): P3 => ({ u: p.u + (q.u - p.u) * t, v: p.v + (q.v - p.v) * t, z: p.z + (q.z - p.z) * t });
    for (let k = 0; k < count; k++) {
      const a = mid(k / count), b = mid((k + 1) / count);
      if (Math.hypot(b.u - a.u, b.z - a.z) < 0.05) continue; // straight away from the viewer
      const hidden = covered(mid((k + 0.5) / count)), last = pieces[pieces.length - 1], end = last?.points[last.points.length - 1];
      if (last && last.hidden === hidden && Math.hypot(end!.u - a.u, end!.z - a.z) < 0.05) last.points.push({ u: b.u, z: b.z });
      else pieces.push({ hidden, points: [{ u: a.u, z: a.z }, { u: b.u, z: b.z }] });
    }
  }
  return [...pieces, ...crossed];
}

export const sectionsOf = (project: Project | null | undefined): SectionLine[] => project?.sections ?? [];
