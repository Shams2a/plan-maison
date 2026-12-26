import { PIPE_COLORS } from '../pipes/pipes';
import { WORK_COLORS, type WorkStatus } from '../status';
import type { SeenFace, SectionDrawing, UZ } from './section';

/** The drawing as plain shapes, for the screen, an image and a PDF alike. Positions are the section's centimetres. */
export type Shape =
  | { type: 'path'; points: UZ[]; closed?: boolean; fill?: string; stroke?: string; width?: number; dash?: number[]; opacity?: number }
  | { type: 'circle'; at: UZ; radius: number; fill?: string; stroke?: string; width?: number }
  | { type: 'text'; at: UZ; text: string; size: number; anchor: 'start' | 'middle' | 'end'; color: string; bold?: boolean; /** Read from the right, bottom to top. */ upright?: boolean };
export interface Measures { length: (cm: number) => string; level: (cm: number) => string }
export interface Sheet { shapes: Shape[]; box: { left: number; right: number; bottom: number; top: number } }

const INK = '#1f2937', DIM = '#475569';
const PALE: Record<WorkStatus, string> = { demolish: '#fef3c7', new: '#fee2e2' };
const SEEN: Record<SeenFace['kind'], { fill: string; stroke: string }> = {
  wall: { fill: '#f1f3f5', stroke: '#9aa3af' }, slab: { fill: '#f1f3f5', stroke: '#9aa3af' }, column: { fill: '#e2e6ea', stroke: '#7b8491' },
  stair: { fill: '#efe7da', stroke: '#a08c6c' }, furniture: { fill: '#ffffff', stroke: '#b3bac4' }, roof: { fill: '#ead9cf', stroke: '#a88874' },
  door: { fill: '#e6dccb', stroke: '#8d7f68' }, window: { fill: '#dcecfb', stroke: '#6f96bd' },
};

/**
 * `mm` is how many centimetres of the house one millimetre of the drawing stands for: lines and letters keep
 * their size on paper at every scale. `length` and `level` write a measure and a height from the ground in the user's units.
 */
