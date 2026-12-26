import type { Point } from '$lib/models/types';
import { distance, middle, type DraftOpening, type DraftRoom, type DraftWall, type PlanDraft } from './draft';
import type { SheetLines } from './sheet';

/** Walls, doors, windows and room names found in the lines of a PDF page. Centimetres from the page's top left corner. */
export interface SheetPlan extends PlanDraft { /** Other drawings of the page that look like walls too (another storey, a section). */ others: number }

const THINNEST = 4.5, THICKEST = 75, WIDEST_OPENING = 420;
const ROOM = /^(s[ée]jour|salon|salle|cuisine|chambre|ch\.?\s?\d|sdb|sde|s\.?d\.?[be]|w\.?c|toilettes?|entr[ée]e|hall|d[ée]gagement|dgt|couloir|bureau|garage|buanderie|cellier|dressing|placard|pl\.?$|cave|grenier|combles|terrasse|balcon|loggia|v[ée]randa|palier|mezzanine|suite|atelier|chaufferie|local|rangement|rgt|kitchen|living|bed|bath|dining|studio|utility|office|lobby|corridor|landing|store|laundry|wohn|schlaf|k[üu]che|bad|flur|diele|kind|zimmer)/i;

/** A straight strip between two parallel lines: `lo` and `hi` across, `a` to `b` along, in the turned axes of its direction. */
interface Strip { lo: number; hi: number; a: number; b: number; filled: boolean }
interface Gap { a: number; b: number; kind: 'none' | 'window' | 'door'; doors: { hinge: Point; to: Point; leaf: Point }[] }
interface Chain { angle: number; lo: number; hi: number; a: number; b: number; gaps: Gap[]; filled: boolean; solid: number; pieces: [number, number][] }
interface Flat { v: number; a: number; b: number; fill: boolean }
interface Door { hinge: Point; ends: [Point, Point]; radius: number }

const overlap = (a: number, b: number, c: number, d: number) => Math.min(b, d) - Math.max(a, c);
const turned = (p: Point, angle: number) => { const c = Math.cos(angle), s = Math.sin(angle); return { u: p.x * c + p.y * s, v: -p.x * s + p.y * c }; };
const back = (u: number, v: number, angle: number): Point => { const c = Math.cos(angle), s = Math.sin(angle); return { x: u * c - v * s, y: u * s + v * c }; };

/** Lines that run in one direction, those on one straight line put together. */
function flatten(lines: { a: Point; b: Point; fill: boolean }[], angle: number): Flat[] {
  const flats = lines.map(l => { const p = turned(l.a, angle), q = turned(l.b, angle); return { v: (p.v + q.v) / 2, a: Math.min(p.u, q.u), b: Math.max(p.u, q.u), fill: l.fill }; })
    .sort((x, y) => x.v - y.v || x.a - y.a);
  const out: Flat[] = [];
  for (let i = 0; i < flats.length;) {
    let j = i + 1;
    while (j < flats.length && flats[j].v - flats[i].v < 0.6) j++;
    const level = flats.slice(i, j).sort((x, y) => x.a - y.a), v = level.reduce((sum, f) => sum + f.v, 0) / level.length;
    let open: Flat | null = null;
    for (const f of level) {
      if (open && f.a <= open.b + 0.8) { open.b = Math.max(open.b, f.b); open.fill ||= f.fill; } else { if (open) out.push(open); open = { ...f, v }; }
    }
    if (open) out.push(open);
    i = j;
  }
  return out;
}

/** Strips between neighbouring parallel lines, with nothing drawn along them in between. */
function strips(flats: Flat[]): Strip[] {
  const out: Strip[] = [];
  for (let i = 0; i < flats.length; i++) {
    const one = flats[i];
    if (one.b - one.a < 8) continue;
    let free: [number, number][] = [[one.a, one.b]];
    for (let j = i + 1; j < flats.length && free.length; j++) {
      const two = flats[j], d = two.v - one.v;
      if (d > THICKEST) break;
      if (d < 0.8) continue;
      const next: [number, number][] = [];
      for (const [a, b] of free) {
        const from = Math.max(a, two.a), to = Math.min(b, two.b);
        if (to - from < 3) { next.push([a, b]); continue; }
        if (d >= THINNEST && to - from >= 8) out.push({ lo: one.v, hi: two.v, a: from, b: to, filled: one.fill && two.fill });
        if (from - a > 3) next.push([a, from]);
        if (b - to > 3) next.push([to, b]);
      }
      free = next;
    }
  }
  return out;
}

