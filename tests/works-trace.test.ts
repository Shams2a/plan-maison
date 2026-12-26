import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import { BRIDGE_MCP_INSTRUCTIONS, bridgeTools } from '$lib/server/agentBridgeMcp';
import { findPlanFile, planFileType, readPlanFile } from '$lib/server/planFile';
import { currentProject, loadProject, undo } from '$lib/stores/project';
import { workPhase } from '$lib/works/phase';
import { placePdfSheet, placeSheet, scaleIsMissing, sheetOffer } from '$lib/works/planImport';
import { scaleSheet, tracePlan } from '$lib/works/trace/agentTrace';
import type { DraftOpening, DraftWall, PlanDraft } from '$lib/works/trace/draft';
import { fitWall } from '$lib/works/trace/fitWalls';
import { inkFromPixels, type Ink } from '$lib/works/trace/ink';
import { readSheetLines, type SheetLines } from '$lib/works/trace/sheet';
import { readDimension, sheetScale } from '$lib/works/trace/sheetScale';
import { findWalls } from '$lib/works/trace/sheetWalls';
import { draftFromSheet, drawDraft } from '$lib/works/trace/trace';
import { roomProject } from './fixtures/project';

/** A made-up house, drawn as French plans are: insulation, ticks on the dimensions, doors, furniture, a stair, a frame. */
type Truth = { walls: [string, number, number, number, number][]; doors: [string, number, number, number][]; windows: [string, number, number, number][] };
const file = (name: string) => path.join('tests/fixtures', name);
const truth: Truth = JSON.parse(readFileSync(file('traced-house.json'), 'utf8'));
async function sheet(name: string): Promise<SheetLines> {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file(name))) }).promise;
  return (await readSheetLines(await pdf.getPage(1) as any, pdfjs.OPS as any, await pdf.getOptionalContentConfig() as any))!;
}
const project = () => get(currentProject)!, floor = () => project().floors[0];
const empty = () => { const p = roomProject(); Object.assign(p.floors[0], { walls: [], doors: [], windows: [], rooms: [], furniture: [] }); return p; };
beforeEach(() => { loadProject(empty()); workPhase.set('after'); });

/** The largest distance between a drawn house and the true one, once their top left corners meet. */
function worst(): number {
  const { walls, doors, windows } = floor(), level = (w: any) => Math.abs(w.end.x - w.start.x) > Math.abs(w.end.y - w.start.y);
  const at = (w: any) => level(w) ? (w.start.y + w.end.y) / 2 : (w.start.x + w.end.x) / 2;
  const ox = Math.min(...walls.filter(w => !level(w)).map(at)) - Math.min(...truth.walls.filter(t => t[0] === 'v').map(t => t[1]));
  const oy = Math.min(...walls.filter(level).map(at)) - Math.min(...truth.walls.filter(t => t[0] === 'h').map(t => t[1]));
  const off = (t: any[]) => Math.min(...walls.filter(w => level(w) === (t[0] === 'h')).map(w => Math.abs(at(w) - t[1] - (t[0] === 'h' ? oy : ox))));
  const side = (t: any[], openings: any[]) => Math.min(...openings.map(o => {
    const w = walls.find(x => x.id === o.wallId)!, h = level(w);
    if (h !== (t[0] === 'h') || Math.abs(at(w) - t[1] - (h ? oy : ox)) > 20) return Infinity;
    const s = h ? w.start.x + (w.end.x - w.start.x) * o.position - ox : w.start.y + (w.end.y - w.start.y) * o.position - oy;
    return Math.max(Math.abs(s - o.width / 2 - t[2]), Math.abs(s + o.width / 2 - t[3]));
  }));
  return Math.max(...truth.walls.map(off), ...truth.doors.map(t => side(t, doors)), ...truth.windows.map(t => side(t, windows)));
}

