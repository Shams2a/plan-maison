import type { Floor, Point, Slab, SlabKind } from '$lib/models/types';
import { cutArea, cutRegion, stripsArea } from '$lib/utils/polygonCut';
import type { WorkStatus } from '../status';

/**
 * Floor slabs drawn on the plan (`floor.slabs`) and the voids cut in them. A void is an element of its own, so it can
 * open the floor of an existing house and be marked as works. Lengths in plan cm. Pure.
 */
export const SLAB_KINDS: readonly SlabKind[] = ['ground', 'floor', 'mezzanine', 'terrace', 'void'];
export const SLAB_DEFAULTS: Record<SlabKind, Pick<Slab, 'z' | 'thickness' | 'build' | 'texture'>> = {
  ground: { z: 0, thickness: 12, build: 'concrete', texture: 'paving' },
  floor: { z: 0, thickness: 20, build: 'concrete', texture: 'light-oak' },
  mezzanine: { z: 240, thickness: 20, build: 'wood', texture: 'light-oak' },
  terrace: { z: 0, thickness: 12, build: 'concrete', texture: 'paving' },
  void: { z: 0, thickness: 20 },
};
/** Tops closer than this are one level. */
const LEVEL = 1;
const sameLevel = (a: number, b: number) => Math.abs(a - b) <= LEVEL;

export const slabOutlineArea = (points: Point[]) => stripsArea(cutRegion(points, [], []));

export function insideOutline(p: Point, ring: readonly Point[]): boolean {
  let inside = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + (b.x - a.x) * (p.y - a.y) / (b.y - a.y)) inside = !inside;
  });
  return inside;
}

/** The slab or void under a place: voids first, then the highest slab, the last drawn when level. */
export function slabAt(slabs: readonly Slab[] | undefined, p: Point): Slab | undefined {
  return (slabs ?? []).filter(slab => insideOutline(p, slab.points))
    .reduce<Slab | undefined>((best, slab) => !best || Number(slab.kind === 'void') - Number(best.kind === 'void') > 0 || (slab.kind === 'void') === (best.kind === 'void') && slab.z >= best.z ? slab : best, undefined);
}

const overlaps = (slab: Slab, opening: Slab) => cutArea(slab.points, [], [opening.points]) > 1;
/** The voids that open a slab. */
export const voidsIn = (slab: Slab, slabs: readonly Slab[]): Slab[] => slab.kind === 'void' ? []
  : slabs.filter(other => other.kind === 'void' && sameLevel(other.z, slab.z) && overlaps(slab, other));

/** The voids that open the storey's own floor. */
export const floorVoids = (floor: Pick<Floor, 'slabs'> | undefined): Point[][] =>
  (floor?.slabs ?? []).filter(slab => slab.kind === 'void' && sameLevel(slab.z, 0)).map(slab => slab.points);

/** Everything cut out of a slab. `stairs` are the openings stairs make in the storey's floor. */
export const slabCuts = (slab: Slab, slabs: readonly Slab[], stairs: Point[][]): Point[][] =>
  [...voidsIn(slab, slabs).map(opening => opening.points), ...sameLevel(slab.z, 0) ? stairs : []];

/** The level a void drawn here opens: that of the highest slab under it, or the storey's floor. */
export function voidLevel(points: Point[], slabs: readonly Slab[] = []): number {
  const cut = slabs.filter(slab => slab.kind !== 'void' && cutArea(slab.points, [], [points]) > slabOutlineArea(points) / 2);
  return cut.length ? Math.max(...cut.map(slab => slab.z)) : 0;
}

/** Change one slab. Raised or moved as a whole, it takes the voids cut in it along. */
export function changeSlab(slabs: readonly Slab[], id: string, updates: Partial<Omit<Slab, 'id'>>): Slab[] {
  const slab = slabs.find(item => item.id === id);
  if (!slab) return [...slabs];
  const next = { ...slab, ...updates }, held = new Set(voidsIn(slab, slabs).map(item => item.id));
  const dx = next.points[0].x - slab.points[0].x, dy = next.points[0].y - slab.points[0].y;
  const moved = (dx || dy) && next.points.length === slab.points.length
    && next.points.every((p, i) => Math.abs(p.x - slab.points[i].x - dx) < 0.01 && Math.abs(p.y - slab.points[i].y - dy) < 0.01);
  return slabs.map(item => item.id === id ? next : !held.has(item.id) ? item
    : { ...item, z: item.z + next.z - slab.z, ...moved && { points: item.points.map(p => ({ x: p.x + dx, y: p.y + dy })) } });
}

/** m² by kind and works status; `volume` in m³ for concrete, null for the rest. A void counts the hole it makes. */
export interface SlabQuantity { kind: SlabKind; build: 'concrete' | 'wood' | null; work: WorkStatus | 'existing'; area: number; volume: number | null }
const ORDER = ['new', 'demolish', 'existing'];

/**
 * `before` and `after` are the floors as they stand then, `stairs` the openings stairs make in each: what goes is measured
 * on the house as it is, everything else on the finished one.
 */
export function slabQuantities(floors: readonly { floor: Floor; before: Floor; after: Floor; stairs: { before: Point[][]; after: Point[][] } }[]): SlabQuantity[] {
  const rows = new Map<string, SlabQuantity>();
  for (const { floor, before, after, stairs } of floors) for (const slab of floor.slabs ?? []) {
    const work = slab.work ?? 'existing', state = work === 'demolish' ? 'before' : 'after', build = slab.kind === 'void' ? null : slab.build ?? 'concrete';
    const area = (slabOutlineArea(slab.points) - (slab.kind === 'void' ? 0 : cutArea(slab.points, [], slabCuts(slab, (state === 'before' ? before : after).slabs ?? [], stairs[state])))) / 1e4;
    const key = `${slab.kind}:${build}:${work}`, row = rows.get(key) ?? { kind: slab.kind, build, work, area: 0, volume: build === 'concrete' ? 0 : null };
    row.area += area;
    if (row.volume !== null) row.volume += area * slab.thickness / 100;
    rows.set(key, row);
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  return [...rows.values()].map(row => ({ ...row, area: round(row.area), volume: row.volume === null ? null : round(row.volume) }))
    .sort((a, b) => ORDER.indexOf(a.work) - ORDER.indexOf(b.work) || SLAB_KINDS.indexOf(a.kind) - SLAB_KINDS.indexOf(b.kind));
}
