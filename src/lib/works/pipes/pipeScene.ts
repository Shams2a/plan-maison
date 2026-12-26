import * as THREE from 'three';
import type { Floor } from '$lib/models/types';
import { PIPE_COLORS } from './pipes';

/** A 16 mm pipe would be a hair in a whole house: never drawn thinner than this radius, in cm. */
const MIN_RADIUS = 1.5;
/** Pipes run in walls and under objects: hidden parts show through this much. */
const HIDDEN_OPACITY = 0.6;

const ignoreRays = () => {};

/** Pipes in 3D. `yOffset` is the floor's height; clicks go through them. */
export function buildPipes(floor: Floor, group: THREE.Group, yOffset = 0): void {
  for (const pipe of floor.pipes ?? []) {
    const radius = Math.max(MIN_RADIUS, pipe.diameter / 20), color = PIPE_COLORS[pipe.fluid], leaving = pipe.work === 'demolish';
    const solid = new THREE.MeshStandardMaterial({ color, roughness: 0.5, transparent: leaving, opacity: leaving ? 0.45 : 1 });
    const behind = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: leaving ? HIDDEN_OPACITY / 2 : HIDDEN_OPACITY, depthTest: false, depthWrite: false });
    const at = pipe.points.map(p => new THREE.Vector3(p.x, yOffset + p.z, p.y));
    const add = (geometry: THREE.BufferGeometry, place: (mesh: THREE.Mesh) => void) => {
      for (const material of [solid, behind]) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.raycast = ignoreRays; mesh.userData.pipe = pipe.id;
        place(mesh); group.add(mesh);
      }
    };
    at.forEach((point, i) => {
      add(new THREE.SphereGeometry(radius, 12, 8), mesh => mesh.position.copy(point));
      const run = i ? point.clone().sub(at[i - 1]) : null, length = run?.length() ?? 0;
      if (!run || length < 0.01) return;
      add(new THREE.CylinderGeometry(radius, radius, length, 12, 1, true), mesh => {
        mesh.position.copy(at[i - 1]).addScaledVector(run, 0.5);
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), run.clone().normalize());
      });
    });
  }
}
