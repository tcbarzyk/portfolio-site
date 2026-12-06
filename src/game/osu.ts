import type { Note } from './chart';
import { EFFECTS } from './effectsConfig';
import { TempoMap, type TempoChange } from './timing';

const MANIA = 3;
const LANES = 4;
/** Width of osu!'s playfield, which a mania note's x position divides into columns. */
const PLAYFIELD_WIDTH = 512;
const TAP_TYPE = 1;
const HOLD_TYPE = 128;
/** Holds shorter than this would finish as soon as they started, so they become taps. */
const SHORTEST_HOLD_SECONDS = 0.12;
/** Some maps use absurd tempos for visual tricks. Notes keep their times whatever these are. */
const BPM_RANGE = { min: 10, max: 1000 };
const MAX_NOTES = 20000;
/** The bit of a timing point's effects that marks a high point. */
const KIAI_EFFECT = 1;
/** The bits of a note's hit sound that accent it. */
const ACCENTS = [
  { bit: 4, power: EFFECTS.power.finish },
  { bit: 8, power: EFFECTS.power.clap },
];
/** A sound on more of the notes than this is part of the rhythm and accents nothing. */
const MOST_ACCENTED = 0.35;
/** Some maps flicker their high points for show: shorter gaps are closed, and shorter stretches dropped. */
const KIAI_SECONDS = { gap: 1.5, shortest: 4 };
/** How close to a beat, as a fraction of one, a note counts as on it. */
const ON_BEAT = 0.05;

export interface OsuMap {
  title: string;
  artist: string;
  /** The difficulty's name within its set. */
  version: string;
  /** Who made the map. */
  mapper: string;
  audioFile: string;
  /** The image shown behind the map, if it names one. */
  imageFile: string | null;
  /** Seconds into the audio where its preview starts, if it names a moment. */
  preview: number | null;
  /** High points, each from one beat to another. */
  kiai: [number, number][];
  /** The breaks the map lists, each from one beat to another. */
  breaks: [number, number][];
  beatsPerBar: number;
  offset: number;
  tempo: TempoChange[];
  notes: Note[];
}

interface TimingPoint {
  /** Milliseconds. */
  time: number;
  /** Milliseconds. */
  beatLength: number;
  meter: number;
}

/** Why a map can't be played here, in a few words. */
export class UnsupportedMap extends Error {}

/** Read a 4-key osu!mania difficulty from the text of its .osu file. */
export function parseOsu(text: string): OsuMap {
  const sections = split(text);
  const general = fields(sections.get('General'));
  const metadata = fields(sections.get('Metadata'));
  const difficulty = fields(sections.get('Difficulty'));
  if (!sections.has('HitObjects')) throw new UnsupportedMap('not an osu! map');
  if (Number(general.get('Mode') ?? 0) !== MANIA) throw new UnsupportedMap('not osu!mania');
  const keys = Math.round(Number(difficulty.get('CircleSize')));
  if (keys !== LANES) throw new UnsupportedMap(Number.isFinite(keys) ? `${keys}K, only 4K plays here` : 'unknown key count');
  const audioFile = general.get('AudioFilename');
  if (!audioFile) throw new UnsupportedMap('names no audio file');

  const points = timingPoints(sections.get('TimingPoints') ?? []);
  if (points.length === 0) throw new UnsupportedMap('has no timing');
  const tempo: TempoChange[] = [];
  for (const [i, point] of points.entries()) {
    const last = tempo.at(-1);
    const beat = last ? last.beat + (point.time - points[i - 1].time) / points[i - 1].beatLength : 0;
    tempo.push({ beat, bpm: 60000 / point.beatLength, beatsPerBar: point.meter });
  }
  const offset = points[0].time / 1000;
  const map = new TempoMap(offset, tempo);

  const objects = hitObjects(sections.get('HitObjects')!);
  if (objects.length === 0) throw new UnsupportedMap('has no notes');
  if (objects.length > MAX_NOTES) throw new UnsupportedMap('has too many notes');

  const accents = ACCENTS.filter(
    ({ bit }) => objects.filter((object) => object.sound & bit).length <= objects.length * MOST_ACCENTED,
  );
  const notes: Note[] = [];
  /** When each lane's last note finishes, in milliseconds. */
  const busy = Array<number>(LANES).fill(-Infinity);
  let point = 0;
  for (const { time, lane, end, sound } of objects) {
    // Stacked or overlapping notes in one lane can't both be played
    if (time <= busy[lane]) continue;
    const held = end !== null && end - time >= SHORTEST_HOLD_SECONDS * 1000 ? end : null;
    busy[lane] = held ?? time;
    while (point + 1 < points.length && points[point + 1].time <= time) point++;
    const beat = map.beatAt(time / 1000);
    const accent = accents.find(({ bit }) => sound & bit);
    const note: Note = { beat, lane, power: accent?.power ?? power(time, points[point]) };
    if (held !== null) note.length = map.beatAt(held / 1000) - beat;
    notes.push(note);
  }

  const previewTime = Number(general.get('PreviewTime') ?? -1);
  const lastSound = Math.max(...objects.map((object) => object.end ?? object.time));

  return {
    title: metadata.get('Title') || metadata.get('TitleUnicode') || 'untitled',
    artist: metadata.get('Artist') || metadata.get('ArtistUnicode') || '',
    version: metadata.get('Version') ?? '',
    mapper: metadata.get('Creator') ?? '',
    audioFile,
    imageFile: background(sections.get('Events')),
    preview: previewTime >= 0 ? previewTime / 1000 : null,
    kiai: highPoints(sections.get('TimingPoints') ?? [], lastSound).map(([from, to]): [number, number] => [
      map.beatAt(from / 1000),
      map.beatAt(to / 1000),
    ]),
    breaks: breakPeriods(sections.get('Events')).map(([from, to]): [number, number] => [
      map.beatAt(from / 1000),
      map.beatAt(to / 1000),
    ]),
    beatsPerBar: points[0].meter,
    offset,
    tempo,
    notes,
  };
}

