import type { Project } from '$lib/models/types';
import { viewMode } from '$lib/stores/project';
import { workPhase } from './phase';
import { hasWorks } from './status';

/** A plan just opened starts as a plan, not in the state the previous one was left in: in 2D, and showing
 *  the house of today, or the works when it already holds some. */
export function showOpenedPlan(project: Project) {
  viewMode.set('2d');
  workPhase.set(project.floors.some(hasWorks) ? 'works' : 'before');
}
