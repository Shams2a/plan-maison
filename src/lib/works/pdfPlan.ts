import type { PDFDocumentLoadingTask } from 'pdfjs-dist';
import { readSheetLines, type SheetLines } from './trace/sheet';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/** Longest side of the picture a page becomes. The picture is saved in the project, so it stays moderate. */
const MAX_PIXELS = 3500;
/** A PDF point is 1/72 inch of paper; on a 1:100 print one paper centimetre is a metre. */
const CM_PER_POINT_AT_1_100 = 2.54 / 72 * 100;

export interface PdfPage {
  dataUrl: string; scale: number;
  /** What the page is drawn with, when it holds lines rather than a scan, and the picture's pixels per point. */
  lines: SheetLines | null; zoom: number;
}
export interface PdfPlan {
  pages: number;
  /** A page as a picture, and the plan centimetres one pixel covers when the sheet is at 1:100. */
  render(page: number): Promise<PdfPage>;
  close(): void;
}

/** Open a PDF from the user's disk. It is read in this browser and sent nowhere. pdf.js loads on first use. */
export async function openPdfPlan(file: File): Promise<PdfPlan> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task: PDFDocumentLoadingTask = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  let pdf;
  try { pdf = await task.promise; } catch (error) { void task.destroy(); throw error; }
  return {
    pages: pdf.numPages,
    async render(number) {
      const page = await pdf.getPage(number), size = page.getViewport({ scale: 1 });
      const zoom = MAX_PIXELS / Math.max(size.width, size.height), viewport = page.getViewport({ scale: zoom });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport, background: '#ffffff' }).promise;
      // Line drawings are smaller and sharper as PNG; a scanned sheet is far smaller as JPEG.
      const png = canvas.toDataURL('image/png'), jpeg = canvas.toDataURL('image/jpeg', 0.85);
      const dataUrl = png.length <= 2_000_000 || png.length <= jpeg.length ? png : jpeg;
      canvas.width = canvas.height = 0;
      if (!dataUrl.startsWith('data:image/')) throw new Error('The page could not be drawn.');
      // Reading the lines is a help: a page it fails on is still a plan to draw over.
      const lines = await readSheetLines(page, pdfjs.OPS, await pdf.getOptionalContentConfig()).catch(() => null);
      return { dataUrl, scale: CM_PER_POINT_AT_1_100 / zoom, lines, zoom };
    },
    close() { void task.destroy(); },
  };
}
