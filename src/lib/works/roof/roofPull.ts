import { get } from 'svelte/store';
import { beginUndoGroup, currentProject, endUndoGroup, updateRoof } from '$lib/stores/project';
import { workPhase } from '../phase';
import type { RoofGrip } from '../section/section';
import { houseRoofs } from './houseRoofs';
import { moveLow } from './roofShapes';
import { pitchForRidge, ridgeHeight, roofShell } from './planRoof';

/** Pull a roof in the section: its low edge lifts it as a whole, its ridge changes the slope. One Undo step. `scale` is pixels per cm. */
export function pullRoof(e: PointerEvent, grip: RoofGrip, scale: number): void {
  const project = get(currentProject), item = project && houseRoofs(project, get(workPhase) === 'before' ? 'before' : 'after').find(({ roof }) => roof.id === grip.roofId);
  if (!item || e.button) return;
  e.preventDefault(); e.stopPropagation();
  const { roof } = item, ridge = ridgeHeight(roofShell(roof));
  let id = roof.id, moving = false;
  const move = (event: PointerEvent) => {
    const up = Math.round((e.clientY - event.clientY) / scale);
    if (!moving) { if (Math.abs(e.clientY - event.clientY) < 3) return; moving = true; beginUndoGroup(); }
    const pitch = grip.kind === 'ridge' ? pitchForRidge(roof, ridge + up) : null;
    if (grip.kind === 'eave') id = updateRoof(item.floor.id, id, moveLow(roof, grip.low ?? roof.z, Math.round((grip.low ?? roof.z) + up)));
    else if (pitch) id = updateRoof(item.floor.id, id, { pitch });
  };
  const end = () => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
    if (moving) endUndoGroup('Changed roof');
  };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
}