/** Four strips or more side by side, equally wide: treads, planks, tiles or hatching rather than walls. */
function dropPatterns(all: Strip[]): Strip[] {
  const sorted = [...all].sort((x, y) => x.lo - y.lo), drop = new Set<Strip>();
  for (const first of sorted) {
    const run = [first];
    for (let next = first; ;) {
      const found = sorted.find(s => Math.abs(s.lo - next.hi) < 0.8 && Math.abs((s.hi - s.lo) - (first.hi - first.lo)) < 1.5 && overlap(s.a, s.b, next.a, next.b) > 0.7 * Math.max(s.b - s.a, next.b - next.a));
      if (!found) break;
      run.push(found); next = found;
    }
    if (run.length >= 4) for (const s of run) drop.add(s);
  }
  return all.filter(s => !drop.has(s));
}

/** Pieces of one wall put end to end. What fills each break tells a window, a door or a plain passage. */
function link(all: Strip[], flats: Flat[], angle: number, doors: Door[], crossings: (p: Point) => boolean): { chains: Chain[]; inside: Strip[] } {
  const groups: Strip[][] = [];
  for (const s of [...all].sort((x, y) => (y.b - y.a) - (x.b - x.a))) {
    const group = groups.find(g => Math.abs(g[0].lo - s.lo) < 1.2 && Math.abs(g[0].hi - s.hi) < 1.2);
    if (group) group.push(s); else groups.push([s]);
  }
  const chains: Chain[] = [], inside: Strip[] = [];
  for (const group of groups) {
    group.sort((x, y) => x.a - y.a);
    const { lo, hi } = group[0], t = hi - lo;
    let open: Chain | null = null;
    for (const s of group) {
      if (open) {
        const a = open.b, b = s.a, width = b - a;
        const gap: Gap = { a, b, kind: 'none', doors: [] };
        if (width >= 45 && width <= WIDEST_OPENING) {
          for (const door of doors) {
            const h = turned(door.hinge, angle);
            if (h.v < lo - 12 || h.v > hi + 12) continue;
            for (const [to, leaf] of [door.ends, [door.ends[1], door.ends[0]]] as const) {
              const p = turned(to, angle);
              if (p.v < lo - 12 || p.v > hi + 12 || Math.abs(turned(leaf, angle).v - (lo + hi) / 2) < t / 2 + door.radius * 0.35) continue;
              const inGap = (u: number) => u > a - 12 && u < b + 12, atSide = Math.min(Math.abs(h.u - a), Math.abs(h.u - b)) < 14;
              if (inGap(h.u) && inGap(p.u) && atSide) gap.doors.push({ hinge: door.hinge, to, leaf });
            }
          }
          const reach = gap.doors.reduce((sum, d) => sum + distance(d.hinge, d.to), 0);
          if (gap.doors.length && reach > width * 0.55) gap.kind = 'door';
          else if (flats.filter(f => f.v > lo - 0.8 && f.v < hi + 0.8 && overlap(f.a, f.b, a, b) > width * 0.4).length >= 2
            // Glass runs from jamb to jamb, maybe in another layer of the wall.
            || flats.some(f => f.v > lo - 25 && f.v < hi + 25 && Math.abs(f.a - a) < 2 && Math.abs(f.b - b) < 2)) gap.kind = 'window';
        }
        const covered = width < 45 || crossings(back((a + b) / 2, (lo + hi) / 2, angle));
        if (covered && width < 80 && gap.kind === 'none') { open.b = Math.max(open.b, s.b); open.solid += s.b - s.a; open.filled ||= s.filled; open.pieces.push([s.a, s.b]); continue; }
        const furniture = gap.kind === 'window' && t > 26 && width > 2 * (open.solid + s.b - s.a) && !s.filled;
        if (!furniture && (gap.kind !== 'none' || width <= 130)) { open.gaps.push(gap); open.b = s.b; open.solid += s.b - s.a; open.filled ||= s.filled; open.pieces.push([s.a, s.b]); continue; }
        chains.push(open);
      }
      open = { angle, lo, hi, a: s.a, b: s.b, gaps: [], filled: s.filled, solid: s.b - s.a, pieces: [[s.a, s.b]] };
    }
    if (open) chains.push(open);
  }
  // Along one wall, the layers of the wall and the panes of its windows take turns. The wall is what reaches the corners.
  const within = (c: Chain, w: Chain) => overlap(c.lo, c.hi, w.lo, w.hi) > 0.5 * (c.hi - c.lo);
  const walls = chains.filter(w => !w.gaps.some(g => g.kind === 'window') || !chains.some(c => c !== w && c.a < w.a - 5 && c.b > w.b + 5 && within(c, w)
    && w.gaps.filter(g => g.kind === 'window').every(g => c.pieces.some(([a, b]) => overlap(a, b, g.a, g.b) > 0.8 * (g.b - g.a)))));
  // The panes are strips too, thinner than their wall.
  for (const chain of walls) for (const gap of chain.gaps) if (gap.kind === 'window') {
    for (const s of all) if (s.hi - s.lo < chain.hi - chain.lo - 0.8 && s.lo > chain.lo - 0.8 && s.hi < chain.hi + 0.8 && s.a > gap.a - 4 && s.b < gap.b + 4) inside.push(s);
  }
  return { chains: walls, inside };
}

