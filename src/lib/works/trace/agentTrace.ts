import { get } from 'svelte/store';
import type { BackgroundImage, Floor, Point, Project } from '$lib/models/types';
import { applyExternalProject, calibrationMode, currentProject, setActiveFloor } from '$lib/stores/project';
import { angleBetween, distance, type DraftOpening, type DraftWall } from './draft';
import { sheetInk } from './ink';
import { draftFromSheet, drawDraft, readingOf, sheetTexts } from './trace';
import { askingScale, frameRequest, placePdfSheet, placeSheet, resetPdfImport, scaleIsMissing, scaleIsRight, sheetOffer } from '../planImport';

/** The agent's side of turning a plan into walls: place the sheet, set its scale, draw the walls on it. */

const point = (value: any, what: string): Point => {
  if (!value || typeof value !== 'object' || !Number.isFinite(value.x) || !Number.isFinite(value.y)) throw new Error(`${what} must be a point {x, y} in plan centimetres.`);
  return { x: value.x, y: value.y };
};
const optional = (value: any, what: string) => value === undefined || value === null ? undefined : point(value, what);
const measure = (value: any, what: string, min: number, max: number) => {
  if (value === undefined || value === null) return undefined;
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${what} must be a number from ${min} to ${max}, in centimetres.`);
  return value as number;
};
const list = (value: any, what: string): any[] => { if (value === undefined || value === null) return []; if (!Array.isArray(value)) throw new Error(`"${what}" must be an array.`); return value; };

function floorOf(floorId: unknown): Floor {
  const project = get(currentProject), id = floorId ?? project?.activeFloorId, floor = project?.floors.find(f => f.id === id);
  if (!floor) throw new Error(`No floor "${id}".`);
  return floor;
}

const LONGEST = 4000;
async function picture(dataUrl: string, type: string): Promise<string> {
  const image = new Image();
  await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('The picture could not be read.')); image.src = dataUrl; });
  const zoom = Math.min(1, LONGEST / Math.max(image.naturalWidth, image.naturalHeight));
  if (zoom === 1 && (type === 'image/png' || type === 'image/jpeg')) return dataUrl;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.naturalWidth * zoom); canvas.height = Math.round(image.naturalHeight * zoom);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The picture could not be read.');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.9);
}

function describeSheet(floor: Floor) {
  const bg = floor.backgroundImage!, reading = readingOf(bg), found = draftFromSheet(bg), scale = reading?.scale;
  return {
    floorId: floor.id,
    scale: scale ? { ratio: Math.round(scale.ratio * 10) / 10, readFrom: scale.from, dimensionsThatAgree: scale.agree, ...(scale.announced ? { writtenOnTheSheet: scale.announced } : {}) } : null,
    linesInThePdf: !!reading,
    ...(found ? { foundInThePdf: { walls: found.walls.length, doors: found.openings.filter(o => o.kind === 'door').length, windows: found.openings.filter(o => o.kind === 'window').length, rooms: found.rooms.map(r => r.name), otherDrawingsOnThePage: found.others } } : {}),
  };
}

export async function importSheet(args: Record<string, any>) {
  const floor = floorOf(args.floorId), { type, data, name } = args.file ?? {};
  if (typeof data !== 'string' || typeof type !== 'string') throw new Error('No file was received.');
  if (floor.backgroundImage && !args.replaceSheet) throw new Error('A sheet already lies behind this floor. Use it as it is, or pass replaceSheet:true to put this one in its place.');
  const projectId = get(currentProject)!.id;
  let place: () => void;
  if (type === 'application/pdf') {
    const file = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], String(name));
    const pdf = await (await import('../pdfPlan')).openPdfPlan(file).catch(() => { throw new Error('The PDF could not be read: it may be damaged or locked by a password.'); });
    try {
      const page = args.page ?? (pdf.pages === 1 ? 1 : null);
      if (page === null) throw new Error(`This PDF has ${pdf.pages} pages. Say which one is the plan of this floor with "page".`);
      if (!Number.isInteger(page) || page < 1 || page > pdf.pages) throw new Error(`"page" must be from 1 to ${pdf.pages}.`);
      const sheet = await pdf.render(page);
      place = () => placePdfSheet(sheet);
    } finally { pdf.close(); }
  } else { const dataUrl = await picture(`data:${type};base64,${data}`, type); place = () => placeSheet(dataUrl, 1); }
  if (get(currentProject)?.id !== projectId) throw new Error('Another project was opened meanwhile; nothing was imported.');
  resetPdfImport();
  if (get(currentProject)!.activeFloorId !== floor.id) setActiveFloor(floor.id);
  place();
  const now = floorOf(floor.id);
  if (!now.backgroundImage) throw new Error('The editor is in Look (view only); nothing was changed. The user can switch it to Edit in the top bar.');
  // The agent sets the scale and draws: the questions to the user would be in the way.
  calibrationMode.set(false); askingScale.set(null); sheetOffer.set(null);
  const seen = describeSheet(now);
  return { ...seen, next: seen.foundInThePdf?.walls && seen.scale
    ? 'Call trace_plan with fromPdf:true to draw what the PDF holds, then look with view_plan and complete it.'
    : seen.scale ? 'The scale is set. Look at the sheet with view_plan and grid:true, then draw it with trace_plan.'
      : 'The scale is NOT set yet. Look with view_plan and grid:true, read two or three written dimensions, and call set_plan_scale before anything is drawn.' };
}

/** The scale of the sheet from lengths written on it, and its tilt from a line that should be level or upright. */
export function scaleSheet(args: Record<string, any>) {
  const floor = floorOf(args.floorId), bg = floor.backgroundImage;
  if (!bg) throw new Error('No sheet lies behind this floor. Import one with import_plan.');
  if (floor.walls.length && !args.evenWithWalls) throw new Error('Walls are already drawn on this floor and would no longer fit the sheet. Pass evenWithWalls:true to rescale the sheet anyway.');
  const known = list(args.dimensions, 'dimensions').map((d, i) => {
    const from = point(d?.from, `dimensions[${i}].from`), to = point(d?.to, `dimensions[${i}].to`), cm = measure(d?.lengthCm, `dimensions[${i}].lengthCm`, 10, 20000);
    if (cm === undefined) throw new Error(`dimensions[${i}].lengthCm is missing.`);
    if (distance(from, to) < 1) throw new Error(`dimensions[${i}]: the two points are the same.`);
    return { from, to, cm, factor: cm / distance(from, to) };
  });
  if (!known.length && !args.straightLine) throw new Error('Give "dimensions": [{from, to, lengthCm}], each a written dimension and where its two ends are now.');
  const factors = known.map(k => k.factor).sort((a, b) => a - b), factor = factors.length ? factors.length % 2 ? factors[factors.length >> 1] : (factors[factors.length / 2 - 1] + factors[factors.length / 2]) / 2 : 1;
  let turn = 0;
  if (args.straightLine) {
    const a = point(args.straightLine.from, 'straightLine.from'), b = point(args.straightLine.to, 'straightLine.to'), level = angleBetween([a, b], [{ x: 0, y: 0 }, { x: 1, y: 0 }]) < 45;
    turn = -Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + (level ? 0 : 90);
    while (turn > 45) turn -= 180; while (turn < -45) turn += 180;
    if (Math.abs(turn) > 45) turn = 0;
  }
  const next: Project = JSON.parse(JSON.stringify(get(currentProject))), sheet = next.floors.find(f => f.id === floor.id)!.backgroundImage as BackgroundImage;
  sheet.scale *= factor; sheet.rotation = Math.round((sheet.rotation + turn) * 1000) / 1000;
  const changed = applyExternalProject(next, 'Set the scale of the plan');
  if (known.length) scaleIsRight();
  frameRequest.update(n => n + 1);
  const spread = factors.length > 1 ? (factors[factors.length - 1] / factors[0] - 1) * 100 : 0;
  return {
    changed, scaledBy: Math.round(factor * 10000) / 10000, turnedDegrees: Math.round(turn * 100) / 100,
    dimensions: known.map(k => ({ writtenCm: k.cm, measuredNowCm: Math.round(k.cm / k.factor * factor * 10) / 10 })),
    ...(spread > 3 ? { warning: `The dimensions disagree by ${Math.round(spread)} %. One was misread or misplaced, or the photo is taken at an angle: check them with view_plan and a region, and call this again.` }
      : factors.length === 1 ? { advice: 'Only one dimension was used. A second one, in the other direction, would confirm it.' } : {}),
    note: 'Every position on the sheet has changed: look again with view_plan before giving coordinates.',
  };
}

export async function tracePlan(args: Record<string, any>) {
  const floor = floorOf(args.floorId), bg = floor.backgroundImage, projectId = get(currentProject)!.id;
  if (scaleIsMissing(bg)) throw new Error('The scale of the sheet is not set, so nothing can be drawn at its true size. Read two or three written dimensions on it with view_plan and grid:true, then call set_plan_scale.');
  const walls: DraftWall[] = list(args.walls, 'walls').map((w, i) => ({ start: point(w?.start, `walls[${i}].start`), end: point(w?.end, `walls[${i}].end`), thickness: measure(w.thickness, `walls[${i}].thickness`, 2, 150), height: measure(w.height, `walls[${i}].height`, 20, 1500), force: w.force === true }));
  const openings: DraftOpening[] = [];
  for (const [kind, name] of [['door', 'doors'], ['window', 'windows']] as const) list(args[name], name).forEach((o, i) => {
    const at = `${name}[${i}]`, from = point(o?.from, `${at}.from`), to = point(o?.to, `${at}.to`);
    if (distance(from, to) < 20 || distance(from, to) > 1200) throw new Error(`${at} is ${Math.round(distance(from, to))} cm wide: "from" and "to" are its two sides along the wall.`);
    openings.push({ kind, from, to, type: typeof o.type === 'string' ? o.type : undefined, height: measure(o.height, `${at}.height`, 20, 600), sillHeight: measure(o.sillHeight, `${at}.sillHeight`, 0, 400), hinge: optional(o.hinge, `${at}.hinge`), opensTowards: optional(o.opensTowards, `${at}.opensTowards`) });
  });
  const rooms = list(args.rooms, 'rooms').map((r, i) => { if (typeof r?.name !== 'string' || !r.name.trim()) throw new Error(`rooms[${i}].name is missing.`); return { name: r.name.trim().slice(0, 60), at: point(r.at, `rooms[${i}].at`) }; });
  if (walls.length > 300 || openings.length > 300 || rooms.length > 100) throw new Error('At most 300 walls, 300 openings and 100 rooms per call.');
  const height = measure(args.wallHeight, 'wallHeight', 100, 1500), description = typeof args.description === 'string' ? args.description.slice(0, 80) : 'Traced the plan';
  if (args.fromPdf) {
    const found = draftFromSheet(bg);
    if (!found) throw new Error('No lines of a PDF are at hand for this floor: the sheet is a picture or a scan, or the page was reloaded since. Import the PDF again (replaceSheet:true), or give the walls yourself.');
    if (!found.walls.length) throw new Error('No walls were recognised in the lines of this PDF. Look at it with view_plan and give the walls yourself.');
    return { ...drawDraft({ walls: [...found.walls, ...walls], openings: [...found.openings, ...openings], rooms: [...found.rooms, ...rooms] }, floor.id, { replace: args.replace === true, height, description }), textsOnTheSheet: sheetTexts(bg).filter(t => t.text.length < 40).slice(0, 150) };
  }
  if (!walls.length && !openings.length && !rooms.length) throw new Error('Give "walls", "doors", "windows" or "rooms", or fromPdf:true.');
  const ink = bg ? await sheetInk(bg) : null;
  if (get(currentProject)?.id !== projectId) throw new Error('Another project was opened meanwhile; nothing was drawn.');
  return { ...drawDraft({ walls, openings, rooms }, floor.id, { ink, replace: args.replace === true, height, description }), checkedOnTheSheet: !!ink };
}
