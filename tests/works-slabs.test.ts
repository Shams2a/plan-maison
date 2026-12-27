import { describe, expect, it } from 'vitest';
import type { Floor, Project, SectionLine, Slab, Stair, Wall } from '$lib/models/types';
import { readProject } from '$lib/utils/projectValidation';
import { openingOutlines, stairCuts } from '$lib/utils/stairOpenings';
import { recordAfterEdit } from '$lib/works/afterEdit';
import { workQuantities } from '$lib/works/quantities';
import { drawSection } from '$lib/works/section/section';
import { changeSlab, slabAt, slabOutlineArea, slabQuantities, voidLevel, voidsIn } from '$lib/works/slabs/slabs';
import { slabsSvg } from '$lib/works/slabs/slabDraw';
import { floorAtPhase } from '$lib/works/status';

const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Wall => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 20, height: 250, color: '#fff' });
const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const slab = (id: string, points: Slab['points'], more: Partial<Slab> = {}): Slab => ({ id, kind: 'floor', points, z: 0, thickness: 20, build: 'concrete', ...more });
const floor = (more: Partial<Floor> = {}): Floor => ({
  id: 'f', name: 'RDC', level: 0, rooms: [], doors: [], windows: [], furniture: [], stairs: [], columns: [], guides: [], measurements: [], annotations: [], textAnnotations: [], groups: [],
  walls: [wall('n', 0, 0, 800, 0), wall('e', 800, 0, 800, 500), wall('s', 800, 500, 0, 500), wall('o', 0, 500, 0, 0)], ...more,
});
const project = (...floors: Floor[]): Project => ({ id: 'p', name: 'p', floors, activeFloorId: floors[0].id, createdAt: new Date(0), updatedAt: new Date(0) });
const across: SectionLine = { id: 'a', name: 'A', start: { x: -50, y: 250 }, end: { x: 850, y: 250 } };
const box = (points: { u: number; z: number }[]) => [Math.min(...points.map(p => p.u)), Math.max(...points.map(p => p.u)), Math.min(...points.map(p => p.z)), Math.max(...points.map(p => p.z))].map(Math.round);

