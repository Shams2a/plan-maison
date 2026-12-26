import { describe, expect, it } from 'vitest';
import type { Floor, Project, SectionLine, Wall } from '$lib/models/types';
import { readProject } from '$lib/utils/projectValidation';
import { drawSection, facadeLine, looksAway, middleLine, nextSectionName, sectionWay, shownLine, slideRange } from '$lib/works/section/section';
import { pipeFacts, pipeLabels, pipeTable, type PipeText, type PipeWords } from '$lib/works/section/sectionPipes';
import { sectionSheet, sheetSvg, withPipeTable } from '$lib/works/section/sectionSheet';
import { sectionPdf, sheetLayout } from '$lib/works/section/sectionFile';
import { straight } from '$lib/works/section/sectionPlan';
import { floorAtPhase } from '$lib/works/status';

const wall = (id: string, x1: number, y1: number, x2: number, y2: number, more: Partial<Wall> = {}): Wall => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 20, height: 250, color: '#fff', ...more });
const floor = (more: Partial<Floor> = {}): Floor => ({
  id: 'f', name: 'RDC', level: 0, rooms: [], doors: [], windows: [], furniture: [], stairs: [], columns: [], guides: [], measurements: [], annotations: [], textAnnotations: [], groups: [],
  walls: [wall('n', 0, 0, 800, 0), wall('e', 800, 0, 800, 500), wall('s', 800, 500, 0, 500), wall('o', 0, 500, 0, 0), wall('c', 400, 0, 400, 500, { thickness: 10 })], ...more,
});
/** Left to right through the middle, looking up the plan. */
const across: SectionLine = { id: 'a', name: 'A', start: { x: -50, y: 250 }, end: { x: 850, y: 250 } };
const box = (points: { u: number; z: number }[]) => [Math.min(...points.map(p => p.u)), Math.max(...points.map(p => p.u)), Math.min(...points.map(p => p.z)), Math.max(...points.map(p => p.z))].map(Math.round);
const cutWalls = (drawing: ReturnType<typeof drawSection>) => drawing.cut.filter(piece => piece.kind === 'wall').map(piece => box(piece.points));

