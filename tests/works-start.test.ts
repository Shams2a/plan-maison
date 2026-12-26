import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { addWall, createDefaultProject, currentProject, loadProject, viewMode } from '$lib/stores/project';
import { workPhase } from '$lib/works/phase';
import { showOpenedPlan } from '$lib/works/freshView';
import { workQuantities } from '$lib/works/quantities';
import { statedRooms } from '$lib/utils/statedRoomArea';
import { wallStatedLength } from '$lib/utils/wallClearSpan';
import { summarizeProject } from '$lib/utils/agentOps';
import { arrowStep, drawnGridStep, snap } from '$lib/utils/canvasInteraction';

function room() {
  loadProject(createDefaultProject());
  workPhase.set('before');
  addWall({ x: 0, y: 0 }, { x: 500, y: 0 }); addWall({ x: 500, y: 0 }, { x: 500, y: 400 });
  addWall({ x: 500, y: 400 }, { x: 0, y: 400 }); addWall({ x: 0, y: 400 }, { x: 0, y: 0 });
  return get(currentProject)!;
}

describe('a plan just opened', () => {
  it('starts in 2D on the house of today, whatever the last plan was left in', () => {
    viewMode.set('3d'); workPhase.set('after');
    showOpenedPlan(createDefaultProject());
    expect([get(viewMode), get(workPhase)]).toEqual(['2d', 'before']);
  });
  it('shows the works when it holds some', () => {
    const project = room();
    project.floors[0].walls[0].work = 'demolish';
    showOpenedPlan(project);
    expect(get(workPhase)).toBe('works');
  });
});

describe('to the centimetre', () => {
  it('rounds to 1 cm, with arrows and a grid one can still follow', () => {
    expect(snap(882.7, true, true, 1)).toBe(883);
    expect(arrowStep(true, 1)).toBe(10); expect(arrowStep(true, 25)).toBe(25);
    expect(drawnGridStep(true, 1, 20)).toBe(25); expect(drawnGridStep(false, 1, 20)).toBe(20);
  });
});

it('states one floor area: the plan, the quantities and the agent agree', async () => {
  const project = room(), floor = project.floors[0], total = workQuantities(project);
  const { projectSettings } = await import('$lib/stores/settings');
  const plan = statedRooms(floor, get(projectSettings).wallMeasureMode).reduce((sum, r) => sum + r.area, 0);
  floor.rooms = statedRooms(floor, 'centerline');
  const told = summarizeProject(project).floors[0].rooms.reduce((sum: number, r: { area: number }) => sum + r.area, 0);
  expect(plan).toBeLessThan(20);
  expect(total.floors[0].floorBefore).toBeCloseTo(plan, 1);
  expect(told).toBeCloseTo(plan, 1);
});

it('measures a partition between the faces of the walls it ends on', () => {
  const wall = (id: string, x1: number, y1: number, x2: number, y2: number) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 20, height: 250, color: '#fff' });
  const walls = [wall('n', 0, 0, 800, 0), wall('s', 800, 500, 0, 500), wall('p', 400, 0, 400, 500), wall('short', 200, 10, 200, 490)];
  expect(wallStatedLength(walls[2], walls, 'edge')).toBe(480);
  expect(wallStatedLength(walls[3], walls, 'edge')).toBe(480);
});

describe('settings saved before the centimetre step', () => {
  beforeEach(() => vi.resetModules());
  const load = async (saved: Record<string, string>) => {
    const store = new Map(Object.entries(saved));
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) });
    const { projectSettings } = await import('$lib/stores/settings');
    return { projectSettings, store };
  };
  const old = JSON.stringify({ gridSize: 25, wallMeasureMode: 'centerline', units: 'imperial' });
  it('take the new defaults once and keep the rest', async () => {
    const { projectSettings } = await load({ o3d_settings: old });
    expect(get(projectSettings)).toMatchObject({ gridSize: 1, wallMeasureMode: 'edge', units: 'imperial' });
  });
  it('follow what the user chooses afterwards', async () => {
    const first = await load({ o3d_settings: old });
    first.projectSettings.update(s => ({ ...s, gridSize: 25 }));
    vi.resetModules();
    const again = await load(Object.fromEntries(first.store));
    expect(get(again.projectSettings)).toMatchObject({ gridSize: 25, wallMeasureMode: 'edge' });
  });
});
