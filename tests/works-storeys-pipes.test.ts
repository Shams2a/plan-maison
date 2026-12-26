import { beforeEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import type { Door, Floor, Pipe } from '$lib/models/types';
import { addFloor, addPipe, applyExternalProject, beginUndoGroup, currentProject, endUndoGroup, loadProject, moveFurniture, removeFloor, setActiveFloor, setWorkStatus, undo, updateWall } from '$lib/stores/project';
import { workPhase } from '$lib/works/phase';
import { drainSlope, pipeAlertList, pipeAlerts, slopeDrain } from '$lib/works/pipes/pipeChecks';
import { followPipes } from '$lib/works/pipes/pipeFollow';
import { riserHeight, risersBelow } from '$lib/works/pipes/pipeStoreys';
import { workQuantities } from '$lib/works/quantities';
import { floorAtPhase, projectAtPhase } from '$lib/works/status';
import { roomProject } from './fixtures/project';

const project = () => get(currentProject)!;
const ground = () => project().floors[0];
const top = () => project().floors.at(-1)!;
const sink = (x: number, y: number) => ({ id: 's', catalogId: 'sink_k', position: { x, y }, rotation: 0, scale: { x: 1, y: 1, z: 1 } });
const flat = (pipe: Pipe) => pipe.points.map(({ x, y }) => [x, y]);
const pipe = (points: number[][], more: Partial<Pipe> = {}): Pipe => ({ id: 'p', fluid: 'cold', diameter: 16, points: points.map(([x, y, z = 15]) => ({ x, y, z })), ...more });

beforeEach(() => { loadProject(roomProject()); workPhase.set('before'); });

describe('a storey added or removed in After', () => {
  it('is wholly to be built, and Before does not change', () => {
    const before = JSON.stringify(projectAtPhase(project(), 'before').floors[0]);
    setWorkStatus(new Set([ground().walls[0].id]), 'demolish');
    workPhase.set('after');
    updateWall(ground().walls[1].id, { thickness: 30 });
    for (const seed of ['copy', 'outer'] as const) {
      addFloor(undefined, seed);
      expect(top().walls.length).toBeGreaterThan(0);
      expect(top().walls.every(wall => wall.work === 'new')).toBe(true);
      expect(floorAtPhase(top(), 'before').walls).toEqual([]);
      setActiveFloor(ground().id);
    }
    expect(JSON.stringify(projectAtPhase(project(), 'before').floors[0].walls.length)).toBe(String(JSON.parse(before).walls.length));
  });

  it('counts in the quantities, floor area included', () => {
    workPhase.set('after');
    addFloor(undefined, 'copy');
    const { floors: [below, added] } = workQuantities(project());
    expect(below.built.count).toBe(0);
    expect(added.built.count).toBe(4); expect(added.built.length).toBe(14);
    expect(added.floorBefore).toBe(0); expect(added.floorAfter).toBe(below.floorAfter);
  });

  it('is existing when it is added in Before, on the walls of before', () => {
    setWorkStatus(new Set([ground().walls[0].id]), 'demolish');
    addFloor(undefined, 'copy');
    expect(top().walls).toHaveLength(4);
    expect(top().walls.some(wall => wall.work)).toBe(false);
  });

  it('counts when an agent adds it, and stays to be demolished when an agent takes one away', () => {
    addFloor(undefined, 'copy');
    const upper = top().id;
    workPhase.set('after');
    const next = structuredClone(project());
    next.floors.push({ ...structuredClone(ground()), id: 'attic', level: 2, name: 'Attic', walls: ground().walls.map(wall => ({ ...structuredClone(wall), id: `a-${wall.id}` })), doors: [], windows: [] });
    next.floors.splice(1, 1); next.activeFloorId = ground().id;
    applyExternalProject(next);
    expect(project().floors.map(floor => floor.id)).toEqual([ground().id, upper, 'attic']);
    expect(project().floors[1].walls.every(wall => wall.work === 'demolish')).toBe(true);
    expect(project().floors[2].walls.every(wall => wall.work === 'new')).toBe(true);
  });

  it('is demolished when it stands today, and goes when it was only to be built', () => {
    addFloor(undefined, 'copy');
    const existing = top().id;
    workPhase.set('after');
    removeFloor(existing);
    expect(top().id).toBe(existing);
    expect(top().walls.map(wall => wall.work)).toEqual(Array(4).fill('demolish'));
    undo(); expect(top().walls.some(wall => wall.work)).toBe(false);
    addFloor(undefined, 'copy');
    expect(project().floors).toHaveLength(3);
    removeFloor(top().id);
    expect(project().floors).toHaveLength(2);
  });
});

describe('pipes that follow', () => {
  // The 400 x 300 room: walls 15 thick on the lines y=0, x=400, y=300, x=0.
  const wallAt = (floor: Floor, test: (y: number, x: number) => boolean) => floor.walls.find(wall => test(wall.start.y, wall.start.x) && test(wall.end.y, wall.end.x))!;
  /** Move the top wall and the ends of its neighbours, as dragging it does. */
  const dragTop = (floor: Floor, dy: number) => { for (const wall of floor.walls) for (const end of [wall.start, wall.end]) if (end.y === 0) end.y = dy; };
  const follow = (pipes: Pipe[], edit: (floor: Floor) => void, furniture = [sink(200, 40)]) => {
    const floor = structuredClone(ground()); floor.pipes = pipes; floor.furniture = furniture as Floor['furniture'];
    const previous = structuredClone(floor);
    edit(floor); followPipes(floor, previous);
    return floor.pipes;
  };

  it('keep their distance from a wall that moves, into its corners', () => {
    const [moved] = follow([pipe([[11.5, 200], [11.5, 11.5], [300, 11.5]])], floor => dragTop(floor, 50));
    expect(flat(moved)).toEqual([[11.5, 200], [11.5, 61.5], [300, 61.5]]);
  });

  it('stay on the face of a wall that gets thicker', () => {
    const [moved] = follow([pipe([[100, 11.5], [300, 11.5]])], floor => { wallAt(floor, y => y === 0).thickness = 35; });
    expect(flat(moved)).toEqual([[100, 21.5], [300, 21.5]]);
  });

  it('reach a sink that moved, square, and slide along the wall', () => {
    const run = pipe([[50, 11.5], [200, 11.5], [200, 40]]);
    const [moved] = follow([run], floor => { floor.furniture[0].position = { x: 260, y: 45 }; });
    expect(flat(moved)).toEqual([[50, 11.5], [260, 11.5], [260, 45]]);
  });

  it('get a bend when the other end is held by another pipe', () => {
    const main = pipe([[50, 11.5], [350, 11.5]], { id: 'm' }), branch = pipe([[200, 11.5], [200, 40]]);
    const moved = follow([main, branch], floor => { floor.furniture[0].position = { x: 260, y: 40 }; });
    expect(flat(moved[0])).toEqual([[50, 11.5], [350, 11.5]]);
    expect(flat(moved[1])).toEqual([[200, 11.5], [260, 11.5], [260, 40]]);
  });

  it('stay joined to a pipe that moves, and leave the sink where it is', () => {
    const main = pipe([[50, 11.5], [350, 11.5]], { id: 'm' }), branch = pipe([[200, 11.5], [200, 140]]);
    const moved = follow([main, branch], floor => dragTop(floor, 30), [sink(200, 140)]);
    expect(flat(moved[0])).toEqual([[50, 41.5], [350, 41.5]]);
    expect(flat(moved[1])).toEqual([[200, 41.5], [200, 140]]);
  });

  it('take a vertical pipe along, both ends, and leave the others', () => {
    const moved = follow([pipe([[20, 20, 0], [20, 20, 280]]), pipe([[200, 150, 0], [200, 150, 280]], { id: 'q' })], floor => dragTop(floor, 50));
    expect(moved[0].points).toEqual([{ x: 20, y: 70, z: 0 }, { x: 20, y: 70, z: 280 }]);
    expect(flat(moved[1])).toEqual([[200, 150], [200, 150]]);
  });

  it('do not move when nothing they touch does', () => {
    const floor = structuredClone(ground()); floor.pipes = [pipe([[100, 11.5], [300, 11.5]])];
    const previous = structuredClone(floor);
    wallAt(floor, y => y === 300).color = '#fff';
    expect(followPipes(floor, previous)).toBe(false);
  });

  it('come with the edit in one Undo step, and Before keeps the old run', () => {
    ground().furniture.push(sink(200, 40));
    const id = addPipe({ fluid: 'cold', diameter: 16, points: [{ x: 50, y: 11.5, z: 15 }, { x: 200, y: 11.5, z: 15 }, { x: 200, y: 40, z: 15 }] });
    workPhase.set('after');
    const start = JSON.stringify(ground().pipes);
    const next = structuredClone(project()); next.floors[0].furniture[0].position = { x: 300, y: 40 };
    applyExternalProject(next);
    expect(flat(floorAtPhase(ground(), 'after').pipes![0])).toEqual([[50, 11.5], [300, 11.5], [300, 40]]);
    expect(flat(floorAtPhase(ground(), 'before').pipes![0])).toEqual([[50, 11.5], [200, 11.5], [200, 40]]);
    expect(ground().pipes!.find(item => item.id === id)!.work).toBe('new');
    undo(); expect(JSON.stringify(ground().pipes)).toBe(start);
  });
});

describe('alerts', () => {
  const door = (more: Partial<Door> = {}): Door => ({ id: 'd', wallId: ground().walls[0].id, position: 0.5, width: 90, height: 210, type: 'single', swingDirection: 'left', ...more } as Door);
  const kinds = (pipes: Pipe[]) => pipeAlerts({ ...ground(), doors: [door()], windows: [], pipes }).map(alert => alert.kind);

  it('tells a pipe in front of a door, not one beside, under or above it', () => {
    expect(ground().walls[0].start.y).toBe(0); expect(ground().walls[0].end.y).toBe(0);
    expect(kinds([pipe([[50, 11.5], [350, 11.5]])])).toEqual(['door']);
    expect(kinds([pipe([[200, 20, 0], [200, 20, 280]])])).toEqual(['door']);
    expect(kinds([pipe([[50, 11.5], [150, 11.5]])])).toEqual([]);
    expect(kinds([pipe([[50, 11.5, -5], [350, 11.5, -5]])])).toEqual([]);
    expect(kinds([pipe([[50, 11.5, 230], [350, 11.5, 230]])])).toEqual([]);
    expect(kinds([pipe([[50, 200], [350, 200]])])).toEqual([]);
  });

  it('tells a level drain and one that goes back up', () => {
    const drain = (...points: number[][]) => pipe(points, { fluid: 'waste', diameter: 40 });
    expect(kinds([drain([50, 200, 8], [350, 200, 8])])).toEqual(['flat']);
    expect(kinds([drain([50, 200, 14], [350, 200, 8])])).toEqual([]);
    expect(kinds([drain([50, 200, 8], [350, 200, 14])])).toEqual([]);
    expect(kinds([drain([50, 200, 14], [200, 200, 8], [350, 200, 14])])).toEqual(['back']);
    expect(kinds([drain([50, 200, 0], [50, 200, 280])])).toEqual([]);
    expect(kinds([pipe([[50, 200], [350, 200]])])).toEqual([]);
  });

  it('knows which way the water goes from a sink to a vertical pipe', () => {
    const riser = pipe([[350, 200, 0], [350, 200, 280]], { id: 'r', fluid: 'waste', diameter: 100 });
    const wrong = pipe([[350, 200, 14], [50, 200, 8]], { fluid: 'waste', diameter: 40 });
    const floor = { ...ground(), furniture: [sink(50, 200)] as Floor['furniture'], doors: [], pipes: [riser, wrong] };
    expect(pipeAlerts(floor).map(alert => alert.kind)).toEqual(['back']);
    const points = slopeDrain(floor, wrong);
    expect(points.map(p => p.z)).toEqual([14, 20]);
    expect(drainSlope({ points })).toBe(2);
    expect(pipeAlerts({ ...floor, pipes: [riser, { ...wrong, points }] })).toEqual([]);
  });

  it('looks at the finished house only', () => {
    ground().doors = [door()]; ground().windows = [];
    ground().pipes = [pipe([[50, 11.5], [350, 11.5]], { work: 'demolish' }), pipe([[50, 11.5], [350, 11.5]], { id: 'q' })];
    expect(pipeAlertList(project()).map(alert => alert.pipeId)).toEqual(['q']);
  });
});

describe('vertical pipes between storeys', () => {
  it('go up to the floor above, or to the ceiling under the roof', () => {
    expect(riserHeight(project(), ground().id)).toBe(Math.max(...ground().walls.map(wall => wall.height)));
    workPhase.set('after'); addFloor(undefined, 'copy');
    expect(riserHeight(project(), ground().id)).toBe(300);
    // The storey is not there before the works.
    expect(riserHeight(project(), ground().id, 'before')).toBe(Math.max(...ground().walls.map(wall => wall.height)));
  });

  it('come out on the storey above', () => {
    addFloor(undefined, 'copy');
    ground().pipes = [pipe([[20, 20, 0], [20, 20, 300]]), pipe([[60, 20, 0], [60, 20, 250]], { id: 'q' })];
    expect(risersBelow(project(), top().id)).toEqual([{ fluid: 'cold', diameter: 16, work: undefined, at: { x: 20, y: 20, z: 0 } }]);
    expect(risersBelow(project(), ground().id)).toEqual([]);
  });
});

it('a sink moved by hand takes its pipe along', () => {
  ground().furniture.push(sink(200, 40));
  addPipe({ fluid: 'cold', diameter: 16, points: [{ x: 50, y: 11.5, z: 15 }, { x: 200, y: 11.5, z: 15 }, { x: 200, y: 40, z: 15 }] });
  beginUndoGroup(); moveFurniture('s', { x: 230, y: 40 }); moveFurniture('s', { x: 250, y: 40 }); endUndoGroup('Moved furniture');
  expect(flat(ground().pipes![0]).at(-1)).toEqual([250, 40]);
  undo(); expect(flat(ground().pipes![0]).at(-1)).toEqual([200, 40]);
});
