import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import {
  activeFloor, addColumn, addFurniture, addStair, applyExternalProject, beginUndoGroup, currentProject, endUndoGroup, loadProject, moveColumn, moveFurniture, moveStair,
  moveWallEndpoint, moveWallParallel, removeElement, removeFurniture, resizeWallLength, setWorkStatus, splitWall, undo, updateDoor, updateRoom, updateWall,
} from '$lib/stores/project';
import { readProject } from '$lib/utils/projectValidation';
import { resolveRooms } from '$lib/utils/roomDetection';
import { floorAtPhase, projectAtPhase } from '$lib/works/status';
import { workPhase } from '$lib/works/phase';
import { workQuantities } from '$lib/works/quantities';
import { worksFloor } from '$lib/works/worksFloor';
import { getWallStartHeight, type Door, type Floor, type Wall } from '$lib/models/types';
import { roomProject } from './fixtures/project';

/** A 4 × 3 m room; its top and bottom walls are in two parts that meet at a partition with a door. */
function house() {
  const project = roomProject(), floor = project.floors[0];
  const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Wall =>
    ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 15, height: 250, color: '#444444' });
  floor.walls = [wall('n1', 0, 0, 200, 0), wall('n2', 200, 0, 400, 0), wall('e', 400, 0, 400, 300),
    wall('s2', 400, 300, 200, 300), wall('s1', 200, 300, 0, 300), wall('w', 0, 300, 0, 0), wall('p', 200, 0, 200, 300)];
  floor.doors.push({ id: 'd', wallId: 'p', position: 0.5, width: 80, height: 200, type: 'single', swingDirection: 'left', flipSide: false } satisfies Door);
  floor.windows.push({ id: 'win', wallId: 'n1', position: 0.5, width: 100, height: 120, sillHeight: 90, type: 'standard' });
  floor.furniture.push({ id: 'sofa', catalogId: 'sofa', position: { x: 100, y: 200 }, rotation: 0, scale: { x: 1, y: 1, z: 1 } });
  return project;
}
const floor = () => get(activeFloor)!;
const at = (phase: 'before' | 'after') => floorAtPhase(floor(), phase);
const wall = (id: string, from: Floor = floor()) => from.walls.find(item => item.id === id)!;
/** Geometry only, in any order and direction. */
const lines = (from: Floor) => from.walls.map(w => [[w.start.x, w.start.y], [w.end.x, w.end.y]].sort((a, b) => a[0] - b[0] || a[1] - b[1]).flat().join(' ')).sort();
const openings = (from: Floor) => [...from.doors, ...from.windows].map(o => { const w = wall(o.wallId, from); return [w.start.x + (w.end.x - w.start.x) * o.position, w.start.y + (w.end.y - w.start.y) * o.position, o.width].map(Math.round).join(' '); }).sort();

/** Drag a wall as the canvas does: every frame inside one undo group, with the ends joined to it. */
function drag(id: string, dx: number, dy: number, joined: [string, 'start' | 'end'][] = []) {
  beginUndoGroup();
  for (let i = 1; i <= 4; i++) {
    moveWallParallel(id, dx / 4, dy / 4);
    for (const [other, end] of joined) { const p = wall(other)[end]; moveWallEndpoint(other, end, { x: p.x + dx / 4, y: p.y + dy / 4 }); }
  }
  endUndoGroup('Moved wall');
}
const PARTITION: [string, 'start' | 'end'][] = [['n1', 'end'], ['n2', 'start'], ['s1', 'start'], ['s2', 'end']];
const EAST: [string, 'start' | 'end'][] = [['n2', 'end'], ['s2', 'start']];

let before: Floor;
beforeEach(() => { loadProject(house()); before = structuredClone(floor()); workPhase.set('after'); });
afterEach(() => {
  // Whatever was done in After, the plan still saves.
  expect(() => readProject(JSON.parse(JSON.stringify(get(currentProject))))).not.toThrow();
  workPhase.set('works');
});
const untouched = () => { expect(lines(at('before'))).toEqual(lines(before)); expect(openings(at('before'))).toEqual(openings(before)); };

