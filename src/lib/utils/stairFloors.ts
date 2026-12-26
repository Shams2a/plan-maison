import type { Floor, Project } from '$lib/models/types';
import { floorsOfBuilding } from './buildings';
import { get } from 'svelte/store';
import { workPhase } from '$lib/works/phase';

/** The floors a stair on `floorId` can reach, and that stairs can reach it from: the floors of its own
 *  building. On a plot with several buildings a garage stair must not open the house's upper floor, and
 *  "the floor above" is the one in the same building. A project without `buildings` gives all its floors,
 *  as before. Pass the result to the stair helpers that take a floor list (stairOpenings, stairLevels,
 *  stairwell, the 3D scene builders). */
export function stairFloors(project: Project | null | undefined, floorId: string | undefined): Floor[] {
  if (!project) return [];
  const floors = floorId ? floorsOfBuilding(project, floorId) : project.floors;
  // A stair the state on screen does not have (src/lib/works/) opens no floor.
  const gone = get(workPhase) === 'before' ? 'new' : 'demolish';
  return floors.some(floor => floor.stairs?.some(stair => stair.work === gone))
    ? floors.map(floor => ({ ...floor, stairs: floor.stairs?.filter(stair => stair.work !== gone) })) : floors;
}
