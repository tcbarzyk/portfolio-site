import { beatToSeconds, type Chart } from './chart';

export type SectionId = 'builtin' | 'mania';

/** One song, with every difficulty of it. */
export interface SongSet {
  key: string;
  section: SectionId;
  title: string;
  artist: string;
  /** Easiest first. */
  charts: Chart[];
}

export interface Section {
  id: SectionId;
  label: string;
  sets: SongSet[];
}

/** A line of the song list. */
export type Row =
  | { kind: 'section'; key: string; section: Section; open: boolean }
  | { kind: 'set'; key: string; section: Section; set: SongSet; open: boolean }
  | { kind: 'chart'; key: string; section: Section; set: SongSet; chart: Chart; last: boolean }
  /** Stands in for the songs of a section that has none to show. */
  | { kind: 'hint'; key: string; section: Section; text: string };

export interface View {
  /** Sections folded away. */
  closed: ReadonlySet<string>;
  /** Key of the song showing its difficulties. */
  open: string | null;
  /** While searching, only matching songs are listed and no section is folded. */
  query: string | null;
}

/** Average notes a second, from the first note to the last. */
export function density(chart: Chart): number {
  if (chart.notes.length === 0) return 0;
  const first = beatToSeconds(chart, chart.notes[0].beat);
  const last = beatToSeconds(chart, chart.notes[chart.notes.length - 1].beat);
  return chart.notes.length / Math.max(last - first, 1);
}

/** The artist and the mapper's name for the difficulty. Songs imported before they were kept apart have only `detail`. */
export function credits(chart: Chart): { artist: string; version: string } {
  if (chart.artist !== undefined || chart.version !== undefined) {
    return { artist: chart.artist ?? '', version: chart.version ?? '' };
  }
  const detail = chart.detail ?? '';
  const split = detail.lastIndexOf(' / ');
  return split < 0 ? { artist: '', version: detail } : { artist: detail.slice(0, split), version: detail.slice(split + 3) };
}

/** Gather the difficulties of each song. Sets keep the order their first chart came in. */
function group(section: SectionId, charts: Chart[]): SongSet[] {
  const sets = new Map<string, SongSet>();
  for (const chart of charts) {
    const { artist } = credits(chart);
    const key = `g:${[chart.title, artist, chart.mapper ?? ''].join('\n').toLowerCase()}`;
    const set = sets.get(key);
    if (set) set.charts.push(chart);
    else sets.set(key, { key, section, title: chart.title, artist, charts: [chart] });
  }
  for (const set of sets.values()) set.charts.sort((a, b) => density(a) - density(b));
  return [...sets.values()];
}

export function sections(builtin: Chart[], imported: Chart[]): Section[] {
  // A built-in song that was also imported is listed once
  const shipped = new Set(builtin.map((chart) => chart.id));
  const added = imported.filter((chart) => !shipped.has(chart.id));
  return [
    { id: 'builtin', label: 'built-in', sets: group('builtin', builtin) },
    { id: 'mania', label: 'imported', sets: group('mania', added) },
  ];
}

/** True if every word of the query turns up in the song's names. */
export function matches(set: SongSet, query: string): boolean {
  const names = set.charts.flatMap((chart) => [chart.mapper ?? '', credits(chart).version]);
  const text = [set.title, set.artist, ...names].join(' ').toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export const sectionKey = (id: SectionId) => `s:${id}`;
export const chartKey = (chart: Chart) => `c:${chart.id}`;

/** The list as it should read, top to bottom. */
export function listRows(all: Section[], { closed, open, query }: View): Row[] {
  const searching = query !== null && query.trim() !== '';
  const rows: Row[] = [];
  for (const section of all) {
    const sets = searching ? section.sets.filter((set) => matches(set, query)) : section.sets;
    if (searching && sets.length === 0) continue;
    const unfolded = searching || !closed.has(section.id);
    rows.push({ kind: 'section', key: sectionKey(section.id), section: { ...section, sets }, open: unfolded });
    if (!unfolded) continue;
    if (sets.length === 0) {
      rows.push({ kind: 'hint', key: `h:${section.id}`, section, text: 'drop an .osz file here, or press [i]' });
    }
    for (const set of sets) {
      const expanded = set.charts.length > 1 && set.key === open;
      rows.push({ kind: 'set', key: set.key, section, set, open: expanded });
      if (!expanded) continue;
      set.charts.forEach((chart, i) => {
        rows.push({ kind: 'chart', key: chartKey(chart), section, set, chart, last: i === set.charts.length - 1 });
      });
    }
  }
  return rows;
}
