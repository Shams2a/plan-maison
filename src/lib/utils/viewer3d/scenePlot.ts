// The plot in the 3D view of all floors: the simple roof a floor may have and the plot boundary on the
// ground (issue #176). Both are read from the project file and shown only; nothing here can be selected.
import { trimWalls } from '$lib/works/roof/roofTrim';
import * as THREE from 'three';
import { get } from 'svelte/store';
import type { Floor, Point, Project } from '$lib/models/types';
import { stackedFloorMaterial, type StackedFloorsStyle } from '$lib/utils/floorStack';
import { DEPTH_ORDER, depthOffset } from '$lib/utils/depthOrder';
import { plotBoundary } from '$lib/utils/plotSite';
import { WORK_COLORS } from '$lib/works/status';
import { roofParts } from '$lib/works/roof/roofParts';
import { shownRoofs } from '$lib/works/roof/houseRoofs';
import { shellFaces } from '$lib/works/roof/planRoof';
import { roofTriangles } from '$lib/utils/roofGeometry';
import { roofsShown } from '$lib/stores/roofView';
import { WALL_THICKNESS } from './sceneWalls';

/** Every roof has this one colour: a muted clay that reads as a roof beside the pale walls, by day and by night. Not a setting. */
export const ROOF_COLOR = 0x9a6b58;
/** A roof over a floor drawn as reference (every floor but the active one) is grey, like that floor's walls. */
export const REFERENCE_ROOF_COLOR = 0xb5b1aa;
/** The plot boundary: a dark slate line, drawn at its own colour whatever the light. */
/** Walls that go up to a roof, where their own colour is only the plan's. */
const RISEN_WALL_COLOR = 0xd4cfc9, PLAN_COLORS = ['#cccccc', '#888888', '#444444', '#404040'];
export const PLOT_BOUNDARY_COLOR = 0x334155;
/** Centimetres above ground level (height 0): clear of the ground and the site floor under the plan. */
export const PLOT_BOUNDARY_HEIGHT = 3;
/** Dash and gap of the boundary line in plan centimetres. */
const BOUNDARY_DASH = 60, BOUNDARY_GAP = 30;

/**
 * The roof of `floor` as one mesh, its eaves on top of the floor's highest wall, or null when the
 * floor has no roof to draw. `reference` is how the floors other than the active one are drawn; such
 * a floor's roof takes their look and, like the rest of that floor, is flagged `userData.stackedFloor`
 * so that picking treats it as it treats the floor's walls. The active floor's roof (`reference`
 * null) carries no pick tag: a click passes through it to what stands below, as through a ceiling.
 */
export function buildRoof(floor: Floor, yOffset: number, reference: StackedFloorsStyle | null): THREE.Mesh | null {
  // With the works in view, the roof to build hides the one it replaces.
  const roof = roofParts(floor, WALL_THICKNESS).at(-1);
  if (!roof) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(roofTriangles(roof.solid), 3));
  geometry.computeVertexNormals();
  // The underside lies in the plane of the wall tops and of a room's ceiling: the offset lets those win there.
  const material = new THREE.MeshStandardMaterial({ color: reference ? REFERENCE_ROOF_COLOR : roof.work ? WORK_COLORS[roof.work].fill : ROOF_COLOR, roughness: 0.9,
    ...(reference ? stackedFloorMaterial(reference) : {}), ...depthOffset(DEPTH_ORDER.slab) });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = yOffset + roof.eaves;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.roofOfFloor = floor.id; mesh.userData.roofId = '';
  if (reference) mesh.userData.stackedFloor = true;
  return mesh;
}

/** A flat convex face as triangles for the scene's axes (plan x, height, plan y), seen from the side it is wound for. */
const fan = (face: readonly { x: number; y: number; z: number }[]) => face.slice(2).flatMap((p, i) => [face[0], p, face[i + 1]].flatMap(({ x, y, z }) => [x, z, y]));

/**
 * Every roof of `floor`, however it was written, with the walls that go up to those on an outline of their own.
 * `entries` are the storeys around it. The look follows `buildRoof`.
 */
