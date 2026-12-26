import { beforeEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import * as THREE from 'three';
import type { Pipe } from '$lib/models/types';
import { addPipe, currentProject, loadProject, removeElement, setWorkStatus, undo, updatePipe } from '$lib/stores/project';
import { applyAgentOps } from '$lib/utils/agentOps';
import { readProject } from '$lib/utils/projectValidation';
import { workPhase } from '$lib/works/phase';
import { buildPipes } from '$lib/works/pipes/pipeScene';
import { pipesShown } from '$lib/works/pipes/pipeTool';
import { fixtureBend, pipeAt, pipeLength, pipeQuantities, snapPipe, withEndHeight } from '$lib/works/pipes/pipes';
import { listWorks, workQuantities } from '$lib/works/quantities';
import { shownFloor } from '$lib/works/shownFloor';
import { floorAtPhase } from '$lib/works/status';
import { roomProject } from './fixtures/project';

const floor = () => get(currentProject)!.floors[0];
const cold: Omit<Pipe, 'id'> = { fluid: 'cold', diameter: 16, points: [{ x: 50, y: 50, z: 20 }, { x: 350, y: 50, z: 20 }, { x: 350, y: 50, z: 120 }] };

beforeEach(() => { loadProject(roomProject()); workPhase.set('works'); pipesShown.set(true); });

describe('geometry', () => {
  it('counts vertical parts in the length', () => { expect(pipeLength(cold)).toBe(400); });

  it('runs beside a wall on the side of the pointer, and into a corner of two', () => {
    // The walls of the 400 x 300 room are 15 thick: their faces are 7.5 from the centre line.
    expect(snapPipe(floor(), { x: 200, y: 14 }, 'cold', 15, 10)).toEqual({ x: 200, y: 11.5, z: 15 });
    expect(snapPipe(floor(), { x: 200, y: -14 }, 'cold', 15, 10)!.y).toBe(-11.5);
    const corner = snapPipe(floor(), { x: 13, y: 15 }, 'hot', 20, 10)!;
    expect(corner.x).toBeCloseTo(16.5); expect(corner.y).toBeCloseTo(16.5);
    expect(snapPipe(floor(), { x: 200, y: 150 }, 'cold', 15, 10)).toBeNull();
  });

  it('goes straight across from the previous point', () => {
    expect(snapPipe(floor(), { x: 206, y: 288 }, 'cold', 15, 10, { x: 200, y: 11.5 })!.x).toBeCloseTo(200);
  });

  it('joins a pipe of the same fluid at the height it has there', () => {
    const plan = floor();
    plan.pipes = [{ id: 'w', fluid: 'waste', diameter: 40, points: [{ x: 100, y: 150, z: 10 }, { x: 300, y: 150, z: 6 }] },
      { id: 'r', fluid: 'waste', diameter: 100, points: [{ x: 200, y: 200, z: 0 }, { x: 200, y: 200, z: 250 }] }];
    expect(snapPipe(plan, { x: 200, y: 154 }, 'waste', 8, 10)).toEqual({ x: 200, y: 150, z: 8 });
    expect(snapPipe(plan, { x: 302, y: 151 }, 'waste', 8, 10)).toEqual({ x: 300, y: 150, z: 6 });
    expect(snapPipe(plan, { x: 203, y: 203 }, 'waste', 8, 10)).toEqual({ x: 200, y: 200, z: 8 });
    expect(snapPipe(plan, { x: 200, y: 154 }, 'cold', 15, 10)).toBeNull();
  });

  it('catches the centre of a sink', () => {
    floor().furniture.push({ id: 's', catalogId: 'sink_k', position: { x: 200, y: 150 }, rotation: 0, scale: { x: 1, y: 1, z: 1 } });
    expect(snapPipe(floor(), { x: 206, y: 153 }, 'hot', 20, 10)).toEqual({ x: 200, y: 150, z: 20 });
  });

  it('leaves a fixture square to its wall, whichever end it is at', () => {
    floor().furniture.push({ id: 's', catalogId: 'sink_k', position: { x: 200, y: 33 }, rotation: 0, scale: { x: 1, y: 1, z: 1 } });
    const sink = { x: 200, y: 33, z: 15 }, wall = { x: 20, y: 12, z: 15 };
    expect(fixtureBend(floor(), wall, sink)).toEqual({ x: 200, y: 12, z: 15 });
    expect(fixtureBend(floor(), sink, wall)).toEqual({ x: 200, y: 12, z: 15 });
    expect(fixtureBend(floor(), { ...sink, y: 12 }, sink)).toBeNull();
    expect(fixtureBend(floor(), wall, { x: 90, y: 90, z: 15 })).toBeNull();
  });

  it('finds the pipe under the pointer', () => {
    const pipe = { id: 'a', ...cold };
    expect(pipeAt([pipe], { x: 200, y: 53 }, 4)?.id).toBe('a');
    expect(pipeAt([pipe], { x: 200, y: 60 }, 4)).toBeNull();
    const riser: Pipe = { ...cold, id: 'r', points: [{ x: 50, y: 50, z: 0 }, { x: 50, y: 50, z: 250 }] };
    expect(pipeAt([riser, pipe], { x: 52, y: 50 }, 4)?.id).toBe('r');
  });

  it('keeps an even slope when an end moves, and other heights as they are', () => {
    const flat = [{ x: 0, y: 0, z: 10 }, { x: 100, y: 0, z: 10 }, { x: 200, y: 0, z: 10 }];
    expect(withEndHeight(flat, 'end', 6).map(p => p.z)).toEqual([10, 8, 6]);
    expect(withEndHeight(cold.points, 'end', 90).map(p => p.z)).toEqual([20, 20, 90]);
  });
});

describe('plan', () => {
  it('adds, changes and deletes a pipe, each undone in one step', () => {
    const id = addPipe(cold);
    updatePipe(id, { diameter: 20 });
    expect(floor().pipes![0].diameter).toBe(20);
    undo(); expect(floor().pipes![0].diameter).toBe(16);
    removeElement(id); expect(floor().pipes).toEqual([]);
    undo(); expect(floor().pipes).toHaveLength(1);
    undo(); expect(floor().pipes).toBeUndefined();
  });

  it('follows the state of the house', () => {
    const kept = addPipe(cold), gone = addPipe({ ...cold, fluid: 'waste', diameter: 40 });
    setWorkStatus(new Set([gone]), 'demolish');
    workPhase.set('after');
    const added = addPipe({ ...cold, fluid: 'hot' });
    removeElement(kept);
    const ids = (phase: 'before' | 'after') => floorAtPhase(floor(), phase).pipes!.map(pipe => pipe.id).sort();
    expect(ids('before')).toEqual([kept, gone].sort());
    expect(ids('after')).toEqual([added]);
    expect(listWorks(get(currentProject)!).map(({ kind, work }) => `${kind} ${work}`).sort()).toEqual(['pipe demolish', 'pipe demolish', 'pipe new']);
  });

  it('gives metres by fluid, diameter and status', () => {
    addPipe(cold); addPipe(cold); setWorkStatus(new Set([addPipe(cold)]), 'new');
    const wanted = [{ fluid: 'cold', diameter: 16, work: 'new', length: 4 }, { fluid: 'cold', diameter: 16, work: 'existing', length: 8 }];
    expect(pipeQuantities([floor()])).toEqual(wanted);
    const { totals, floors } = workQuantities(get(currentProject)!);
    expect(totals.pipes).toEqual(wanted); expect(floors[0].pipes).toEqual(wanted);
  });

  it('hides the layer from the views without touching the plan', () => {
    addPipe(cold); pipesShown.set(false);
    expect(get(shownFloor)!.pipes).toEqual([]);
    expect(floor().pipes).toHaveLength(1);
  });
});

describe('files and agents', () => {
  const add = (item: object) => applyAgentOps(get(currentProject)!, [{ op: 'add', floorId: floor().id, collection: 'pipes', item: { id: 'p', ...item } }]);

  it('reads a saved pipe back and leaves plans without pipes alone', () => {
    addPipe({ ...cold, material: 'PER', work: 'new' });
    expect(readProject(JSON.parse(JSON.stringify(get(currentProject)))).floors[0].pipes).toEqual(floor().pipes);
    expect('pipes' in readProject(JSON.parse(JSON.stringify(roomProject()))).floors[0]).toBe(false);
  });

  it('fills in the usual diameter and height, and refuses what is not a pipe', () => {
    const { project } = add({ fluid: 'waste', points: [{ x: 0, y: 0 }, { x: 100, y: 0, z: 5 }] });
    expect(project.floors[0].pipes![0]).toMatchObject({ diameter: 40, points: [{ z: 8 }, { z: 5 }] });
    expect(() => add({ fluid: 'gas', points: cold.points })).toThrow(/fluid/);
    expect(() => add({ fluid: 'cold', points: [{ x: 0, y: 0 }] })).toThrow(/points/);
  });
});

it('builds pipes at their height in 3D, and clicks go through them', () => {
  const plan = floor(), group = new THREE.Group();
  plan.pipes = [{ id: 'a', ...cold }];
  buildPipes(plan, group, 300);
  const box = new THREE.Box3().setFromObject(group);
  expect(box.min.y).toBeCloseTo(318.5, 0); expect(box.max.y).toBeCloseTo(421.5, 0);
  expect(new THREE.Raycaster(new THREE.Vector3(200, 1000, 50), new THREE.Vector3(0, -1, 0)).intersectObject(group, true)).toEqual([]);
});
