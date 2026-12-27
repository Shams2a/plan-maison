import type { Floor, Wall } from '$lib/models/types';
import { recordRoof } from './roof/roof';
import type { WorkStatus } from './status';
import { near, openingPoint, openingsOf, sameBuild, sameOpening, samePlace, sameSpans, lineOf, spanOn, union, type Opening, type Span } from './wallLine';

/**
 * An edit made in the After view belongs to the works, so the house in Before stays as it is:
 * - what was added is to be built, what was deleted is to be demolished;
 * - what was moved or resized is to be built where it is now (and keeps its id, so it stays selected and can be
 *   moved again), and a copy stays behind to be demolished;
 * - what comes back to where it was is existing again.
 * An element that was itself to be built is simply changed or gone. Finishes (colours, names, notes) are not works.
 */

/** The copy left behind is named after the element: a room keeps its name in Before (see roomDetection's boundaryKey). */
const LEFT = '~was';
type Item = { id: string; work?: WorkStatus };
const LOOSE = ['furniture', 'stairs', 'columns', 'pipes', 'slabs', 'roofs'] as const;
/** What a loose object is made of; anything else about it is finish. */
const FINISH = new Set(['id', 'work', 'color', 'material', 'texture', 'details', 'locked', 'sourceCategory']);
const shape = (item: object) => JSON.stringify(Object.entries(item).filter(([key, value]) => !FINISH.has(key) && value !== undefined).sort(([a], [b]) => a < b ? -1 : 1));

function sameWall(a: Wall, b: Wall): boolean {
  if (!near(a.thickness, b.thickness) || !!a.curvePoint !== !!b.curvePoint || (a.curvePoint && !samePlace(a.curvePoint, b.curvePoint!))) return false;
  const tall = (wall: Wall): [number, number] => [wall.startHeight ?? wall.height, wall.endHeight ?? wall.height];
  const [as, ae] = tall(a), [bs, be] = tall(b);
  return samePlace(a.start, b.start) && samePlace(a.end, b.end) && near(as, bs) && near(ae, be)
    || samePlace(a.start, b.end) && samePlace(a.end, b.start) && near(as, be) && near(ae, bs);
}

export function recordAfterEdit(floor: Floor, previous: Floor): void {
  const ids = new Set([...floor.walls, ...openingsOf(floor), ...LOOSE.flatMap(key => (floor[key] ?? []) as Item[])].map(item => item.id));
  const leftId = (id: string) => {
    let name = id + LEFT;
    for (let n = 2; ids.has(name); n++) name = id + LEFT + n;
    ids.add(name);
    return name;
  };
  const touched = recordWalls(floor, previous, leftId);
  recordOpenings(floor, previous, leftId, touched);
  for (const key of LOOSE) recordLoose(floor, previous, key, leftId);
  recordRoof(floor, previous);
}

/** The floor without anything built or placed on it: what stood there before the storey was added. */
export const emptied = (floor: Floor): Floor => ({ ...floor, walls: [], doors: [], windows: [], furniture: [], stairs: [], columns: [], pipes: [], slabs: [], roofs: [], roof: undefined, roofBefore: undefined });

/** Whether Before has anything on this floor: a storey the works add has nothing there. */
export const standsBefore = (floor: Floor) => [...floor.walls, ...openingsOf(floor), ...LOOSE.flatMap(key => (floor[key] ?? []) as Item[])].some(item => item.work !== 'new');

/**
 * The storeys, after an edit of the whole project: one that came is to be built, and one that went stays, to be
 * demolished, unless it was only to be built itself.
 */
export function recordFloors(floors: Floor[], previous: readonly Floor[]): void {
  for (const floor of floors) recordAfterEdit(floor, previous.find(item => item.id === floor.id) ?? emptied(floor));
  previous.forEach((before, index) => {
    if (floors.some(floor => floor.id === before.id) || !standsBefore(before)) return;
    const floor = emptied(structuredClone(before));
    recordAfterEdit(floor, before);
    floors.splice(index, 0, floor);
  });
}

