import { derived, get } from 'svelte/store';
import type { Floor, Project } from '$lib/models/types';
import { activeFloor } from '$lib/stores/project';
import { workPhase } from './phase';
import { pipesShown } from './pipes/pipeTool';
import { floorAtPhase, projectAtPhase } from './status';

const withoutPipes = (floor: Floor): Floor => floor.pipes?.length ? { ...floor, pipes: [] } : floor;

/** The active floor as the chosen phase shows it. For reading only: edits go to the project by id. */
export const shownFloor = derived([activeFloor, workPhase, pipesShown], ([floor, phase, pipes]) => {
  const shown = floor && floorAtPhase(floor, phase);
  return shown && !pipes ? withoutPipes(shown) : shown;
});
/** The project as the chosen phase shows it, for the exports and the stacked 3D view. */
export function shownProject(project: Project): Project {
  const shown = projectAtPhase(project, get(workPhase));
  return get(pipesShown) || !shown.floors.some(floor => floor.pipes?.length) ? shown : { ...shown, floors: shown.floors.map(withoutPipes) };
}
