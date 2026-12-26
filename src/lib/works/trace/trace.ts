import { get } from 'svelte/store';
import type { BackgroundImage, Floor, Point, Project, Wall } from '$lib/models/types';
import { applyExternalProject, currentProject } from '$lib/stores/project';
import { statedRooms } from '$lib/utils/statedRoomArea';
import { workPhase } from '../phase';
import { buildFloor, nameRooms, type WallLine } from './buildFloor';
import { angleBetween, distance, middle, project as onLine, type DraftOpening, type DraftWall, type PlanDraft } from './draft';
import { fitWall, type FittedWall } from './fitWalls';
import type { Ink } from './ink';
import type { SheetLines } from './sheet';
import { sheetScale, type SheetScale } from './sheetScale';
import { findWalls } from './sheetWalls';

/** What was read in the PDF whose page lies behind a floor. Kept for this visit only: the project saves the picture. */
export interface SheetReading { lines: SheetLines; scale: SheetScale | null; /** Picture pixels per point of paper. */ zoom: number }
const readings = new Map<string, SheetReading>();
export function rememberReading(dataUrl: string, reading: SheetReading) { readings.clear(); readings.set(dataUrl, reading); }
export const readingOf = (bg: BackgroundImage | undefined) => bg ? readings.get(bg.dataUrl) ?? null : null;

const place = (bg: BackgroundImage, reading: SheetReading) => {
  const k = bg.scale * reading.zoom, a = bg.rotation * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a), cx = reading.lines.width * k / 2, cy = reading.lines.height * k / 2;
  return (p: Point): Point => { const x = p.x - cx, y = p.y - cy; return { x: bg.position.x + x * cos - y * sin, y: bg.position.y + x * sin + y * cos }; };
};

/** The walls, openings and room names of the PDF behind a floor, at the scale and place the sheet has now. */
export function draftFromSheet(bg: BackgroundImage | undefined): (PlanDraft & { others: number }) | null {
  const reading = readingOf(bg);
  if (!bg || !reading) return null;
  const found = findWalls(reading.lines, bg.scale * reading.zoom), at = place(bg, reading);
  return {
    others: found.others,
    walls: found.walls.map(w => ({ ...w, start: at(w.start), end: at(w.end) })),
    openings: found.openings.map(o => ({ ...o, from: at(o.from), to: at(o.to), ...(o.hinge ? { hinge: at(o.hinge) } : {}), ...(o.opensTowards ? { opensTowards: at(o.opensTowards) } : {}) })),
    rooms: found.rooms.map(r => ({ ...r, at: at(r.at) })),
  };
}
/** The texts of the PDF where they lie on the plan. */
export function sheetTexts(bg: BackgroundImage | undefined): { text: string; x: number; y: number }[] {
  const reading = readingOf(bg);
  if (!bg || !reading) return [];
  const at = place(bg, reading);
  return reading.lines.texts.map(t => { const p = at(t.at); return { text: t.text, x: Math.round(p.x), y: Math.round(p.y) }; });
}
export const readScale = (lines: SheetLines) => sheetScale(lines);

export interface TraceOptions {
  /** Check and correct every wall against the picture of the sheet. */
  ink?: Ink | null;
  /** Take away the walls, doors and windows the floor has first. */
  replace?: boolean;
  /** Height of the walls in centimetres. */
  height?: number;
  description: string;
}
const rounded = (p: Point) => ({ x: Math.round(p.x), y: Math.round(p.y) });

export interface TraceReport {
  walls: { index: number; id: string; start: Point; end: Point; thickness: number; movedCm: number; seen?: number; doubtful?: string }[];
  /** Proposed walls that were not drawn, and why. */
  notDrawn: { index: number; reason: string }[];
  openings: { index: number; id: string; wallId: string; widthCm: number; note?: string }[];
  openingsNotPlaced: { index: number; reason: string }[];
  /** Breaks seen in the walls that no opening of the draft explains. */
  possibleOpenings: { wallId: string; from: Point; to: Point; widthCm: number }[];
  /** Wall ends that touch no other wall. */
  looseEnds: { wallId: string; x: number; y: number }[];
  rooms: { name: string; areaM2: number }[];
}

