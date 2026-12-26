import { beforeEach, expect, it, vi } from 'vitest';
import type { Project } from '$lib/models/types';
import { exportDXF } from '$lib/utils/cadExport';
import { exportAsPNG, exportAsSVG } from '$lib/utils/export';
import { PIPE_COLORS } from '$lib/works/pipes/pipes';
import { roomProject } from './fixtures/project';

let downloaded: Blob[], strokes: string[], project: Project;

beforeEach(() => {
  downloaded = []; strokes = [];
  const ctx = new Proxy({ strokeStyle: '', measureText: () => ({ width: 30 }), stroke() { strokes.push(this.strokeStyle as string); } } as Record<string, unknown>, {
    get: (target, key) => target[key as string] ?? (() => {}),
  });
  const canvas = { width: 400, height: 300, getContext: () => ctx, toBlob: (done: BlobCallback) => done(new Blob(['png'])) };
  vi.stubGlobal('document', { createElement: (tag: string) => tag === 'canvas' ? canvas : { click: vi.fn() }, querySelectorAll: () => [], querySelector: () => null });
  vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { downloaded.push(blob as Blob); return 'blob:test'; });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  project = roomProject();
  project.floors[0].pipes = [
    { id: 'a', fluid: 'cold', diameter: 16, points: [{ x: 50, y: 50, z: 15 }, { x: 300, y: 50, z: 15 }] },
    { id: 'b', fluid: 'waste', diameter: 100, work: 'demolish', points: [{ x: 60, y: 200, z: 0 }, { x: 60, y: 200, z: 250 }] },
  ];
});

it('draws the pipes in the picture, SVG and DXF files', async () => {
  await exportAsPNG(null, project);
  expect(strokes).toEqual(expect.arrayContaining([PIPE_COLORS.cold, PIPE_COLORS.waste]));
  exportAsSVG(project);
  const svg = await downloaded.at(-1)!.text();
  expect(svg).toContain(`stroke="${PIPE_COLORS.cold}"`); expect(svg).toContain('stroke-dasharray="8 7"'); expect(svg).toContain('<circle');
  exportDXF(project);
  const dxf = await downloaded.at(-1)!.text();
  expect(dxf).toContain('PIPES_COLD'); expect(dxf).toContain('PIPES_WASTE_DEMOLISH');
});
