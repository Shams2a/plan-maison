import type { Point } from '$lib/models/types';
import type { SheetLine, SheetLines, SheetText } from './sheet';

/** Plan centimetres per point of paper, on a 1:1 sheet. */
const CM_PER_POINT = 2.54 / 72;
export interface SheetScale {
  cmPerPoint: number;
  /** 50 for 1/50. */
  ratio: number;
  /** `dimensions`: written dimensions agree on it. `title`: only the text of the sheet says so. */
  from: 'dimensions' | 'title';
  /** How many written dimensions agree. */
  agree: number;
  /** The scale the sheet announces when its dimensions say another (a print that was enlarged or reduced). */
  announced?: number;
}

const USUAL = [20, 25, 33.33, 40, 50, 75, 100, 125, 150, 200, 250];

/** The lengths in centimetres a written dimension can mean. Without a unit it can be metres, centimetres or millimetres. */
export function readDimension(text: string): number[] {
  const clean = text.replace(/[≈~]/g, '').trim();
  const feet = /^(\d{1,3})\s*['’′]\s*-?\s*(?:(\d{1,2})(?:\s+(\d{1,2})\/(\d{1,2}))?\s*(?:["”″]|''))?$/.exec(clean);
  if (feet) return [(Number(feet[1]) * 12 + Number(feet[2] ?? 0) + (feet[4] ? Number(feet[3]) / Number(feet[4]) : 0)) * 2.54];
  const m = /^(\d{1,3}(?:[ .,]\d{3})+|\d+)(?:([.,])(\d{1,3}))?\s*(m|cm|mm)?(\d{1,2})?$/i.exec(clean);
  if (!m) return [];
  const unit = m[4]?.toLowerCase();
  if (m[5] && unit === 'm') return [Number(m[1]) * 100 + Number(m[5].padEnd(2, '0'))]; // 3m50
  if (m[5]) return [];
  const grouped = /[ .,]/.test(m[1]), whole = Number(m[1].replace(/[ .,]/g, '')), value = Number(`${whole}.${m[3] ?? 0}`);
  if (unit === 'm') return [value * 100];
  if (unit === 'cm') return [value];
  if (unit === 'mm') return [value / 10];
  const out: number[] = [];
  if (grouped) { out.push(whole / 10); if (/^\d{1,2}[.,]\d{3}$/.test(m[1])) out.push(whole / 10); return [...new Set(out)]; }
  if (m[3]) { if (value < 60) out.push(value * 100); if (value >= 60) out.push(value); return out; }
  if (whole >= 40 && whole <= 3000) out.push(whole);
  if (whole >= 400) out.push(whole / 10);
  return out;
}

/** The part of a dimension line a text belongs to: between the two ticks around it. */
function spanUnder(text: SheetText, lines: readonly SheetLine[]): number[] {
  const a = text.angle * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), out: number[] = [];
  const u = (p: Point) => (p.x - text.at.x) * ux + (p.y - text.at.y) * uy, v = (p: Point) => -(p.x - text.at.x) * uy + (p.y - text.at.y) * ux;
  const reach = text.size * 2.2;
  // Dimension lines run along the text, just over, under or through it.
  const near = lines.filter(l => !l.fill && Math.abs(v(l.a) - v(l.b)) < 0.3 && Math.abs(v(l.a)) < reach && Math.abs(u(l.a) - u(l.b)) > 2);
  const levels = [...new Set(near.map(l => Math.round(v(l.a) * 2) / 2))].sort((p, q) => Math.abs(p) - Math.abs(q)).slice(0, 3);
  for (const level of levels) {
    const row = near.filter(l => Math.abs(v(l.a) - level) < 0.6);
    const from = Math.min(...row.flatMap(l => [u(l.a), u(l.b)])), to = Math.max(...row.flatMap(l => [u(l.a), u(l.b)]));
    if (from > text.width / 2 || to < -text.width / 2) continue;
    // Ticks and extension lines cross or touch the line.
    const cuts: number[] = [from, to];
    for (const l of lines) {
      const va = v(l.a) - level, vb = v(l.b) - level;
      if (Math.abs(va - vb) < 0.5 || Math.min(va, vb) > 0.4 || Math.max(va, vb) < -0.4) continue;
      const at = u(l.a) + (u(l.b) - u(l.a)) * Math.min(1, Math.max(0, -va / (vb - va)));
      if (at >= from - 0.5 && at <= to + 0.5) cuts.push(at);
    }
    const left = Math.max(...cuts.filter(c => c < -0.5)), right = Math.min(...cuts.filter(c => c > 0.5));
    if (Number.isFinite(left) && Number.isFinite(right) && right - left > 3) out.push(right - left);
  }
  return out;
}

/** The scale of a sheet: from the dimensions written on it, else from its title block. Null when neither can be trusted. */
export function sheetScale(sheet: SheetLines): SheetScale | null {
  const votes: { value: number; text: number }[] = [];
  let read = 0;
  for (const [index, text] of sheet.texts.entries()) {
    if (text.text.length > 14 || !/\d/.test(text.text)) continue;
    const lengths = readDimension(text.text);
    if (!lengths.length || read++ > 400) continue;
    for (const span of spanUnder(text, sheet.lines)) for (const cm of lengths) votes.push({ value: cm / span, text: index });
  }
  // The value most dimensions agree on, within one percent.
  let best = 0, agree = 0;
  for (const vote of votes) {
    const near = votes.filter(v => Math.abs(v.value / vote.value - 1) < 0.01), count = new Set(near.map(v => v.text)).size;
    if (count > agree) { agree = count; best = near.map(v => v.value).sort((a, b) => a - b)[near.length >> 1]; }
  }
  const titles = new Map<number, number>();
  for (const { text } of sheet.texts) {
    const named = /ech|éch|scale|ma(?:ß|ss)stab/i.test(text), m = /\b1\s*[/:]\s*(\d{2,4})\b/.exec(text);
    const inches = /(?:(\d)\/(\d{1,2})|(\d))\s*["”″]\s*=\s*1\s*['’′]/.exec(text);
    const ratio = m ? Number(m[1]) : inches ? 12 / (inches[3] ? Number(inches[3]) : Number(inches[1]) / Number(inches[2])) : 0;
    if (ratio >= 20 && ratio <= 500 && (m ? USUAL.includes(ratio) || ratio === 500 : true)) titles.set(ratio, (titles.get(ratio) ?? 0) + (named ? 2 : 1));
  }
  const title = titles.size === 1 || [...titles.values()].filter(n => n > 1).length === 1 ? [...titles].sort((a, b) => b[1] - a[1])[0][0] : null;
  const ratioOf = (cm: number) => cm / CM_PER_POINT;
  const backed = title !== null && best > 0 && Math.abs(ratioOf(best) / title - 1) < 0.02;
  if (agree >= 3 || (agree >= 1 && backed)) {
    const usual = USUAL.find(r => Math.abs(ratioOf(best) / r - 1) < 0.004), ratio = usual ?? (backed ? title! : ratioOf(best));
    return { cmPerPoint: usual || backed ? ratio * CM_PER_POINT : best, ratio, from: 'dimensions', agree, ...(title !== null && !backed ? { announced: title } : {}) };
  }
  return title === null ? null : { cmPerPoint: title * CM_PER_POINT, ratio: title, from: 'title', agree: 0 };
}

