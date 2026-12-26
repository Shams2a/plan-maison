import type { Door, Floor, Point, Wall, Window } from '$lib/models/types';
import { newWallHeight } from '$lib/utils/floorHeights';
import { resolveRoomGeometry } from '$lib/utils/roomDetection';
import { angleBetween, crossing, distance, middle, project, type DraftOpening, type DraftRoom } from './draft';

export interface WallLine { start: Point; end: Point; thickness: number; height?: number; id?: string }
export interface PlacedOpening { id: string; draft: DraftOpening; wallId: string; from: number; to: number }
export interface Built {
  walls: Wall[]; doors: Door[]; windows: Window[];
  /** Per opening of the draft: where it went, or null when no wall is near enough. */
  openings: (PlacedOpening | null)[];
  /** Ends that meet no other wall. */
  loose: { wallId: string; at: Point }[];
}

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).replace(/-/g, '').slice(0, 12);
const round = (v: number) => Math.round(v * 10) / 10;

/** Walls on almost the same straight line and following each other share one centre line. */
function align(walls: WallLine[], fixed: number) {
  for (let i = 0; i < walls.length; i++) for (let j = Math.max(i + 1, fixed); j < walls.length; j++) {
    const a = walls[i], b = walls[j];
    if (angleBetween([a.start, a.end], [b.start, b.end]) > 0.6) continue;
    const s = project(b.start, a.start, a.end), e = project(b.end, a.start, a.end);
    if (Math.abs(s.across) > 4 || Math.abs(e.across) > 4 || Math.min(s.along, e.along) > s.length + 200 || Math.max(s.along, e.along) < -200) continue;
    const ux = (a.end.x - a.start.x) / s.length, uy = (a.end.y - a.start.y) / s.length, on = (t: number) => ({ x: a.start.x + ux * t, y: a.start.y + uy * t });
    b.start = on(s.along); b.end = on(e.along);
  }
}

/** Bring each wall end to the centre line of the wall it runs into. `slack` is how far off, beyond the thicknesses, still counts as touching. */
function join(walls: WallLine[], fixed: number, slack: number): boolean[][] {
  const lines = walls.map(w => ({ ...w })), met = walls.map(() => [false, false]);
  for (let i = fixed; i < walls.length; i++) for (const end of [0, 1]) {
    const own = lines[i], p = end ? own.end : own.start;
    let best: Point | null = null, gap = Infinity;
    for (let j = 0; j < lines.length; j++) {
      const other = lines[j];
      if (j === i) continue;
      if (angleBetween([own.start, own.end], [other.start, other.end]) < 15) {
        const far = Math.min(distance(p, other.start), distance(p, other.end));
        if (far < slack + 3) met[i][end] = true;
        continue;
      }
      const x = crossing([own.start, own.end], [other.start, other.end]);
      if (!x) continue;
      const on = project(x, other.start, other.end), beyond = Math.max(0, -on.along, on.along - on.length), away = distance(p, x);
      const skew = Math.sin(angleBetween([own.start, own.end], [other.start, other.end]) * Math.PI / 180);
      if (away > (other.thickness / 2 / skew + slack) || beyond > own.thickness / 2 / skew + slack || away > distance(own.start, own.end) * 0.6) continue;
      if (away + beyond * 0.5 < gap) { gap = away + beyond * 0.5; best = x; }
    }
    if (best) { met[i][end] = true; if (end) walls[i].end = best; else walls[i].start = best; }
  }
  return met;
}

const DOOR_TYPES = ['single', 'double', 'sliding', 'french', 'pocket', 'bifold', 'opening', 'garage'], WINDOW_TYPES = ['standard', 'fixed', 'casement', 'sliding', 'bay'];

/** Which way a door is hung: 'left' hinges at the far end of the wall's direction; `flipSide` opens to its right-hand side. */
function hang(draft: DraftOpening, wall: Wall, centre: number): Pick<Door, 'swingDirection' | 'flipSide'> {
  const hinge = draft.hinge ? project(draft.hinge, wall.start, wall.end).along : null, leaf = draft.opensTowards ? project(draft.opensTowards, wall.start, wall.end).across : null;
  return { swingDirection: hinge !== null && hinge < centre ? 'right' : 'left', flipSide: leaf !== null && leaf < 0 };
}

