import type { Door, Floor, Project, Wall, Window } from '$lib/models/types';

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

export function hasWorks(floor: Floor): boolean {
  return [...floor.walls, ...floor.doors, ...floor.windows, ...floor.pipes ?? []].some(item => item.work);
}

/**
 * The floor before or after the works, without marks, so it is drawn, measured and exported like any plan.
 * `works` is the floor itself. Kept items without a mark are the same objects; the source is never changed.
 */
export function floorAtPhase(floor: Floor, phase: WorkPhase): Floor {
  if (phase === 'works' || !hasWorks(floor)) return floor;
  const gone: WorkStatus = phase === 'before' ? 'new' : 'demolish';
  const plain = <T extends Marked>(item: T): T => {
    if (!item.work) return item;
    const { work: _work, ...rest } = item;
    return rest as T;
  };
  const walls = floor.walls.filter(wall => wall.work !== gone).map(plain);
  const standing = new Set(walls.map(wall => wall.id));
  const openings = <T extends Door | Window>(items: T[]) => items.filter(item => item.work !== gone && standing.has(item.wallId)).map(plain);
  const pipes = floor.pipes && { pipes: floor.pipes.filter(pipe => pipe.work !== gone).map(plain) };
  return { ...floor, walls, doors: openings(floor.doors), windows: openings(floor.windows), ...pipes };
}

export function projectAtPhase(project: Project, phase: WorkPhase): Project {
  return phase === 'works' || !project.floors.some(hasWorks) ? project
    : { ...project, floors: project.floors.map(floor => floorAtPhase(floor, phase)) };
}

type Elements = Pick<Floor, 'walls' | 'doors' | 'windows' | 'pipes'>;
/** The lists as they are before an edit; the items stay the live objects. */
export const elementsOf = (floor: Elements): Elements => ({ walls: [...floor.walls], doors: [...floor.doors], windows: [...floor.windows], pipes: [...floor.pipes ?? []] });

/**
 * An edit made in the After view belongs to the works: what it added is to be built, and an existing element it
 * deleted is to be demolished instead of lost. An element that was itself to be built is simply gone.
 */
export function recordAfterEdit(floor: Elements, before: Elements): void {
  for (const key of ['walls', 'doors', 'windows', 'pipes'] as const) {
    if (!floor[key]) continue;
    const free = key === 'walls' || key === 'pipes'; // not in a wall
    const items = floor[key] as (Marked & { id: string })[], previous = before[key] as (Marked & { id: string })[];
    const known = new Set(previous.map(item => item.id)), kept = new Set(items.map(item => item.id));
    for (const item of items) if (!known.has(item.id)) item.work = 'new';
    const walls = new Set(floor.walls.map(wall => wall.id));
    const deleted = previous.filter(item => !kept.has(item.id) && item.work !== 'new'
      && (free || walls.has((item as unknown as Door).wallId)));
    // An opening deleted along with its wall needs no mark of its own.
    for (const item of deleted) {
      const wall = free ? undefined : floor.walls.find(w => w.id === (item as unknown as Door).wallId);
      if (wall?.work !== 'demolish') item.work = 'demolish';
    }
    items.push(...deleted);
  }
}