export function buildRoofs(root: THREE.Group, entries: readonly { floor: Floor; yOffset: number }[], floor: Floor, reference: StackedFloorsStyle | null): void {
  const yOffset = entries.find(entry => entry.floor.id === floor.id)?.yOffset ?? 0, own = floor.roofs ?? [];
  // With the works in view, the roof to build hides the one it replaces.
  const old = floor.roof === undefined && own.some(roof => roof.work === 'new') ? null : buildRoof(floor, yOffset, reference);
  if (old) root.add(old);
  const add = (faces: Parameters<typeof fan>[0][], color: THREE.ColorRepresentation, work?: keyof typeof WORK_COLORS, roofId?: string) => {
    if (!faces.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap(fan), 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ color: reference ? REFERENCE_ROOF_COLOR : work ? WORK_COLORS[work].fill : color, roughness: 0.9, ...(reference ? stackedFloorMaterial(reference) : {}), ...depthOffset(DEPTH_ORDER.slab) });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = yOffset; mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.roofOfFloor = floor.id; if (roofId) mesh.userData.roofId = roofId;
    if (reference) mesh.userData.stackedFloor = true;
    root.add(mesh);
  };
  const shown = shownRoofs(floor, entries.map(entry => ({ floor: entry.floor, elevation: entry.yOffset }))), coming = shown.some(({ work }) => work === 'new');
  for (const roof of shown) {
    if (roof.work === 'demolish' && coming) continue;
    add(shellFaces(roof), ROOF_COLOR, roof.work, roof.id);
    const risen = root.children.length;
    for (const { wall, ring, bottom, band } of roof.walls) {
      const low = ring.map((p, i) => ({ x: p.x, y: p.y, z: i === 0 || i === 3 ? bottom[0] : bottom[1] })), high = ring.map(p => ({ x: p.x, y: p.y, z: p.top }));
      add([...ring.map((_, i) => { const next = (i + 1) % 4; return [low[i], low[next], high[next], high[i]]; }), high], wall.exteriorColor || (wall.color && !PLAN_COLORS.includes(wall.color.toLowerCase()) ? wall.color : RISEN_WALL_COLOR), band ? wall.work : roof.work ?? wall.work);
    }
    for (const mesh of root.children.slice(risen)) mesh.userData.renderMaterial = 'wall';
    trimWalls(root, roof.pieces, yOffset);
  }
}

/** The plot boundary as a closed dashed line just above the ground, or null without one. It answers no ray: nothing can be picked through or on it. */
export function buildPlotBoundary(boundary: readonly Point[] | null): THREE.Line | null {
  if (!boundary) return null;
  const outline = [...boundary, boundary[0]].map(point => new THREE.Vector3(point.x, PLOT_BOUNDARY_HEIGHT, point.y));
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(outline),
    new THREE.LineDashedMaterial({ color: PLOT_BOUNDARY_COLOR, dashSize: BOUNDARY_DASH, gapSize: BOUNDARY_GAP }));
  line.computeLineDistances();
  line.userData.plotBoundary = true;
  line.raycast = () => {};
  return line;
}

/**
 * Adds to the stacked view what the plot has beyond its floors: a roof for every floor that has one
 * (unless the view's "Roofs" switch is off) and the plot boundary. `entries` are the stacked floors
 * with their elevations, `activeFloorId` the floor drawn in full, `style` the look of the others.
 * Everything is added to `root` itself, so it is disposed of with the rest of the scene.
 */
export function buildPlotScene(root: THREE.Group, project: Project, entries: readonly { floor: Floor; yOffset: number }[],
  activeFloorId: string, style: StackedFloorsStyle, withRoofs = get(roofsShown)) {
  if (withRoofs) for (const { floor } of entries) {
    buildRoofs(root, entries, floor, floor.id === activeFloorId ? null : style);
  }
  const boundary = buildPlotBoundary(plotBoundary(project));
  if (boundary) root.add(boundary);
}
