import * as THREE from 'three';
import type { Floor, Point } from '$lib/models/types';
import { DEPTH_ORDER, depthOffset } from '$lib/utils/depthOrder';
import type { stackedFloorMaterial } from '$lib/utils/floorStack';
import { getMaterial } from '$lib/utils/materials';
import { getFloorTextureCanvas } from '$lib/utils/textureGenerator';
import { cutSlabGeometry, cutSurfaceGeometry } from '$lib/utils/viewer3d/cutSlab';
import type { PickTag } from '$lib/utils/viewerPicking';
import { ownColorCanvasTexture } from '$lib/utils/viewerTextures';
import { slabCuts } from './slabs';

const BODY = { concrete: 0xb8b8b4, wood: 0xc29b6c };
/** The finish of a room's floor lies 1 cm above the storey's level: a slab drawn there shows over it. */
const FINISH = 1.5;
const TILE = 200;

/**
 * Drawn slabs in 3D, with their voids open. `stairs` are the openings stairs make in the storey's floor; `look` is given
 * for the other storeys of the stacked view, which nothing selects.
 */
export function buildSlabs(floor: Floor, group: THREE.Group, stairs: Point[][], yOffset = 0, look?: ReturnType<typeof stackedFloorMaterial>): void {
  const slabs = floor.slabs ?? [];
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, id: string, y: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y; mesh.receiveShadow = true;
    mesh.userData.renderMaterial = 'floor';
    if (!look) mesh.userData.pick = { kind: 'slab', id } satisfies PickTag;
    group.add(mesh);
    return mesh;
  };
  for (const slab of slabs) {
    // An opening that is works shows its colour in the hole; one that is there is simply a hole.
    const hole = slab.kind === 'void';
    if (hole && !slab.work) continue;
    const cuts = hole ? [] : slabCuts(slab, slabs, stairs), body = cutSlabGeometry(slab.points, [], cuts, hole ? 2 : slab.thickness);
    if (!body) continue;
    const mesh = add(body, new THREE.MeshStandardMaterial({ color: BODY[slab.build ?? 'concrete'], roughness: 0.9, ...look, ...depthOffset(DEPTH_ORDER.slab) }), slab.id, yOffset + slab.z);
    mesh.castShadow = true;
    if (hole) continue;
    const top = cutSurfaceGeometry(slab.points, [], cuts), uv = top.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / TILE, uv.getY(i) / TILE);
    const finish = getMaterial(slab.texture ?? 'concrete'), canvas = slab.texture && slab.texture !== 'none' ? getFloorTextureCanvas(slab.texture) : null;
    const map = canvas ? ownColorCanvasTexture(canvas) : null;
    if (map) map.wrapS = map.wrapT = THREE.RepeatWrapping;
    add(top, new THREE.MeshStandardMaterial({ ...map ? { map } : { color: new THREE.Color(finish.color) }, roughness: finish.roughness ?? 0.8, ...look, ...depthOffset(DEPTH_ORDER.roomFloor) }), slab.id, yOffset + slab.z + FINISH)
      .rotation.x = -Math.PI / 2;
  }
}