/** Joined walls with their doors and windows. `existing` are walls the floor already has: they stay where they are. */
export function buildFloor(lines: WallLine[], drafts: readonly DraftOpening[], existing: readonly Wall[], options: { slack: number; height?: number }): Built {
  const all: WallLine[] = [...existing.map(w => ({ start: { ...w.start }, end: { ...w.end }, thickness: w.thickness })), ...lines.map(l => ({ ...l }))], fixed = existing.length;
  align(all, fixed);
  const met = join(all, fixed, options.slack), height = options.height ?? newWallHeight([...existing]);
  const walls: Wall[] = all.slice(fixed).map((line, i) => {
    const tall = lines[i].height ?? height;
    return { id: lines[i].id ?? newId(), start: { x: round(line.start.x), y: round(line.start.y) }, end: { x: round(line.end.x), y: round(line.end.y) }, thickness: Math.max(1, Math.round(line.thickness)), height: tall, startHeight: tall, endHeight: tall, color: '#444444' };
  });
  const loose = walls.flatMap((wall, i) => [0, 1].filter(end => !met[fixed + i][end]).map(end => ({ wallId: wall.id, at: end ? wall.end : wall.start })));
  const doors: Door[] = [], windows: Window[] = [], hosts = [...existing, ...walls];
  const openings = drafts.map(draft => {
    const centre = middle(draft.from, draft.to);
    let host: Wall | null = null, best = Infinity;
    for (const wall of hosts) {
      const a = project(draft.from, wall.start, wall.end), b = project(draft.to, wall.start, wall.end), m = project(centre, wall.start, wall.end);
      if (m.along < 0 || m.along > m.length || Math.abs(m.across) > wall.thickness / 2 + 30 || Math.abs(a.across - b.across) > 0.5 * distance(draft.from, draft.to)) continue;
      if (Math.abs(m.across) < best) { best = Math.abs(m.across); host = wall; }
    }
    if (!host) return null;
    const a = project(draft.from, host.start, host.end), b = project(draft.to, host.start, host.end), from = Math.max(0, Math.min(a.along, b.along)), to = Math.min(a.length, Math.max(a.along, b.along));
    if (to - from < 20) return null;
    const id = newId(), base = { id, wallId: host.id, position: (from + to) / 2 / a.length, width: Math.round(to - from) };
    if (draft.kind === 'door') {
      const type = (DOOR_TYPES.includes(draft.type ?? '') ? draft.type : base.width > 120 ? 'double' : 'single') as Door['type'];
      doors.push({ ...base, height: draft.height ?? 210, type, ...hang(draft, host, (from + to) / 2) });
    } else {
      const type = (WINDOW_TYPES.includes(draft.type ?? '') ? draft.type : 'standard') as Window['type'], sill = draft.sillHeight ?? 90;
      windows.push({ ...base, height: draft.height ?? Math.max(60, 215 - sill), sillHeight: sill, type });
    }
    return { id, draft, wallId: host.id, from, to };
  });
  return { walls, doors, windows, openings, loose };
}

const inside = (p: Point, ring: Point[]) => {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[i].y > p.y !== ring[j].y > p.y && p.x < (ring[j].x - ring[i].x) * (p.y - ring[i].y) / (ring[j].y - ring[i].y) + ring[i].x) odd = !odd;
  return odd;
};

/** Give the rooms the walls enclose the names written in them on the sheet. Changes `floor.rooms`. */
export function nameRooms(floor: Floor, names: readonly DraftRoom[]): number {
  const faces = resolveRoomGeometry(floor, floor.rooms), taken = new Set<string>();
  let named = 0;
  for (const { name, at } of names) {
    const face = faces.filter(f => inside(at, f.polygon)).sort((a, b) => a.room.area - b.room.area)[0];
    if (!face || taken.has(face.room.id)) continue;
    taken.add(face.room.id); named++;
    const text = tidyName(name), saved = floor.rooms.find(r => r.id === face.room.id);
    if (saved) saved.name = text; else floor.rooms.push({ ...face.room, name: text });
  }
  return named;
}
/** CHAMBRE 1 reads better as Chambre 1; WC and SDB stay as they are. */
const tidyName = (name: string) => name.length > 4 && name === name.toUpperCase() ? name[0] + name.slice(1).toLowerCase() : name;