describe('a plan read in the lines of a PDF', () => {
  it('gives its scale from the dimensions, and its walls, doors, windows and rooms', async () => {
    const lines = await sheet('traced-house.pdf'), scale = sheetScale(lines)!;
    expect(scale).toMatchObject({ from: 'dimensions' });
    expect(scale.ratio).toBeCloseTo(50, 0);
    const found = findWalls(lines, scale.cmPerPoint);
    expect([found.walls.length, found.openings.filter(o => o.kind === 'door').length, found.openings.filter(o => o.kind === 'window').length]).toEqual([8, 5, 8]);
    expect(found.rooms.map(r => r.name).sort()).toEqual(['Chambre 1', 'Chambre 2', 'Cuisine', 'SDB', 'Séjour']);
  });

  it('believes the dimensions rather than the title of a sheet printed smaller', async () => {
    const scale = sheetScale(await sheet('traced-house-shrunk.pdf'))!;
    expect(scale.announced).toBe(100);
    expect(scale.ratio).toBeGreaterThan(105); expect(scale.ratio).toBeLessThan(106);
  });

  it('draws the house to the centimetre in one step, as existing', async () => {
    const lines = await sheet('traced-house.pdf');
    expect(placePdfSheet({ dataUrl: 'data:a', scale: 1, lines, zoom: 2, width: 1, height: 1 } as any)).not.toBeNull();
    expect(get(sheetOffer)).toBe('data:a');
    const report = drawDraft(draftFromSheet(floor().backgroundImage)!, floor().id, { description: 'x' });
    expect(report).toMatchObject({ notDrawn: [], openingsNotPlaced: [], looseEnds: [] });
    expect(report.rooms.map(r => r.name).sort()).toEqual(['Chambre 1', 'Chambre 2', 'Cuisine', 'SDB', 'Séjour']);
    expect(worst()).toBeLessThan(1);
    expect(get(workPhase)).toBe('before');
    expect(floor().walls.every(w => !w.work)).toBe(true);
    undo(); expect(floor().walls).toHaveLength(0);
  });

  it('reads dimensions as they are written', () => {
    expect(readDimension('3,50')).toContain(350);
    expect(readDimension('Chambre')).toEqual([]);
  });
});

/** The same sheet as a picture: every line a stroke of ink, one pixel a centimetre. */
function picture(lines: SheetLines, k: number): Ink {
  const width = Math.ceil(lines.width * k), height = Math.ceil(lines.height * k), data = new Uint8Array(width * height);
  for (const { a, b } of lines.lines) {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * k * 2);
    for (let i = 0; i <= steps; i++) { const x = Math.round((a.x + (b.x - a.x) * i / steps) * k), y = Math.round((a.y + (b.y - a.y) * i / steps) * k); if (x >= 0 && y >= 0 && x < width && y < height) data[y * width + x] = 255; }
  }
  return { data, width, height, originX: 0, originY: 0, cmPerPixel: 1 };
}

describe('a plan drawn by an agent over a picture', () => {
  it('is moved from what was read by eye onto the ink', async () => {
    const lines = await sheet('traced-house.pdf'), k = sheetScale(lines)!.cmPerPoint, exact = findWalls(lines, k), ink = picture(lines, k);
    let turn = 0;
    const eye = (p: { x: number; y: number }) => { turn++; return { x: p.x + [9, -8, 5, -10][turn % 4], y: p.y + [-7, 9, -10, 6][turn % 4] }; };
    const draft: PlanDraft = {
      walls: exact.walls.map((w): DraftWall => ({ start: eye(w.start), end: eye(w.end), thickness: Math.round(w.thickness! / 10) * 10 || 10 })),
      openings: exact.openings.map((o): DraftOpening => ({ ...o, from: eye(o.from), to: eye(o.to) })), rooms: exact.rooms,
    };
    const report = drawDraft(draft, floor().id, { ink, description: 'x' });
    expect(report).toMatchObject({ notDrawn: [], openingsNotPlaced: [], looseEnds: [] });
    expect(worst()).toBeLessThan(6);
  });

  const blank = (): Ink => ({ data: new Uint8Array(600 * 400), width: 600, height: 400, originX: 0, originY: 0, cmPerPixel: 1 });
  const line = (ink: Ink, y: number, from: number, to: number) => { for (let x = from; x <= to; x++) ink.data[y * ink.width + x] = 255; };

  it('refuses a wall the sheet does not show, unless told to draw it', () => {
    const wall = { start: { x: 100, y: 200 }, end: { x: 500, y: 200 }, thickness: 20 };
    expect(drawDraft({ walls: [wall], openings: [], rooms: [] }, floor().id, { ink: blank(), description: 'x' }).notDrawn).toHaveLength(1);
    expect(floor().walls).toHaveLength(0);
    const forced = drawDraft({ walls: [{ ...wall, force: true }], openings: [], rooms: [] }, floor().id, { ink: blank(), description: 'x' });
    expect(forced.walls[0].doubtful).toMatch(/not visible/);
  });

  it('follows a wall drawn as a single line and says that its thickness is a guess', () => {
    const ink = blank(); line(ink, 212, 90, 510);
    const report = drawDraft({ walls: [{ start: { x: 100, y: 200 }, end: { x: 500, y: 200 }, thickness: 20 }], openings: [], rooms: [] }, floor().id, { ink, description: 'x' });
    expect(report.walls[0]).toMatchObject({ thickness: 20 });
    expect(Math.abs(report.walls[0].start.y - 212)).toBeLessThanOrEqual(1);
    expect(report.walls[0].doubtful).toMatch(/single line/);
  });

  it('reports a break nobody spoke of', () => {
    const ink = blank(); for (const y of [190, 210]) { line(ink, y, 100, 250); line(ink, y, 340, 500); }
    const fit = fitWall(ink, { start: { x: 100, y: 205 }, end: { x: 500, y: 205 } }, [])!;
    expect(Math.abs(fit.thickness - 20)).toBeLessThan(1.5);
    expect(fit.breaks).toHaveLength(1);
    expect(Math.abs(fit.breaks[0].to - fit.breaks[0].from - 90)).toBeLessThan(6);
  });

  it('does not take the shadow on a photo for ink', () => {
    const w = 256, h = 128, rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = (y === 60 ? 0.2 : 1) * (240 - x * 0.5); rgba.set([v, v, v, 255], (y * w + x) * 4); }
    const ink = inkFromPixels(rgba, w, h);
    expect(ink[60 * w + 200]).toBeGreaterThan(150);
    expect(ink[20 * w + 200]).toBeLessThan(60);
  });

  it('is not drawn before the scale is known, and the scale and tilt come from written dimensions', async () => {
    placeSheet('data:b', 1);
    expect(scaleIsMissing(floor().backgroundImage)).toBe(true);
    await expect(tracePlan({ walls: [{ start: { x: 0, y: 0 }, end: { x: 100, y: 0 } }] })).rejects.toThrow(/scale/);
    const report = scaleSheet({ dimensions: [{ from: { x: 0, y: 0 }, to: { x: 200, y: 4 }, lengthCm: 500 }, { from: { x: 0, y: 0 }, to: { x: -3, y: 150 }, lengthCm: 375 }], straightLine: { from: { x: 0, y: 0 }, to: { x: 200, y: 4 } } });
    expect(report.scaledBy).toBeCloseTo(2.5, 2); expect(report.turnedDegrees).toBeCloseTo(-1.15, 1);
    expect(report).not.toHaveProperty('warning');
    expect(scaleIsMissing(floor().backgroundImage)).toBe(false);
    expect(scaleSheet({ dimensions: [{ from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, lengthCm: 100 }, { from: { x: 0, y: 0 }, to: { x: 0, y: 100 }, lengthCm: 120 }] })).toHaveProperty('warning');
  });
});

