import { derived, get, writable } from 'svelte/store';
import type { Point, SectionLine } from '$lib/models/types';
import { commitSections, currentProject, elevationWallId, selectedElementId, selectedElementIds, selectedRoomId, selectedTool } from '$lib/stores/project';
import { workPhase } from '../phase';
import { pipesShown } from '../pipes/pipeTool';
import { shownProject } from '../shownFloor';
import { floorsOfBuilding } from '$lib/utils/buildings';
import { drawSection, nextSectionName } from './section';

/** The section drawing on screen instead of the plan; null shows the plan. A view choice: not saved. */
export const openSectionId = writable<string | null>(null);
/** An elevation or a section lies over the plan, which then leaves the keys alone. */
export const planCovered = derived([elevationWallId, openSectionId], ids => ids.some(Boolean));
/** The first click of the section tool. */
export const sectionStart = writable<Point | null>(null);
export const sectionFurniture = writable(true);

export const openSection = derived([currentProject, openSectionId], ([project, id]) => project?.sections?.find(line => line.id === id) ?? null);
/** The open section as the chosen state of the works shows the building of the active floor. */
export const sectionDrawing = derived([currentProject, openSection, sectionFurniture, workPhase, pipesShown], ([project, line, furniture]) => {
  if (!project || !line) return null;
  const shown = shownProject(project);
  return drawSection(floorsOfBuilding(shown, shown.activeFloorId), line, { furniture });
});

export function showSection(id: string | null): void {
  selectedElementId.set(null); selectedElementIds.set(new Set()); selectedRoomId.set(null); selectedTool.set('select');
  openSectionId.set(id);
}

/** Keep the drawn line under the next free letter, and show its section. */
export function addSection(start: Point, end: Point): void {
  // Drawn right to left or bottom to top, the view would be from behind: start where one reads from.
  const reads = Math.abs(end.x - start.x) >= Math.abs(end.y - start.y) ? end.x > start.x : end.y > start.y;
  const id = crypto.randomUUID();
  commitSections(lines => [...lines, { id, name: nextSectionName(lines), start: reads ? start : end, end: reads ? end : start }]);
  sectionStart.set(null);
  if (get(currentProject)?.sections?.some(line => line.id === id)) showSection(id);
}
export function changeSection(id: string, updates: Partial<Omit<SectionLine, 'id'>>, key?: string): void {
  commitSections(lines => lines.map(line => line.id === id ? { ...line, ...updates } : line), key && `section-${key}-${id}`);
}
export function deleteSection(id: string): void {
  showSection(null);
  commitSections(lines => lines.filter(line => line.id !== id));
}
