import type { Floor } from '$lib/models/types';
import { roofOf, type RoofShape, type RoofSpec } from '$lib/utils/plotSite';
import type { WorkStatus } from '../status';

/**
 * The roof of a storey (`floor.roof`) before and after the works. `roof` is the one of the finished house, marked
 * `work: 'new'` when it is to be built. `roofBefore` is the one it replaces, or that goes without a successor. A roof
 * without either is there before and after. Pure.
 */
export type Roof = Partial<Omit<RoofSpec, 'ridge'>> & { ridge?: 'x' | 'y' | null; work?: WorkStatus };
export const NEW_ROOF: RoofSpec = { shape: 'gable', pitch: 35, overhang: 30, ridge: null };
/** Offered in the editor. A plan may hold any other of ROOF_SHAPES. */
export const OFFERED_SHAPES: readonly RoofShape[] = ['gable', 'hip', 'shed', 'flat', 'halfHip', 'mansard'];
/** The usual slope in degrees when a shape is chosen that the current slope does not suit. */
export const USUAL_PITCH: Partial<Record<RoofShape, number>> = { gable: 35, hip: 35, shed: 15, halfHip: 40, mansard: 70 };

/** The roof as it was written, without its mark; undefined when there is none. */
export function bareRoof(roof: unknown): unknown {
  if (roof === null || roof === undefined) return undefined;
  if (typeof roof !== 'object' || !('work' in roof)) return roof;
  const { work: _work, ...bare } = roof as Roof;
  return bare;
}
const isNew = (floor: Floor) => (floor.roof as Roof | null | undefined)?.work === 'new';
export const hasRoofWorks = (floor: Floor) => isNew(floor) || !!floor.roofBefore;

export function roofAt(floor: Floor, phase: 'before' | 'after'): unknown {
  return phase === 'after' || !hasRoofWorks(floor) ? bareRoof(floor.roof) : bareRoof(floor.roofBefore);
}

const same = (a: unknown, b: unknown) => {
  const [p, q] = [a, b].map(roof => roofOf({ roof } as Floor));
  return p && q ? p.shape === q.shape && p.pitch === q.pitch && p.overhang === q.overhang && p.ridge === q.ridge : !p && !q;
};
function put(floor: Floor, roof: unknown, before: unknown): void {
  if (roof === undefined) delete floor.roof; else floor.roof = roof;
  if (before === undefined) delete floor.roofBefore; else floor.roofBefore = before;
}

/** After an edit of the finished house: the roof that stood before stays in Before, and one put back as it was is existing. */
export function recordRoof(floor: Floor, previous: Floor): void {
  if (JSON.stringify([floor.roof, floor.roofBefore]) === JSON.stringify([previous.roof, previous.roofBefore])) return;
  const before = roofAt(previous, 'before'), now = bareRoof(floor.roof);
  if (same(now, before)) put(floor, now, undefined);
  else put(floor, now && { ...now as Roof, work: 'new' }, roofOf({ roof: before } as Floor) ? before : undefined);
}

/** Give a storey a roof, or take it away, in the state of the house on screen. */
export function putRoof(floor: Floor, roof: unknown, phase: 'before' | 'after'): void {
  const next = roof ?? undefined;
  if (phase === 'before') {
    if (!hasRoofWorks(floor)) { put(floor, next, undefined); return; }
    // The finished house keeps its own; the two may have become the same.
    const now = bareRoof(floor.roof);
    if (same(now, next)) put(floor, now, undefined); else put(floor, now && { ...now as Roof, work: 'new' }, next);
    return;
  }
  const previous = { ...floor };
  put(floor, next, floor.roofBefore);
  recordRoof(floor, previous);
}

/** Hand the roof of one storey to another: a storey came on top, or the top one went. `phase` as for `putRoof`. */
export function handRoof(from: Floor, to: Floor, phase: 'before' | 'after'): void {
  if (!roofOf(from) || roofOf(to)) return;
  if (phase === 'before') { put(to, from.roof, from.roofBefore); put(from, undefined, undefined); return; }
  const roof = bareRoof(from.roof);
  putRoof(from, null, 'after'); putRoof(to, roof, 'after');
}
