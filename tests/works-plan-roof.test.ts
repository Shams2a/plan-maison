import { beforeEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import type { Floor, PlanRoof, Point } from '$lib/models/types';
import { addFloor, addRoof, addWall, createDefaultProject, currentProject, loadProject, removeFloor, removeRoof, setRoof, undo, updateRoof, updateWall } from '$lib/stores/project';
import { applyAgentOps } from '$lib/utils/agentOps';
import { floorRoof } from '$lib/utils/roofGeometry';
import { readProject } from '$lib/utils/projectValidation';
import { workPhase } from '$lib/works/phase';
import { workQuantities } from '$lib/works/quantities';
import { drawSection } from '$lib/works/section/section';
import { floorAtPhase, hasWorks } from '$lib/works/status';
import { houseRoofs, legacyIn, openZones, shownRoofs } from '$lib/works/roof/houseRoofs';
import { heightOn, pitchForRidge, ridgeHeight, roofShell, shellArea } from '$lib/works/roof/planRoof';
import { roofZones, wholeHouse } from '$lib/works/roof/roofOutline';
import { legacyRoof, lowHeights, moveLow, newRoof, presetOf, ROOF_PRESETS, turnRoof, withPreset } from '$lib/works/roof/roofShapes';
import { belowRoof } from '$lib/works/roof/roofTrim';
import { anotherRoof, chosenRoof, coverHouse, editRoof, openRoof, roofList, roofOpen, uncovered } from '$lib/works/roof/roofTool';

const P = (list: number[][]): Point[] => list.map(([x, y]) => ({ x, y }));
const BOX = P([[0, 0], [800, 0], [800, 500], [0, 500]]);
const L = P([[0, 0], [1000, 0], [1000, 400], [400, 400], [400, 900], [0, 900]]);
const T = P([[0, 0], [1200, 0], [1200, 400], [800, 400], [800, 900], [400, 900], [400, 400], [0, 400]]);
const roof = (points: Point[], updates: Partial<PlanRoof> = {}): PlanRoof => ({ id: 'r', ...newRoof(points, points.map(() => false), 250), ...updates });
const project = () => get(currentProject)!, floor = (i = 0) => project().floors[i];
const walls = (points: Point[]) => points.forEach((p, i) => addWall(p, points[(i + 1) % points.length]));

describe('the shape', () => {
  it('closes over an L, a T and a turned L with every usual shape', () => {
    const turned = L.map(({ x, y }) => ({ x: x * Math.cos(0.4) - y * Math.sin(0.4), y: x * Math.sin(0.4) + y * Math.cos(0.4) }));
    for (const points of [BOX, L, T, [...L].reverse(), turned]) for (const preset of ROOF_PRESETS) {
      const made = withPreset(roof(points), preset), shell = roofShell(made);
      expect([preset, shell.problem, presetOf(made)]).toEqual([preset, undefined, preset]);
      for (const { ring, plane } of shell.pieces) {
        const middle = { x: ring.reduce((sum, p) => sum + p.x, 0) / ring.length, y: ring.reduce((sum, p) => sum + p.y, 0) / ring.length };
        expect(heightOn(plane, middle)).toBeCloseTo(shell.under(middle)!, 3);
      }
    }
  });

  it('puts the ridge over the middle, and a valley in the inner corner of an L', () => {
    const slope = Math.tan(35 * Math.PI / 180), shell = roofShell(roof(L));
    expect(roof(L).edges).toEqual(['eave', 'gable', 'eave', 'eave', 'gable', 'eave']);
    expect(shell.under({ x: 700, y: 200 })).toBeCloseTo(250 + 200 * slope); expect(shell.under({ x: 200, y: 700 })).toBeCloseTo(250 + 200 * slope);
    expect(shell.under({ x: 400, y: 400 })).toBeCloseTo(250); expect(shell.under({ x: 600, y: 600 })).toBeNull();
    expect(shellArea(shell)).toBeCloseTo((1060 * 960 - 600 * 500) / Math.cos(35 * Math.PI / 180), -1);
  });

  it('finds the slope for a measured ridge, and turns', () => {
    const made = roof(BOX), pitch = pitchForRidge(made, 425)!;
    expect(pitch).toBeCloseTo(35, 0); expect(ridgeHeight(roofShell({ ...made, pitch: 45 }))).toBeCloseTo(500);
    const across = { ...made, pitch: 45, edges: turnRoof(made) };
    expect(ridgeHeight(roofShell(across))).toBeCloseTo(650); expect(presetOf(across)).toBe('gable');
    expect(pitchForRidge(made, 200)).toBeNull();
  });

  it('says when it cannot close', () => {
    const slanted = P([[0, 0], [1000, 0], [900, 400], [400, 400], [300, 900], [0, 900]]);
    expect(roofShell(roof(slanted)).problem).toBe('shape'); expect(roofShell(roof(slanted, { pitch: 0 })).problem).toBeUndefined();
    expect(roofShell(roof(L, { edges: ['gable', 'gable', 'eave', 'gable', 'gable', 'gable'] })).problem).toBe('open');
  });
});

describe('a house', () => {
  beforeEach(() => { workPhase.set('before'); loadProject(createDefaultProject()); });

  it('gets a roof in one call, on the outer face of its walls', () => {
    walls(L); openRoof();
    const [{ roof: made }] = houseRoofs(project(), 'before');
    expect(made.points).toHaveLength(6); expect(made.z).toBe(floor().walls[0].height); expect(presetOf(made)).toBe('gable');
    const half = floor().walls[0].thickness / 2;
    expect(Math.min(...made.points.map(p => p.x))).toBeCloseTo(-half); expect(Math.max(...made.points.map(p => p.x))).toBeCloseTo(1000 + half);
    openRoof(); expect(floor().roofs).toHaveLength(1);
    undo(); expect(floor().roofs ?? []).toEqual([]);
  });

  it('opens its settings again on the roof that was clicked, and changes nothing', () => {
    roofOpen.set(false); editRoof(); expect(get(roofOpen)).toBe(false);
    walls(BOX); openRoof(); roofOpen.set(false);
    addFloor(undefined, 'empty'); walls(BOX.slice().map(p => ({ x: p.x, y: p.y })));
    const id = floor(0).roofs![0].id, before = JSON.stringify(project().floors);
    editRoof(id); expect(get(roofOpen)).toBe(true); expect(get(chosenRoof)!.roof.id).toBe(id); expect(JSON.stringify(project().floors)).toBe(before);
  });

  it('keeps an older roof as it is until it is changed, and then in the same place', () => {
    walls(BOX); setRoof(floor().id, { shape: 'gable', pitch: 40, overhang: 30, ridge: null });
    const before = JSON.stringify(floor()); openRoof();
    expect(JSON.stringify(floor())).toBe(before);
    const old = floorRoof(floor())!, top = old.eaves + Math.max(...old.solid.points.map(p => p.z)), shell = roofShell(legacyIn(floor(), 'before')!);
    expect(ridgeHeight(shell) + 20).toBeCloseTo(top);
    const id = updateRoof(floor().id, get(chosenRoof)!.roof.id, { overhang: 40 });
    expect(floor().roof).toBeUndefined(); expect(floor().roofs!.map(item => [item.id, item.overhang])).toEqual([[id, 40]]);
    undo(); expect(floor().roof).toBeDefined(); expect(floor().roofs ?? []).toEqual([]);
    removeRoof(floor().id, `roof:${floor().id}`); expect(get(roofList)).toEqual([]);
  });

  it('has a zone for each part: a mezzanine storey and what it leaves below', () => {
    walls(P([[0, 0], [1000, 0], [1000, 500], [0, 500]])); addWall({ x: 400, y: 0 }, { x: 400, y: 500 });
    addFloor(undefined, 'empty'); walls(P([[0, 0], [400, 0], [400, 500], [0, 500]]));
    const zones = openZones(project(), 'before');
    expect(zones.map(zone => [zone.floor.id === floor(1).id, zone.points.length, zone.walls.filter(Boolean).length])).toEqual([[false, 4, 1], [true, 4, 0]]);
    openRoof(); const { roof: one } = get(chosenRoof)!;
    expect(get(roofList)).toHaveLength(1); expect(presetOf(one)).toBe('gable'); expect(openZones(project(), 'before')).toEqual([]);
    // It stands on the walls of the mezzanine storey on one side and on those below on the other, and clears both.
    const base = 300, tall = floor(1).walls[0].height, low = floor(0).walls[0].height;
    expect(lowHeights(one)).toEqual([tall, low - base]); expect(roofShell(one).under({ x: 400, y: 250 })!).toBeGreaterThan(tall);
    // Four slopes cannot clear the mezzanine: a roof for each part, the lower one against the higher part.
    coverHouse('hip'); expect(get(roofList).map(({ roof: item }) => presetOf(item))).toEqual(['hip', 'shed']); expect(get(uncovered)).toBe(false);
    undo(); expect(get(roofList)).toHaveLength(1);
    coverHouse('hip'); removeRoof(floor(0).id, floor(0).roofs![0].id); expect(get(uncovered)).toBe(true);
    anotherRoof(); expect(get(roofList)).toHaveLength(2); expect(openZones(project(), 'before')).toEqual([]);
    const levels = project().floors.map((item, i) => ({ floor: item, elevation: i * 300 }));
    expect(Math.max(...wholeHouse(levels)!.map(p => p.x))).toBeGreaterThan(1000);
    // One roof over everything: the walls of the lower part go up to it.
    updateRoof(floor(1).id, floor(1).roofs![0].id, { points: wholeHouse(levels)!, edges: ['eave', 'gable', 'eave', 'gable'] });
    const [over] = shownRoofs(floor(1), levels);
    expect(over.walls.some(item => floor(0).walls.some(wall => wall.id === item.wall.id) && item.ring[0].top > item.bottom[0] + 100)).toBe(true);
    // The long walls stand under the upper storey for a part: only the rest goes up, and the floor between them is closed.
    const long = over.walls.filter(item => item.wall.id === floor(0).walls[0].id && Math.max(...item.ring.map(p => p.top)) > 1);
    expect(Math.min(...long.flatMap(item => item.ring.map(p => p.x)))).toBeCloseTo(400 + floor(1).walls[0].thickness / 2, 0);
  });

  it('covers a house like those people draw: a terrace of tiny walls, a gable raised by hand, an extension a little askew', () => {
    walls(P([[0, 0], [700, 0], [700, 1500], [60, 1500], [60, 900], [0, 900]]));
    for (const [a, b] of [[[700, 1500], [698, 1750]], [[698, 1750], [57, 1750]], [[57, 1750], [60, 1500]]]) addWall({ x: a[0], y: a[1] }, { x: b[0], y: b[1] });
    addWall({ x: -200, y: 900 }, { x: -200, y: 2000 }); const curb = floor(0).walls.at(-1)!.id; updateWall(curb, { height: 1, startHeight: 1, endHeight: 1 });
    updateWall(floor(0).walls[2].id, { height: 400, startHeight: 400, endHeight: 400 });
    addFloor(undefined, 'empty'); walls(P([[450, 0], [700, 0], [700, 1500], [450, 1500]]));
    openRoof(); const [{ roof: one }] = get(roofList), shell = roofShell(one);
    expect(get(roofList)).toHaveLength(1); expect(one.points).toHaveLength(6); expect(shell.problem).toBeUndefined(); expect(get(uncovered)).toBe(false);
    expect(Math.min(...one.points.map(p => p.x))).toBeGreaterThan(-20); expect(shell.under({ x: 450, y: 300 })!).toBeGreaterThan(floor(1).walls[0].height);
    // The gable wall that is too high ends at the roof, in 3D as in a section.
    const drawing = drawSection(project().floors, { id: 'a', name: 'A', start: { x: -100, y: 1500 }, end: { x: 800, y: 1500 } });
    const raised = drawing.cut.filter(piece => piece.kind === 'wall' && piece.id === floor(0).walls[2].id).flatMap(piece => piece.points);
    expect(raised.length).toBeGreaterThan(4); for (const p of raised) expect(p.z).toBeLessThan(300 + shell.under({ x: p.u - 100, y: 1500 })! + 1);
    expect(drawing.grips.filter(grip => grip.kind === 'ridge')).toHaveLength(1);
  });

  it('moves one low edge without the other', () => {
    const made = roof(BOX, { lows: [250, 250, 100, 250] });
    expect(lowHeights(made)).toEqual([250, 100]);
    expect(moveLow(made, 100, 150).lows?.[2]).toBe(150); expect(moveLow(made, 100, 250)).toEqual({ z: 250, lows: undefined });
    const { points } = made, along = made.edges.findIndex(edge => edge === 'eave'); expect(along).toBe(0);
    expect(roofShell(made).under(points[3])).toBeCloseTo(100); expect(roofShell(made).under(points[0])).toBeCloseTo(250);
    const pitch = pitchForRidge(made, 420)!; expect(ridgeHeight(roofShell({ ...made, pitch }))).toBeCloseTo(420, -1);
  });

  it('follows its walls, and only a roof that stood on them', () => {
    walls(BOX); openRoof();
    const wall = floor().walls[1];
    updateWall(wall.id, { start: { x: 900, y: 0 }, end: { x: 900, y: 500 } });
    expect(Math.max(...floor().roofs![0].points.map(p => p.x))).toBeCloseTo(900 + wall.thickness / 2);
    updateRoof(floor().id, floor().roofs![0].id, { points: P([[100, 100], [300, 100], [300, 300], [100, 300]]) });
    updateWall(wall.id, { start: { x: 850, y: 0 }, end: { x: 850, y: 500 } });
    expect(Math.max(...floor().roofs![0].points.map(p => p.x))).toBe(300);
  });

  it('records the works: what goes, what comes and what is put back', () => {
    walls(BOX); openRoof(); workPhase.set('after');
    const id = floor().roofs![0].id; updateRoof(floor().id, id, { pitch: 50 });
    expect(floor().roofs!.map(item => item.work)).toEqual(['demolish', 'new']);
    const { roof: area } = workQuantities(project()).totals; expect(area.built).toBeGreaterThan(area.demolished); expect(area.demolished).toBeGreaterThan(40);
    expect(floorAtPhase(floor(), 'before').roofs!.map(item => item.pitch)).toEqual([35]); expect(floorAtPhase(floor(), 'after').roofs!.map(item => item.pitch)).toEqual([50]);
    updateRoof(floor().id, id, { pitch: 35 }); expect(hasWorks(floor())).toBe(false);
  });

  it('goes up on a storey the works add, and comes back down', () => {
    walls(BOX); openRoof(); workPhase.set('after'); addFloor(undefined, 'copy');
    const at = (i: number, phase: 'before' | 'after') => (floorAtPhase(floor(i), phase).roofs ?? []).length;
    expect([at(0, 'before'), at(0, 'after'), at(1, 'before'), at(1, 'after')]).toEqual([1, 0, 0, 1]);
    removeFloor(floor(1).id); expect(at(0, 'after')).toBe(1); expect(hasWorks(floor())).toBe(false);
  });

  it('is kept in the file, and an agent can add one', () => {
    walls(BOX); addRoof(floor().id, newRoof(BOX, BOX.map(() => false), 250));
    expect(readProject(JSON.parse(JSON.stringify(project()))).floors[0].roofs).toEqual(floor().roofs);
    const added = applyAgentOps(project(), [{ op: 'add', floorId: floor().id, collection: 'roofs', item: { id: 'x', ...newRoof(L, L.map(() => false), 250) } }]).project;
    expect(added.floors[0].roofs).toHaveLength(2);
    expect(() => readProject({ ...JSON.parse(JSON.stringify(project())), floors: [{ ...floor(), roofs: [{ id: 'x', points: BOX, edges: ['eave'] }] }] })).toThrow(/edges/);
  });

  it('shows in a section: the slope, the clear height over a mezzanine, the zone without 1.80 m', () => {
    walls(BOX); openRoof();
    const shown: Floor = { ...floor(), slabs: [{ id: 'm', kind: 'mezzanine', points: P([[0, 0], [400, 0], [400, 500], [0, 500]]), z: 240, thickness: 20 }] };
    const drawing = drawSection([shown], { id: 'a', name: 'A', start: { x: 200, y: -100 }, end: { x: 200, y: 600 } });
    expect(drawing.cut.filter(piece => piece.kind === 'roof')).toHaveLength(1);
    expect(drawing.grips.map(grip => grip.kind)).toEqual(['eave', 'ridge']);
    const over = drawing.headroom.find(item => item.floor === 240)!, half = 250 + floor().walls[0].thickness / 2, rise = Math.tan(35 * Math.PI / 180);
    expect(over.high!.height).toBeCloseTo(floor().roofs![0].z + half * rise - 240, 0); expect(over.low.length).toBeGreaterThan(0);
  });
});

it('covers the walls of a house that is not square with their hull', () => {
  loadProject(createDefaultProject()); walls(P([[0, 0], [800, 100], [700, 600], [0, 500]]));
  const [zone] = roofZones([{ floor: floor(), elevation: 0 }]);
  expect(zone.points.length).toBeGreaterThanOrEqual(4); expect(roofShell(roof(zone.points)).problem).toBeUndefined();
  expect(legacyRoof(floor())).toBeNull();
});

it('takes away what stands above a roof, and nothing else', () => {
  const { pieces } = roofShell(roof(BOX)), face = [[0, 250, 0], [800, 250, 0], [800, 250, 600], [0, 250, 600]];
  const area = (faces: number[][][]) => faces.reduce((sum, item) => sum + Math.abs(item.reduce((part, p, i) => { const q = item[(i + 1) % item.length]; return part + p[0] * q[2] - q[0] * p[2]; }, 0)) / 2, 0);
  expect(area(belowRoof(face, pieces))).toBeCloseTo(800 * (250 + 250 * Math.tan(35 * Math.PI / 180)), 0);
  const low = face.map(([x, y, z]) => [x, y, z / 3]); expect(belowRoof(low, pieces)).toEqual([low]);
  const beside = face.map(([x, , z]) => [x, 900, z]); expect(area(belowRoof(beside, pieces))).toBeCloseTo(800 * 600);
});