/** The wall of the floor a proposed one repeats, if any. */
const twin = (line: WallLine, walls: readonly Wall[]) => walls.find(w => {
  if (angleBetween([w.start, w.end], [line.start, line.end]) > 5) return false;
  const a = onLine(line.start, w.start, w.end), b = onLine(line.end, w.start, w.end), length = Math.abs(a.along - b.along);
  return Math.abs(a.across + b.across) / 2 < 10 && Math.min(Math.max(a.along, b.along), a.length) - Math.max(0, Math.min(a.along, b.along)) > 0.7 * length;
});

/** An opening is as wide as the break the sheet shows where it was proposed. */
function settleOpening(draft: DraftOpening, fits: readonly (FittedWall | null)[]): { draft: DraftOpening; note?: string } {
  let host: FittedWall | null = null, best = 45;
  const centre = middle(draft.from, draft.to);
  for (const fit of fits) {
    if (!fit) continue;
    const m = onLine(centre, fit.start, fit.end);
    if (m.along > -20 && m.along < m.length + 20 && Math.abs(m.across) < best) { best = Math.abs(m.across); host = fit; }
  }
  if (!host) return { draft };
  const a = onLine(draft.from, host.start, host.end).along, b = onLine(draft.to, host.start, host.end).along, from = Math.min(a, b), to = Math.max(a, b), width = to - from;
  const gap = host.breaks.filter(g => Math.min(g.to, to) - Math.max(g.from, from) > 0.4 * Math.min(width, g.to - g.from) && (g.to - g.from) < width * 1.8 && (g.to - g.from) > width * 0.55)
    .sort((g, h) => Math.abs(g.from + g.to - from - to) - Math.abs(h.from + h.to - from - to))[0];
  const length = distance(host.start, host.end), at = (t: number): Point => ({ x: host!.start.x + (host!.end.x - host!.start.x) * t / length, y: host!.start.y + (host!.end.y - host!.start.y) * t / length });
  if (gap) return { draft: { ...draft, from: at(gap.from), to: at(gap.to) } };
  // No break: the sides of a window are strokes across the wall.
  const side = (t: number) => host!.crossings.filter(c => Math.abs(c - t) < Math.min(25, width * 0.3)).sort((c, d) => Math.abs(c - t) - Math.abs(d - t))[0] ?? t;
  return { draft: { ...draft, from: at(side(from)), to: at(side(to)) }, ...(host.solid ? { note: 'the sheet shows the wall running on here: check this opening' } : {}) };
}

