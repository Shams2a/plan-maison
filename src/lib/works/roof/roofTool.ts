import { get, writable } from 'svelte/store';
import { chooseTool, currentProject, raiseRoof, setActiveFloor, setRoof, viewMode } from '$lib/stores/project';
import { roofsShown } from '$lib/stores/roofView';
import { roofOf } from '$lib/utils/plotSite';
import { workPhase } from '../phase';
import { NEW_ROOF, roofAt } from './roof';
import { roofFloor } from './roofParts';

/** Whether the bar that sets the roof is open. */
export const roofOpen = writable(false);

const phase = () => get(workPhase) === 'before' ? 'before' as const : 'after' as const;

/** Open the bar on the top storey, with a usual roof when it has none, in 3D where a roof is seen. */
export function openRoof(): void {
  const project = get(currentProject), floor = project && roofFloor(project, project.activeFloorId, phase());
  roofOpen.set(true);
  if (!floor) return;
  chooseTool('select');
  setActiveFloor(floor.id);
  if (!roofOf({ ...floor, roof: roofAt(floor, phase()) }) && !raiseRoof(floor.id)) setRoof(floor.id, NEW_ROOF);
  roofsShown.set(true);
  viewMode.set('3d');
}
