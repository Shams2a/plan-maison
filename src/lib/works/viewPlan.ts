import type { Floor, Project, Wall } from '$lib/models/types';
import { PIPE_COLORS } from './pipes/pipes';
import { openingWork } from './status';

export interface PlanRegion { x: number; y: number; width: number; height: number }
export interface PlanPicture {
  mediaType: 'image/png' | 'image/jpeg'; data: string; width: number; height: number;
  /** Plan centimetres of the picture's top left corner, and the centimetres one pixel covers. */
  originX: number; originY: number; cmPerPixel: number; hasBackground: boolean;
}

const LONGEST_SIDE = 1568;
const COLORS = { existing: '#1d4ed8', demolish: '#d97706', new: '#dc2626' };

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The background image could not be read.'));
    image.src = url;
  });
}

/** What the picture has to cover: the imported sheet and every wall, with a margin. */
export function planBounds(floor: Pick<Floor, 'walls' | 'backgroundImage' | 'pipes' | 'slabs'>, size?: { width: number; height: number }): PlanRegion {
  const xs: number[] = [], ys: number[] = [], bg = floor.backgroundImage;
  for (const wall of floor.walls) for (const point of [wall.start, wall.end]) { xs.push(point.x); ys.push(point.y); }
  for (const point of (floor.slabs ?? []).flatMap(slab => slab.points)) { xs.push(point.x); ys.push(point.y); }
  for (const pipe of floor.pipes ?? []) for (const point of pipe.points) { xs.push(point.x); ys.push(point.y); }
  if (bg && size) {
    const a = bg.rotation * Math.PI / 180, w = size.width * bg.scale, h = size.height * bg.scale;
    const halfX = (Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2, halfY = (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2;
    xs.push(bg.position.x - halfX, bg.position.x + halfX); ys.push(bg.position.y - halfY, bg.position.y + halfY);
  }
  if (!xs.length) return { x: 0, y: 0, width: 1000, height: 1000 };
  const margin = 50, left = Math.min(...xs) - margin, top = Math.min(...ys) - margin;
  return { x: left, y: top, width: Math.max(...xs) + margin - left, height: Math.max(...ys) + margin - top };
}

/** A picture of one floor for an agent: the imported sheet with the drawn walls and openings over it. */
export async function drawPlanPicture(project: Project, floorId?: string, region?: PlanRegion, show: { grid?: boolean; drawing?: boolean } = {}): Promise<PlanPicture> {
  const floor = project.floors.find(f => f.id === (floorId ?? project.activeFloorId));
  if (!floor) throw new Error(`No floor "${floorId}".`);
  if (region && !(region.width > 0 && region.height > 0 && Number.isFinite(region.x) && Number.isFinite(region.y))) throw new Error('"region" needs x, y and a positive width and height, in centimetres.');
  const bg = floor.backgroundImage, image = bg ? await loadImage(bg.dataUrl) : null;
  const area = region ?? planBounds(floor, image ? { width: image.naturalWidth, height: image.naturalHeight } : undefined);
  const zoom = LONGEST_SIDE / Math.max(area.width, area.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(area.width * zoom)); canvas.height = Math.max(1, Math.round(area.height * zoom));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The plan could not be drawn.');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(zoom, 0, 0, zoom, -area.x * zoom, -area.y * zoom);
  if (bg && image) {
    ctx.save();
    ctx.translate(bg.position.x, bg.position.y); ctx.rotate(bg.rotation * Math.PI / 180);
    const w = image.naturalWidth * bg.scale, h = image.naturalHeight * bg.scale;
    ctx.drawImage(image, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
  if (show.drawing !== false) {
    const along = (wall: Wall, t: number) => ({ x: wall.start.x + (wall.end.x - wall.start.x) * t, y: wall.start.y + (wall.end.y - wall.start.y) * t });
    ctx.globalAlpha = image ? 0.55 : 1;
    for (const wall of floor.walls) {
      ctx.strokeStyle = COLORS[wall.work ?? 'existing']; ctx.lineWidth = Math.max(wall.thickness, 3 / zoom);
      ctx.beginPath(); ctx.moveTo(wall.start.x, wall.start.y);
      if (wall.curvePoint) ctx.quadraticCurveTo(wall.curvePoint.x, wall.curvePoint.y, wall.end.x, wall.end.y); else ctx.lineTo(wall.end.x, wall.end.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const [openings, color] of [[floor.doors, '#16a34a'], [floor.windows, '#0891b2']] as const) for (const opening of openings) {
      const wall = floor.walls.find(w => w.id === opening.wallId);
      if (!wall) continue;
      const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1, half = opening.width / 2 / length;
      const from = along(wall, opening.position - half), to = along(wall, opening.position + half);
      ctx.strokeStyle = openingWork(opening, new Map([[wall.id, wall]])) === 'demolish' ? COLORS.demolish : color; ctx.lineWidth = Math.max(wall.thickness * 0.6, 4 / zoom);
      ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
    }
    for (const slab of floor.slabs ?? []) {
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 2 / zoom; ctx.setLineDash(slab.kind === 'void' ? [4 / zoom, 4 / zoom] : []);
      ctx.beginPath(); slab.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.stroke();
    }
    for (const pipe of floor.pipes ?? []) {
      ctx.strokeStyle = PIPE_COLORS[pipe.fluid]; ctx.lineWidth = Math.max(pipe.diameter / 10, 3 / zoom);
      ctx.setLineDash(pipe.work === 'demolish' ? [10 / zoom, 6 / zoom] : []);
      ctx.beginPath(); pipe.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke();
      ctx.setLineDash([]);
      pipe.points.forEach((p, i) => { const q = pipe.points[i - 1]; if (q && Math.hypot(p.x - q.x, p.y - q.y) < 0.01) { ctx.beginPath(); ctx.arc(p.x, p.y, 8 / zoom, 0, Math.PI * 2); ctx.stroke(); } });
    }
  }
  if (show.grid) drawGrid(ctx, area, zoom);
  const mediaType = image ? 'image/jpeg' : 'image/png';
  const data = canvas.toDataURL(mediaType, 0.85).split(',')[1];
  return { mediaType, data, width: canvas.width, height: canvas.height, originX: area.x, originY: area.y, cmPerPixel: 1 / zoom, hasBackground: !!image };
}

/** Lines every metre, or wider on a large area, with their centimetres along the edges: positions are read off them. */
function drawGrid(ctx: CanvasRenderingContext2D, area: PlanRegion, zoom: number) {
  const step = [10, 20, 50, 100, 200, 500, 1000, 2000].find(s => s * zoom >= 70) ?? 5000;
  ctx.save();
  ctx.font = `${11 / zoom}px sans-serif`; ctx.textBaseline = 'top';
  const label = (text: string, x: number, y: number) => { const w = ctx.measureText(text).width; ctx.globalAlpha = 0.85; ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w + 4 / zoom, 13 / zoom); ctx.globalAlpha = 1; ctx.fillStyle = '#a21caf'; ctx.fillText(text, x + 2 / zoom, y + 1 / zoom); };
  ctx.strokeStyle = '#c026d3'; ctx.lineWidth = 1 / zoom;
  const lines = (from: number, size: number) => { const out: number[] = []; for (let v = Math.ceil(from / step) * step; v <= from + size; v += step) out.push(v); return out; };
  const xs = lines(area.x, area.width), ys = lines(area.y, area.height);
  ctx.globalAlpha = 0.35; ctx.beginPath();
  for (const x of xs) { ctx.moveTo(x, area.y); ctx.lineTo(x, area.y + area.height); }
  for (const y of ys) { ctx.moveTo(area.x, y); ctx.lineTo(area.x + area.width, y); }
  ctx.stroke();
  for (const x of xs) { label(String(x), x, area.y); label(String(x), x, area.y + area.height - 13 / zoom); }
  for (const y of ys) { label(String(y), area.x, y); label(String(y), area.x + area.width - 40 / zoom, y); }
  ctx.restore();
}
