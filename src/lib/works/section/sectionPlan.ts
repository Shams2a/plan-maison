import { get } from 'svelte/store';
import type { Point, SectionLine } from '$lib/models/types';
import { beginUndoGroup, currentProject, endUndoGroup, selectedTool } from '$lib/stores/project';
import type { Editor2D } from '$lib/utils/editor2d/context';
import { floorsOfBuilding } from '$lib/utils/buildings';
import { findColumnAt, findDoorAt, findFurnitureAt, findStairAt, findWallAt, findWindowAt } from '$lib/utils/editor2d/hitTest';
import { getFurnitureSize } from '$lib/utils/furnitureCatalog';
import { stairOutline } from '$lib/utils/stairOpenings';
import { wallPathProfile } from '$lib/utils/wallProfiles';
import { PIPE_COLORS, pipeAt } from '../pipes/pipes';
import { openingPoint } from '../wallLine';
import { sectionFrame, sectionsOf, shownLine, slideRange } from './section';
import { pipeFacts } from './sectionPipes';
import { addSection, changeSection, facadeOf, openSection, openSectionId, sectionFloors, sectionHover, sectionStart, showSection } from './sectionTool';

const BADGE = 11, INK = '#0f172a';
const whole = (p: Point): Point => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });

/** The end of a line made level or upright when it nearly is. The line is long, so the usual 10° would hold too much. */
export function straight(from: Point, to: Point): Point {
  const dx = Math.abs(to.x - from.x), dy = Math.abs(to.y - from.y);
  return dy < dx * 0.05 ? { x: to.x, y: from.y } : dx < dy * 0.05 ? { x: from.x, y: to.y } : to;
}

/** The lines of the plan with their ends as shown. Next to a section, that one alone. */
function shownSections(): { line: SectionLine; ends: [Point, Point] }[] {
  const project = get(currentProject), open = get(openSection), lines = open ? [open] : sectionsOf(project);
  if (!project || !lines.length) return [];
  const floors = floorsOfBuilding(project, project.activeFloorId);
  return lines.map(line => ({ line, ends: facadeOf(line.id) ? [line.start, line.end] as [Point, Point] : shownLine(line, floors) }));
}

/** Section lines on the plan: a mixed line, and at each end the letter with an arrow the way one looks. */
export function drawSectionLines(ed: Editor2D): void {
  const { ctx } = ed, cs = ed.getCS();
  const screen = (p: Point) => ({ x: (p.x - cs.camX) * cs.zoom + cs.width / 2, y: (p.y - cs.camY) * cs.zoom + cs.height / 2 });
  const stroke = (ends: Point[], line: Pick<SectionLine, 'start' | 'end' | 'flipped'>, name: string) => {
    const [a, b] = ends.map(screen), { into } = sectionFrame(line);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.setLineDash([16, 4, 3, 4]); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of [a, b]) {
      const side = { x: -into.y, y: into.x };
      ctx.fillStyle = INK; ctx.beginPath();
      ctx.moveTo(p.x + into.x * (BADGE + 11), p.y + into.y * (BADGE + 11));
      ctx.lineTo(p.x + side.x * BADGE, p.y + side.y * BADGE); ctx.lineTo(p.x - side.x * BADGE, p.y - side.y * BADGE); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(p.x, p.y, BADGE, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.fillText(name, p.x, p.y + 0.5);
    }
    ctx.restore();
  };
  const open = get(openSectionId);
  for (const { line, ends } of shownSections()) {
    const [a, b] = ends.map(screen), { into } = sectionFrame(line);
    if (open) {
      // What is behind the viewer is not in the drawing: it steps back.
      const far = 4000, away = { x: -into.x * far, y: -into.y * far }, more = { x: (b.x - a.x) * 50, y: (b.y - a.y) * 50 };
      const p = { x: a.x - more.x, y: a.y - more.y }, q = { x: b.x + more.x, y: b.y + more.y };
      ctx.save(); ctx.fillStyle = 'rgba(241,245,249,0.72)';
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.lineTo(q.x + away.x, q.y + away.y); ctx.lineTo(p.x + away.x, p.y + away.y); ctx.closePath(); ctx.fill();
      ctx.restore();
      drawPipeNumbers(ed, screen);
    }
    stroke(ends, line, line.name);
    if (canSlide(ed, line)) drawGrip(ctx, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, into);
  }
  if (open) drawHovered(ed, screen);
  const start = get(sectionStart);
  if (ed.currentTool === 'section' && start) {
    const end = straight(start, ed.mousePos);
    if (Math.hypot(end.x - start.x, end.y - start.y) > 5) stroke([start, end], { start, end }, '');
  }
}

