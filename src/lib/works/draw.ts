import type { Floor, Wall } from '$lib/models/types';
import type { CanvasState } from '$lib/utils/canvasInteraction';
import { openingWork, WORK_COLORS } from './status';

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

function placeOnWall(wall: Wall, t: number) {
  const { start: a, end: b, curvePoint: c } = wall;
  if (!c) return { point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  const m = 1 - t, at = (k: 'x' | 'y') => m * m * a[k] + 2 * m * t * c[k] + t * t * b[k];
  const slope = (k: 'x' | 'y') => 2 * m * (c[k] - a[k]) + 2 * t * (b[k] - c[k]);
  return { point: { x: at('x'), y: at('y') }, angle: Math.atan2(slope('y'), slope('x')) };
}
