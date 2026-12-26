import type { Floor, Pipe, PipeFluid, PipePoint, Point } from '$lib/models/types';
import { getFurnitureSize } from '$lib/utils/furnitureCatalog';
import { drainSlope } from '../pipes/pipeChecks';
import { FIXTURES, isRiser, onSegment, pipeLength } from '../pipes/pipes';
import type { WorkStatus } from '../status';

/** What a plumber reads next to a section: each pipe with its number, size, heights, fall and what it joins. Pure. */

/** What an end of a pipe joins: a fixture, another pipe by its number, or nothing drawn. */
export type PipeEnd = { catalogId: string } | { pipe: number } | null;
export interface PipeFacts {
  id: string;
  /** Counted over the whole building, so that a pipe keeps its number from one section to the next. */
  number: number;
  fluid: PipeFluid; diameter: number; work?: WorkStatus; floor: string;
  /** Developed length in cm. */
  length: number;
  /** Heights above the floor of the storey, in cm; a drain is told from its high end to its low end. */
  from: number; to: number; ends: [PipeEnd, PipeEnd];
  /** Fall in cm per metre, for drains with a run long enough to have one. */
  slope: number | null; upright: boolean;
}

const CLOSE = 0.25;
/** Shorter level runs (cm) are elbows: their fall means nothing. */
const RUN = 50;
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const fixturesOf = (floor: Floor) => floor.furniture.filter(item => FIXTURES.has(item.catalogId));

function joinedPipe(floor: Floor, pipe: Pipe, p: PipePoint): Pipe | undefined {
  return (floor.pipes ?? []).find(other => {
    // Two pipes that touch, wall to wall, are joined.
    const reach = (pipe.diameter + other.diameter) / 20 + 1;
    return other.id !== pipe.id && other.fluid === pipe.fluid && other.points.some((q, i) => {
      const before = other.points[i - 1], on = i ? onSegment(p, before, q) : null;
      if (!on || on.distance > reach) return false;
      // A vertical part is met anywhere along its height; elsewhere the two have to be about level, not one above the other.
      return isRiser({ points: [before, q] }) ? p.z > Math.min(before.z, q.z) - reach && p.z < Math.max(before.z, q.z) + reach : Math.abs(before.z + (q.z - before.z) * on.t - p.z) < reach;
    });
  });
}
function overFixture(floor: Floor, p: PipePoint) {
  return fixturesOf(floor).find(item => {
    const { width, depth } = getFurnitureSize(item), a = item.rotation * Math.PI / 180, dx = p.x - item.position.x, dy = p.y - item.position.y;
    return Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) <= width / 2 && Math.abs(dy * Math.cos(a) - dx * Math.sin(a)) <= depth / 2;
  });
}
function endsOf(floor: Floor, pipe: Pipe, points: [PipePoint, PipePoint], numbers: ReadonlyMap<string, number>): [PipeEnd, PipeEnd] {
  // Drawn to the middle of a fixture, or to a pipe; else it may stop somewhere under a fixture, but not under the one it comes from.
  const centred = points.map(p => fixturesOf(floor).find(item => gap(item.position, p) < CLOSE));
  return points.map((p, i): PipeEnd => {
    const fixture = centred[i], pipeThere = fixture ? undefined : joinedPipe(floor, pipe, p), over = fixture ?? (pipeThere ? undefined : overFixture(floor, p));
    if (pipeThere) return { pipe: numbers.get(pipeThere.id)! };
    return over && (fixture || over.id !== centred[1 - i]?.id) ? { catalogId: over.catalogId } : null;
  }) as [PipeEnd, PipeEnd];
}
/** Fall of a drain on its longest run, in cm per metre: the drop under a sink is not its slope. */
function runSlope(pipe: Pipe): number | null {
  const run = pipe.points.slice(1).map((p, i) => ({ length: gap(p, pipe.points[i]), points: [pipe.points[i], p] })).reduce((a, b) => b.length > a.length ? b : a);
  return run.length < RUN ? null : drainSlope(run);
}

