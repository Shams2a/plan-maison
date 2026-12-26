import { derived, get, writable } from 'svelte/store';
import type { Point, Project, SectionLine } from '$lib/models/types';
import { commitSections, currentProject, selectedElementId, selectedElementIds, selectedRoomId, selectedTool } from '$lib/stores/project';
import { workPhase } from '../phase';
import { pipesShown } from '../pipes/pipeTool';
import { shownProject } from '../shownFloor';
import { floorsOfBuilding } from '$lib/utils/buildings';
import { showPlanNotice } from '$lib/stores/planNotice';
import { frameRequest } from '../planImport';
import { drawSection, facadeLine, looksAway, middleLine, nextSectionName, sectionWay, type FacadeSide, type SectionWay } from './section';

/** The section or facade drawn next to the plan; null shows the plan alone. A view choice: not saved. */
export const openSectionId = writable<string | null>(null);
/** What the pointer is on, in the section or on the plan: both show it. */
export const sectionHover = writable<string | null>(null);
/** The first click of the section tool. */
export const sectionStart = writable<Point | null>(null);
export const sectionFurniture = writable(false);

const FACADE = 'facade:';
/** Facades follow the house as it is, so they are not kept in the file. */
export const facadeOf = (id: string | null) => id?.startsWith(FACADE) ? id.slice(FACADE.length) as FacadeSide : null;
const houseOf = (project: Project) => floorsOfBuilding(project, project.activeFloorId);

export const openSection = derived([currentProject, openSectionId], ([project, id]): SectionLine | null => {
  const side = facadeOf(id);
  if (!project || !id) return null;
  if (!side) return project.sections?.find(line => line.id === id) ?? null;
  const line = facadeLine(houseOf(project), side);
  return line && { id, name: '', ...line };
});
/** The open section as the chosen state of the works shows the building of the active floor. */
export const sectionDrawing = derived([currentProject, openSection, sectionFurniture, workPhase, pipesShown], ([project, line, furniture]) => {
  if (!project || !line) return null;
  const shown = shownProject(project);
  return drawSection(floorsOfBuilding(shown, shown.activeFloorId), line, { furniture });
});

/** The building as the chosen state of the works shows it. */
export const sectionFloors = derived([currentProject, workPhase, pipesShown], ([project]) => project ? houseOf(shownProject(project)) : []);

export function showSection(id: string | null): void {
  const beside = !!get(openSectionId) !== !!id;
  selectedElementId.set(null); selectedElementIds.set(new Set()); selectedRoomId.set(null); selectedTool.set('select');
  sectionHover.set(null); sectionStart.set(null); openSectionId.set(id);
  // The plan has more or less room than before: show the whole house again, once it has its new size.
  if (beside) setTimeout(() => frameRequest.update(n => n + 1), 60);
}
export const showFacade = (side: FacadeSide): void => showSection(FACADE + side);

/** The section along or across the house: the one there is, else a new one through its middle. */
export function showWay(way: SectionWay): void {
  const project = get(currentProject), floors = project ? houseOf(project) : [];
  const line = project?.sections?.find(item => sectionWay(item, floors) === way);
  if (line) { showSection(line.id); return; }
  const middle = middleLine(floors, way);
  if (middle) addSection(middle.start, middle.end); else showPlanNotice({ work: 'sectionEmpty', tone: 'blocked' });
}
/** One click for a first drawing: the section looked at last, else one along the house. */
export function openSections(): void {
  if (get(openSectionId)) { showSection(null); return; }
  if (last && get(currentProject)?.sections?.some(line => line.id === last)) showSection(last); else showWay('length');
}
let last: string | null = null;
openSectionId.subscribe(id => { if (id && !facadeOf(id)) last = id; });

/** Keep the drawn line under the next free letter, and show its section. */
export function addSection(start: Point, end: Point): void {
  // Drawn right to left or bottom to top, the view would be from behind: start where one reads from.
  const reads = Math.abs(end.x - start.x) >= Math.abs(end.y - start.y) ? end.x > start.x : end.y > start.y;
  const id = crypto.randomUUID(), project = get(currentProject), line = { start: reads ? start : end, end: reads ? end : start };
  // Beside the house, look at it rather than away from it.
  const flipped = !!project && looksAway(line, houseOf(project));
  commitSections(lines => [...lines, { id, name: nextSectionName(lines), ...line, ...flipped && { flipped } }]);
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
