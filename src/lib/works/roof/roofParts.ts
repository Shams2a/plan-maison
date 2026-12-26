import type { Floor, Project } from '$lib/models/types';
import { floorRoof, type FloorRoof, type RoofSolid } from '$lib/utils/roofGeometry';
import { floorsOfBuilding } from '$lib/utils/buildings';
import { floorElevations } from '$lib/utils/floors';
import { floorAtPhase, type WorkStatus } from '../status';
import { hasRoofWorks } from './roof';

/** The roofs to draw on a floor: one, or in the Works view the one that goes and the one that comes. */
export function roofParts(floor: Floor, minWallThickness = 0): (FloorRoof & { work?: WorkStatus })[] {
  if (!floor.roof && !floor.roofBefore) return [];
  const marked = hasRoofWorks(floor), at = (phase: 'before' | 'after', work?: WorkStatus) => {
    const roof = floorRoof(floorAtPhase(floor, phase), minWallThickness);
    return roof ? [{ ...roof, ...work && { work } }] : [];
  };
  return marked ? [...at('before', 'demolish'), ...at('after', 'new')] : at('after');
}

/** Area of the covering in cm²: the slopes, or the top of a flat roof. Gables and the underside are not covered. */
export function roofArea(solid: RoofSolid): number {
  return solid.faces.reduce((sum, face) => {
    if (face.every(index => solid.points[index].z < 0.01)) return sum;
    const n = [0, 0, 0];
    face.forEach((index, i) => {
      const p = solid.points[index], q = solid.points[face[(i + 1) % face.length]];
      n[0] += (p.y - q.y) * (p.z + q.z) / 2; n[1] += (p.z - q.z) * (p.x + q.x) / 2; n[2] += (p.x - q.x) * (p.y + q.y) / 2;
    });
    return Math.abs(n[2]) < 1 ? sum : sum + Math.hypot(...n);
  }, 0);
}

/** The storey a roof goes on: the highest one with walls in the building of `floorId`, as the house stands in `phase`. */
export function roofFloor(project: Project, floorId: string, phase: 'before' | 'after'): Floor | null {
  return floorElevations(floorsOfBuilding(project, floorId)).filter(({ floor }) => floorAtPhase(floor, phase).walls.length)
    .sort((a, b) => a.elevation - b.elevation).at(-1)?.floor ?? null;
}
