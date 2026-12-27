import { PIPE_COLORS } from '../pipes/pipes';
import { WORK_COLORS, type WorkStatus } from '../status';
import { LOW_HEADROOM, type SeenFace, type SectionDrawing, type UZ } from './section';
import type { PipeLabel, PipeTable } from './sectionPipes';

/** The drawing as plain shapes, for the screen, an image and a PDF alike. Positions are the section's centimetres. */
/** `id` is the element of the plan that a shape stands for. */
export type Shape = { id?: string } & (
  | { type: 'path'; points: UZ[]; closed?: boolean; fill?: string; stroke?: string; width?: number; dash?: number[]; opacity?: number }
  | { type: 'circle'; at: UZ; radius: number; fill?: string; stroke?: string; width?: number }
  | { type: 'text'; at: UZ; text: string; size: number; anchor: 'start' | 'middle' | 'end'; color: string; bold?: boolean; /** Read from the right, bottom to top. */ upright?: boolean });
export interface Measures { length: (cm: number) => string; level: (cm: number) => string }
/** What the section says about the plumbing. */
export interface SheetPipes { labels: PipeLabel[]; fixture: (catalogId: string) => string }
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
export function sectionSheet(drawing: SectionDrawing, mm: number, { length, level: height }: Measures, plumbing?: SheetPipes): Sheet {
  const shapes: Shape[] = [], { bounds, extent } = drawing, size = 2.5 * mm;
  const path = (points: UZ[], look: Omit<Extract<Shape, { type: 'path' }>, 'type' | 'points'>) => shapes.push({ type: 'path', points, ...look });
  const text = (u: number, z: number, value: string, look: { anchor?: 'start' | 'middle' | 'end'; bold?: boolean; upright?: boolean; size?: number; color?: string; id?: string } = {}) =>
    shapes.push({ type: 'text', at: { u, z }, text: value, size, anchor: 'middle', color: DIM, ...look });
  /** Letters are about half as wide as they are high. */
  const wide = (value: string, letters = size) => value.length * letters * 0.55;
  const boxOf = (points: readonly UZ[]): Rect => ({ left: Math.min(...points.map(p => p.u)), right: Math.max(...points.map(p => p.u)), bottom: Math.min(...points.map(p => p.z)), top: Math.max(...points.map(p => p.z)) });
  /** What letters keep clear of. */
  const taken: Rect[] = [...drawing.cut.filter(piece => piece.kind !== 'roof'), ...drawing.seen.filter(({ kind }) => kind === 'door' || kind === 'window' || kind === 'stair' || kind === 'furniture')].map(piece => ({ ...boxOf(piece.points), light: piece.kind === 'door' || piece.kind === 'window' }));
  for (const { from, to, bottom, top } of drawing.openings) taken.push({ left: from, right: to, bottom, top });
  const runs = drawing.pipes.flatMap(({ points }) => points.length > 1 ? points.slice(1).map((p, i) => boxOf([points[i], p])) : [boxOf(points)]).map(run => grown(run, 0.6 * mm));
  const labels: Shape[] = [];
  /** The place that covers the least, and of those the first. */
  const best = (places: Rect[], others: readonly Rect[]) => {
    let found = places[0], cost = Infinity;
    for (const place of places) {
      const over = others.reduce((sum, other) => sum + shared(place, other) * (other.light ? 0.1 : 1), 0);
      if (over < cost - 1e-6) { cost = over; found = place; }
      if (!over) break;
    }
    return { place: found, over: cost };
  };

  for (const { kind, id, points, facet, work } of drawing.seen) {
    const look = SEEN[kind], fill = work ? PALE[work] : look.fill;
    path(points, { id, closed: true, fill, stroke: facet ? fill : work ? WORK_COLORS[work].stroke : look.stroke, width: 0.13 * mm });
  }
  for (const { id, fluid, diameter, points, hidden, work } of drawing.pipes) if (points.length > 1) {
    const width = Math.max(0.5 * mm, diameter / 10);
    if (work && !hidden) path(points, { stroke: WORK_COLORS[work].fill, width: width + 0.8 * mm, opacity: 0.4 });
    path(points, { id, stroke: PIPE_COLORS[fluid], width: hidden ? 0.35 * mm : width, ...hidden ? { dash: [1.2 * mm, mm], opacity: 0.6 } : work === 'demolish' && { dash: [2 * mm, mm] } });
  }
  for (const points of drawing.ceilings) path(points, { stroke: INK, width: 0.2 * mm });
  for (const { kind, id, from, to, bottom, top, along, work } of drawing.openings) {
    const color = work ? WORK_COLORS[work].stroke : INK, ring = [{ u: from, z: bottom }, { u: to, z: bottom }, { u: to, z: top }, { u: from, z: top }];
    path(ring, { id, closed: true, stroke: color, width: 0.18 * mm, ...work && { fill: PALE[work] } });
    if (kind === 'window' && !along) path([{ u: (from + to) / 2, z: bottom }, { u: (from + to) / 2, z: top }], { stroke: '#3b82f6', width: 0.35 * mm });
  }
  // Furniture and stairs first: a floor or a wall that is cut always shows whole.
  for (const { kind, id, points, work } of [...drawing.cut].sort((a, b) => rank(a.kind) - rank(b.kind))) {
    if (kind === 'furniture') path(points, { id, closed: true, fill: '#ffffff', stroke: '#7b8491', width: 0.25 * mm });
    // What a roof is made of is not in the file: its outline alone, not a solid mass.
    else if (kind === 'roof') path(points, { id, closed: true, fill: work ? PALE[work] : '#ffffff', stroke: work ? WORK_COLORS[work].stroke : INK, width: 0.7 * mm });
    else { const fill = work ? WORK_COLORS[work].fill : INK; path(points, { id, closed: true, fill, stroke: work ? WORK_COLORS[work].stroke : fill, width: 0.1 * mm }); }
  }
  for (const { id, fluid, diameter, points, work } of drawing.pipes) if (points.length === 1) {
    shapes.push({ type: 'circle', id, at: points[0], radius: Math.max(0.8 * mm, diameter / 20), fill: '#ffffff', stroke: work ? WORK_COLORS[work].fill : PIPE_COLORS[fluid], width: 0.5 * mm });
  }

  const box = { ...bounds };
  for (const { floor, low, high } of drawing.headroom) {
    for (const zone of low) path(zone, { closed: true, fill: '#f59e0b', opacity: 0.22 });
    for (const zone of low) {
      const { left, right, top } = boxOf(zone), value = `< ${height(LOW_HEADROOM).replace('+', '')}`;
      if (right - left > wide(value) + mm) { text((left + right) / 2, floor + size * 0.6, value, { color: '#92400e' }); taken.push({ left, right, bottom: floor, top }); }
    }
    if (high && high.height > 4 * mm) {
      dimension({ u: high.u, z: floor }, { u: high.u, z: floor + high.height }, length(high.height));
      taken.push({ left: high.u - 3.4 * mm, right: high.u + 1.2 * mm, bottom: floor, top: floor + high.height });
    }
  }
  if (extent) {
    // The ground, on both sides of the house.
    for (const [from, to] of [[bounds.left - 12 * mm, extent.left], [extent.right, bounds.right + 12 * mm]]) path([{ u: from, z: 0 }, { u: to, z: 0 }], { stroke: INK, width: 0.5 * mm });
  } else path([{ u: bounds.left - 12 * mm, z: 0 }, { u: bounds.right + 12 * mm, z: 0 }], { stroke: INK, width: 0.5 * mm });

  // Heights first: they have their place. Then the pipes, the fixtures, and the rooms where there is space left.
  for (const room of drawing.rooms) {
    if (room.ceiling === undefined || room.to - room.from <= 9 * mm) continue;
    const at = (u: number): Rect => ({ left: u - 3.4 * mm, right: u + 1.2 * mm, bottom: room.floor, top: room.ceiling! });
    const { place } = best([at(room.from + 4 * mm), at(room.to - 2 * mm)], [...taken, ...runs]), u = place.left + 3.4 * mm;
    dimension({ u, z: room.floor }, { u, z: room.ceiling }, length(room.ceiling - room.floor));
    taken.push(place);
  }
  if (plumbing) {
    const left = (id: string) => Math.min(...drawing.pipes.filter(pipe => pipe.id === id).flatMap(pipe => pipe.points.map(p => p.u)));
    for (const label of [...plumbing.labels].sort((a, b) => left(a.id) - left(b.id))) labelPipe(label);
    // All the lines first: none runs over a number.
    shapes.push(...labels);
    for (const item of drawing.fixtures) {
      const name = plumbing.fixture(item.catalogId), middle = (item.from + item.to) / 2, half = wide(name) / 2, tall = size * 1.2;
      const at = (bottom: number, aside = 0): Rect => ({ left: middle + aside - half, right: middle + aside + half, bottom, top: bottom + tall });
      // Inside its own outline, else just over it.
      const inside = 2 * half < item.to - item.from && tall < item.top - item.bottom, others = [...taken.filter(other => !(Math.abs(other.top - item.top) < 0.1 && other.left < middle && other.right > middle)), ...runs];
      const { place } = best([...inside ? [0.75, 0.5, 0.25].map(part => at(item.bottom + (item.top - item.bottom) * part - tall / 2)) : [], ...[0.5, 3.5, 6.5, 9.5, 12.5].flatMap(up => [0, -0.5, 0.5].map(aside => at(item.top + up * mm, aside * half)))], others);
      text((place.left + place.right) / 2, (place.bottom + place.top) / 2, name, { color: INK, id: item.id });
      taken.push(place);
    }
  }
  for (const room of drawing.rooms) {
    const space = room.to - room.from, half = wide(room.name) / 2, tall = (room.ceiling ?? room.floor + 250) - room.floor;
    if (2 * half >= space - 8 * mm) continue;
    const places = [0.55, 0.8, 0.9, 0.68, 0.4, 0.25].flatMap(up => [0.5, 0.35, 0.65, 0.22, 0.78].map(along => ({ u: Math.max(room.from + half + mm, Math.min(room.to - half - mm, room.from + space * along)), z: room.floor + tall * up })))
      .map(({ u, z }): Rect => ({ left: u - half, right: u + half, bottom: z - size * 0.7, top: z + size * 0.7 }));
    const { place } = best(places, [...taken, ...runs]);
    text((place.left + place.right) / 2, (place.bottom + place.top) / 2, room.name, { bold: true, color: INK });
    taken.push(place);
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

  /** The number of a pipe, with its size where there is room, on a line that leads to it. */
  function labelPipe({ id, fluid, number, full }: PipeLabel) {
    const pieces = drawing.pipes.filter(pipe => pipe.id === id);
    if (!pieces.length) return;
    const reach = ({ points }: { points: UZ[] }) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.u - points[i].u, p.z - points[i].z), 0);
    // On what is in view rather than on what is dashed, and on the longest straight part of it.
    const piece = pieces.sort((a, b) => Number(a.hidden) - Number(b.hidden) || reach(b) - reach(a))[0];
    const parts = piece.points.length > 1 ? piece.points.slice(1).map((p, i) => ({ a: piece.points[i], b: p })) : [{ a: piece.points[0], b: piece.points[0] }];
    const long = parts.reduce((x, y) => Math.hypot(y.b.u - y.a.u, y.b.z - y.a.z) > Math.hypot(x.b.u - x.a.u, x.b.z - x.a.z) ? y : x);
    // Not into the storey above.
    const ceiling = drawing.levels.find(level => level > Math.min(long.a.z, long.b.z) + 100) ?? bounds.top;
    const letters = 2.3 * mm, tall = letters * 1.5, others = [...taken, ...runs];
    const options = (value: string) => {
      const half = wide(value, letters) / 2 + 0.8 * mm;
      return [0.5, 0.25, 0.75, 0.1, 0.9].flatMap(t => {
        const p = { u: long.a.u + (long.b.u - long.a.u) * t, z: long.a.z + (long.b.z - long.a.z) * t };
        return [5, 9, 13, 17, 22, 28].flatMap(up => [0, 4, -4, 8, -8, 13, -13].map(aside => {
          const u = p.u + aside * mm, z = p.z + up * mm;
          return { left: u - half, right: u + half, bottom: z - tall / 2, top: z + tall / 2, p, far: up + Math.abs(aside) + Math.abs(t - 0.5) };
        }));
      }).filter(place => place.left > bounds.left - 10 * mm && place.right < bounds.right + 5 * mm && place.top < ceiling).sort((a, b) => a.far - b.far);
    };
    const wideOnes = options(full), whole = wideOnes.length ? best(wideOnes, others) : null, roomy = !!whole && !whole.over, short = options(number);
    if (!roomy && !short.length) return;
    const place = (roomy ? whole.place : best(short, others).place) as Rect & { p: UZ }, { p } = place, u = Math.max(place.left + 0.8 * mm, Math.min(place.right - 0.8 * mm, p.u));
    path([p, { u, z: place.bottom }], { stroke: PIPE_COLORS[fluid], width: 0.15 * mm });
    shapes.push({ type: 'circle', at: p, radius: 0.5 * mm, fill: PIPE_COLORS[fluid] });
    labels.push(
      { type: 'path', points: [{ u: place.left, z: place.bottom }, { u: place.right, z: place.bottom }, { u: place.right, z: place.top }, { u: place.left, z: place.top }], id, closed: true, fill: '#ffffff', stroke: PIPE_COLORS[fluid], width: 0.25 * mm },
      { type: 'text', at: { u: (place.left + place.right) / 2, z: (place.bottom + place.top) / 2 }, text: roomy ? full : number, size: letters, anchor: 'middle', color: INK, bold: true, id });
    taken.push(grown(place, 0.4 * mm));
  }

  function dimension(a: UZ, b: UZ, label: string) {
    const upright = a.u === b.u, tick = 1.1 * mm;
    path([a, b], { stroke: DIM, width: 0.18 * mm });
    for (const p of [a, b]) path([{ u: p.u - tick, z: p.z - tick }, { u: p.u + tick, z: p.z + tick }], { stroke: DIM, width: 0.3 * mm });
    if (upright) text(a.u - 1.7 * mm, (a.z + b.z) / 2, label, { upright: true }); else text((a.u + b.u) / 2, a.z + 1.7 * mm, label);
  }
}
/** `light`: letters may go over it when there is nothing better, as over a window. */
interface Rect { left: number; right: number; bottom: number; top: number; light?: boolean }
const grown = (r: Rect, by: number): Rect => ({ left: r.left - by, right: r.right + by, bottom: r.bottom - by, top: r.top + by });
const shared = (a: Rect, b: Rect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom));