describe('moving a wall in After', () => {
  it('leaves Before alone, and rebuilds only the partition', () => {
    drag('p', 75, 0, PARTITION);
    untouched();
    expect(wall('p').work).toBe('new');
    expect(wall('p').start.x).toBe(275);
    // The facade is the same wall: only the place where the partition meets it changed.
    for (const id of ['n1', 'n2', 's1', 's2', 'e', 'w']) expect(wall(id).work).toBeUndefined();
    expect(openings(at('after'))).toContain('275 150 80');
    expect(resolveRooms(at('after'), []).map(room => room.area).sort((a, b) => a - b)).toEqual([3.75, 8.25]);
    const { demolished, built } = workQuantities(get(currentProject)!).totals;
    expect([demolished.count, built.count, demolished.doors, built.doors]).toEqual([1, 1, 1, 1]);
  });

  it('is one Undo step', () => {
    drag('p', 75, 0, PARTITION);
    undo();
    expect(floor().walls).toEqual(before.walls);
  });

  it('can go on moving, and is existing again back in its place', () => {
    drag('p', 75, 0, PARTITION); drag('p', -20, 0);
    untouched();
    expect(floor().walls).toHaveLength(8);
    drag('p', -55, 0);
    untouched();
    expect(floor().walls.some(item => item.work)).toBe(false);
    expect(floor().walls).toHaveLength(7);
    expect(floor().doors.map(item => [item.id, item.work])).toEqual([['d', undefined]]);
  });

  it('builds only the added length when the house gets longer', () => {
    drag('e', 100, 0, EAST);
    untouched();
    expect(Math.max(...at('after').walls.map(item => item.end.x))).toBe(500);
    const shown = worksFloor(floor()), pieces = shown.walls.filter(item => item.start.y === 0 && item.end.y === 0 || item.start.y === 300 && item.end.y === 300);
    expect(pieces.filter(item => item.work === 'new').map(item => Math.abs(item.end.x - item.start.x))).toEqual([100, 100]);
    expect(pieces.filter(item => item.work === 'demolish')).toEqual([]);
    const { demolished, built } = workQuantities(get(currentProject)!).totals;
    expect([demolished.length, built.length]).toEqual([3, 5]);
  });

  it('builds nothing along the facade when the house gets shorter, and copes with going back and forth', () => {
    drag('e', 100, 0, EAST); drag('e', -150, 0, EAST);
    untouched();
    const { demolished, built } = workQuantities(get(currentProject)!).totals;
    expect([demolished.length, built.length]).toEqual([4, 3]); // 3 m moved, and 2 × 0.5 m taken off
    drag('e', 50, 0, EAST);
    untouched();
    expect(floor().walls.some(item => item.work)).toBe(false);
  });

  it('keeps a window in its place in a wall that gets longer', () => {
    drag('w', -100, 0, [['s1', 'end'], ['n1', 'start']]);
    untouched();
    expect(openings(at('after'))).toEqual(openings(before));
    const { cut, closed } = workQuantities(get(currentProject)!).totals;
    expect([cut.count, closed.count]).toEqual([0, 0]);
  });

  it('keeps the name of the rooms in both states', () => {
    workPhase.set('before');
    const room = resolveRooms(floor(), []).find(item => item.walls.includes('w'))!;
    get(currentProject)!.floors[0].rooms.push({ ...room, name: 'Salon' });
    workPhase.set('after');
    drag('w', -100, 0, [['s1', 'end'], ['n1', 'start']]);
    for (const phase of ['before', 'after'] as const) expect(resolveRooms(at(phase), []).map(item => item.name)).toContain('Salon');
    expect(resolveRooms(projectAtPhase(get(currentProject)!, 'works').floors[0], []).map(item => item.name)).toContain('Salon');
  });
});

