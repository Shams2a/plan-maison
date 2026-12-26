import { get } from 'svelte/store';
import type { Floor, Pipe, PipePoint } from '$lib/models/types';
import type { CanvasState } from '$lib/utils/canvasInteraction';
import type { Editor2D } from '$lib/utils/editor2d/context';
import { floorAtPhase, WORK_COLORS } from '../status';
import { pipeAlerts } from './pipeChecks';
import { PIPE_COLORS } from './pipes';
import { draftPoints, pipeStep } from './pipePointer';
import { arrivingPipes, nextPipe } from './pipeTool';

type Look = Pick<Pipe, 'fluid' | 'diameter' | 'work'>;
/** Pipes are thinner than a pixel at most zooms: never less than this wide. */
const width = (pipe: Look, zoom: number) => Math.max(pipe.fluid === 'waste' ? 4 : 2.5, pipe.diameter / 10 * zoom);

function drawPipe(cs: CanvasState, pipe: Look & { points: readonly PipePoint[] }, selected: boolean): void {
  const { ctx, zoom } = cs, line = width(pipe, zoom);
  const at = pipe.points.map(p => ({ x: (p.x - cs.camX) * zoom + cs.width / 2, y: (p.y - cs.camY) * zoom + cs.height / 2, z: p.z }));
  const trace = () => { ctx.beginPath(); at.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke(); };
  // A vertical part is a point on the plan: a ring marks it.
  const risers = at.filter((p, i) => i > 0 && Math.hypot(p.x - at[i - 1].x, p.y - at[i - 1].y) < 0.01 * zoom && p.z !== at[i - 1].z);
  const ring = (radius: number) => { for (const p of risers) { ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); } };
  const radius = Math.max(6, pipe.diameter / 20 * zoom);
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // Works: a wide band under the pipe in the works colour, and dashes for what goes.
  if (selected || pipe.work) {
    ctx.strokeStyle = ctx.fillStyle = selected ? '#93c5fd' : WORK_COLORS[pipe.work!].fill; ctx.globalAlpha = selected ? 0.9 : 0.4; ctx.lineWidth = line + 8;
    trace(); ctx.lineWidth = 1; ring(radius + 4);
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = PIPE_COLORS[pipe.fluid]; ctx.lineWidth = line;
  if (pipe.work === 'demolish') { ctx.lineCap = 'butt'; ctx.setLineDash([line * 2 + 3, line + 3]); }
  trace();
  ctx.setLineDash([]); ctx.fillStyle = '#ffffff'; ctx.lineWidth = 2.5;
  ring(radius);
  ctx.fillStyle = PIPE_COLORS[pipe.fluid]; ctx.lineWidth = 0.5;
  ring(2);
  if (selected && cs.handles !== false) {
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2;
    for (const p of at) { ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  }
  ctx.restore();
}

export function drawPipes(cs: CanvasState, floor: Floor, selectedId: string | null = null): void {
  for (const pipe of floor.pipes ?? []) if (pipe.id !== selectedId) drawPipe(cs, pipe, false);
  const selected = floor.pipes?.find(pipe => pipe.id === selectedId);
  if (selected) drawPipe(cs, selected, true);
}

/** Pipes that come up from the storey below: a dashed ring, to go on from there. */
export function drawArrivingPipes(cs: CanvasState): void {
  const { ctx, zoom } = cs;
  ctx.save();
  ctx.lineWidth = 2; ctx.setLineDash([3, 3]); ctx.fillStyle = '#ffffff';
  for (const { fluid, diameter, at } of get(arrivingPipes)) {
    ctx.strokeStyle = PIPE_COLORS[fluid];
    ctx.beginPath(); ctx.arc((at.x - cs.camX) * zoom + cs.width / 2, (at.y - cs.camY) * zoom + cs.height / 2, Math.max(6, diameter / 20 * zoom), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

/** An orange sign where a pipe blocks a door or a drain would not drain. On screen only, not on exports. */
export function drawPipeAlerts(cs: CanvasState, floor: Floor): void {
  if (!floor.pipes?.length) return;
  const { ctx } = cs;
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.font = 'bold 11px sans-serif';
  for (const { at } of pipeAlerts(floorAtPhase(floor, 'after'))) {
    const x = (at.x - cs.camX) * cs.zoom + cs.width / 2, y = (at.y - cs.camY) * cs.zoom + cs.height / 2 - 14;
    ctx.beginPath(); ctx.moveTo(x, y - 10); ctx.lineTo(x + 10, y + 8); ctx.lineTo(x - 10, y + 8); ctx.closePath();
    ctx.fillStyle = '#f59e0b'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.stroke(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillText('!', x, y + 2);
  }
  ctx.restore();
}

/** The pipe being drawn, up to where the next click would land. */
export function drawPipeDraft(ed: Editor2D): void {
  if (ed.currentTool !== 'pipe') return;
  const { fluid, diameter } = nextPipe(), step = pipeStep(ed, ed.mousePos), next = step.at(-1)!, cs = ed.getCS();
  drawPipe(cs, { fluid, diameter, points: [...draftPoints(ed), ...step] }, false);
  cs.ctx.save();
  cs.ctx.fillStyle = PIPE_COLORS[fluid];
  cs.ctx.beginPath(); cs.ctx.arc((next.x - cs.camX) * cs.zoom + cs.width / 2, (next.y - cs.camY) * cs.zoom + cs.height / 2, 5, 0, Math.PI * 2); cs.ctx.fill();
  cs.ctx.restore();
}