describe('section', () => {
  it('cuts walls at their thickness and height, and the floor between them', () => {
    const drawing = drawSection([floor()], across);
    expect(cutWalls(drawing)).toEqual([[840, 860, -5, 250], [40, 60, -5, 250], [445, 455, -5, 250]]);
    expect(drawing.cut.filter(piece => piece.kind === 'slab').map(piece => box(piece.points)).sort((a, b) => a[0] - b[0])).toEqual([[50, 450, -5, 0], [450, 850, -5, 0]]);
    expect(drawing.rooms.map(room => [room.from, room.to, room.ceiling]).sort((a, b) => a[0]! - b[0]!)).toEqual([[60, 445, 250], [455, 840, 250]]);
    expect(drawing.extent).toEqual({ left: 40, right: 860 });
    expect(drawing.levels).toEqual([0, 250]);
  });

  it('leaves a door open in a cut wall and shows a window of the wall behind', () => {
    const drawing = drawSection([floor({
      doors: [{ id: 'd', wallId: 'c', position: 0.5, width: 80, height: 205, type: 'single', swingDirection: 'left', flipSide: false }],
      windows: [{ id: 'w', wallId: 'n', position: 0.25, width: 100, height: 120, sillHeight: 90, type: 'standard' }, { id: 'x', wallId: 's', position: 0.5, width: 100, height: 120, sillHeight: 90, type: 'standard' }],
    })], across);
    expect(cutWalls(drawing)).toContainEqual([445, 455, 205, 250]);
    expect(drawing.openings).toEqual([expect.objectContaining({ kind: 'door', bottom: 0, top: 205, along: false })]);
    // Only the wall looked at, not the one in front of the plane.
    expect(drawing.seen.filter(face => face.kind === 'window').map(face => box(face.points))).toEqual([[200, 300, 90, 210]]);
  });

  it('looks the other way when flipped', () => {
    const windows: Floor['windows'] = [{ id: 'w', wallId: 'n', position: 0.25, width: 100, height: 120, sillHeight: 90, type: 'standard' }];
    expect(drawSection([floor({ windows })], { ...across, flipped: true }).seen.filter(face => face.kind === 'window')).toEqual([]);
    const south = drawSection([floor({ windows: [{ ...windows[0], wallId: 's' }] })], { ...across, flipped: true });
    // The south wall runs from right to left: a quarter from its start is x = 600, and right is now the plan's left.
    expect(south.seen.filter(face => face.kind === 'window').map(face => box(face.points))).toEqual([[-700, -600, 90, 210]]);
  });

  it('puts what is nearer over what is farther', () => {
    const drawing = drawSection([floor({ walls: [...floor().walls, wall('near', 100, 200, 300, 200)] })], across);
    const at = (z: (points: number[]) => boolean) => drawing.seen.findLastIndex(face => face.kind === 'wall' && z(box(face.points)));
    expect(at(b => b[0] === 150 && b[1] === 350)).toBeGreaterThan(at(b => b[0] === 50 && b[1] === 850));
  });

  it('fills the space between two storeys unless the thickness is given, and opens it over a stair', () => {
    const up: Floor = { ...floor(), id: 'g', level: 1 };
    const guessed = drawSection([floor(), up], across);
    expect(guessed.guessedFloors).toBe(true);
    expect(guessed.cut.filter(piece => piece.kind === 'slab').map(piece => box(piece.points).slice(2))).toContainEqual([250, 300]);
    const stated = drawSection([floor(), { ...up, slabThickness: 20 }], across);
    expect(stated.guessedFloors).toBe(false);
    expect(stated.cut.filter(piece => piece.kind === 'slab').map(piece => box(piece.points).slice(2))).toContainEqual([280, 300]);
    const stairs: Floor['stairs'] = [{ id: 's', position: { x: 200, y: 250 }, rotation: 90, width: 90, depth: 260, riserCount: 15, direction: 'up', stairType: 'straight' }];
    const opened = drawSection([floor({ stairs }), up], across);
    expect(opened.cut.filter(piece => piece.kind === 'slab').map(piece => box(piece.points)).filter(b => b[3] === 300).sort((a, b) => a[0] - b[0]).map(b => b.slice(0, 2))).toEqual([[50, 120], [380, 450], [450, 850]]);
    expect(opened.cut.filter(piece => piece.kind === 'stair')).toHaveLength(15);
  });

  it('shows pipes behind the plane, dashed behind a wall, and a ring where one crosses it', () => {
    const pipes: Floor['pipes'] = [
      { id: 'p', fluid: 'cold', diameter: 16, points: [{ x: 100, y: 20, z: 20 }, { x: 300, y: 20, z: 20 }] },
      { id: 'q', fluid: 'waste', diameter: 100, points: [{ x: 600, y: 100, z: 10 }, { x: 600, y: 400, z: 5 }] },
    ];
    const seen = drawSection([floor({ pipes })], across).pipes;
    expect(seen.find(pipe => pipe.fluid === 'cold')).toMatchObject({ hidden: false });
    const ring = seen.find(pipe => pipe.points.length === 1)!;
    expect(ring.points[0].u).toBeCloseTo(650); expect(ring.points[0].z).toBeCloseTo(7.5);
    const behind = drawSection([floor({ pipes, walls: [...floor().walls, wall('near', 50, 200, 350, 200)] })], across).pipes;
    expect(behind.find(pipe => pipe.fluid === 'cold')).toMatchObject({ hidden: true });
  });

  it('cuts the roof of the file as an outline, and draws the outside from beside the house', () => {
    const roofed = floor({ roof: { shape: 'gable', pitch: 45, overhang: 0, ridge: 'x' } });
    const along = drawSection([roofed], { ...across, start: { x: 200, y: 600 }, end: { x: 200, y: -100 } });
    expect(box(along.cut.find(piece => piece.kind === 'roof')!.points)).toEqual([90, 610, 250, 510]);
    const outside = drawSection([roofed], { ...across, start: { x: 0, y: 700 }, end: { x: 800, y: 700 } });
    expect(outside.cut).toEqual([]); expect(outside.extent).toBeNull();
    expect(outside.seen.at(-1)).toBeDefined();
  });

  it('keeps works colours, and follows before and after', () => {
    const works = floor({ walls: floor().walls.map(item => item.id === 'c' ? { ...item, work: 'demolish' as const } : item) });
    expect(drawSection([works], across).cut.filter(piece => piece.work === 'demolish')).toHaveLength(1);
    expect(cutWalls(drawSection([floorAtPhase(works, 'after')], across))).toHaveLength(2);
  });
});

