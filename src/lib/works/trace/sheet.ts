import type { Point } from '$lib/models/types';

/** What a PDF page is drawn with. Points (1/72 inch), x right and y down, from the top left corner. */
export interface SheetLine { a: Point; b: Point; /** Side of a filled shape rather than a stroke. */ fill: boolean }
export interface SheetArc { centre: Point; radius: number; from: Point; to: Point }
/** `at` is the middle of the text, `angle` its direction in degrees. */
export interface SheetText { text: string; at: Point; size: number; width: number; angle: number }
export interface SheetLines { width: number; height: number; lines: SheetLine[]; arcs: SheetArc[]; texts: SheetText[] }

/** The parts of a pdf.js page this reader uses. */
interface Page {
  getViewport(options: { scale: number }): { width: number; height: number; transform: number[] };
  getOperatorList(): Promise<{ fnArray: ArrayLike<number>; argsArray: any[] }>;
  getTextContent(): Promise<{ items: any[] }>;
}
interface Layers { isVisible(group: any): boolean }
type Matrix = readonly number[];

const MAX_LINES = 60_000;
const times = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const at = (m: Matrix, x: number, y: number): Point => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** The strokes, filled shapes and texts of a page. Null when it holds none to speak of: a scan, or a page of text. */
export async function readSheetLines(page: Page, OPS: Record<string, number>, layers?: Layers | null): Promise<SheetLines | null> {
  const view = page.getViewport({ scale: 1 });
  const [{ fnArray, argsArray }, content] = await Promise.all([page.getOperatorList(), page.getTextContent()]);
  const lines: SheetLine[] = [], chains: Point[][] = [];
  let matrix: Matrix = view.transform, white = false, hidden = 0;
  const saved: { matrix: Matrix; white: boolean }[] = [], marks: boolean[] = [];
  const strokes = new Set([OPS.stroke, OPS.closeStroke]), both = new Set([OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const fills = new Set([OPS.fill, OPS.eoFill]);

  const outline = (data: ArrayLike<number>, fill: boolean, closed: boolean) => {
    let i = 0, first: Point | null = null, last: Point | null = null, chain: Point[] = [];
    const end = () => { if (!fill && chain.length > 1) chains.push(chain); chain = []; };
    const go = (to: Point) => {
      if (last && gap(last, to) > 0.01) { if (lines.length < MAX_LINES) lines.push({ a: last, b: to, fill }); chain.push(to); }
      last = to;
    };
    const curve = (p1: Point, p2: Point, p3: Point) => {
      const p0 = last ?? p1;
      for (let step = 1; step <= 8; step++) {
        const t = step / 8, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
        chain.push({ x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y });
      }
      last = p3;
    };
    while (i < data.length) {
      const op = data[i++];
      if (op === 0) { if (closed && first) go(first); end(); first = last = at(matrix, data[i], data[i + 1]); chain = [last]; i += 2; }
      else if (op === 1) { go(at(matrix, data[i], data[i + 1])); i += 2; }
      else if (op === 2) { curve(at(matrix, data[i], data[i + 1]), at(matrix, data[i + 2], data[i + 3]), at(matrix, data[i + 4], data[i + 5])); i += 6; }
      else if (op === 3) {
        const p0: Point = last ?? at(matrix, data[i], data[i + 1]), q = at(matrix, data[i], data[i + 1]), p3 = at(matrix, data[i + 2], data[i + 3]);
        curve({ x: p0.x + (q.x - p0.x) * 2 / 3, y: p0.y + (q.y - p0.y) * 2 / 3 }, { x: p3.x + (q.x - p3.x) * 2 / 3, y: p3.y + (q.y - p3.y) * 2 / 3 }, p3); i += 4;
      } else if (op === 4) { if (first) go(first); } else break;
    }
    if (closed && first) go(first);
    end();
  };

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i], args = argsArray[i];
    if (fn === OPS.save) saved.push({ matrix, white });
    else if (fn === OPS.restore) { const s = saved.pop(); if (s) ({ matrix, white } = s); }
    else if (fn === OPS.transform) matrix = times(matrix, args);
    else if (fn === OPS.paintFormXObjectBegin) { saved.push({ matrix, white }); if (args[0]) matrix = times(matrix, args[0]); }
    else if (fn === OPS.paintFormXObjectEnd) { const s = saved.pop(); if (s) ({ matrix, white } = s); }
    else if (fn === OPS.setFillRGBColor) white = typeof args[0] === 'string' ? /^#f[0-9a-f]f[0-9a-f]f[0-9a-f]$/i.test(args[0]) : false;
    else if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps) {
      const off = args?.[0] === 'OC' && !!args[1] && !!layers && !layers.isVisible(args[1]);
      marks.push(off); if (off) hidden++;
    } else if (fn === OPS.endMarkedContent) { if (marks.pop()) hidden--; }
    else if (fn === OPS.constructPath && !hidden) {
      const [op, data] = args, path = data?.[0];
      if (!path || typeof path.length !== 'number') continue;
      if (strokes.has(op) || both.has(op)) outline(path, false, op === OPS.closeStroke || op === OPS.closeFillStroke || op === OPS.closeEOFillStroke);
      else if (fills.has(op) && !white) outline(path, true, true);
    }
  }

  const texts: SheetText[] = [];
  for (const item of content.items) {
    const text = typeof item.str === 'string' ? item.str.trim() : '';
    if (!text) continue;
    const m = times(view.transform, item.transform), size = Math.hypot(m[2], m[3]), angle = Math.atan2(m[1], m[0]);
    const cos = Math.cos(angle), sin = Math.sin(angle), up = size * 0.35;
    texts.push({ text, size, width: item.width, angle: angle * 180 / Math.PI, at: { x: m[4] + cos * item.width / 2 + sin * up, y: m[5] + sin * item.width / 2 - cos * up } });
  }
  if (lines.length < 12) return null;
  return { width: view.width, height: view.height, lines, arcs: findArcs(chains), texts: joinTexts(texts) };
}

