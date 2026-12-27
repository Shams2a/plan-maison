import * as THREE from 'three';
import type { Floor } from '$lib/models/types';
import { openingWork, WORK_COLORS, type WorkStatus } from './status';

/** Demolished parts are see-through in 3D, so what replaces them shows. */
const OPACITY: Record<WorkStatus, number> = { demolish: 0.4, new: 1 };

/** `userData.opacity` is what the viewer's solid-walls state returns the material to. */
export function workMaterial(status: WorkStatus): THREE.MeshStandardMaterial {
  const opacity = OPACITY[status];
  const material = new THREE.MeshStandardMaterial({ color: WORK_COLORS[status].fill, roughness: 0.9, transparent: opacity < 1, opacity, depthWrite: opacity === 1 });
  material.userData.opacity = opacity;
  return material;
}

/** Tint the doors, windows, stairs, columns and slabs that go or come. Their objects carry `userData.pick` with the element id. */
export function tintWorks(floor: Floor, group: THREE.Group): void {
  const walls = new Map(floor.walls.map(wall => [wall.id, wall])), marks = new Map<string, WorkStatus>();
  for (const opening of [...floor.doors, ...floor.windows]) {
    const work = openingWork(opening, walls);
    if (work) marks.set(opening.id, work);
  }
  for (const item of [...floor.stairs ?? [], ...floor.columns ?? [], ...floor.slabs ?? []]) if (item.work) marks.set(item.id, item.work);
  if (!marks.size) return;
  for (const child of group.children) {
    const work = marks.get(child.userData.pick?.id);
    if (!work) continue;
    child.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      for (const material of [object.material].flat()) material.dispose();
      object.material = workMaterial(work);
    });
  }
}
