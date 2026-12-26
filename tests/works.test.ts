import { afterEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { activeFloor, addDoor, addWall, currentProject, loadProject, removeElement, setWorkStatus, undo } from '$lib/stores/project';
import { readProject } from '$lib/utils/projectValidation';
import { resolveRoomGeometry, getRoomPolygon } from '$lib/utils/roomDetection';
import { applyAgentOps } from '$lib/utils/agentOps';
import { exportSVGWithFeedback } from '$lib/stores/exportNotice';
import { workPhase } from '$lib/works/phase';
import { floorAtPhase, WORK_COLORS, type WorkPhase } from '$lib/works/status';
import { listWorks, workQuantities } from '$lib/works/quantities';
import type { Door, Wall, Window } from '$lib/models/types';
import { roomProject } from './fixtures/project';

/** A 4 × 3 m room, 2.5 m high, split at x = 200 by a 10 cm partition with a door. */
function house(partition: Partial<Wall> = {}) {
  const project = roomProject(), floor = project.floors[0];
  floor.walls.push({ id: 'p', start: { x: 200, y: 0 }, end: { x: 200, y: 300 }, thickness: 10, height: 250, color: '#444444', ...partition });
  floor.doors.push({ id: 'd', wallId: 'p', position: 0.5, width: 80, height: 200, type: 'single', swingDirection: 'left', flipSide: false } satisfies Door);
  floor.windows.push({ id: 'win', wallId: 'a-0', position: 0.25, width: 100, height: 120, sillHeight: 90, type: 'standard' } satisfies Window);
  return project;
}
const floor = () => get(activeFloor)!;
const wall = (id: string) => floor().walls.find(item => item.id === id);
afterEach(() => workPhase.set('works'));

describe('works phases', () => {
  it('shows the demolished partition before and the open room after, without marks', () => {
    const source = house({ work: 'demolish' }).floors[0], copy = structuredClone(source);
    const before = floorAtPhase(source, 'before'), after = floorAtPhase(source, 'after');
    expect(before.walls).toHaveLength(5);
    expect(before.walls.some(item => item.work)).toBe(false);
    expect(before.doors).toHaveLength(1);
    expect(after.walls).toHaveLength(4);
    expect(after.doors).toHaveLength(0); // the door goes with its wall
    expect(after.windows).toHaveLength(1);
    expect(resolveRoomGeometry(before)).toHaveLength(2);
    expect(resolveRoomGeometry(after)).toHaveLength(1);
    expect(source).toEqual(copy);
  });

  it('detects the rooms of the finished project in the works view, also right after a mark changes', () => {
    const source = house().floors[0], outline = (walls: Wall[]) => {
      const room = resolveRoomGeometry({ walls, rooms: [] })[0].room;
      return getRoomPolygon(room, walls).length && Math.max(...getRoomPolygon(room, walls).map(p => p.x)) - Math.min(...getRoomPolygon(room, walls).map(p => p.x));
    };
    expect(outline(source.walls)).toBe(200);
    source.walls[4].work = 'demolish';
    expect(resolveRoomGeometry(source)).toHaveLength(1);
    expect(outline(source.walls)).toBe(400);
  });

  it('leaves out what is to be built before the works', () => {
    const source = house({ work: 'new' }).floors[0];
    expect(floorAtPhase(source, 'before').walls).toHaveLength(4);
    expect(floorAtPhase(source, 'before').doors).toHaveLength(0);
    expect(floorAtPhase(source, 'after').doors).toHaveLength(1);
  });

  it('returns a floor without works as it is', () => {
    const source = house().floors[0];
    expect(floorAtPhase(source, 'after')).toBe(source);
  });
});

describe('editing in the After view', () => {
  it('marks what is drawn as new and an existing wall that is deleted as demolished, with its door, in one Undo step', () => {
    loadProject(house()); workPhase.set('after');
    const added = addWall({ x: 0, y: 150 }, { x: 200, y: 150 });
    expect(wall(added)!.work).toBe('new');
    removeElement('p');
    expect(wall('p')!.work).toBe('demolish');
    expect(floor().doors.map(item => item.id)).toEqual(['d']);
    expect(floor().doors[0].work).toBeUndefined();
    undo();
    expect(wall('p')!.work).toBeUndefined();
  });

  it('really deletes a wall that was only planned, and walls up a deleted opening', () => {
    loadProject(house()); workPhase.set('after');
    const added = addWall({ x: 0, y: 150 }, { x: 200, y: 150 });
    addDoor(added, 0.5);
    removeElement(added);
    expect(wall(added)).toBeUndefined();
    expect(floor().doors).toHaveLength(1);
    removeElement('win');
    expect(floor().windows[0].work).toBe('demolish');
  });

  it('does none of that in the other views', () => {
    for (const phase of ['before', 'works'] as const) {
      loadProject(house()); workPhase.set(phase);
      expect(wall(addWall({ x: 0, y: 150 }, { x: 200, y: 150 }))!.work).toBeUndefined();
      removeElement('p');
      expect(wall('p')).toBeUndefined();
    }
  });
});

describe('works data', () => {
  it('survives a save, and refuses an unknown status', () => {
    const project = house({ work: 'demolish' });
    expect(readProject(JSON.parse(JSON.stringify(project))).floors[0].walls[4].work).toBe('demolish');
    (project.floors[0].walls[4] as any).work = 'later';
    expect(() => readProject(project)).toThrow(/work/);
  });

  it('clears the field when an element is existing again', () => {
    loadProject(house());
    setWorkStatus(new Set(['p']), 'demolish'); expect(wall('p')!.work).toBe('demolish');
    setWorkStatus(new Set(['p']), null); expect('work' in wall('p')!).toBe(false);
    expect(get(currentProject)).toBeTruthy();
  });

  it('lets an agent mark walls but not furniture', () => {
    const project = house();
    project.floors[0].furniture.push({ id: 'sofa', catalogId: 'sofa', position: { x: 50, y: 50 }, rotation: 0, scale: { x: 1, y: 1, z: 1 } });
    expect(applyAgentOps(project, [{ op: 'update', id: 'p', set: { work: 'demolish' } }]).project.floors[0].walls[4].work).toBe('demolish');
    expect(() => applyAgentOps(project, [{ op: 'update', id: 'sofa', set: { work: 'demolish' } }])).toThrow(/works status/);
  });

  it('exports the phase on screen, with the works in colour', async () => {
    const files: Blob[] = [];
    vi.stubGlobal('document', { createElement: () => ({ click() {}, getContext: () => null }) });
    vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { files.push(blob as Blob); return 'blob:test'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const walls = async (phase: WorkPhase) => {
      workPhase.set(phase);
      exportSVGWithFeedback(house({ work: 'demolish' }));
      return [...(await files.at(-1)!.text()).matchAll(/stroke="(#\w+)" stroke-width="1[05]"/g)].map(match => match[1]);
    };
    const plain = Array(4).fill('#333');
    expect(await walls('works')).toEqual([...plain, WORK_COLORS.demolish.fill]);
    expect(await walls('before')).toEqual([...plain, '#333']);
    expect(await walls('after')).toEqual(plain);
    vi.unstubAllGlobals(); vi.restoreAllMocks();
  });
});

describe('quantities', () => {
  it('measures a demolished partition less its door', () => {
    const { totals } = workQuantities(house({ work: 'demolish' }));
    // 3 m × 2.5 m − 0.8 m × 2 m = 5.9 m², 10 cm thick
    expect(totals.demolished).toEqual({ count: 1, length: 3, area: 5.9, volume: 0.59, doors: 1, windows: 0 });
    expect(totals.built.count).toBe(0);
    // Inside 15 cm walls: 3.85 × 2.85 = 10.97 m²; the partition took 0.1 × 2.85 = 0.285 m².
    expect(totals.floorAfter).toBeCloseTo(10.97, 1);
    expect(totals.floorBefore).toBeCloseTo(10.69, 1);
    expect([totals.roomsBefore, totals.roomsAfter]).toEqual([2, 1]);
  });

  it('counts both faces of a new wall', () => {
    expect(workQuantities(house({ work: 'new' })).totals.built).toMatchObject({ area: 5.9, faces: 11.8, doors: 1 });
  });

  it('counts openings walled up or cut in walls that stay', () => {
    const project = house(); project.floors[0].windows[0].work = 'demolish'; project.floors[0].doors[0].work = 'new';
    const { totals } = workQuantities(project);
    expect(totals.closed).toEqual({ count: 1, area: 1.2 });
    expect(totals.cut).toEqual({ count: 1, area: 1.6 });
    expect(totals.demolished.count + totals.built.count).toBe(0);
  });

  it('adds up the floors and lists openings with the status of their wall', () => {
    const project = house({ work: 'demolish' });
    project.floors.push({ ...structuredClone(project.floors[0]), id: 'up', name: 'Étage', level: 1 });
    expect(workQuantities(project).totals.demolished).toMatchObject({ count: 2, length: 6, area: 11.8 });
    expect(listWorks(project).slice(0, 2)).toEqual([
      { floorId: project.floors[0].id, kind: 'wall', id: 'p', work: 'demolish' },
      { floorId: project.floors[0].id, kind: 'door', id: 'd', wallId: 'p', work: 'demolish' },
    ]);
  });
});
