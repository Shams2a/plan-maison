import { jsPDF } from 'jspdf';
import { pdfText } from '$lib/utils/pdfText';
import type { SectionDrawing } from './section';
import { sectionSheet, sheetSvg, type Measures, type Sheet } from './sectionSheet';

const SCALES = [20, 50, 75, 100, 125, 150, 200, 250, 500, 1000, 2000];
const MARGIN = 10, HEADER = 14, FOOTER = 12;
export interface SheetTitle { project: string; title: string; state: string; date: string; note: string; scale: (n: number) => string; lang?: string }

/** The largest usual scale at which the drawing fits an A4 page, or an A3 when A4 would be smaller than 1:100. */
export function sheetLayout(drawing: SectionDrawing, measures: Measures): { sheet: Sheet; scale: number; format: 'a4' | 'a3'; orientation: 'landscape' | 'portrait'; page: [number, number] } {
  const fit = (format: 'a4' | 'a3', orientation: 'landscape' | 'portrait') => {
    const [long, short] = format === 'a4' ? [297, 210] : [420, 297], page: [number, number] = orientation === 'landscape' ? [long, short] : [short, long];
    for (const scale of SCALES) {
      const mm = scale / 10, sheet = sectionSheet(drawing, mm, measures);
      if ((sheet.box.right - sheet.box.left) / mm <= page[0] - 2 * MARGIN && (sheet.box.top - sheet.box.bottom) / mm <= page[1] - 2 * MARGIN - HEADER - FOOTER || scale === SCALES[SCALES.length - 1]) return { sheet, scale, format, orientation, page };
    }
    throw new Error('unreachable');
  };
  const best = (format: 'a4' | 'a3') => { const flat = fit(format, 'landscape'), tall = fit(format, 'portrait'); return tall.scale < flat.scale ? tall : flat; };
  const small = best('a4');
  return small.scale <= 100 ? small : best('a3');
}

/** The section as a page to print at a true scale, all in lines and text. */
export function sectionPdf(drawing: SectionDrawing, measures: Measures, title: SheetTitle): jsPDF {
  const { sheet, scale, format, orientation, page } = sheetLayout(drawing, measures), mm = scale / 10, { box, shapes } = sheet;
  const pdf = new jsPDF({ unit: 'mm', format, orientation });
  const left = (page[0] - (box.right - box.left) / mm) / 2, top = MARGIN + HEADER + (page[1] - 2 * MARGIN - HEADER - FOOTER - (box.top - box.bottom) / mm) / 2;
  const x = (u: number) => left + (u - box.left) / mm, y = (z: number) => top + (box.top - z) / mm;
  const write = (value: string, atX: number, atY: number, options: { size: number; bold?: boolean; color?: string; align?: 'left' | 'center' | 'right' }) => {
    pdf.setFont('helvetica', options.bold ? 'bold' : 'normal'); pdf.setFontSize(options.size * 72 / 25.4); pdf.setTextColor(options.color ?? '#1f2937');
    pdfText(pdf, value, atX, atY, { align: options.align ?? 'left', lang: title.lang });
  };
  pdf.setLineJoin('round');
  for (const shape of shapes) {
    if (shape.type === 'text') {
      const size = shape.size / mm, align = ({ start: 'left', middle: 'center', end: 'right' } as const)[shape.anchor];
      if (!shape.upright) { write(shape.text, x(shape.at.u), y(shape.at.z) + size * 0.35, { size, bold: shape.bold, color: shape.color, align }); continue; }
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(size * 72 / 25.4); pdf.setTextColor(shape.color);
      pdf.text(shape.text, x(shape.at.u) + size * 0.35, y(shape.at.z) + pdf.getTextWidth(shape.text) / 2, { angle: 90 });
      continue;
    }
    const opacity = shape.type === 'path' ? shape.opacity : undefined;
    if (opacity !== undefined) { pdf.saveGraphicsState(); pdf.setGState(pdf.GState({ opacity, 'stroke-opacity': opacity })); }
    if (shape.fill) pdf.setFillColor(shape.fill);
    if (shape.stroke) { pdf.setDrawColor(shape.stroke); pdf.setLineWidth((shape.width ?? 0) / mm); }
    const style = shape.fill && shape.stroke ? 'FD' : shape.fill ? 'F' : 'S';
    if (shape.type === 'circle') pdf.circle(x(shape.at.u), y(shape.at.z), shape.radius / mm, style);
    else {
      pdf.setLineDashPattern(shape.dash?.map(value => value / mm) ?? [], 0);
      const [first, ...rest] = shape.points.map(p => [x(p.u), y(p.z)]);
      pdf.lines(rest.map((p, i) => { const from = i ? rest[i - 1] : first; return [p[0] - from[0], p[1] - from[1]]; }), first[0], first[1], [1, 1], style, shape.closed);
      pdf.setLineDashPattern([], 0);
    }
    if (opacity !== undefined) pdf.restoreGraphicsState();
  }
  const right = page[0] - MARGIN;
  write(title.title, MARGIN, MARGIN + 5, { size: 5, bold: true });
  write(`${title.project} · ${title.state}`, MARGIN, MARGIN + 10, { size: 3 });
  write(title.scale(scale), right, MARGIN + 5, { size: 3.5, bold: true, align: 'right' });
  write(title.date, right, MARGIN + 10, { size: 3, align: 'right' });
  // A bar to check the scale of the printed page.
  const metres = scale <= 50 ? 1 : scale <= 200 ? 2 : scale <= 500 ? 5 : 20, bar = metres * 100 / mm, base = page[1] - MARGIN;
  pdf.setDrawColor('#1f2937'); pdf.setLineWidth(0.3); pdf.line(right - bar, base - 1, right, base - 1);
  for (const at of [right - bar, right]) pdf.line(at, base - 2.2, at, base + 0.2);
  write(measures.length(metres * 100), right - bar / 2, base - 2.5, { size: 2.5, align: 'center' });
  write(title.note, MARGIN, base, { size: 2.5, color: '#64748b' });
  return pdf;
}

/** The section as a picture, 2400 pixels wide. */
export async function sectionPng(sheet: Sheet): Promise<Blob> {
  const { width, height, viewBox, inner } = sheetSvg(sheet), pixels = 2400, tall = Math.round(pixels * height / width);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${tall}" viewBox="${viewBox}"><rect width="100%" height="100%" fill="#ffffff"/>${inner}</svg>`)}`;
  await image.decode();
  const canvas = document.createElement('canvas'); canvas.width = pixels; canvas.height = tall;
  canvas.getContext('2d')!.drawImage(image, 0, 0);
  return new Promise((done, failed) => canvas.toBlob(blob => blob ? done(blob) : failed(new Error('No image')), 'image/png'));
}
