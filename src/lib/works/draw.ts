import type { Floor, Point, Wall } from '$lib/models/types';
import type { CanvasState } from '$lib/utils/canvasInteraction';
import { stairOutline } from '$lib/utils/stairOpenings';
import { openingWork, WORK_COLORS, type WorkStatus } from './status';

/** Colour the doors and windows to be built or removed in a wall that stays: a band over the opening. */
export function drawOpeningWorks(cs: CanvasState, floor: Floor, show: { doors: boolean; windows: boolean }): void {
  const { ctx, zoom } = cs, walls = new Map(floor.walls.map(wall => [wall.id, wall]));
  for (const opening of [...(show.doors ? floor.doors : []), ...(show.windows ? floor.windows : [])]) {
    const wall = walls.get(opening.wallId), work = openingWork(opening, walls);
    if (!wall || !work) continue;
    const { point, angle } = placeOnWall(wall, opening.position);
    const w = opening.width * zoom, h = Math.max(wall.thickness * zoom, 6) + 4;
    ctx.save();
    ctx.translate((point.x - cs.camX) * zoom + cs.width / 2, (point.y - cs.camY) * zoom + cs.height / 2);
    ctx.rotate(angle);
    ctx.globalAlpha = 0.45; ctx.fillStyle = WORK_COLORS[work].fill;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.globalAlpha = 1; ctx.strokeStyle = WORK_COLORS[work].stroke; ctx.lineWidth = 1.5;
    if (work === 'demolish') ctx.setLineDash([5, 3]);
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  }
}

/** The same for stairs and columns: their outline, filled lightly. */
export function drawObjectWorks(cs: CanvasState, floor: Floor, show: { stairs: boolean; columns: boolean }): void {
  const { ctx, zoom } = cs;
  const marked: { work: WorkStatus; ring: Point[] }[] = [];
  if (show.stairs) for (const stair of floor.stairs ?? []) if (stair.work) marked.push({ work: stair.work, ring: stairOutline(stair) });
  if (show.columns) for (const column of floor.columns ?? []) {
    const r = column.diameter / 2 + 3, turn = column.rotation * Math.PI / 180, count = column.shape === 'round' ? 24 : 4, reach = count === 4 ? r * Math.SQRT2 : r;
    if (column.work) marked.push({ work: column.work, ring: Array.from({ length: count }, (_, i) => { const a = turn + (i + 0.5) * 2 * Math.PI / count; return { x: column.position.x + reach * Math.cos(a), y: column.position.y + reach * Math.sin(a) }; }) });
  }
  for (const { work, ring } of marked) {
    ctx.save();
    ctx.beginPath();
    ring.forEach((p, i) => { const x = (p.x - cs.camX) * zoom + cs.width / 2, y = (p.y - cs.camY) * zoom + cs.height / 2; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath();
    ctx.globalAlpha = 0.35; ctx.fillStyle = WORK_COLORS[work].fill; ctx.fill();
    ctx.globalAlpha = 1; ctx.strokeStyle = WORK_COLORS[work].stroke; ctx.lineWidth = 1.5;
    if (work === 'demolish') ctx.setLineDash([5, 3]);
    ctx.stroke();
    ctx.restore();
  }
}

function placeOnWall(wall: Wall, t: number) {
  const { start: a, end: b, curvePoint: c } = wall;
  if (!c) return { point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  const m = 1 - t, at = (k: 'x' | 'y') => m * m * a[k] + 2 * m * t * c[k] + t * t * b[k];
  const slope = (k: 'x' | 'y') => 2 * m * (c[k] - a[k]) + 2 * t * (b[k] - c[k]);
  return { point: { x: at('x'), y: at('y') }, angle: Math.atan2(slope('y'), slope('x')) };
}
