import { get } from 'svelte/store';
import type { PlanRoof, Point, RoofEdge } from '$lib/models/types';
import { beginUndoGroup, endUndoGroup } from '$lib/stores/project';
import type { Editor2D } from '$lib/utils/editor2d/context';
import { w } from '../messages';
import { roofShell } from './planRoof';
import { chosenRoof, roofDraft, roofOpen, setRoofEdges, setRoofPlan } from './roofTool';

/** The roof being set, on the plan: its edges by what stands there, its ridge, its hips and its valleys. */
const EDGE_COLOR: Record<RoofEdge, string> = { eave: '#2563eb', gable: '#c2410c', wall: '#475569' };
const NEXT: Record<RoofEdge, RoofEdge> = { eave: 'gable', gable: 'wall', wall: 'eave' };
const REACH_PX = 9;

const shownHere = (ed: Editor2D) => {
  const item = get(roofOpen) && !get(roofDraft) ? get(chosenRoof) : null;
  return item && item.floor.id === ed.currentFloor?.id ? item : null;
};
const sideOf = (roof: PlanRoof, i: number): [Point, Point] => [roof.points[i], roof.points[(i + 1) % roof.points.length]];

export function drawRoofPlan(ed: Editor2D): void {
  const item = shownHere(ed);
  if (!item) return;
  const { ctx } = ed, { roof } = item, shell = roofShell(roof), at = (p: Point) => ed.worldToScreen(p.x, p.y);
  const line = (a: Point, b: Point) => { const [p, q] = [at(a), at(b)]; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); };
  ctx.save();
  ctx.fillStyle = 'rgba(154, 107, 88, 0.16)';
  for (const { ring } of shell.pieces) { ctx.beginPath(); ring.forEach((p, i) => { const q = at(p); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }); ctx.closePath(); ctx.fill(); }
  ctx.strokeStyle = '#7c5546'; ctx.lineWidth = 2;
  for (const [a, b] of shell.folds) line(a, b);
  ctx.font = '600 12px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  roof.points.forEach((_, i) => {
    const [a, b] = sideOf(roof, i), kind = roof.edges[i];
    ctx.strokeStyle = EDGE_COLOR[kind]; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.setLineDash(kind === 'gable' ? [10, 8] : []);
    line(a, b); ctx.setLineDash([]);
    const text = get(w)(`edge_${kind}`), wide = ctx.measureText(text).width + 14, [p, q] = [at(a), at(b)], middle = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    if (Math.hypot(q.x - p.x, q.y - p.y) < 24) return;
    ctx.fillStyle = EDGE_COLOR[kind]; ctx.beginPath(); ctx.roundRect(middle.x - wide / 2, middle.y - 10, wide, 20, 10); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillText(text, middle.x, middle.y + 0.5);
  });
  ctx.restore();
}

function edgeAt(ed: Editor2D, roof: PlanRoof, p: Point): number {
  const at = ed.worldToScreen(p.x, p.y);
  let best = -1, gap = REACH_PX;
  roof.points.forEach((_, i) => {
    const [a, b] = sideOf(roof, i).map(q => ed.worldToScreen(q.x, q.y)), dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy) || 1;
    const along = Math.min(length, Math.max(0, ((at.x - a.x) * dx + (at.y - a.y) * dy) / length)), off = Math.hypot(at.x - a.x - dx / length * along, at.y - a.y - dy / length * along);
    // The label counts as its edge.
    const label = Math.abs(at.x - (a.x + b.x) / 2) < 50 && Math.abs(at.y - (a.y + b.y) / 2) < 11 && length >= 24 ? 1 : off;
    if (label < gap) { gap = label; best = i; }
  });
  return best;
}

/** The outline with one side moved `by` cm outwards along its own normal; its neighbours get longer or shorter. */
function moved(roof: PlanRoof, i: number, travel: Point): Point[] {
  const n = roof.points.length, [a, b] = sideOf(roof, i), before = roof.points[(i + n - 1) % n], after = roof.points[(i + 2) % n], length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const normal = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length }, by = Math.round(travel.x * normal.x + travel.y * normal.y);
  const along = (from: Point, to: Point): Point => {
    const d = { x: to.x - from.x, y: to.y - from.y }, reach = d.x * normal.x + d.y * normal.y;
    return Math.abs(reach) < 1e-3 ? { x: to.x + normal.x * by, y: to.y + normal.y * by } : { x: to.x + d.x * by / reach, y: to.y + d.y * by / reach };
  };
  const next = [...roof.points];
  next[i] = along(before, a); next[(i + 1) % n] = along(after, b);
  return next.map(({ x, y }) => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }));
}
/** Moved past its neighbour, a side would turn the outline inside out. */
const sound = (points: Point[], roof: PlanRoof) => points.every((p, i) => {
  const q = points[(i + 1) % points.length], a = roof.points[i], b = roof.points[(i + 1) % points.length];
  return (q.x - p.x) * (b.x - a.x) + (q.y - p.y) * (b.y - a.y) > 0 && Math.hypot(q.x - p.x, q.y - p.y) > 10;
});

/** A press on an edge of the roof: a click changes what it is, a drag moves it. */
export function pressRoofEdge(ed: Editor2D, e: MouseEvent, p: Point): boolean {
  const item = shownHere(ed), index = item ? edgeAt(ed, item.roof, p) : -1;
  if (!item || index < 0) return false;
  const { roof } = item;
  let moving = false;
  const move = (event: MouseEvent) => {
    const travel = { x: (event.clientX - e.clientX) / ed.zoom, y: (event.clientY - e.clientY) / ed.zoom };
    if (!moving) {
      if (Math.hypot(travel.x, travel.y) * ed.zoom < 4) return;
      moving = true; beginUndoGroup();
    }
    const points = moved(roof, index, travel), now = get(chosenRoof);
    if (now && sound(points, roof)) setRoofPlan(now, { points });
    ed.markDirty();
  };
  const end = () => {
    window.removeEventListener('mousemove', move, true); window.removeEventListener('mouseup', end, true); window.removeEventListener('blur', end);
    if (moving) endUndoGroup('Changed roof');
    else setRoofEdges(item, roof.edges.map((edge, i) => i === index ? NEXT[edge] : edge));
    ed.markDirty();
  };
  window.addEventListener('mousemove', move, true); window.addEventListener('mouseup', end, true); window.addEventListener('blur', end);
  return true;
}