const corners = (c: Chain, grow = 0): Point[] => [back(c.a - grow, c.lo - grow, c.angle), back(c.b + grow, c.lo - grow, c.angle), back(c.b + grow, c.hi + grow, c.angle), back(c.a - grow, c.hi + grow, c.angle)];
function holds(c: Chain, p: Point, grow: number) { const { u, v } = turned(p, c.angle); return u > c.a - grow && u < c.b + grow && v > c.lo - grow && v < c.hi + grow; }
/** An end of one wall in the other, or side by side with it. */
function touches(one: Chain, two: Chain): boolean {
  const ends = (c: Chain) => [c.a, c.b].flatMap(u => [c.lo + 1, (c.lo + c.hi) / 2, c.hi - 1].map(v => back(u, v, c.angle)));
  return ends(one).some(p => holds(two, p, 3)) || ends(two).some(p => holds(one, p, 3))
    || (Math.abs(one.angle - two.angle) > 0.2 && holds(two, crossPoint(one, two), 0) && holds(one, crossPoint(one, two), 0));
}
function crossPoint(one: Chain, two: Chain): Point {
  const v1 = (one.lo + one.hi) / 2, v2 = (two.lo + two.hi) / 2, d = two.angle - one.angle;
  // u along `one` where its axis meets the axis of `two`
  const u = (v1 * Math.cos(d) - v2) / Math.sin(d);
  return back(u, v1, one.angle);
}

const strength = (c: Chain) => c.solid / (c.hi - c.lo + 4) * (c.filled ? 3 : 1);

/** Two strips can't both be wall when they lie over each other, or share a face without being layers of one wall. */
function settle(chains: Chain[]): Chain[] {
  const kept: Chain[] = [];
  for (const c of [...chains].sort((x, y) => strength(y) - strength(x))) {
    let good = true;
    for (const k of kept) {
      if (Math.abs(k.angle - c.angle) > 0.01) continue;
      const along = overlap(k.a, k.b, c.a, c.b), across = overlap(k.lo, k.hi, c.lo, c.hi);
      if (along < 0.3 * Math.min(k.b - k.a, c.b - c.a) || along < 5) continue;
      if (across > 1) { good = false; break; }
      if (across > -0.8) {
        const total = Math.max(k.hi, c.hi) - Math.min(k.lo, c.lo);
        const layers = total <= 60 && c.hi - c.lo <= 26 && along > 0.85 * Math.max(k.b - k.a, c.b - c.a) && c.solid > 0.85 * k.solid;
        if (!layers) { good = false; break; }
        k.lo = Math.min(k.lo, c.lo); k.hi = Math.max(k.hi, c.hi);
        for (const gap of c.gaps) {
          const same = k.gaps.find(g => overlap(g.a, g.b, gap.a, gap.b) > 0);
          if (!same) k.gaps.push(gap); else if (same.kind === 'none') Object.assign(same, gap);
        }
        good = false; break;
      }
    }
    if (good) kept.push({ ...c, gaps: [...c.gaps] });
  }
  return kept;
}