/** Two clicks, or one drag, from one side of the house to the other. */
export function pressSectionTool(ed: Editor2D, e: MouseEvent, p: Point): void {
  const start = get(sectionStart);
  const finish = (from: Point, to: Point) => {
    const end = whole(straight(from, to));
    if (Math.hypot(end.x - from.x, end.y - from.y) * ed.zoom < 15) return;
    addSection(from, end);
  };
  if (start) { finish(start, p); return; }
  const from = whole(p);
  sectionStart.set(from); ed.markDirty();
  const release = (event: MouseEvent) => {
    window.removeEventListener('mouseup', release, true);
    if (!get(sectionStart) || Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 15) return;
    finish(from, { x: p.x + (event.clientX - e.clientX) / ed.zoom, y: p.y + (event.clientY - e.clientY) / ed.zoom });
  };
  window.addEventListener('mouseup', release, true);
}

const GRIP = 13;
const canSlide = (ed: Editor2D, line: SectionLine) => line.id === get(openSectionId) && !facadeOf(line.id) && !ed.viewOnly;
/** The place to take the line by, with an arrow each way it goes. */
function drawGrip(ctx: CanvasRenderingContext2D, p: Point, into: Point): void {
  ctx.save();
  ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(into.y, into.x));
  ctx.fillStyle = '#2563eb'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, GRIP, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  for (const way of [1, -1]) { ctx.beginPath(); ctx.moveTo(way * 9, 0); ctx.lineTo(way * 3, 5); ctx.lineTo(way * 3, -5); ctx.closePath(); ctx.fill(); }
  ctx.restore();
}

/** The numbers of the section's pipes, on the pipes of this floor. */
function drawPipeNumbers(ed: Editor2D, screen: (p: Point) => Point): void {
  const { ctx } = ed, numbers = new Map(pipeFacts(get(sectionFloors)).map(fact => [fact.id, fact.number]));
  ctx.save(); ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 1.5;
  const put: Point[] = [];
  for (const { id, fluid, points } of get(sectionFloors).find(floor => floor.id === ed.currentFloor?.id)?.pipes ?? []) {
    const long = points.slice(1).map((b, i) => ({ a: points[i], b })).reduce((x, y) => Math.hypot(y.b.x - y.a.x, y.b.y - y.a.y) > Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y) ? y : x);
    // Pipes run side by side: a number moves along its own until it is clear of the others.
    const places = [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9].map(t => screen({ x: long.a.x + (long.b.x - long.a.x) * t, y: long.a.y + (long.b.y - long.a.y) * t }));
    const p = places.find(place => put.every(other => Math.hypot(place.x - other.x, place.y - other.y) > 17)) ?? places[0];
    put.push(p);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = PIPE_COLORS[fluid]; ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK; ctx.fillText(String(numbers.get(id)), p.x, p.y + 0.5);
  }
  ctx.restore();
}