/** The list of the pipes under the drawing, or alone on a page of its own when there is no drawing. */
export function withPipeTable(sheet: Sheet | null, table: PipeTable, mm: number): Sheet {
  if (!table.rows.length) return sheet ?? { shapes: [], box: { left: 0, right: 0, bottom: 0, top: 0 } };
  const size = 2.5 * mm, line = 4.6 * mm, gap = 3 * mm;
  const widths = table.header.map((title, i) => Math.max(title.length, ...table.rows.map(row => row.cells[i].length)) * size * 0.53 + gap + (i ? 0 : 2 * mm));
  const total = widths.reduce((sum, width) => sum + width, 0), notes = Math.max(...table.notes.map(note => note.length)) * size * 0.9 * 0.5;
  const left = sheet ? (sheet.box.left + sheet.box.right - total) / 2 : 0, top = sheet ? sheet.box.bottom : 0, shapes: Shape[] = [...sheet?.shapes ?? []];
  const write = (cells: readonly string[], z: number, look: { bold?: boolean; color: string }) => {
    let u = left + 2 * mm;
    cells.forEach((value, i) => { if (value) shapes.push({ type: 'text', at: { u, z }, text: value, size, anchor: 'start', ...look }); u += widths[i]; });
  };
  let z = top - line / 2;
  write(table.header, z, { bold: true, color: DIM });
  for (const row of table.rows) {
    shapes.push({ type: 'path', points: [{ u: left, z: z - line / 2 }, { u: left + total, z: z - line / 2 }], stroke: '#cbd5e1', width: 0.15 * mm });
    z -= line;
    shapes.push({ type: 'path', points: [{ u: left + 0.5 * mm, z: z - 1.6 * mm }, { u: left + 0.5 * mm, z: z + 1.6 * mm }], stroke: PIPE_COLORS[row.fluid], width: mm });
    write(row.cells, z, { color: INK });
  }
  for (const note of table.notes) { z -= line * 0.9; shapes.push({ type: 'text', at: { u: left, z }, text: note, size: size * 0.9, anchor: 'start', color: DIM }); }
  const box = sheet?.box ?? { left, right: left, bottom: 0, top };
  return { shapes, box: { left: Math.min(box.left, left), right: Math.max(box.right, left + Math.max(total, notes)), top: box.top, bottom: z - 2 * mm } };
}
const rank = (kind: string) => ['furniture', 'stair', 'roof'].indexOf(kind) + 1 || 9;

