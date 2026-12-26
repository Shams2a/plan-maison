import { beforeEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import { addFloor, addWall, applyExternalProject, currentProject, loadProject, raiseRoof, removeFloor, setRoof, undo } from '$lib/stores/project';
import { applyAgentOps } from '$lib/utils/agentOps';
import { roofOf, type RoofSpec } from '$lib/utils/plotSite';
import { readProject } from '$lib/utils/projectValidation';
import { ROOF_COLOR, buildRoof } from '$lib/utils/viewer3d/scenePlot';
import { workPhase } from '$lib/works/phase';
import { listWorks, workQuantities } from '$lib/works/quantities';
import { NEW_ROOF } from '$lib/works/roof/roof';
import { roofFloor, roofParts } from '$lib/works/roof/roofParts';
import { drawSection } from '$lib/works/section/section';
import { floorAtPhase, hasWorks } from '$lib/works/status';
import { roomProject } from './fixtures/project';

const project = () => get(currentProject)!;
const floor = (i = 0) => project().floors[i];
const shape = (i: number, phase: 'before' | 'after') => roofOf(floorAtPhase(floor(i), phase))?.shape ?? null;
const flat: RoofSpec = { shape: 'flat', pitch: 0, overhang: 0, ridge: null };
const totals = () => workQuantities(project()).totals.roof;
beforeEach(() => { loadProject(roomProject()); workPhase.set('before'); });

describe('a roof and the works', () => {
  it('given in Before, is there before and after, without works', () => {
    setRoof(floor().id, NEW_ROOF);
    expect([shape(0, 'before'), shape(0, 'after')]).toEqual(['gable', 'gable']);
    expect(hasWorks(floor())).toBe(false);
    undo(); expect('roof' in floor()).toBe(false);
  });

  it('given in After, is to be built, and taking it away again leaves nothing', () => {
    workPhase.set('after'); setRoof(floor().id, NEW_ROOF);
    expect([shape(0, 'before'), shape(0, 'after')]).toEqual([null, 'gable']);
    expect(listWorks(project())).toEqual([{ floorId: floor().id, kind: 'roof', id: floor().id, work: 'new' }]);
    setRoof(floor().id, null);
    expect(hasWorks(floor())).toBe(false);
  });

  it('changed in After, keeps the old one in Before; put back, it is existing', () => {
    setRoof(floor().id, NEW_ROOF); workPhase.set('after');
    setRoof(floor().id, { ...NEW_ROOF, pitch: 45 }); setRoof(floor().id, flat);
    expect([shape(0, 'before'), shape(0, 'after')]).toEqual(['gable', 'flat']);
    expect(roofParts(floor()).map(part => part.work)).toEqual(['demolish', 'new']);
    // Correcting the house of today leaves the finished one alone.
    workPhase.set('before'); setRoof(floor().id, { ...NEW_ROOF, shape: 'hip' });
    expect([shape(0, 'before'), shape(0, 'after')]).toEqual(['hip', 'flat']);
    workPhase.set('after'); setRoof(floor().id, { ...NEW_ROOF, shape: 'hip' });
    expect(hasWorks(floor())).toBe(false);
  });

  it('removed in After, is to be taken off', () => {
    setRoof(floor().id, NEW_ROOF); workPhase.set('after'); setRoof(floor().id, null);
    expect([shape(0, 'before'), shape(0, 'after')]).toEqual(['gable', null]);
    expect(totals().built).toBe(0); expect(totals().demolished).toBe(totals().before);
  });
});

describe('storeys', () => {
  it('goes up on a storey added in After, and comes down when it is removed', () => {
    setRoof(floor().id, NEW_ROOF); workPhase.set('after'); addFloor(undefined, 'copy');
    expect([shape(0, 'before'), shape(0, 'after'), shape(1, 'before'), shape(1, 'after')]).toEqual(['gable', null, null, 'gable']);
    expect(totals().demolished).toBeCloseTo(totals().built);
    removeFloor(floor(1).id);
    expect([shape(0, 'before'), shape(0, 'after')]).toEqual(['gable', 'gable']);
    expect(hasWorks(floor())).toBe(false);
  });

  it('moves without works in Before, and down onto the storey below a demolished one', () => {
    setRoof(floor().id, NEW_ROOF); addFloor(undefined, 'copy');
    expect([shape(0, 'before'), shape(1, 'before')]).toEqual([null, 'gable']);
    expect(roofFloor(project(), floor().id, 'before')!.id).toBe(floor(1).id);
    workPhase.set('after'); removeFloor(floor(1).id);
    expect([shape(1, 'before'), shape(1, 'after'), shape(0, 'before'), shape(0, 'after')]).toEqual(['gable', null, null, 'gable']);
    expect(roofFloor(project(), floor().id, 'after')!.id).toBe(floor(0).id);
  });
});

it('is brought up when walls were drawn on an empty storey', () => {
  setRoof(floor().id, NEW_ROOF); workPhase.set('after'); addFloor(undefined, 'empty');
  expect(shape(0, 'after')).toBe('gable');
  addWall({ x: 0, y: 0 }, { x: 400, y: 0 });
  expect(raiseRoof(floor(1).id)).toBe(true);
  expect([shape(0, 'before'), shape(0, 'after'), shape(1, 'before'), shape(1, 'after')]).toEqual(['gable', null, null, 'gable']);
  undo(); expect([shape(0, 'after'), shape(1, 'after')]).toEqual(['gable', null]);
});

it('measures the covering along the slope', () => {
  // The 400 x 300 room with walls 15 thick is 415 x 315 outside; 30 of overhang makes 475 x 375.
  setRoof(floor().id, NEW_ROOF);
  expect(totals().before).toBeCloseTo(4.75 * 3.75 / Math.cos(35 * Math.PI / 180), 2);
  setRoof(floor().id, flat); expect(totals().before).toBeCloseTo(4.15 * 3.15, 2);
});

it('shows in 3D and in a section, in the works colours only with the works in view', () => {
  setRoof(floor().id, NEW_ROOF); workPhase.set('after'); setRoof(floor().id, { ...NEW_ROOF, pitch: 50 });
  const color = (shown: Parameters<typeof buildRoof>[0]) => (buildRoof(shown, 0, null)!.material as any).color.getHex();
  expect(color(floorAtPhase(floor(), 'after'))).toBe(ROOF_COLOR); expect(color(floor())).not.toBe(ROOF_COLOR);
  const cut = (floors: Parameters<typeof drawSection>[0]) => drawSection(floors, { id: 'a', name: 'A', start: { x: 200, y: -100 }, end: { x: 200, y: 400 } } as any).cut.filter(piece => piece.kind === 'roof').map(piece => piece.work);
  expect(cut([floor()])).toEqual(['demolish', 'new']); expect(cut([floorAtPhase(floor(), 'before')])).toEqual([undefined]);
});

it('is kept in the file, and an agent can set it', () => {
  workPhase.set('after');
  const set = (roof: unknown) => applyAgentOps(project(), [{ op: 'updateFloor', floorId: floor().id, set: { roof } }]).project;
  applyExternalProject(set({ shape: 'hip', pitch: 30 }));
  expect([shape(0, 'before'), shape(0, 'after')]).toEqual([null, 'hip']);
  expect(readProject(JSON.parse(JSON.stringify(project()))).floors[0].roof).toEqual(floor().roof);
  expect(() => set({ shape: 'dome', pitch: 30 })).toThrow(/shape/);
  applyExternalProject(set(null)); expect(hasWorks(floor())).toBe(false);
});