/** Draw a draft on a floor as one Undo step. Nothing is drawn where the sheet shows no wall, unless the wall says `force`. */
export function drawDraft(draft: PlanDraft, floorId: string, options: TraceOptions): TraceReport {
  const open = get(currentProject);
  if (!open?.floors.some(f => f.id === floorId)) throw new Error(`No floor "${floorId}".`);
  const next: Project = JSON.parse(JSON.stringify(open)), floor = next.floors.find(f => f.id === floorId) as Floor;
  if (options.replace) { floor.walls = []; floor.doors = []; floor.windows = []; floor.rooms = []; }
  const { ink } = options, notDrawn: TraceReport['notDrawn'] = [], lines: (WallLine & { index: number; fit: FittedWall | null })[] = [];
  draft.walls.forEach((wall: DraftWall, index) => {
    if (distance(wall.start, wall.end) < 5) { notDrawn.push({ index, reason: 'shorter than 5 cm' }); return; }
    const fit = ink ? fitWall(ink, wall, draft.openings) : null;
    if (ink && !wall.force && (!fit || fit.seen < 0.3)) { notDrawn.push({ index, reason: 'no wall is visible on the sheet within 35 cm; correct its position, or send it with force:true if it is really there' }); return; }
    const use = fit && fit.seen >= 0.3 ? fit : null, line = { start: use?.start ?? wall.start, end: use?.end ?? wall.end, thickness: use?.thickness ?? wall.thickness ?? 15, height: wall.height, index, fit: use };
    if (twin(line, floor.walls)) { notDrawn.push({ index, reason: 'a wall is already drawn there' }); return; }
    const same = lines.find(l => twin(line, [{ ...l } as unknown as Wall]));
    if (same) { notDrawn.push({ index, reason: `the same wall as number ${same.index}` }); return; }
    lines.push(line);
  });
  const settled = draft.openings.map(o => ink ? settleOpening(o, lines.map(l => l.fit)) : { draft: o } as { draft: DraftOpening; note?: string });
  const build = () => buildFloor(lines, settled.map(s => s.draft), floor.walls, { slack: ink ? 18 : 5, height: options.height });
  let built = build();
  if (ink && built.loose.length) {
    // A free end stops where its ink stops.
    for (const end of built.loose) {
      const i = built.walls.findIndex(w => w.id === end.wallId), line = lines[i], fit = line?.fit;
      if (!fit) continue;
      const length = distance(fit.start, fit.end), at = (t: number): Point => ({ x: fit.start.x + (fit.end.x - fit.start.x) * t / length, y: fit.start.y + (fit.end.y - fit.start.y) * t / length });
      if (end.at === built.walls[i].end) { if (Math.abs(fit.inkEnd - length) < 44) line.end = at(fit.inkEnd); } else if (Math.abs(fit.inkStart) < 44) line.start = at(fit.inkStart);
    }
    built = build();
  }
  floor.walls.push(...built.walls); floor.doors.push(...built.doors); floor.windows.push(...built.windows);
  nameRooms(floor, draft.rooms);
  if (built.walls.length || built.doors.length || built.windows.length || options.replace) {
    // The sheet shows the house as it stands: it belongs to Before, not to the works.
    workPhase.set('before');
    applyExternalProject(next, options.description);
  }

  const openings: TraceReport['openings'] = [], openingsNotPlaced: TraceReport['openingsNotPlaced'] = [];
  built.openings.forEach((o, index) => {
    if (!o) openingsNotPlaced.push({ index, reason: 'no drawn wall passes there' });
    else openings.push({ index, id: o.id, wallId: o.wallId, widthCm: Math.round(o.to - o.from), ...(settled[index].note ? { note: settled[index].note } : {}) });
  });
  const possibleOpenings = built.walls.flatMap((wall, i) => (lines[i].fit?.breaks ?? []).flatMap(gap => {
    const fit = lines[i].fit!, length = distance(fit.start, fit.end), at = (t: number) => ({ x: fit.start.x + (fit.end.x - fit.start.x) * t / length, y: fit.start.y + (fit.end.y - fit.start.y) * t / length });
    const from = at(gap.from), to = at(gap.to), a = onLine(from, wall.start, wall.end), b = onLine(to, wall.start, wall.end);
    const lo = Math.max(0, Math.min(a.along, b.along)), hi = Math.min(a.length, Math.max(a.along, b.along));
    if (hi - lo < 40 || built.openings.some(o => o?.wallId === wall.id && Math.min(o.to, hi) - Math.max(o.from, lo) > 10)) return [];
    // Where another wall arrives, a break is only the junction.
    if (built.walls.some(w => w !== wall && w.thickness > (hi - lo) * 0.6 && Math.abs(onLine(at((gap.from + gap.to) / 2), w.start, w.end).across) < w.thickness)) return [];
    return [{ wallId: wall.id, from: rounded(from), to: rounded(to), widthCm: Math.round(hi - lo) }];
  }));
  return {
    walls: built.walls.map((w, i) => {
      const { fit, index } = lines[i], draftWall = draft.walls[index], a = onLine(middle(draftWall.start, draftWall.end), w.start, w.end);
      return { index, id: w.id, start: rounded(w.start), end: rounded(w.end), thickness: w.thickness, movedCm: Math.round(Math.abs(a.across)),
        ...(fit ? { seen: Math.round(fit.seen * 100) / 100 } : {}), ...(ink && !fit ? { doubtful: 'drawn on request, not visible on the sheet' } : fit?.single ? { doubtful: 'the sheet shows a single line here: make sure it is a wall, and give its thickness' } : fit && fit.seen < 0.65 ? { doubtful: 'only partly visible on the sheet' } : {}) };
    }),
    notDrawn, openings, openingsNotPlaced, possibleOpenings,
    looseEnds: built.loose.map(l => ({ wallId: l.wallId, x: Math.round(l.at.x), y: Math.round(l.at.y) })),
    rooms: statedRooms(floor, 'edge').map(r => ({ name: r.name, areaM2: r.area })),
  };
}
