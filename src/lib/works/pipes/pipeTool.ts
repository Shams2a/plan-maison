import { derived, get, writable } from 'svelte/store';
import type { PipeFluid, PipePoint } from '$lib/models/types';
import { currentProject } from '$lib/stores/project';
import { workPhase } from '../phase';
import { risersBelow } from './pipeStoreys';
import { PIPE_DEFAULTS } from './pipes';

/** Whether the plan, the 3D view and the exports show the pipes. A view choice: not saved. */
export const pipesShown = writable(true);
/** What the pipe tool draws next. */
export const pipeOptions = writable<{ fluid: PipeFluid; diameters: Record<PipeFluid, number>; vertical: boolean }>({
  fluid: 'cold', vertical: false,
  diameters: { cold: PIPE_DEFAULTS.cold.diameter, hot: PIPE_DEFAULTS.hot.diameter, waste: PIPE_DEFAULTS.waste.diameter },
});
/** The pipe being drawn, on the floor it was started on. */
export const pipeDraft = writable<{ floorId: string; points: PipePoint[] } | null>(null);
export const nextPipe = () => { const { fluid, diameters } = get(pipeOptions); return { fluid, diameter: diameters[fluid], z: PIPE_DEFAULTS[fluid].z }; };
/** Vertical pipes that come up through the active floor. */
export const arrivingPipes = derived([currentProject, workPhase], ([project, phase]) => project ? risersBelow(project, project.activeFloorId, phase) : []);