describe('other edits in After', () => {
  it('protects a wall whose length, thickness or height is typed', () => {
    expect(resizeWallLength('e', 350, 'start')).toBeNull();
    updateWall('w', { thickness: 30 }); updateWall('n1', { height: 300 });
    untouched();
    expect(wall('n1~was').height).toBe(250);
    expect(getWallStartHeight(wall('n1'))).toBe(300);
    expect(at('before').walls.every(item => item.thickness === 15)).toBe(true);
  });

  it('does not call paint or a reversed or split wall works', () => {
    updateWall('w', { color: '#ff0000' }); splitWall('e', 0.5); updateRoom('nope', { name: 'x' });
    expect(floor().walls.some(item => item.work)).toBe(false);
    untouched0();
  });
  const untouched0 = () => expect(at('before').walls).toHaveLength(8);

  it('moves a door: one hole to wall up, one to cut', () => {
    updateDoor('d', { position: 0.2 });
    untouched();
    expect(workQuantities(get(currentProject)!).totals).toMatchObject({ closed: { count: 1 }, cut: { count: 1 } });
    updateDoor('d', { position: 0.5 });
    expect(floor().doors.map(item => [item.id, item.work])).toEqual([['d', undefined]]);
  });

  it('keeps the furniture of Before where it was, deleted or moved', () => {
    beginUndoGroup(); moveFurniture('sofa', { x: 300, y: 200 }); endUndoGroup();
    expect(at('before').furniture.map(item => item.position)).toEqual([{ x: 100, y: 200 }]);
    expect(at('after').furniture.map(item => [item.id, item.position.x])).toEqual([['sofa', 300]]);
    expect(floorAtPhase(floor(), 'works').furniture).toHaveLength(1);
    removeFurniture('sofa');
    expect(at('after').furniture).toEqual([]);
    expect(at('before').furniture).toHaveLength(1);
    const added = addFurniture('chair', { x: 50, y: 50 });
    expect(at('before').furniture.some(item => item.id === added)).toBe(false);
  });

  it('does the same for stairs and columns', () => {
    workPhase.set('before');
    const stair = addStair({ x: 100, y: 150 }), column = addColumn({ x: 300, y: 150 });
    workPhase.set('after');
    beginUndoGroup(); moveStair(stair, { x: 120, y: 150 }); endUndoGroup();
    removeElement(column);
    expect(at('before').stairs.map(item => item.position.x)).toEqual([100]);
    expect(at('after').stairs.map(item => item.position.x)).toEqual([120]);
    expect([at('before').columns.length, at('after').columns.length]).toEqual([1, 0]);
    expect(workQuantities(get(currentProject)!).totals).toMatchObject({ stairs: { demolished: 1, built: 1 }, columns: { demolished: 1, built: 0 } });
    void moveColumn;
  });

  it('protects Before from the chat too', () => {
    const next = structuredClone(get(currentProject)!);
    next.floors[0].walls.find(item => item.id === 'p')!.start.x = 250;
    next.floors[0].walls.find(item => item.id === 'p')!.end.x = 250;
    applyExternalProject(next);
    untouched();
    expect(wall('p').work).toBe('new');
  });

  it('deletes a wall that had moved without bringing it back', () => {
    drag('p', 75, 0, PARTITION); removeElement('p');
    untouched();
    expect(at('after').walls).toHaveLength(6);
    expect(at('after').doors).toEqual([]);
  });

  it('leaves a mark set by hand as it is', () => {
    setWorkStatus(new Set(['p']), 'demolish');
    expect(floor().walls).toHaveLength(7);
    setWorkStatus(new Set(['p']), null);
    expect(floor().walls.some(item => item.work)).toBe(false);
  });
});

describe('the other views', () => {
  it('correct the house itself, in every state', () => {
    for (const phase of ['before', 'works'] as const) {
      loadProject(house()); workPhase.set(phase);
      drag('p', 75, 0, PARTITION);
      expect(floor().walls).toHaveLength(7);
      expect(wall('p', at('before')).start.x).toBe(275);
    }
  });

  it('shows the floor itself when nothing overlaps', () => { expect(worksFloor(floor())).toBe(floor()); });
});