const escape = (value: string) => value.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const round = (value: number) => Math.round(value * 100) / 100;

/** The shapes as the inside of an SVG whose units are centimetres. `touch` widens thin lines for the pointer, by that many centimetres. */
export function sheetSvg({ shapes, box }: Sheet, touch = 0): { viewBox: string; width: number; height: number; inner: string } {
  const x = (u: number) => round(u - box.left), y = (z: number) => round(box.top - z), look = (name: string, value: string | number | undefined) => value === undefined ? '' : ` ${name}="${value}"`;
  const line = ({ points, closed }: { points: UZ[]; closed?: boolean }) => `${points.map((p, i) => `${i ? 'L' : 'M'}${x(p.u)} ${y(p.z)}`).join('')}${closed ? 'Z' : ''}`;
  const inner = shapes.map(shape => {
    const id = touch && shape.id ? ` data-el="${escape(shape.id)}"` : '';
    if (shape.type === 'path') return `<path d="${line(shape)}" fill="${shape.fill ?? 'none'}"${look('stroke', shape.stroke)}${look('stroke-width', shape.width && round(shape.width))}${look('stroke-dasharray', shape.dash?.map(round).join(' '))}${look('opacity', shape.opacity)} stroke-linejoin="round"${id}/>${id && !shape.closed ? `<path d="${line(shape)}" fill="none" stroke="#000" stroke-opacity="0" stroke-width="${round(touch)}"${id}/>` : ''}`;
    if (shape.type === 'circle') return `<circle cx="${x(shape.at.u)}" cy="${y(shape.at.z)}" r="${round(shape.radius)}" fill="${shape.fill ?? 'none'}"${look('stroke', shape.stroke)}${look('stroke-width', shape.width && round(shape.width))}${id}/>`;
    const at = `${x(shape.at.u)} ${y(shape.at.z)}`;
    return `<text transform="translate(${at})${shape.upright ? ' rotate(-90)' : ''}" dy="0.35em" font-family="Helvetica, Arial, sans-serif" font-size="${round(shape.size)}"${shape.bold ? ' font-weight="bold"' : ''} text-anchor="${shape.anchor}" fill="${shape.color}"${id}>${escape(shape.text)}</text>`;
  }).join('');
  const width = round(box.right - box.left), height = round(box.top - box.bottom);
  return { viewBox: `0 0 ${width} ${height}`, width, height, inner };
}
