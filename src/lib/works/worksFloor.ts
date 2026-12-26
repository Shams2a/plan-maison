import type { Floor, Wall } from '$lib/models/types';
import { common, lineOf, NEAR, openingPoint, openingsOf, sameBuild, sameOpening, spanOn, type Opening, type Span } from './wallLine';

/**
 * The works as they are carried out. Moving a wall in After leaves the whole wall to be demolished and the whole wall
 * to be built, and stretches the walls joined to it the same way. Where the two lie on top of each other nothing
 * happens on site: that part is existing. So a wall made 50 cm longer reads as the wall and 50 cm to build.
 * For drawing, printing and measuring; the pieces are new objects, and the source is never changed.
 */

/** A piece keeps the wall's id, or `id~2`, `id~3` … when the wall gives several. */
export const pieceOwner = (id: string) => id.replace(/~\d+$/, '');

export function worksFloor(floor: Floor): Floor {
  const down = floor.walls.filter(wall => wall.work === 'demolish'), up = floor.walls.filter(wall => wall.work === 'new');
  const pairs = new Map<Wall, Wall[]>();
  for (const wall of up) for (const other of down) {
    const span = sameBuild(wall, other) && spanOn(wall, other), length = lineOf(wall)?.length ?? 0;
    if (!span || !common(span, [[0, length]]).length) continue;
    for (const [a, b] of [[wall, other], [other, wall]]) pairs.set(a, [...pairs.get(a) ?? [], b]);
  }
  if (!pairs.size) return floor;

  const walls: Wall[] = [], doors = floor.doors.filter(item => !hasPair(item)), windows = floor.windows.filter(item => !hasPair(item));
  const kept: { piece: Wall; from: Wall }[] = [], openings = openingsOf(floor);
  function hasPair(item: Opening) { return pairs.has(floor.walls.find(wall => wall.id === item.wallId)!); }
  const put = (item: Opening, source: Wall, piece: Wall, work?: Opening['work']) => {
    const { work: _work, ...rest } = item, line = lineOf(piece)!, p = openingPoint(item, source);
    const position = ((p.x - line.from.x) * line.dir.x + (p.y - line.from.y) * line.dir.y) / line.length;
    const placed = { ...rest, wallId: piece.id, position: Math.min(1, Math.max(0, position)), ...work && { work } } as Opening;
    if ('sillHeight' in placed) windows.push(placed); else doors.push(placed);
  };

  // The walls to be built first: what they share with the old ones becomes the existing part.
  for (const wall of [...floor.walls].sort((a, b) => Number(a.work === 'demolish') - Number(b.work === 'demolish'))) {
    const others = pairs.get(wall);
    if (!others) { walls.push(wall); continue; }
    const line = lineOf(wall)!, mine = openings.filter(item => item.wallId === wall.id);
    // A cut never goes through a door: the whole opening stays on the changing side.
    const holes = [...mine.map(item => ({ item, on: wall })), ...others.flatMap(other => openings.filter(item => item.wallId === other.id).map(item => ({ item, on: other })))]
      .map(({ item, on }): Span => { const p = openingPoint(item, on), u = (p.x - line.from.x) * line.dir.x + (p.y - line.from.y) * line.dir.y; return [u - item.width / 2, u + item.width / 2]; });
    const shared = common([0, line.length], others.map(other => spanOn(wall, other)!)).map(([a, b]): Span => {
      for (const [from, to] of holes) { if (a > from + NEAR && a < to - NEAR) a = to; if (b > from + NEAR && b < to - NEAR) b = from; }
      return [a, b];
    }).filter(([a, b]) => b - a > NEAR);
    const pieces: { span: Span; kept: boolean }[] = [];
    let at = 0;
    for (const [a, b] of [...shared, [line.length, line.length] as Span]) {
      if (a - at > NEAR) pieces.push({ span: [at, a], kept: false });
      if (b - a > NEAR) pieces.push({ span: [a, b], kept: true });
      at = b;
    }
    const first = pieces.find(piece => piece.kept) ?? pieces[0];
    let count = 1;
    for (const part of pieces) {
      const isKept = part.kept;
      if (isKept && wall.work === 'demolish') continue; // the new wall already gave this part
      const point = (u: number) => u === 0 ? { ...wall.start } : u === line.length ? { ...wall.end } : { x: line.from.x + line.dir.x * u, y: line.from.y + line.dir.y * u };
      const { work, ...rest } = wall;
      const piece: Wall = { ...rest, id: part === first ? wall.id : `${wall.id}~${++count}`, start: point(part.span[0]), end: point(part.span[1]), ...!isKept && { work } };
      walls.push(piece);
      if (isKept) kept.push({ piece, from: wall });
      for (const item of mine) {
        const p = openingPoint(item, wall), u = (p.x - line.from.x) * line.dir.x + (p.y - line.from.y) * line.dir.y;
        if (u < part.span[0] || u > part.span[1]) continue;
        const same = isKept && others.some(other => openings.some(old => old.wallId === other.id && sameOpening(old, other, item, wall)));
        put(item, wall, piece, isKept ? same ? undefined : 'new' : item.work);
      }
    }
    // An old door in a part that stays is walled up, unless the new wall has the same one.
    if (wall.work === 'demolish') for (const item of mine) {
      if (others.some(other => openings.some(twin => twin.wallId === other.id && sameOpening(twin, other, item, wall)))) continue;
      const p = openingPoint(item, wall);
      const host = kept.find(({ piece, from }) => {
        if (!others.includes(from)) return false;
        const on = lineOf(piece)!, u = (p.x - on.from.x) * on.dir.x + (p.y - on.from.y) * on.dir.y;
        return u >= 0 && u <= on.length;
      });
      if (host) put(item, wall, host.piece, 'demolish');
    }
  }
  return { ...floor, walls, doors, windows };
}