describe('the file an agent names', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'plan-'));
  writeFileSync(path.join(folder, 'Plan RDC.pdf'), '%PDF-1.7 x'); writeFileSync(path.join(folder, 'notes.pdf'), 'secret text');
  it('is found by its name, and only read when it is a PDF or a picture', async () => {
    expect(await findPlanFile('plan rdc.PDF', [folder])).toBe(path.join(folder, 'Plan RDC.pdf'));
    expect(await readPlanFile('Plan RDC.pdf', [folder])).toMatchObject({ type: 'application/pdf', name: 'Plan RDC.pdf' });
    await expect(readPlanFile('notes.pdf', [folder])).rejects.toThrow(/neither a PDF/);
    await expect(findPlanFile('autre.pdf', [folder])).rejects.toThrow(/"Plan RDC.pdf"/);
    await expect(findPlanFile('../x.pdf', [folder])).rejects.toThrow(/full path/);
    expect(planFileType(Buffer.from('#!/bin/sh'))).toBeNull();
  });
});

describe('the Claude Desktop extension', () => {
  const folder = 'tooling/claude-desktop';
  it('knows the current tools (run tooling/claude-desktop/pack.mjs after changing them)', async () => {
    const offline = JSON.parse(readFileSync(path.join(folder, 'server/offline.json'), 'utf8'));
    expect(offline.tools).toEqual(JSON.parse(JSON.stringify(bridgeTools())));
    expect(offline.initialize.instructions).toBe(BRIDGE_MCP_INSTRUCTIONS);
    const JSZip = (await import('jszip')).default, zip = await JSZip.loadAsync(readFileSync(path.join(folder, 'Plan maison.mcpb')));
    for (const name of ['manifest.json', 'server/index.cjs', 'server/offline.json']) expect(await zip.file(name)!.async('string')).toBe(readFileSync(path.join(folder, name), 'utf8'));
  });
  it('says so when the editor is closed', () => {
    const ask = [{ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'status' } }];
    const out = execFileSync(process.execPath, [path.join(folder, 'server/index.cjs')], { input: ask.map(m => JSON.stringify(m)).join('\n'), env: { ...process.env, PLAN_MAISON_PORT: '9' } }).toString().trim().split('\n').map(l => JSON.parse(l)).sort((a, b) => a.id - b.id);
    expect(out.map(m => m.id)).toEqual([1, 2]);
    expect(out[0].result.tools.length).toBe(bridgeTools().length);
    expect(out[1].result).toMatchObject({ isError: true });
  });
});