describe('section lines', () => {
  it('straighten what is nearly level or upright, and leave the rest', () => {
    expect(straight({ x: 0, y: 0 }, { x: 900, y: 30 })).toEqual({ x: 900, y: 0 });
    expect(straight({ x: 0, y: 0 }, { x: -20, y: 900 })).toEqual({ x: 0, y: 900 });
    expect(straight({ x: 0, y: 0 }, { x: 900, y: 100 })).toEqual({ x: 900, y: 100 });
  });
  it('names, extends and slides them', () => {
    expect(nextSectionName([{ name: 'A' }, { name: 'C' }])).toBe('B');
    expect(shownLine({ start: { x: 100, y: 250 }, end: { x: 200, y: 250 } }, [floor()])).toEqual([{ x: -60, y: 250 }, { x: 860, y: 250 }]);
    expect(slideRange(across, [floor()])).toEqual({ min: -310, max: 310 });
  });
  it('are kept in the file, and a broken one is refused', () => {
    const project = { id: 'p', name: 'x', floors: [floor()], activeFloorId: 'f', createdAt: '2026-01-01', updatedAt: '2026-01-01', sections: [across] };
    expect(readProject(structuredClone(project)).sections).toEqual([across]);
    expect(() => readProject(structuredClone({ ...project, sections: [{ ...across, end: across.start }] }) as unknown as Project)).toThrow(/sections\[0\]/);
  });
});

describe('section sheet', () => {
  const metres = { length: (cm: number) => `${(cm / 100).toFixed(2)} m`, level: (cm: number) => `+${(cm / 100).toFixed(2)}` };
  it('writes heights and widths, and escapes names', () => {
    const drawing = drawSection([floor()], across);
    drawing.rooms[0].name = 'A<b>';
    const sheet = sectionSheet(drawing, 5, metres), texts = sheet.shapes.flatMap(shape => shape.type === 'text' ? [shape.text] : []);
    expect(texts).toEqual(expect.arrayContaining(['2.50 m', '3.85 m', '8.20 m', '+0.00', '+2.50']));
    expect(sheetSvg(sheet).inner).toContain('A&lt;b&gt;');
  });
  it('prints at the largest usual scale that fits', () => {
    const drawing = drawSection([floor()], across), layout = sheetLayout(drawing, metres);
    expect(layout).toMatchObject({ scale: 50, format: 'a4', orientation: 'landscape' });
    const pdf = sectionPdf(drawing, metres, { project: 'Maison', title: 'Coupe A-A', state: 'Avant', date: '26/12/2026', note: 'x', scale: n => `Échelle 1/${n}` });
    expect(pdf.getNumberOfPages()).toBe(1);
    expect(pdf.output()).toContain('Coupe A-A');
  });
});

describe('ready-made lines', () => {
  it('cut through the middle, beside a wall rather than inside it', () => {
    expect(middleLine([floor()], 'length')).toEqual({ start: { x: -60, y: 250 }, end: { x: 860, y: 250 } });
    const width = middleLine([floor()], 'width')!;
    expect(width.start.x).toBe(width.end.x); expect(Math.abs(width.start.x - 400)).toBe(10);
    expect(middleLine([], 'length')).toBeNull();
    expect(sectionWay(across, [floor()])).toBe('length'); expect(sectionWay({ start: { x: 0, y: 900 }, end: { x: 800, y: 900 } }, [floor()])).toBeNull();
  });
  it('look at every facade from outside', () => {
    const windows: Floor['windows'] = [{ id: 'n', wallId: 'n', position: 0.5, width: 100, height: 120, sillHeight: 90, type: 'standard' }, { id: 's', wallId: 's', position: 0.5, width: 100, height: 120, sillHeight: 90, type: 'standard' }];
    const house = [floor({ windows })];
    for (const [side, seen] of [['front', ['s']], ['back', ['n']], ['left', []], ['right', []]] as const) {
      const line = { id: side, name: '', ...facadeLine(house, side)! }, drawing = drawSection(house, line);
      expect(looksAway(line, house)).toBe(false); expect(drawing.cut).toEqual([]);
      expect(drawing.seen.some(face => face.kind === 'wall')).toBe(true);
      // The far side has its window too, painted over by the near wall.
      expect(drawing.seen.filter(face => face.kind === 'window').map(face => face.id).slice(-1)).toEqual(seen.length ? [...seen] : []);
    }
    expect(looksAway({ start: { x: 0, y: -100 }, end: { x: 800, y: -100 } }, house)).toBe(true);
  });
});