describe('slabs', () => {
  const whole = slab('d', rect(0, 0, 800, 500)), mezzanine = slab('m', rect(0, 0, 300, 500), { kind: 'mezzanine', z: 240, build: 'wood' });
  const hole = slab('t', rect(100, 200, 200, 300), { kind: 'void' });

  it('opens the slabs of its own level, and the storey’s floor only when it is there', () => {
    expect(voidsIn(whole, [whole, mezzanine, hole])).toEqual([hole]);
    expect(voidsIn(mezzanine, [whole, mezzanine, hole])).toEqual([]);
    expect(voidLevel(hole.points, [whole, mezzanine])).toBe(240);
    expect(voidLevel(rect(600, 100, 700, 200), [whole, mezzanine])).toBe(0);
    expect(openingOutlines([floor({ slabs: [hole] })], 'f')).toEqual([hole.points]);
    expect(openingOutlines([floor({ slabs: [{ ...hole, z: 240 }] })], 'f')).toEqual([]);
    // Seen from below, it opens the ceiling.
    const up = floor({ id: 'u', level: 1, elevation: 270, slabs: [hole] });
    expect(stairCuts([floor(), up], 'f').ceiling).toEqual([hole.points]);
  });

  it('takes its voids along when it is raised or moved, but not when a corner is', () => {
    const [d, t] = changeSlab([whole, hole], 'd', { z: 30, points: whole.points.map(p => ({ x: p.x + 50, y: p.y })) });
    expect([d.z, t.z, t.points[0]]).toEqual([30, 30, { x: 150, y: 200 }]);
    expect(changeSlab([whole, hole], 'd', { points: [{ x: -50, y: 0 }, ...whole.points.slice(1)] })[1]).toEqual(hole);
  });

  it('is picked void first, then the highest', () => {
    expect(slabAt([hole, whole, mezzanine], { x: 150, y: 250 })?.id).toBe('t');
    expect(slabAt([mezzanine, whole], { x: 50, y: 50 })?.id).toBe('m');
    expect(slabAt([whole], { x: 900, y: 50 })).toBeUndefined();
  });

  it('measures an outline of any shape', () => {
    expect(slabOutlineArea([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 200 }, { x: 200, y: 200 }, { x: 200, y: 400 }, { x: 0, y: 400 }])).toBeCloseTo(120000);
  });

  it('counts m², and m³ of concrete, with voids and stairs taken off', () => {
    const f = floor({ slabs: [whole, mezzanine, { ...hole, work: 'new' }] });
    const before = floorAtPhase(f, 'before'), after = floorAtPhase(f, 'after');
    expect(slabQuantities([{ floor: f, before, after, stairs: { before: [], after: [rect(500, 100, 600, 300)] } }])).toEqual([
      { kind: 'void', build: null, work: 'new', area: 1, volume: null },
      { kind: 'floor', build: 'concrete', work: 'existing', area: 37, volume: 7.4 },
      { kind: 'mezzanine', build: 'wood', work: 'existing', area: 15, volume: null },
    ]);
    // The void to cut also comes off the floor area of the finished house.
    const { floorBefore, floorAfter } = workQuantities(project(f)).totals;
    expect(floorBefore! - floorAfter!).toBeCloseTo(1);
  });

  it('belongs to the works when drawn or moved in After', () => {
    const was = floor({ slabs: [whole] }), now = structuredClone(was);
    now.slabs = [{ ...whole, z: 10 }, hole];
    recordAfterEdit(now, was);
    expect(now.slabs.map(item => [item.kind, item.z, item.work])).toEqual([['floor', 0, 'demolish'], ['floor', 10, 'new'], ['void', 0, 'new']]);
    expect(floorAtPhase(now, 'before').slabs).toEqual([whole].map(({ ...item }) => ({ ...item, id: expect.any(String) })));
    // A change of finish is not works.
    const painted = structuredClone(was); painted.slabs![0].texture = 'slate'; recordAfterEdit(painted, was);
    expect(painted.slabs![0].work).toBeUndefined();
  });

  it('is cut in a section, open at its voids, in place of the room’s own floor', () => {
    const cut = drawSection([floor({ slabs: [whole, mezzanine, hole] })], across);
    const pieces = cut.cut.filter(piece => piece.kind === 'slab').map(piece => [piece.id, ...box(piece.points)]);
    expect(pieces).toEqual(expect.arrayContaining([['d', 50, 150, -20, 0], ['d', 250, 850, -20, 0], ['m', 50, 350, 220, 240]]));
    expect(pieces).toHaveLength(3);
    expect(cut.levels).toContain(240);
    // A void in a floor that was never drawn opens it too.
    expect(drawSection([floor({ slabs: [hole] })], across).cut.filter(piece => piece.kind === 'slab').map(piece => box(piece.points)).sort((a, b) => a[0] - b[0])).toEqual([[50, 150, -5, 0], [250, 850, -5, 0]]);
  });

  it('is cut by the stair that comes up through it', () => {
    const stair: Stair = { id: 's', position: { x: 600, y: 250 }, rotation: 0, width: 100, depth: 300, riserCount: 16, direction: 'up', stairType: 'straight' };
    const up = floor({ id: 'u', level: 1, elevation: 270, slabs: [slab('h', rect(0, 0, 800, 500))] });
    const row = workQuantities(project(floor({ stairs: [stair] }), up)).totals.slabs[0];
    expect(row.area).toBe(37);
  });

  it('is read from a file with its usual measures, and refused when it has no surface', () => {
    const file = JSON.parse(JSON.stringify(project(floor({ slabs: [{ id: 'x', kind: 'mezzanine', points: rect(0, 0, 100, 100) } as Slab] }))));
    expect(readProject(file).floors[0].slabs![0]).toMatchObject({ z: 240, thickness: 20 });
    file.floors[0].slabs[0].points.length = 2;
    expect(() => readProject(file)).toThrow(/points/);
  });

  it('is on the SVG export, voids over slabs', () => {
    const svg = slabsSvg([hole, whole], p => p);
    expect(svg.indexOf('data-slab="floor"')).toBeLessThan(svg.indexOf('data-slab="void"'));
  });
});