/** Doors drawn over a wall whose faces run on through them. */
function addDoors(chain: Chain, doors: Door[]) {
  const { lo, hi, angle } = chain;
  for (const door of doors) {
    const h = turned(door.hinge, angle);
    if (h.v < lo - 6 || h.v > hi + 6 || h.u < chain.a - 3 || h.u > chain.b + 3) continue;
    for (const [to, leaf] of [door.ends, [door.ends[1], door.ends[0]]] as const) {
      const p = turned(to, angle);
      if (p.v < lo - 6 || p.v > hi + 6 || p.u < chain.a - 3 || p.u > chain.b + 3 || Math.abs(turned(leaf, angle).v - (lo + hi) / 2) < door.radius * 0.6) continue;
      const a = Math.min(h.u, p.u), b = Math.max(h.u, p.u);
      const over = chain.gaps.find(g => overlap(g.a, g.b, a, b) > 10);
      if (!over) chain.gaps.push({ a, b, kind: 'door', doors: [{ hinge: door.hinge, to, leaf }] });
      else if (over.kind === 'none' && b - a > (over.b - over.a) * 0.7) { over.kind = 'door'; over.doors = [{ hinge: door.hinge, to, leaf }]; }
      break;
    }
  }
}

/** Hatching: many short lines from one face of the strip to the other. */
function hatched(chain: Chain, all: { a: Point; b: Point }[]): boolean {
  const { lo, hi, angle } = chain, t = hi - lo;
  let n = 0;
  for (const line of all) {
    const p = turned(line.a, angle), q = turned(line.b, angle), low = Math.min(p.v, q.v), high = Math.max(p.v, q.v);
    if (low < lo - 1 || high > hi + 1 || high - low < 0.5 * t || Math.min(p.u, q.u) < chain.a - 1 || Math.max(p.u, q.u) > chain.b + 1) continue;
    if (Math.abs(p.u - q.u) > 0.25 * (high - low)) n++;
  }
  return n >= 4 && n > chain.solid / 60;
}

/** Walls hold together: the groups of walls that touch, largest first. */
function groupsOf(chains: Chain[]): Chain[][] {
  const left = new Set(chains), groups: Chain[][] = [];
  while (left.size) {
    const [seed] = left; left.delete(seed);
    const group = [seed];
    for (let i = 0; i < group.length; i++) for (const other of [...left]) if (touches(group[i], other)) { left.delete(other); group.push(other); }
    groups.push(group);
  }
  return groups;
}