describe('pipes for a plumber', () => {
  const text: PipeText = { words: new Proxy({}, { get: (_, key) => String(key) }) as PipeWords, length: cm => `${Math.round(cm)} cm`, percent: value => `${value} %`, fixture: id => id };
  const at = (id: string, catalogId: string, x: number, y: number) => ({ id, catalogId, position: { x, y }, rotation: 0, scale: { x: 1, y: 1, z: 1 } });
  const house = [floor({
    furniture: [at('sink', 'sink_k', 150, 40), at('table', 'dining_table', 250, 150)],
    pipes: [
      { id: 'down', fluid: 'waste', diameter: 100, points: [{ x: 380, y: 20, z: 0 }, { x: 380, y: 20, z: 250 }] },
      { id: 'drain', fluid: 'waste', diameter: 40, points: [{ x: 380, y: 20, z: 10 }, { x: 150, y: 20, z: 14.6 }, { x: 150, y: 40, z: 40 }] },
      { id: 'cold', fluid: 'cold', diameter: 16, points: [{ x: 20, y: 15, z: 15 }, { x: 150, y: 15, z: 15 }] },
    ],
  })];
  it('tells what each pipe joins, from its high end to its low end, and the fall of its run', () => {
    const [down, drain, cold] = pipeFacts(house);
    expect(down).toMatchObject({ number: 1, upright: true, slope: null });
    expect(drain).toMatchObject({ number: 2, from: 40, to: 10, slope: 2, ends: [{ catalogId: 'sink_k' }, { pipe: 1 }] });
    expect(cold).toMatchObject({ slope: null, ends: [null, null] });
  });
  it('keeps the fixtures when the furniture is hidden', () => {
    const drawing = drawSection(house, across), kinds = (item: typeof drawing) => new Set(item.seen.filter(face => face.kind === 'furniture').map(face => face.id));
    expect(kinds(drawing)).toEqual(new Set(['sink'])); expect(drawing.fixtures).toMatchObject([{ id: 'sink', from: 170, to: 230 }]);
    expect(kinds(drawSection(house, across, { furniture: true }))).toEqual(new Set(['sink', 'table']));
  });
  it('writes a number at every pipe and the list under the drawing, on the PDF too', () => {
    const drawing = drawSection(house, across), facts = pipeFacts(house), labels = pipeLabels(facts, text), table = pipeTable(facts, text), measures = { length: text.length, level: text.length };
    const plumbing = { labels, fixture: text.fixture }, sheet = sectionSheet(drawing, 5, measures, plumbing), written = sheet.shapes.flatMap(shape => shape.type === 'text' ? [shape.text] : []);
    for (const { number, full } of labels) expect(written.some(value => value === number || value === full)).toBe(true);
    expect(written).toContain('sink_k');
    expect(sheetSvg(sheet, 3).inner).toContain('data-el="drain"'); expect(sheetSvg(sheet).inner).not.toContain('data-el');
    const listed = withPipeTable(sheet, table, 5);
    expect(listed.box.bottom).toBeLessThan(sheet.box.bottom);
    expect(table.rows[1].cells).toEqual(['2', 'pipeCode_waste waste', '40 mm', '262 cm', '40 cm › 10 cm', '2 %', 'sink_k › pipeNumber 1']);
    const title = { project: 'Maison', title: 'Coupe A-A', state: 'Avant', date: '26/12/2026', note: 'x', scale: (n: number) => `1/${n}` };
    const pdf = sectionPdf(drawing, measures, title, plumbing, table);
    expect(pdf.output()).toContain('pipeHeight');
    // Many pipes get pages of their own; the drawing keeps its scale.
    const long = sectionPdf(drawing, measures, title, plumbing, { ...table, rows: Array.from({ length: 90 }, () => table.rows[0]) });
    expect(long.getNumberOfPages()).toBeGreaterThan(2); expect(long.output()).toContain(`1/${sheetLayout(drawing, measures).scale}`);
  });
});