export function sectionSheet(drawing: SectionDrawing, mm: number, { length, level: height }: Measures): Sheet {
  const shapes: Shape[] = [], { bounds, extent } = drawing, size = 2.5 * mm;
  const path = (points: UZ[], look: Omit<Extract<Shape, { type: 'path' }>, 'type' | 'points'>) => shapes.push({ type: 'path', points, ...look });
  const text = (u: number, z: number, value: string, look: { anchor?: 'start' | 'middle' | 'end'; bold?: boolean; upright?: boolean; size?: number; color?: string } = {}) =>
    shapes.push({ type: 'text', at: { u, z }, text: value, size, anchor: 'middle', color: DIM, ...look });
  /** Letters are about half as wide as they are high. */
  const wide = (value: string) => value.length * size * 0.55;

  for (const { kind, points, facet, work } of drawing.seen) {
    const look = SEEN[kind], fill = work ? PALE[work] : look.fill;
    path(points, { closed: true, fill, stroke: facet ? fill : work ? WORK_COLORS[work].stroke : look.stroke, width: 0.13 * mm });
  }
  // From beside the house, the pipes inside are nobody's concern.
  for (const { fluid, diameter, points, hidden, work } of drawing.pipes) if (points.length > 1 && (extent || !hidden)) {
    const width = Math.max(0.5 * mm, diameter / 10);
    if (work && !hidden) path(points, { stroke: WORK_COLORS[work].fill, width: width + 0.8 * mm, opacity: 0.4 });
    path(points, { stroke: PIPE_COLORS[fluid], width: hidden ? 0.35 * mm : width, ...hidden ? { dash: [1.2 * mm, mm], opacity: 0.6 } : work === 'demolish' && { dash: [2 * mm, mm] } });
  }
  for (const points of drawing.ceilings) path(points, { stroke: INK, width: 0.2 * mm });
  for (const { kind, from, to, bottom, top, along, work } of drawing.openings) {
    const color = work ? WORK_COLORS[work].stroke : INK, ring = [{ u: from, z: bottom }, { u: to, z: bottom }, { u: to, z: top }, { u: from, z: top }];
    path(ring, { closed: true, stroke: color, width: 0.18 * mm, ...work && { fill: PALE[work] } });
    if (kind === 'window' && !along) path([{ u: (from + to) / 2, z: bottom }, { u: (from + to) / 2, z: top }], { stroke: '#3b82f6', width: 0.35 * mm });
  }
  // Furniture and stairs first: a floor or a wall that is cut always shows whole.
  for (const { kind, points, work } of [...drawing.cut].sort((a, b) => rank(a.kind) - rank(b.kind))) {
    if (kind === 'furniture') path(points, { closed: true, fill: '#ffffff', stroke: '#7b8491', width: 0.25 * mm });
    // What a roof is made of is not in the file: its outline alone, not a solid mass.
    else if (kind === 'roof') path(points, { closed: true, fill: work ? PALE[work] : '#ffffff', stroke: work ? WORK_COLORS[work].stroke : INK, width: 0.7 * mm });
    else { const fill = work ? WORK_COLORS[work].fill : INK; path(points, { closed: true, fill, stroke: work ? WORK_COLORS[work].stroke : fill, width: 0.1 * mm }); }
  }
  for (const { fluid, diameter, points, work } of drawing.pipes) if (points.length === 1) {
    shapes.push({ type: 'circle', at: points[0], radius: Math.max(0.8 * mm, diameter / 20), fill: '#ffffff', stroke: work ? WORK_COLORS[work].fill : PIPE_COLORS[fluid], width: 0.5 * mm });
  }

  const box = { ...bounds };
  if (extent) {
    // The ground, on both sides of the house.
    for (const [from, to] of [[bounds.left - 12 * mm, extent.left], [extent.right, bounds.right + 12 * mm]]) path([{ u: from, z: 0 }, { u: to, z: 0 }], { stroke: INK, width: 0.5 * mm });
  } else path([{ u: bounds.left - 12 * mm, z: 0 }, { u: bounds.right + 12 * mm, z: 0 }], { stroke: INK, width: 0.5 * mm });

  for (const room of drawing.rooms) {
    const middle = (room.from + room.to) / 2, space = room.to - room.from, tall = room.ceiling === undefined ? undefined : length(room.ceiling - room.floor);
    const centre = room.floor + (room.ceiling === undefined ? 130 : (room.ceiling - room.floor) * 0.55);
    if (wide(room.name) < space - 8 * mm) text(middle, centre, room.name, { bold: true, color: INK });
    if (tall && space > 9 * mm) {
      const u = room.from + 4 * mm;
      dimension({ u, z: room.floor }, { u, z: room.ceiling! }, tall);
    }
  }
  // Clear widths of the lowest storey that is cut, and the whole width under them.
  let under = bounds.bottom - 7 * mm;
  const lowest = Math.min(...drawing.rooms.map(room => room.level)), chain = drawing.rooms.filter(room => room.level === lowest && wide(length(room.to - room.from)) < room.to - room.from);
  for (const room of chain) dimension({ u: room.from, z: under }, { u: room.to, z: under }, length(room.to - room.from));
  if (chain.length) under -= 6 * mm;
  const facade = drawing.seen.filter(({ kind }) => kind === 'wall').flatMap(({ points }) => points.map(p => p.u));
  const whole = extent ?? (facade.length ? { left: Math.min(...facade), right: Math.max(...facade) } : bounds);
  if (drawing.seen.length || drawing.cut.length) dimension({ u: whole.left, z: under }, { u: whole.right, z: under }, length(whole.right - whole.left));

  // Heights from the ground, on the right. Marks that would run into each other are left out.
  let last = -Infinity;
  const edge = bounds.right + 6 * mm;
  for (const level of drawing.levels) {
    if (level - last < size * 1.3) continue;
    last = level;
    path([{ u: edge, z: level }, { u: edge + 12 * mm, z: level }], { stroke: DIM, width: 0.18 * mm });
    path([{ u: edge + 2 * mm, z: level }, { u: edge + 1 * mm, z: level + 1.6 * mm }, { u: edge + 3 * mm, z: level + 1.6 * mm }], { closed: true, fill: DIM });
    text(edge + 4 * mm, level + 1.8 * mm, height(level), { anchor: 'start' });
  }
  box.left -= 13 * mm; box.right += 26 * mm; box.top += 5 * mm; box.bottom = under - 5 * mm;
  return { shapes, box };

  function dimension(a: UZ, b: UZ, label: string) {
    const upright = a.u === b.u, tick = 1.1 * mm;
    path([a, b], { stroke: DIM, width: 0.18 * mm });
    for (const p of [a, b]) path([{ u: p.u - tick, z: p.z - tick }, { u: p.u + tick, z: p.z + tick }], { stroke: DIM, width: 0.3 * mm });
    if (upright) text(a.u - 1.7 * mm, (a.z + b.z) / 2, label, { upright: true }); else text((a.u + b.u) / 2, a.z + 1.7 * mm, label);
  }
}
const rank = (kind: string) => ['furniture', 'stair', 'roof'].indexOf(kind) + 1 || 9;

const escape = (value: string) => value.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const round = (value: number) => Math.round(value * 100) / 100;

/** The shapes as the inside of an SVG whose units are centimetres. */
export function sheetSvg({ shapes, box }: Sheet): { viewBox: string; width: number; height: number; inner: string } {
  const x = (u: number) => round(u - box.left), y = (z: number) => round(box.top - z), look = (name: string, value: string | number | undefined) => value === undefined ? '' : ` ${name}="${value}"`;
  const inner = shapes.map(shape => {
    if (shape.type === 'path') return `<path d="${shape.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.u)} ${y(p.z)}`).join('')}${shape.closed ? 'Z' : ''}" fill="${shape.fill ?? 'none'}"${look('stroke', shape.stroke)}${look('stroke-width', shape.width && round(shape.width))}${look('stroke-dasharray', shape.dash?.map(round).join(' '))}${look('opacity', shape.opacity)} stroke-linejoin="round"/>`;
    if (shape.type === 'circle') return `<circle cx="${x(shape.at.u)}" cy="${y(shape.at.z)}" r="${round(shape.radius)}" fill="${shape.fill ?? 'none'}"${look('stroke', shape.stroke)}${look('stroke-width', shape.width && round(shape.width))}/>`;
    const at = `${x(shape.at.u)} ${y(shape.at.z)}`;
    return `<text transform="translate(${at})${shape.upright ? ' rotate(-90)' : ''}" dy="0.35em" font-family="Helvetica, Arial, sans-serif" font-size="${round(shape.size)}"${shape.bold ? ' font-weight="bold"' : ''} text-anchor="${shape.anchor}" fill="${shape.color}">${escape(shape.text)}</text>`;
  }).join('');
  const width = round(box.right - box.left), height = round(box.top - box.bottom);
  return { viewBox: `0 0 ${width} ${height}`, width, height, inner };
}
