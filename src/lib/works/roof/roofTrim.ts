import * as THREE from 'three';
import type { RoofPiece } from './planRoof';
import { heightOn } from './planRoof';

/** Walls end at the roof over them: what stands above its underside is taken away. */
/** A corner in x, y (the plan) and z (up), then whatever goes with it: its normal, its place in a texture. */
export type Corner3 = number[];

function part(face: readonly Corner3[], value: (p: Corner3) => number): Corner3[] {
  return face.flatMap((p, i) => {
    const q = face[(i + 1) % face.length], vp = value(p), vq = value(q), keep = vp >= 0 ? [p] : [];
    if ((vp >= 0) === (vq >= 0)) return keep;
    const t = vp / (vp - vq);
    return [...keep, p.map((v, k) => v + (q[k] - v) * t)];
  });
}
const real = (face: readonly Corner3[]) => face.length > 2 && [0, 1, 2].filter(k => Math.max(...face.map(p => p[k])) - Math.min(...face.map(p => p[k])) > 0.05).length > 1;
const turnOf = ({ ring }: RoofPiece) => Math.sign(ring.reduce((sum, p, i) => { const q = ring[(i + 1) % ring.length]; return sum + p.x * q.y - q.x * p.y; }, 0));

/** The parts of a flat convex face below the roof. The face itself, whole, where nothing of it is above. */
export function belowRoof(face: Corner3[], pieces: readonly RoofPiece[]): Corner3[][] {
  let rest = [face], cut = false;
  const kept: Corner3[][] = [];
  for (const piece of pieces) {
    const { ring, plane } = piece, turn = turnOf(piece), over = (p: Corner3) => heightOn(plane, { x: p[0], y: p[1] }) - p[2];
    rest = rest.flatMap(item => {
      if (item.every(p => over(p) > -0.5)) return [item];
      let inside = item;
      const outside: Corner3[][] = [];
      for (let i = 0; i < ring.length && real(inside); i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length], side = (p: Corner3) => turn * ((b.x - a.x) * (p[1] - a.y) - (b.y - a.y) * (p[0] - a.x));
        const out = part(inside, p => -side(p) - 1e-6);
        if (real(out)) outside.push(out);
        inside = part(inside, side);
      }
      if (!real(inside) || inside.every(p => over(p) > -0.5)) return [item];
      cut = true;
      const low = part(inside, over);
      if (real(low)) kept.push(low);
      return outside;
    });
  }
  return cut ? [...kept, ...rest] : [face];
}

/** Trims the walls of the scene that stand on the storey of the roof or below it. `base` is that storey's height. */
export function trimWalls(root: THREE.Object3D, pieces: readonly RoofPiece[], base: number): void {
  const at = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || !(node.userData.wallId || node.userData.renderMaterial === 'wall') || !node.geometry.attributes.position || at.setFromMatrixPosition(node.matrixWorld).y > base + 1) return;
    const plain: THREE.BufferGeometry = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry, names = Object.keys(plain.attributes), sizes = names.map(name => plain.attributes[name].itemSize), count = plain.attributes.position.count;
    const corner = (i: number): Corner3 => {
      at.fromBufferAttribute(plain.attributes.position, i).applyMatrix4(node.matrixWorld);
      return [at.x, at.z, at.y - base, ...names.flatMap((name, k) => Array.from({ length: sizes[k] }, (_, j) => plain.attributes[name].getComponent(i, j)))];
    };
    const out: Corner3[] = [], groups = plain.groups.length ? plain.groups : [{ start: 0, count, materialIndex: undefined }], made: { start: number; count: number; materialIndex?: number }[] = [];
    let changed = false;
    for (const group of groups) {
      const start = out.length;
      for (let i = group.start; i + 2 < Math.min(count, group.start + group.count); i += 3) {
        const face = [corner(i), corner(i + 1), corner(i + 2)], left = belowRoof(face, pieces);
        if (left.length !== 1 || left[0] !== face) changed = true;
        for (const item of left) for (let k = 1; k + 1 < item.length; k++) out.push(item[0], item[k], item[k + 1]);
      }
      made.push({ start, count: out.length - start, materialIndex: group.materialIndex });
    }
    if (!changed) { if (plain !== node.geometry) plain.dispose(); return; }
    const geometry = new THREE.BufferGeometry();
    let from = 3;
    names.forEach((name, k) => { geometry.setAttribute(name, new THREE.Float32BufferAttribute(out.flatMap(p => p.slice(from, from + sizes[k])), sizes[k])); from += sizes[k]; });
    if (plain.groups.length) for (const group of made) geometry.addGroup(group.start, group.count, group.materialIndex);
    if (plain !== node.geometry) plain.dispose();
    node.geometry.dispose();
    node.geometry = geometry;
  });
}