/** The lines of each `[Section]`, without blanks and comments. */
function split(text: string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const raw of text.split(/\r?\n/)) {
    // Trimming also drops the byte order mark some files start with
    const line = raw.trim();
    if (!line || line.startsWith('//')) continue;
    const heading = /^\[(\w+)\]$/.exec(line);
    if (heading) sections.set(heading[1], (current = []));
    else current?.push(line);
  }
  return sections;
}

function fields(lines: string[] = []): Map<string, string> {
  return new Map(
    lines.flatMap((line): [string, string][] => {
      const colon = line.indexOf(':');
      return colon < 0 ? [] : [[line.slice(0, colon).trim(), line.slice(colon + 1).trim()]];
    }),
  );
}

/** The points that set a tempo, in order. The others only change how osu! scrolls and sounds. */
function timingPoints(lines: string[]): TimingPoint[] {
  const points = new Map<number, TimingPoint>();
  for (const line of lines) {
    const [time, beatLength, meter, , , , uninherited] = line.split(',').map((value) => Number(value.trim() || NaN));
    // Old maps leave the flag off, and mark inherited points with a negative length
    if (uninherited === 0 || !Number.isFinite(time) || !(beatLength > 0)) continue;
    const length = Math.min(Math.max(beatLength, 60000 / BPM_RANGE.max), 60000 / BPM_RANGE.min);
    // Of several at one time, the last holds
    points.set(time, { time, beatLength: length, meter: meter >= 1 && meter <= 16 ? Math.round(meter) : 4 });
  }
  return [...points.values()].sort((a, b) => a.time - b.time);
}

/** Stretches marked as high points, in milliseconds. One left open lasts until `end`. */
function highPoints(lines: string[], end: number): [number, number][] {
  // Every kind of timing point carries the mark. Of several at one time, the last holds
  const marks = new Map<number, boolean>();
  for (const line of lines) {
    const parts = line.split(',');
    const time = Number(parts[0]);
    if (Number.isFinite(time)) marks.set(time, (Number(parts[7]) & KIAI_EFFECT) !== 0);
  }
  const stretches: [number, number][] = [];
  let since: number | null = null;
  const close = (until: number) => {
    const last = stretches.at(-1);
    if (last && since! - last[1] <= KIAI_SECONDS.gap * 1000) last[1] = until;
    else stretches.push([since!, until]);
    since = null;
  };
  for (const [time, on] of [...marks].sort((a, b) => a[0] - b[0])) {
    if (on) since ??= time;
    else if (since !== null) close(time);
  }
  if (since !== null && end > since) close(end);
  return stretches.filter(([from, to]) => to - from >= KIAI_SECONDS.shortest * 1000);
}

/** The background image named among a map's events. */
function background(lines: string[] = []): string | null {
  for (const line of lines) {
    const match = /^0\s*,\s*-?\d+\s*,\s*(?:"([^"]+)"|([^",]+))/.exec(line);
    if (match) return (match[1] ?? match[2]).trim();
  }
  return null;
}

/** Break periods named among a map's events, in milliseconds. */
function breakPeriods(lines: string[] = []): [number, number][] {
  return lines.flatMap((line): [number, number][] => {
    const [kind, from, to] = line.split(',').map((value) => value.trim());
    if (kind !== '2' && kind !== 'Break') return [];
    const period: [number, number] = [Number(from), Number(to)];
    return period.every(Number.isFinite) && period[1] > period[0] ? [period] : [];
  });
}

/** Notes in time order, with times in milliseconds. */
function hitObjects(lines: string[]) {
  return lines
    .flatMap((line) => {
      const parts = line.split(',');
      const [x, , time, type, sound] = parts.map(Number);
      if (!Number.isFinite(x) || !Number.isFinite(time) || time < 0 || !(type & (TAP_TYPE | HOLD_TYPE))) return [];
      const lane = Math.min(Math.max(Math.floor((x * LANES) / PLAYFIELD_WIDTH), 0), LANES - 1);
      // A hold's end is the first of the colon-separated extras
      const end = type & HOLD_TYPE ? Number(parts[5]?.split(':')[0]) : NaN;
      return [{ time, lane, end: Number.isFinite(end) ? end : null, sound: sound || 0 }];
    })
    .sort((a, b) => a.time - b.time);
}

/** Notes on stronger beats get bigger reactions. */
function power(time: number, point: TimingPoint): number {
  const beats = (time - point.time) / point.beatLength;
  const nearest = Math.round(beats);
  if (Math.abs(beats - nearest) > ON_BEAT) return EFFECTS.power.offBeat;
  return nearest % point.meter === 0 ? EFFECTS.power.downbeat : EFFECTS.power.beat;
}
