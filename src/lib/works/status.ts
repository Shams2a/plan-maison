import type { Door, Floor, Project, Wall, Window } from '$lib/models/types';
import { hasRoofWorks, roofAt } from './roof/roof';
import { worksFloor } from './worksFloor';

/**
 * Renovation works: a wall, door or window is existing (no `work` field), to be demolished or to be built.
 * Everything here is pure; the phase on screen is in `phase.ts`.
 */
export type WorkStatus = 'demolish' | 'new';
export type WorkPhase = 'before' | 'works' | 'after';
export const WORK_STATUSES: readonly WorkStatus[] = ['demolish', 'new'];
type Marked = { work?: WorkStatus };

/** French permit-drawing convention: yellow is demolished, red is built. */
export const WORK_COLORS: Record<WorkStatus, { fill: string; stroke: string }> = {
  demolish: { fill: '#facc15', stroke: '#a16207' },
  new: { fill: '#dc2626', stroke: '#7f1d1d' },
};

/** The walls standing once the works are done: rooms are detected and measured between these. */
export function standingWalls<T extends Marked>(walls: T[]): T[] {
  return walls.some(wall => wall.work === 'demolish') ? walls.filter(wall => wall.work !== 'demolish') : walls;
}

/** What happens to an opening: it goes with a demolished wall and comes with a new one. */
export function openingWork(opening: Marked & { wallId: string }, walls: ReadonlyMap<string, Wall>): WorkStatus | undefined {
  return walls.get(opening.wallId)?.work ?? opening.work;
}

/** Building works, for the colour legend and the quantities. Furniture that moves is not works. */
export function hasWorks(floor: Floor): boolean {
  return [...floor.walls, ...floor.doors, ...floor.windows, ...floor.pipes ?? [], ...floor.slabs ?? [], ...floor.roofs ?? [], ...floor.stairs ?? [], ...floor.columns ?? []].some(item => item.work) || hasRoofWorks(floor);
}
const hasMarks = (floor: Floor) => hasWorks(floor) || floor.furniture.some(item => item.work);

/**
 * The floor before or after the works, without marks, so it is drawn, measured and exported like any plan.
 * `works` keeps the marks, and shows the furniture where it ends up. Kept items without a mark are the same
 * objects; the source is never changed.
 */
export function floorAtPhase(floor: Floor, phase: WorkPhase): Floor {
  if (!hasMarks(floor)) return floor;
  if (phase === 'works') return floor.furniture.some(item => item.work === 'demolish') ? { ...floor, furniture: floor.furniture.filter(item => item.work !== 'demolish') } : floor;
  const gone: WorkStatus = phase === 'before' ? 'new' : 'demolish';
  const plain = <T extends Marked>(item: T): T => {
    if (!item.work) return item;
    const { work: _work, ...rest } = item;
    return rest as T;
  };
  const at = <T extends Marked>(items: T[]) => items.filter(item => item.work !== gone).map(plain);
  const walls = at(floor.walls), standing = new Set(walls.map(wall => wall.id));
  const openings = <T extends Door | Window>(items: T[]) => at(items).filter(item => standing.has(item.wallId));
  return { ...floor, walls, doors: openings(floor.doors), windows: openings(floor.windows), furniture: at(floor.furniture),
    ...floor.stairs && { stairs: at(floor.stairs) }, ...floor.columns && { columns: at(floor.columns) }, ...floor.pipes && { pipes: at(floor.pipes) }, ...floor.slabs && { slabs: at(floor.slabs) }, ...floor.roofs && { roofs: at(floor.roofs) },
    ...hasRoofWorks(floor) && { roof: roofAt(floor, phase), roofBefore: undefined } };
}

/** For everything but the 2D canvas: in `works`, a wall that moved along itself reads as what is really done to it. */
export function projectAtPhase(project: Project, phase: WorkPhase): Project {
  if (!project.floors.some(hasMarks)) return project;
  const shown = (floor: Floor) => phase === 'works' ? worksFloor(floorAtPhase(floor, phase)) : floorAtPhase(floor, phase);
  return { ...project, floors: project.floors.map(shown) };
}

/** Walls that can move together: what goes and what comes share a corner on paper only. */
export function canJoin(a: Marked | undefined, b: Marked | undefined): boolean {
  return !a?.work || !b?.work || a.work === b.work;
}
