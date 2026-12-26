import type { Floor, Pipe, PipePoint, Project } from '$lib/models/types';
import { floorsOfBuilding } from '$lib/utils/buildings';
import { floorElevations } from '$lib/utils/floors';
import { floorAtPhase, type WorkPhase } from '../status';

/** Vertical pipes from one storey to the next. Everything here is pure. */

/** Highest wall of the floor: how far a vertical pipe goes up under the roof. */
export const ceilingHeight = (floor: Floor) => Math.max(0, ...floor.walls.map(wall => Math.max(wall.height, wall.startHeight ?? 0, wall.endHeight ?? 0))) || 250;

/** The next storey up (1) or down (-1) in the same building and how far its floor is, as the house stands in `phase`. */
function neighbour(project: Project, floorId: string, phase: WorkPhase, step: 1 | -1): { floor: Floor; gap: number } | null {
  const there = (floor: Floor) => !floor.walls.length || floorAtPhase(floor, phase === 'before' ? 'before' : 'after').walls.length > 0;
  const entries = floorElevations(floorsOfBuilding(project, floorId)).filter(({ floor }) => floor.id === floorId || there(floor)).sort((a, b) => a.elevation - b.elevation);
  const index = entries.findIndex(({ floor }) => floor.id === floorId), next = entries[index + step];
  return index < 0 || !next ? null : { floor: next.floor, gap: Math.abs(next.elevation - entries[index].elevation) };
}

/** How far a vertical pipe goes up: through the ceiling to the floor of the storey above, or to the ceiling under the roof. */
export function riserHeight(project: Project, floorId: string, phase: WorkPhase = 'after'): number {
  const above = neighbour(project, floorId, phase, 1), floor = project.floors.find(item => item.id === floorId);
  return above && above.gap > 1 ? above.gap : floor ? ceilingHeight(floor) : 250;
}

/** Vertical pipes of the storey below that come through this floor, at this floor's height. */
export function risersBelow(project: Project, floorId: string, phase: WorkPhase = 'after'): (Pick<Pipe, 'fluid' | 'diameter' | 'work'> & { at: PipePoint })[] {
  const below = neighbour(project, floorId, phase, -1);
  if (!below) return [];
  return (floorAtPhase(below.floor, phase).pipes ?? []).flatMap(({ fluid, diameter, work, points }) => points.flatMap((p, i) => {
    const q = points[i - 1];
    return q && Math.hypot(p.x - q.x, p.y - q.y) < 0.01 && Math.max(p.z, q.z) >= below.gap - 1 ? [{ fluid, diameter, work, at: { x: p.x, y: p.y, z: Math.round((Math.max(p.z, q.z) - below.gap) * 10) / 10 } }] : [];
  }));
}
