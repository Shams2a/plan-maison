import { get } from 'svelte/store';
import type { Point, SectionLine } from '$lib/models/types';
import { beginUndoGroup, currentProject, endUndoGroup, selectedTool } from '$lib/stores/project';
import type { Editor2D } from '$lib/utils/editor2d/context';
import { floorsOfBuilding } from '$lib/utils/buildings';
import { sectionFrame, sectionsOf, shownLine } from './section';
import { addSection, changeSection, sectionStart, showSection } from './sectionTool';

const BADGE = 11, INK = '#0f172a';
const whole = (p: Point): Point => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });

/** The end of a line made level or upright when it nearly is. The line is long, so the usual 10° would hold too much. */
export function straight(from: Point, to: Point): Point {
  const dx = Math.abs(to.x - from.x), dy = Math.abs(to.y - from.y);
  return dy < dx * 0.05 ? { x: to.x, y: from.y } : dx < dy * 0.05 ? { x: from.x, y: to.y } : to;
}

/** The lines of the plan with their ends as shown. */
function shownSections(): { line: SectionLine; ends: [Point, Point] }[] {
  const project = get(currentProject), lines = sectionsOf(project);
  if (!project || !lines.length) return [];
  const floors = floorsOfBuilding(project, project.activeFloorId);
  return lines.map(line => ({ line, ends: shownLine(line, floors) }));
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
  for (const { line, ends } of shownSections()) stroke(ends, line, line.name);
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

function badgeAt(ed: Editor2D, p: Point) {
  for (const { line, ends } of shownSections()) {
    const end = ends.findIndex(q => Math.hypot(q.x - p.x, q.y - p.y) * ed.zoom <= BADGE + 3);
    if (end >= 0) return { line, ends, end };
  }
  return null;
}
export const onSectionLine = (ed: Editor2D, p: Point) => !!badgeAt(ed, p);

/** A press on a letter: a click opens the section, a drag turns the line about its other end. */
export function pressSectionLine(ed: Editor2D, e: MouseEvent, p: Point): boolean {
  const hit = badgeAt(ed, p);
  if (!hit) return false;
  const { line, ends, end } = hit, fixed = whole(ends[1 - end]), grabbed = ends[end];
  let moving = false;
  const move = (event: MouseEvent) => {
    const dx = event.clientX - e.clientX, dy = event.clientY - e.clientY;
    if (!moving) {
      if (Math.hypot(dx, dy) < 5) return;
      moving = true; beginUndoGroup();
    }
    const to = whole(straight(fixed, { x: grabbed.x + dx / ed.zoom, y: grabbed.y + dy / ed.zoom }));
    if (Math.hypot(to.x - fixed.x, to.y - fixed.y) < 20) return;
    changeSection(line.id, end ? { start: fixed, end: to } : { start: to, end: fixed }); ed.markDirty();
  };
  const stop = (event?: Event) => {
    window.removeEventListener('mousemove', move, true); window.removeEventListener('mouseup', stop, true); window.removeEventListener('blur', stop);
    if (moving) endUndoGroup('Changed section lines'); else if (event?.type === 'mouseup') showSection(line.id);
  };
  window.addEventListener('mousemove', move, true); window.addEventListener('mouseup', stop, true); window.addEventListener('blur', stop);
  return true;
}

/** Escape forgets the first click, then leaves the tool. */
export function sectionKey(ed: Editor2D, e: KeyboardEvent): boolean {
  if (ed.currentTool !== 'section' || e.key !== 'Escape') return false;
  if (get(sectionStart)) sectionStart.set(null); else selectedTool.set('select');
  e.preventDefault(); ed.markDirty();
  return true;
}