/** Some files write a text letter by letter: put neighbours on one line back together. */
function joinTexts(texts: SheetText[]): SheetText[] {
  const out: SheetText[] = [];
  for (const next of texts) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.angle - next.angle) < 1 && Math.abs(last.size - next.size) < 0.1 * last.size) {
      const a = last.angle * Math.PI / 180, dx = next.at.x - last.at.x, dy = next.at.y - last.at.y;
      const along = dx * Math.cos(a) + dy * Math.sin(a) - (last.width + next.width) / 2, across = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a));
      if (across < 0.2 * last.size && along > -0.3 * last.size && along < 0.45 * last.size) {
        const width = last.width + Math.max(0, along) + next.width, shift = (width - last.width) / 2;
        last.text += (along > 0.15 * last.size ? ' ' : '') + next.text;
        last.at = { x: last.at.x + Math.cos(a) * shift, y: last.at.y + Math.sin(a) * shift }; last.width = width;
        continue;
      }
    }
    out.push({ ...next });
  }
  return out;
}

/** Circle arcs of 40 to 110 degrees, drawn as curves or as chains of short lines: a door's swing. */
export function findArcs(chains: Point[][]): SheetArc[] {
  // A program may write every little line of an arc as a path of its own.
  const joined: Point[][] = [];
  for (const chain of chains) {
    const last = joined[joined.length - 1];
    if (last && chain.length === 2 && gap(last[last.length - 1], chain[0]) < 0.02) last.push(chain[1]); else joined.push([...chain]);
  }
  const arcs: SheetArc[] = [];
  for (const points of joined) {
    let i = 0;
    while (i + 3 < points.length) {
      let turn = 0, j = i + 1;
      const step = (k: number) => {
        const a = points[k - 1], b = points[k], c = points[k + 1];
        const x1 = b.x - a.x, y1 = b.y - a.y, x2 = c.x - b.x, y2 = c.y - b.y;
        return Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2);
      };
      const first = step(j);
      while (j + 1 < points.length) {
        const s = step(j);
        if (Math.abs(s) < 0.004 || Math.abs(s) > 0.7 || Math.sign(s) !== Math.sign(first) || Math.abs(s - first) > Math.abs(first) * 0.8) break;
        turn += s; j++;
      }
      const run = points.slice(i, j + 1);
      if (run.length >= 4) {
        const c = centreOf(run[0], run[run.length >> 1], run[run.length - 1]);
        const radius = c ? gap(c, run[0]) : 0;
        if (c && run.every(p => Math.abs(gap(c, p) - radius) < radius * 0.03)) {
          const sweep = 2 * Math.asin(Math.min(1, gap(run[0], run[run.length - 1]) / 2 / radius)) * 180 / Math.PI;
          if (sweep > 40 && Math.abs(turn) < 1.95) arcs.push({ centre: c, radius, from: run[0], to: run[run.length - 1] });
        }
      }
      i = Math.max(j - 1, i + 1);
    }
  }
  return arcs;
}

function centreOf(a: Point, b: Point, c: Point): Point | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-6) return null;
  const A = a.x * a.x + a.y * a.y, B = b.x * b.x + b.y * b.y, C = c.x * c.x + c.y * c.y;
  return { x: (A * (b.y - c.y) + B * (c.y - a.y) + C * (a.y - b.y)) / d, y: (A * (c.x - b.x) + B * (a.x - c.x) + C * (b.x - a.x)) / d };
}