/** What the pointer is on in the section, shown on the plan. */
function drawHovered(ed: Editor2D, screen: (p: Point) => Point): void {
  const id = get(sectionHover), floor = ed.currentFloor, { ctx } = ed;
  if (!id || !floor) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(37,99,235,0.6)'; ctx.fillStyle = 'rgba(37,99,235,0.3)'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const trace = (points: Point[], width: number, close = false) => {
    ctx.beginPath(); points.map(screen).forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    if (close) { ctx.closePath(); ctx.fill(); }
    ctx.lineWidth = width; ctx.stroke();
  };
  const wall = floor.walls.find(item => item.id === id), opening = floor.doors.find(item => item.id === id) ?? floor.windows.find(item => item.id === id), host = opening && floor.walls.find(item => item.id === opening.wallId);
  const pipe = floor.pipes?.find(item => item.id === id), item = floor.furniture.find(other => other.id === id), stair = floor.stairs?.find(other => other.id === id), column = floor.columns?.find(other => other.id === id);
  if (wall) { ctx.lineCap = 'butt'; const { spans } = wallPathProfile(wall); trace([spans[0].start, ...spans.map(span => span.end)], wall.thickness * ed.zoom + 6); }
  else if (opening && host) {
    const centre = openingPoint(opening, host), length = Math.hypot(host.end.x - host.start.x, host.end.y - host.start.y) || 1, reach = opening.width / 2 / length, dx = (host.end.x - host.start.x) * reach, dy = (host.end.y - host.start.y) * reach;
    ctx.lineCap = 'butt'; trace([{ x: centre.x - dx, y: centre.y - dy }, { x: centre.x + dx, y: centre.y + dy }], host.thickness * ed.zoom + 8);
  } else if (pipe) trace(pipe.points, pipe.diameter / 10 * ed.zoom + 10);
  else if (item) {
    const { width, depth } = getFurnitureSize(item), a = item.rotation * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    trace([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: item.position.x + (x * width * c - y * depth * s) / 2, y: item.position.y + (x * width * s + y * depth * c) / 2 })), 3, true);
  } else if (stair) trace(stairOutline(stair), 3, true);
  else if (column) { const p = screen(column.position); ctx.beginPath(); ctx.arc(p.x, p.y, (column.diameter || 30) / 2 * ed.zoom + 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  ctx.restore();
}

/** The pointer goes over the plan next to a section: the same thing lights up there. */
export function hoverForSection(ed: Editor2D, e: MouseEvent): void {
  if (!get(openSectionId)) return;
  const p = ed.mousePos, floor = ed.currentFloor;
  const hit = e.buttons || ed.currentTool !== 'select' || !floor || gripAt(ed, p) ? null
    : pipeAt(floor.pipes ?? [], p, 5 / ed.zoom) ?? findColumnAt(ed, p) ?? findStairAt(ed, p) ?? findFurnitureAt(ed, p) ?? findDoorAt(ed, p) ?? findWindowAt(ed, p) ?? findWallAt(ed, p);
  sectionHover.set(hit?.id ?? null);
}

/** The open line under a point of the plan: anywhere along it. */
function gripAt(ed: Editor2D, p: Point) {
  for (const { line, ends: [a, b] } of shownSections()) {
    if (!canSlide(ed, line)) continue;
    const { at } = sectionFrame({ ...line, start: a, end: b }), { u, v } = at(p), length = Math.hypot(b.x - a.x, b.y - a.y), middle = line.flipped ? -length / 2 : length / 2;
    if (Math.hypot(u - middle, v) * ed.zoom <= GRIP + 4 || (Math.abs(v) * ed.zoom <= 6 && Math.abs(u - middle) <= length / 2)) return line;
  }
  return null;
}
/** Which way the line under the pointer goes, for the cursor. */
export function slideCursor(ed: Editor2D): 'ns-resize' | 'ew-resize' | null {
  const line = ed.currentTool === 'select' && !badgeAt(ed, ed.mousePos) && gripAt(ed, ed.mousePos);
  if (!line) return null;
  const { into } = sectionFrame(line);
  return Math.abs(into.y) > Math.abs(into.x) ? 'ns-resize' : 'ew-resize';
}
function pressGrip(ed: Editor2D, e: MouseEvent, p: Point): boolean {
  const line = gripAt(ed, p), project = get(currentProject);
  if (!line || !project) return false;
  const { into } = sectionFrame(line), range = slideRange(line, floorsOfBuilding(project, project.activeFloorId));
  follow(e, event => {
    const by = Math.max(range.min, Math.min(range.max, ((event.clientX - e.clientX) * into.x + (event.clientY - e.clientY) * into.y) / ed.zoom));
    const move = (q: Point) => whole({ x: q.x + into.x * by, y: q.y + into.y * by });
    changeSection(line.id, { start: move(line.start), end: move(line.end) }); ed.markDirty();
  });
  return true;
}

function badgeAt(ed: Editor2D, p: Point) {
  for (const { line, ends } of shownSections()) {
    const end = ends.findIndex(q => Math.hypot(q.x - p.x, q.y - p.y) * ed.zoom <= BADGE + 3);
    if (end >= 0) return { line, ends, end };
  }
  return null;
}
export const onSectionLine = (ed: Editor2D, p: Point) => !!badgeAt(ed, p);

/** One Undo step for a drag from a press on the plan; `click` when the pointer did not move. */
function follow(e: MouseEvent, drag: (event: MouseEvent) => void, click?: () => void): void {
  let moving = false;
  const move = (event: MouseEvent) => {
    if (!moving) {
      if (Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 5) return;
      moving = true; beginUndoGroup();
    }
    drag(event);
  };
  const stop = (event?: Event) => {
    window.removeEventListener('mousemove', move, true); window.removeEventListener('mouseup', stop, true); window.removeEventListener('blur', stop);
    if (moving) endUndoGroup('Changed section lines'); else if (event?.type === 'mouseup') click?.();
  };
  window.addEventListener('mousemove', move, true); window.addEventListener('mouseup', stop, true); window.addEventListener('blur', stop);
}

/** A press on a letter: a click opens the section, or turns the gaze of the open one; a drag turns the line about its other end. On the open line itself, a drag slides it. */
export function pressSectionLine(ed: Editor2D, e: MouseEvent, p: Point): boolean {
  const hit = badgeAt(ed, p);
  if (!hit) return pressGrip(ed, e, p);
  if (facadeOf(hit.line.id) || ed.viewOnly) { if (!facadeOf(hit.line.id)) showSection(hit.line.id); return true; }
  const { line, ends, end } = hit, fixed = whole(ends[1 - end]), grabbed = ends[end];
  follow(e, event => {
    const to = whole(straight(fixed, { x: grabbed.x + (event.clientX - e.clientX) / ed.zoom, y: grabbed.y + (event.clientY - e.clientY) / ed.zoom }));
    if (Math.hypot(to.x - fixed.x, to.y - fixed.y) < 20) return;
    changeSection(line.id, end ? { start: fixed, end: to } : { start: to, end: fixed }); ed.markDirty();
  }, () => { if (line.id === get(openSectionId)) changeSection(line.id, { flipped: !line.flipped }); else showSection(line.id); });
  return true;
}

/** Escape forgets the first click, then leaves the tool. */
export function sectionKey(ed: Editor2D, e: KeyboardEvent): boolean {
  if (ed.currentTool !== 'section' || e.key !== 'Escape') return false;
  if (get(sectionStart)) sectionStart.set(null); else selectedTool.set('select');
  e.preventDefault(); ed.markDirty();
  return true;
}