function recordWalls(floor: Floor, previous: Floor, leftId: (id: string) => string): Set<string> {
  const old = new Map(previous.walls.map(wall => [wall.id, wall])), touched = new Set<string>();
  const now = new Map(floor.walls.map(wall => [wall.id, wall]));
  const oldOpenings = (wallId: string) => openingsOf(previous).filter(item => item.wallId === wallId);

  // Deleted: an existing wall stays, to be demolished, with the doors and windows it had.
  for (const wall of previous.walls) {
    if (now.has(wall.id) || wall.work === 'new') continue;
    floor.walls.push({ ...structuredClone(wall), work: 'demolish' });
    const back = oldOpenings(wall.id).filter(item => item.work !== 'new').map(item => { const copy = structuredClone(item); delete copy.work; return copy; });
    for (const item of back) if (!openingsOf(floor).some(other => other.id === item.id)) putOpening(floor, item);
  }
  // What is to be demolished is not on screen in After: an edit of its neighbours does not pull it along.
  for (const wall of floor.walls) {
    const before = old.get(wall.id);
    if (before?.work === 'demolish' && wall.work === 'demolish' && !sameWall(before, wall)) Object.assign(wall, { start: before.start, end: before.end, curvePoint: before.curvePoint });
  }

  const changed = floor.walls.filter(wall => { const before = old.get(wall.id); return before && wall.work !== 'demolish' && !sameWall(before, wall); });
  const added = floor.walls.filter(wall => !old.has(wall.id));
  // A door keeps its place when its wall gets longer or shorter along its line.
  for (const wall of changed) for (const item of openingsOf(floor)) {
    const before = previous.doors.find(door => door.id === item.id) ?? previous.windows.find(window => window.id === item.id);
    if (item.wallId === wall.id && before?.wallId === wall.id && before.position === item.position) keepPlace(item, old.get(wall.id)!, wall);
  }

  const existing = changed.filter(wall => !old.get(wall.id)!.work && !wall.work);
  const same = sameFabric(existing, added, old);
  for (const wall of added) if (!same.has(wall.id)) { wall.work = 'new'; touched.add(wall.id); }
  for (const wall of existing) {
    const before = old.get(wall.id)!;
    if (same.has(wall.id)) {
      // Only the joint between two parts of one wall slid along it. A split keeps its new parts.
      if (same.get(wall.id) === 'slid') {
        Object.assign(wall, { start: before.start, end: before.end });
        for (const item of openingsOf(floor)) if (item.wallId === wall.id) item.position = oldOpenings(wall.id).find(other => other.id === item.id)?.position ?? item.position;
      }
      continue;
    }
    const copy: Wall = { ...structuredClone(before), id: leftId(wall.id), work: 'demolish' };
    floor.walls.push(copy);
    for (const item of oldOpenings(wall.id)) {
      if (item.work === 'new') continue;
      const left = { ...structuredClone(item), id: leftId(item.id), wallId: copy.id };
      delete left.work;
      putOpening(floor, left);
    }
    // The openings to wall up went with the wall as it was.
    floor.doors = floor.doors.filter(item => item.wallId !== wall.id || item.work !== 'demolish');
    floor.windows = floor.windows.filter(item => item.wallId !== wall.id || item.work !== 'demolish');
    wall.work = 'new';
    touched.add(wall.id);
  }
  for (const wall of changed) if (wall.work === 'new') touched.add(wall.id);
  for (const id of touched) reuniteWall(floor, id);
  return touched;
}

/**
 * Pieces of straight wall that changed without anything to build or demolish: two parts of a facade whose joint
 * moved with a partition ('slid'), or a wall that was split ('split').
 */
function sameFabric(changed: Wall[], added: Wall[], old: ReadonlyMap<string, Wall>): Map<string, 'slid' | 'split'> {
  const result = new Map<string, 'slid' | 'split'>(), left = new Set(changed);
  for (const wall of changed) {
    if (!left.has(wall)) continue;
    const base = old.get(wall.id)!;
    const onLine = (list: Wall[]) => list.filter(item => sameBuild(base, item) && spanOn(base, item));
    const group = onLine([...left]).filter(item => { const before = old.get(item.id)!; return sameBuild(base, before) && spanOn(base, before); });
    for (const item of group) left.delete(item);
    // Parts of the line that touch are judged together; the rest of the line has its own story.
    const extra = onLine(added), spans = (list: Wall[]) => list.map(item => spanOn(base, item)!);
    const before = spans(group.map(item => old.get(item.id)!)), after = spans([...group, ...extra]);
    for (const part of union([...before, ...after])) {
      const inside = ([a, b]: Span) => a >= part[0] - 1 && b <= part[1] + 1;
      if (!sameSpans(union(before.filter(inside)), union(after.filter(inside)))) continue;
      const pieces = extra.filter(item => inside(spanOn(base, item)!)), kind = pieces.length ? 'split' : 'slid';
      for (const item of [...group.filter(item => inside(spanOn(base, item)!)), ...pieces]) result.set(item.id, kind);
    }
  }
  return result;
}

function putOpening(floor: Floor, item: Opening): void {
  if ('sillHeight' in item) floor.windows.push(item); else floor.doors.push(item);
}

function keepPlace(item: Opening, before: Wall, wall: Wall): void {
  const line = lineOf(wall), was = lineOf(before);
  if (!line || !was || !spanOn(wall, before)) return;
  const p = openingPoint(item, before), at = (p.x - line.from.x) * line.dir.x + (p.y - line.from.y) * line.dir.y, half = item.width / 2;
  item.position = Math.min(1, Math.max(0, line.length < item.width ? 0.5 : Math.min(line.length - half, Math.max(half, at)) / line.length));
}

