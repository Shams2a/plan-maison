import { get } from 'svelte/store';
import type { Floor, Point, Slab } from '$lib/models/types';
import type { CanvasState } from '$lib/utils/canvasInteraction';
import type { Editor2D } from '$lib/utils/editor2d/context';
import { getMaterial } from '$lib/utils/materials';
import { WORK_COLORS } from '../status';
import { voidsIn } from './slabs';
import { draftCorners, slabKind } from './slabTool';

const LINE = '#475569', VOID_FILL = '#ffffff';
/** Above this height a slab hangs over the storey: the plan shows what is under it, and its edge dashed. */
export const OVERHEAD = 100;
const screen = (cs: CanvasState, ring: readonly Point[]): Point[] => ring.map(p => ({ x: (p.x - cs.camX) * cs.zoom + cs.width / 2, y: (p.y - cs.camY) * cs.zoom + cs.height / 2 }));
function trace(ctx: CanvasRenderingContext2D, ring: readonly Point[]) {
  ring.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath();
}
/** The two diagonals that mark an opening, inside its outline. */
function cross(ctx: CanvasRenderingContext2D, ring: readonly Point[]) {
  const xs = ring.map(p => p.x), ys = ring.map(p => p.y), [a, b, c, d] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  ctx.save(); ctx.beginPath(); trace(ctx, ring); ctx.clip();
  ctx.beginPath(); ctx.moveTo(a, c); ctx.lineTo(b, d); ctx.moveTo(b, c); ctx.lineTo(a, d); ctx.stroke();
  ctx.restore();
}

/** Slabs and voids on a plan, lowest first. `finish`, on screen and in print, paints the floor finish of a screen outline, as for a room. */
export function drawSlabs(cs: CanvasState, floor: Pick<Floor, 'slabs'>, finish?: (texture: string, ring: Point[]) => void): void {
  const slabs = floor.slabs;
  if (!slabs?.length) return;
  const { ctx } = cs, solid = slabs.filter(slab => slab.kind !== 'void').sort((a, b) => a.z - b.z);
  for (const slab of solid) {
    const ring = screen(cs, slab.points), over = slab.z >= OVERHEAD, xs = ring.map(p => p.x), ys = ring.map(p => p.y);
    ctx.save();
    for (const opening of voidsIn(slab, slabs)) {
      ctx.beginPath(); ctx.rect(Math.min(...xs) - 9, Math.min(...ys) - 9, Math.max(...xs) - Math.min(...xs) + 18, Math.max(...ys) - Math.min(...ys) + 18);
      trace(ctx, screen(cs, opening.points)); ctx.clip('evenodd');
    }
    ctx.beginPath(); trace(ctx, ring);
    ctx.fillStyle = slab.work ? WORK_COLORS[slab.work].fill : getMaterial(slab.texture ?? 'concrete').color;
    ctx.globalAlpha = slab.work ? 0.3 : over ? 0.45 : 0.8; ctx.fill(); ctx.globalAlpha = 1;
    if (slab.texture) finish?.(slab.texture, ring);
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = slab.work ? WORK_COLORS[slab.work].stroke : LINE; ctx.lineWidth = 1.5;
    if (over || slab.work === 'demolish') ctx.setLineDash([8, 5]);
    ctx.beginPath(); trace(ctx, ring); ctx.stroke();
    ctx.restore();
  }
  for (const opening of slabs.filter(slab => slab.kind === 'void')) {
    const ring = screen(cs, opening.points);
    ctx.save();
    ctx.beginPath(); trace(ctx, ring);
    if (opening.z < OVERHEAD) { ctx.fillStyle = VOID_FILL; ctx.fill(); }
    if (opening.work) { ctx.globalAlpha = 0.25; ctx.fillStyle = WORK_COLORS[opening.work].fill; ctx.fill(); ctx.globalAlpha = 1; }
    ctx.strokeStyle = opening.work ? WORK_COLORS[opening.work].stroke : LINE; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.lineWidth = 1; cross(ctx, ring);
    ctx.restore();
  }
}

/** The selected slab: its outline, its corners, and a small dot in the middle of each side to add one. */
export function drawSlabHandles(ed: Editor2D): void {
  const slab: Slab | undefined = ed.currentFloor?.slabs?.find(item => item.id === ed.currentSelectedId);
  if (!slab) return;
  const { ctx } = ed, ring = screen(ed.getCS(), slab.points);
  ctx.save();
  ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2.5; ctx.beginPath(); trace(ctx, ring); ctx.stroke();
  const dot = (p: Point, r: number) => { ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); };
  ctx.lineWidth = 1.5;
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; ctx.fillStyle = '#bfdbfe'; dot({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, 3.5); });
  ctx.lineWidth = 2; ctx.fillStyle = '#ffffff';
  for (const p of ring) dot(p, 5);
  ctx.restore();
}

/** What is drawn so far, filled as it will be. The side being drawn is the wall tool's own preview. */
export function drawSlabDraft(ed: Editor2D): void {
  const points = draftCorners(ed);
  if (points.length < 2) return;
  const { ctx } = ed, ring = screen(ed.getCS(), points), opening = get(slabKind) === 'void';
  ctx.save();
  if (points.length > 2) { ctx.beginPath(); trace(ctx, ring); ctx.fillStyle = opening ? 'rgba(148, 163, 184, 0.25)' : 'rgba(59, 130, 246, 0.15)'; ctx.fill(); }
  ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2.5; ctx.beginPath();
  ring.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke();
  ctx.restore();
}

/** The same for the SVG export, in plain shapes. */
export function slabsSvg(slabs: readonly Slab[] | undefined, at: (p: Point) => Point): string {
  return [...slabs ?? []].sort((a, b) => Number(a.kind === 'void') - Number(b.kind === 'void') || a.z - b.z).map(slab => {
    const ring = slab.points.map(at), points = ring.map(p => `${p.x},${p.y}`).join(' '), opening = slab.kind === 'void', color = slab.work ? WORK_COLORS[slab.work] : null;
    const fill = opening ? VOID_FILL : color?.fill ?? getMaterial(slab.texture ?? 'concrete').color, dash = slab.work === 'demolish' || (!opening && slab.z >= OVERHEAD) ? ' stroke-dasharray="8 5"' : '';
    return `  <polygon data-slab="${slab.kind}" points="${points}" fill="${fill}" fill-opacity="${opening ? 1 : 0.35}" stroke="${color?.stroke ?? LINE}" stroke-width="1.5"${dash}/>\n`;
  }).join('');
}