/** The pipes of a building as one state of the house shows them, numbered from the lowest storey up. */
export function pipeFacts(floors: readonly Floor[]): PipeFacts[] {
  const all = [...floors].sort((a, b) => a.level - b.level).flatMap(floor => (floor.pipes ?? []).map(pipe => ({ floor, pipe })));
  const numbers = new Map(all.map(({ pipe }, i) => [pipe.id, i + 1]));
  return all.map(({ floor, pipe }) => {
    const { id, fluid, diameter, work, points } = pipe, turned = fluid === 'waste' && points.at(-1)!.z > points[0].z;
    const [first, last] = turned ? [points.at(-1)!, points[0]] : [points[0], points.at(-1)!];
    return {
      id, number: numbers.get(id)!, fluid, diameter, ...work && { work }, floor: floor.name, length: pipeLength(pipe), from: first.z, to: last.z,
      ends: endsOf(floor, pipe, [first, last], numbers), slope: fluid === 'waste' ? runSlope(pipe) : null, upright: isRiser(pipe),
    };
  });
}

export type PipeWords = Record<PipeFluid | WorkStatus | 'pipeNumber' | 'listFluid' | 'pipeStorey' | 'listLength' | 'pipeHeight' | 'listSlope' | 'pipeJoins' | 'works' | 'pipeCode_cold' | 'pipeCode_hot' | 'pipeCode_waste' | 'pipeCodes' | 'pipeHidden' | 'pipeUpright', string>;
export interface PipeText { words: PipeWords; length: (cm: number) => string; percent: (value: number) => string; fixture: (catalogId: string) => string }
/** `full` is written next to the pipe where there is room, else its number alone. */
export interface PipeLabel { id: string; fluid: PipeFluid; number: string; full: string }
export interface PipeTable { header: string[]; rows: { id: string; fluid: PipeFluid; cells: string[] }[]; notes: string[] }

export const pipeLabels = (facts: readonly PipeFacts[], text: PipeText): PipeLabel[] => facts.map(fact => ({
  id: fact.id, fluid: fact.fluid, number: String(fact.number),
  full: [fact.number, `${text.words[`pipeCode_${fact.fluid}`]} Ø${fact.diameter}`, ...fact.slope ? [text.percent(fact.slope)] : fact.from === fact.to ? [`h ${text.length(fact.from)}`] : []].join(' · '),
}));

export function pipeTable(facts: readonly PipeFacts[], text: PipeText): PipeTable {
  const { words, length } = text, storeys = new Set(facts.map(fact => fact.floor)).size > 1, works = facts.some(fact => fact.work);
  const end = (value: PipeEnd) => !value ? '–' : 'pipe' in value ? `${words.pipeNumber} ${value.pipe}` : text.fixture(value.catalogId);
  return {
    header: [words.pipeNumber, words.listFluid, 'Ø', ...storeys ? [words.pipeStorey] : [], words.listLength, words.pipeHeight, words.listSlope, words.pipeJoins, ...works ? [words.works] : []],
    rows: facts.map(fact => ({ id: fact.id, fluid: fact.fluid, cells: [
      String(fact.number), `${words[`pipeCode_${fact.fluid}`]} ${words[fact.fluid].toLowerCase()}`, `${fact.diameter} mm`, ...storeys ? [fact.floor] : [], length(fact.length),
      fact.from === fact.to ? length(fact.from) : `${length(fact.from)} › ${length(fact.to)}`,
      fact.upright ? words.pipeUpright : fact.slope === null ? '' : text.percent(fact.slope),
      fact.ends.some(Boolean) ? fact.ends.map(end).join(' › ') : '–', ...works ? [fact.work ? words[fact.work] : ''] : [],
    ] })),
    notes: [words.pipeCodes, words.pipeHidden],
  };
}