/** Find the walls of a plan in the lines of its PDF. `cmPerPoint` is the sheet's scale. */
export function findWalls(sheet: SheetLines, cmPerPoint: number): SheetPlan {
  const cm = (p: Point): Point => ({ x: p.x * cmPerPoint, y: p.y * cmPerPoint });
  const doors: Door[] = [];
  for (const arc of sheet.arcs) {
    const radius = arc.radius * cmPerPoint;
    if (radius < 50 || radius > 135) continue;
    const hinge = cm(arc.centre), ends: [Point, Point] = [cm(arc.from), cm(arc.to)];
    if (!doors.some(d => distance(d.hinge, hinge) < 6 && Math.abs(d.radius - radius) < 6 && distance(middle(...d.ends), middle(...ends)) < 12)) doors.push({ hinge, ends, radius });
  }
  // Directions, the most drawn first.
  const byAngle = new Map<number, { a: Point; b: Point; fill: boolean }[]>();
  for (const line of sheet.lines) {
    const a = cm(line.a), b = cm(line.b), length = distance(a, b);
    if (length < 1) continue;
    let angle = Math.atan2(b.y - a.y, b.x - a.x); if (angle < -1e-3) angle += Math.PI; if (angle > Math.PI - 1e-3) angle -= Math.PI;
    const key = Math.round(angle * 180 / Math.PI * 2) / 2;
    const list = byAngle.get(key); if (list) list.push({ a, b, fill: line.fill }); else byAngle.set(key, [{ a, b, fill: line.fill }]);
  }
  const total = (list: { a: Point; b: Point }[]) => list.reduce((sum, l) => sum + Math.max(0, distance(l.a, l.b) - 40), 0);
  const directions = [...byAngle].map(([key, list]) => ({ angle: key * Math.PI / 180, list, drawn: total(list) })).filter(d => d.drawn > 150).sort((x, y) => y.drawn - x.drawn).slice(0, 12);

  const prepared = directions.map(d => { const flats = flatten(d.list, d.angle); return { angle: d.angle, flats, strips: dropPatterns(strips(flats)) }; });
  const everywhere = prepared.flatMap(p => p.strips.filter(s => s.hi - s.lo <= 60).map(s => ({ ...s, angle: p.angle })));
  const short = sheet.lines.filter(l => !l.fill).map(l => ({ a: cm(l.a), b: cm(l.b) })).filter(l => distance(l.a, l.b) < 110);
  let chains: Chain[] = [];
  for (const { angle, flats, strips: found } of prepared) {
    // A wall that arrives at or crosses this one breaks its faces without being an opening.
    const crossings = (p: Point) => everywhere.some(s => {
      if (Math.abs(s.angle - angle) < 0.2) return false;
      const { u, v } = turned(p, s.angle); return v > s.lo - 1 && v < s.hi + 1 && u > s.a - 45 && u < s.b + 45;
    });
    const first = link(found, flats, angle, doors, crossings), panes = new Set(first.inside);
    const linked = link(found.filter(s => !panes.has(s)), flats, angle, doors, crossings).chains;
    for (const chain of linked) if (!chain.filled && chain.solid > 30) chain.filled = hatched(chain, short);
    chains.push(...settle(linked));
  }
  // On a sheet that fills or hatches its walls, only thin partitions are left white.
  const sum = (list: Chain[]) => list.reduce((n, c) => n + c.solid, 0), dark = sum(chains.filter(c => c.filled && c.hi - c.lo > 9)) > 800;
  chains = chains.filter(c => {
    const t = c.hi - c.lo;
    // The border of the sheet.
    const ends = [back(c.a, c.lo, c.angle), back(c.b, c.lo, c.angle)], wide = sheet.width * cmPerPoint, tall = sheet.height * cmPerPoint;
    const edge = (p: Point) => Math.min(p.x, wide - p.x) < wide * 0.08 && Math.min(p.y, tall - p.y) < tall * 0.08;
    if (!c.gaps.length && ends.every(edge)) return false;
    if (c.b - c.a < 12 || (c.solid < (t > 26 && !c.filled ? 2 : 0.9) * t && !(c.filled && c.gaps.length))) return false;
    return c.filled || !dark || t <= 16;
  });
  for (const chain of chains) addDoors(chain, doors);

  const weigh = (group: Chain[]) => group.reduce((sum, c) => sum + c.solid, 0) * (1 + group.reduce((n, c) => n + c.gaps.filter(g => g.kind !== 'none').length, 0) / 4)
    * (group.length <= 4 && group.every(c => !c.gaps.length) ? 0.1 : 1); // a frame or a table
  const groups = groupsOf(chains).filter(g => g.length >= 3 && g.reduce((sum, c) => sum + c.solid, 0) > 400).sort((x, y) => weigh(y) - weigh(x));
  // Four bare strips are a frame, not a house.
  const main = groups[0]?.length > 4 || groups[0]?.some(c => c.gaps.length) ? groups[0] : [];
  const others = groups.slice(1).filter(g => weigh(g) > weigh(main) * 0.25).length;

  const walls: DraftWall[] = [], openings: DraftOpening[] = [];
  for (const c of main) {
    const v = (c.lo + c.hi) / 2;
    walls.push({ start: back(c.a, v, c.angle), end: back(c.b, v, c.angle), thickness: c.hi - c.lo });
    for (const gap of c.gaps) {
      const base = { from: back(gap.a, v, c.angle), to: back(gap.b, v, c.angle) };
      if (gap.kind === 'window') openings.push({ kind: 'window', ...base });
      else if (gap.kind === 'none') openings.push({ kind: 'door', type: 'opening', ...base });
      else if (gap.doors.length > 1) openings.push({ kind: 'door', type: 'double', ...base, hinge: gap.doors[0].hinge, opensTowards: gap.doors[0].leaf });
      else openings.push({ kind: 'door', ...base, hinge: gap.doors[0].hinge, opensTowards: gap.doors[0].leaf });
    }
  }
  const hull = main.flatMap(c => corners(c)), left = Math.min(...hull.map(p => p.x)), right = Math.max(...hull.map(p => p.x)), top = Math.min(...hull.map(p => p.y)), bottom = Math.max(...hull.map(p => p.y));
  const rooms: DraftRoom[] = sheet.texts.filter(t => ROOM.test(t.text) && t.text.length <= 30).map(t => ({ name: t.text, at: cm(t.at) }))
    .filter(r => r.at.x > left && r.at.x < right && r.at.y > top && r.at.y < bottom);
  return { walls, openings, rooms, others };
}
