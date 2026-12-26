import type { BackgroundImage, Point } from '$lib/models/types';

/** How dark the imported sheet is, 0 to 255, on a grid of plan centimetres. The paper around each spot counts as white. */
export interface Ink { data: Uint8Array; width: number; height: number; originX: number; originY: number; cmPerPixel: number }

export const isOnSheet = (ink: Ink, p: Point) => p.x >= ink.originX && p.y >= ink.originY && p.x < ink.originX + ink.width * ink.cmPerPixel && p.y < ink.originY + ink.height * ink.cmPerPixel;

export function inkAt(ink: Ink, x: number, y: number): number {
  const px = (x - ink.originX) / ink.cmPerPixel - 0.5, py = (y - ink.originY) / ink.cmPerPixel - 0.5, x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0;
  const read = (i: number, j: number) => i < 0 || j < 0 || i >= ink.width || j >= ink.height ? 0 : ink.data[j * ink.width + i];
  return (read(x0, y0) * (1 - fx) + read(x0 + 1, y0) * fx) * (1 - fy) + (read(x0, y0 + 1) * (1 - fx) + read(x0 + 1, y0 + 1) * fx) * fy;
}

/** Darkness against the paper around it, so that a shadow on a photo or a grey scan is not taken for ink. */
export function inkFromPixels(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const light = new Uint8Array(width * height), block = 64, cols = Math.ceil(width / block), rows = Math.ceil(height / block), paper = new Float32Array(cols * rows);
  for (let i = 0; i < light.length; i++) light[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const counts = new Uint32Array(256); let n = 0;
    for (let y = r * block; y < Math.min(height, (r + 1) * block); y += 2) for (let x = c * block; x < Math.min(width, (c + 1) * block); x += 2) { counts[light[y * width + x]]++; n++; }
    let left = n * 0.15, v = 255;
    while (v > 0 && (left -= counts[v]) > 0) v--;
    paper[r * cols + c] = Math.max(60, v);
  }
  // A block that lies inside a dark wall takes the paper of its neighbours.
  const around = paper.map((_, i) => { const c = i % cols, r = (i - c) / cols; let best = 0; for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) best = Math.max(best, paper[y * cols + x]); return Math.max(paper[i], best * 0.85); });
  const out = new Uint8Array(width * height), counts = new Uint32Array(256);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, dark = Math.max(0, 255 - light[i] * 255 / around[Math.floor(y / block) * cols + Math.floor(x / block)]);
    out[i] = dark; counts[Math.round(dark)]++;
  }
  // Pencil and faint scans: the darkest strokes of the sheet are full ink.
  let left = out.length * 0.004, full = 255;
  while (full > 70 && (left -= counts[full]) > 0) full--;
  if (full < 250) for (let i = 0; i < out.length; i++) out[i] = Math.min(255, out[i] * 255 / full);
  return out;
}

const LONGEST = 5000;
/** Read the sheet behind a floor, straightened as it lies on the plan. Browser only. */
export async function sheetInk(bg: BackgroundImage): Promise<Ink> {
  const image = new Image();
  await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('The imported sheet could not be read.')); image.src = bg.dataUrl; });
  const a = bg.rotation * Math.PI / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a)), w = image.naturalWidth, h = image.naturalHeight;
  const across = w * cos + h * sin, down = w * sin + h * cos, zoom = Math.min(1, LONGEST / Math.max(across, down)), cmPerPixel = bg.scale / zoom;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(across * zoom); canvas.height = Math.ceil(down * zoom);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('The imported sheet could not be read.');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate(a); ctx.drawImage(image, -w * zoom / 2, -h * zoom / 2, w * zoom, h * zoom);
  const { width, height } = canvas, data = inkFromPixels(ctx.getImageData(0, 0, width, height).data, width, height);
  canvas.width = canvas.height = 0;
  return { data, width, height, cmPerPixel, originX: bg.position.x - width * cmPerPixel / 2, originY: bg.position.y - height * cmPerPixel / 2 };
}
