import { derived, get } from 'svelte/store';
import type { Project } from '$lib/models/types';
import { activeFloor } from '$lib/stores/project';
import { workPhase } from './phase';
import { floorAtPhase, projectAtPhase } from './status';

/** The active floor as the chosen phase shows it. For reading only: edits go to the project by id. */
export const shownFloor = derived([activeFloor, workPhase], ([floor, phase]) => floor && floorAtPhase(floor, phase));
/** The project as the chosen phase shows it, for the exports and the stacked 3D view. */
export const shownProject = (project: Project): Project => projectAtPhase(project, get(workPhase));