/** A wall to be built exactly where one is to be demolished is that wall, kept. */
function reuniteWall(floor: Floor, id: string): void {
  const wall = floor.walls.find(item => item.id === id), twin = wall && floor.walls.find(item => item.work === 'demolish' && sameWall(item, wall));
  if (!wall || !twin) return;
  delete wall.work;
  const mine = openingsOf(floor).filter(item => item.wallId === id), kept = new Set<string>();
  for (const item of openingsOf(floor).filter(item => item.wallId === twin.id)) {
    const match = mine.find(other => !kept.has(other.id) && sameOpening(item, twin, other, wall));
    if (match) { kept.add(match.id); delete match.work; continue; }
    const line = lineOf(wall), p = openingPoint(item, twin);
    putOpening(floor, { ...item, id: `${item.id}~`, wallId: id, work: 'demolish',
      position: line ? Math.min(1, Math.max(0, ((p.x - line.from.x) * line.dir.x + (p.y - line.from.y) * line.dir.y) / line.length)) : item.position });
  }
  for (const item of mine) if (!kept.has(item.id)) item.work = 'new';
  floor.walls = floor.walls.filter(item => item !== twin);
  floor.doors = floor.doors.filter(item => item.wallId !== twin.id);
  floor.windows = floor.windows.filter(item => item.wallId !== twin.id);
}

function recordOpenings(floor: Floor, previous: Floor, leftId: (id: string) => string, touchedWalls: ReadonlySet<string>): void {
  const walls = new Map(floor.walls.map(wall => [wall.id, wall])), oldWalls = new Map(previous.walls.map(wall => [wall.id, wall]));
  const old = new Map(openingsOf(previous).map(item => [item.id, item])), now = new Set(openingsOf(floor).map(item => item.id));
  for (const before of old.values()) {
    const wall = walls.get(before.wallId);
    // One that was in a wall to be built goes without a trace; so does one whose wall changed and left a copy.
    if (now.has(before.id) || before.work === 'new' || !wall || oldWalls.get(before.wallId)?.work === 'new' || touchedWalls.has(before.wallId)) continue;
    putOpening(floor, { ...structuredClone(before), ...wall.work !== 'demolish' && { work: 'demolish' as const } });
  }
  for (const item of openingsOf(floor)) {
    const before = old.get(item.id), wall = walls.get(item.wallId)!;
    if (!before) {
      if (now.has(item.id) && !item.id.includes(LEFT) && !touchedWalls.has(item.wallId) && !item.work && wall.work !== 'demolish') item.work = 'new';
    } else if (!item.work && !before.work && wall.work !== 'demolish') {
      const host = oldWalls.get(before.wallId);
      const turned = !!host && samePlace(host.start, wall.end) && samePlace(host.end, wall.start);
      const swung = !turned && 'swingDirection' in item && 'swingDirection' in before && (item.swingDirection !== before.swingDirection || item.flipSide !== before.flipSide);
      if (!host || host.work || (sameOpening(before, host, item, wall) && !swung)) continue;
      item.work = 'new';
      // In a wall that changed too, the copy of the wall holds the opening as it was.
      const still = walls.get(before.wallId);
      if (still && !touchedWalls.has(before.wallId)) putOpening(floor, { ...structuredClone(before), id: leftId(item.id), ...still.work !== 'demolish' && { work: 'demolish' as const } });
    }
    if (item.work !== 'new' || !now.has(item.id) || (before && sameOpening(before, oldWalls.get(before.wallId) ?? wall, item, wall))) continue;
    const twin = openingsOf(floor).find(other => other !== item && other.work === 'demolish' && other.wallId === item.wallId && sameOpening(other, wall, item, wall)
      && (!('swingDirection' in other) || !('swingDirection' in item) || (other.swingDirection === item.swingDirection && other.flipSide === item.flipSide)));
    if (!twin) continue;
    delete item.work;
    floor.doors = floor.doors.filter(other => other !== twin);
    floor.windows = floor.windows.filter(other => other !== twin);
  }
}

function recordLoose(floor: Floor, previous: Floor, key: typeof LOOSE[number], leftId: (id: string) => string): void {
  const was = (previous[key] ?? []) as Item[];
  let items = (floor[key] ?? []) as Item[];
  if (!was.length && !items.length) return;
  const old = new Map(was.map(item => [item.id, item])), now = new Set(items.map(item => item.id)), left: Item[] = [];
  for (const before of was) if (!now.has(before.id) && before.work !== 'new') left.push({ ...structuredClone(before), work: 'demolish' });
  for (const item of items) {
    const before = old.get(item.id);
    if (!before) { item.work = 'new'; }
    else if (shape(before) === shape(item)) continue;
    else if (item.work === 'demolish') { Object.assign(item, structuredClone(before)); continue; }
    else if (!item.work && !before.work) { left.push({ ...structuredClone(before), id: leftId(item.id), work: 'demolish' }); item.work = 'new'; }
    const twin = [...items, ...left].find(other => other !== item && other.work === 'demolish' && shape(other) === shape(item));
    if (item.work !== 'new' || !twin) continue;
    delete item.work;
    items = items.filter(other => other !== twin);
    if (left.includes(twin)) left.splice(left.indexOf(twin), 1);
  }
  // Painted first, so what stays is on top.
  (floor as unknown as Record<string, Item[]>)[key] = [...left, ...items];
}
