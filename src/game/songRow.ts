import { credits, density, type Row } from './catalog';
import { tempoMap, type Chart } from './chart';
import { escapeHtml } from './html';
import { bestScore, bestTags } from './scores';

/** Characters taken by a name and the dots leading on from it. */
const NAME_WIDTH = 30;
/** Longest name shown whole, leaving room for a few dots after it. */
const NAME_LIMIT = NAME_WIDTH - 4;
/** Dots between the other details. */
const LEADER = '.....';
/** Characters in each column of details. */
const WIDTHS = { first: 6, second: 4, third: 12 };

const shortened = (text: string, limit: number) => (text.length > limit ? `${text.slice(0, limit - 2)}..` : text);

/** Dots following a detail, more after a short one so the columns line up. */
function leader(shown: string, width: number): string {
  const dots = '.'.repeat(Math.max(LEADER.length + width - shown.length, 2));
  return `<span class="song-leader" aria-hidden="true">${dots}</span>`;
}

/** A column of details; an empty one is filled with dots. */
function column(text: string, width: number, className = ''): string {
  if (!text) return `<span class="song-leader song-gap" style="width: ${width}ch" aria-hidden="true">${'.'.repeat(width)}</span>${leader('', 0)}`;
  return `<span class="song-cell ${className}" style="--width: ${width}ch">${escapeHtml(text)}</span>${leader(text, width)}`;
}

/** The name at the start of a row, with its dots. `prefix` is drawn before it, in its own case. */
function name(text: string, prefix: string, className: string): string {
  const shown = shortened(text, NAME_LIMIT - prefix.length);
  const dots = '.'.repeat(Math.max(NAME_WIDTH - prefix.length - shown.length - 1, 3));
  return `<span class="song-name">
    ${prefix ? `<span class="song-branch" aria-hidden="true">${prefix}</span>` : ''}
    <span class="${className}">${escapeHtml(shown)}</span>
    <span class="song-leader" aria-hidden="true">${dots}</span>
  </span>`;
}

function length(chart: Chart): string {
  const seconds = Math.round(tempoMap(chart).secondsAt(chart.endBeat));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function best(chart: Chart): string {
  const score = bestScore(chart.id);
  return `<span class="song-best" aria-label="Best score">${score ? score.toLocaleString('en-US') : '-----'}</span>
    <span class="song-tags">${score ? escapeHtml(bestTags(chart.id)) : ''}</span>`;
}

/** The inside of a row's label. */
export function rowContent(row: Row): string {
  if (row.kind === 'section') {
    return `<span class="song-heading">[${row.open ? '-' : '+'}] ${row.section.label} (${row.section.sets.length})</span>`;
  }
  if (row.kind === 'hint') return `<span class="song-hint">${escapeHtml(row.text)}</span>`;
  if (row.kind === 'chart') {
    const { version } = credits(row.chart);
    return `${name(version || 'unnamed', row.last ? '└ ' : '├ ', 'song-version')}
      ${column(`${density(row.chart).toFixed(1)}nps`, WIDTHS.first)}
      ${column(length(row.chart), WIDTHS.second)}
      ${column('', WIDTHS.third)}
      ${best(row.chart)}`;
  }
  const { charts, title, section } = row.set;
  const [chart] = charts;
  const bpm = `${Math.round(tempoMap(chart).mainBpm(chart.endBeat))}bpm`;
  const several = charts.length > 1;
  const rating = several
    ? `${charts.length} diffs`
    : section === 'builtin'
      ? chart.difficulty
      : shortened(credits(chart).version, WIDTHS.third);
  return `${name(title, '', 'song-title')}
    ${column(bpm, WIDTHS.first)}
    ${column(length(chart), WIDTHS.second)}
    ${column(rating, WIDTHS.third, section === 'builtin' || several ? '' : 'song-version')}
    ${several ? `<span class="song-best">${row.open ? '[-]' : '[+]'}</span>` : best(chart)}`;
}

/** More about the highlighted row, for the line at the bottom. */
export function rowStatus(row: Row): string {
  if (row.kind === 'section' || row.kind === 'hint' || row.set.section === 'builtin') return '';
  const { set } = row;
  const chart = row.kind === 'chart' ? row.chart : set.charts[0];
  const mapped = chart.mapper && `mapped by ${chart.mapper}`;
  if (row.kind === 'set' && set.charts.length > 1) {
    return [set.title, set.artist, mapped, `[del] remove all ${set.charts.length}`].filter(Boolean).join(' / ');
  }
  const about = [`${density(chart).toFixed(1)} notes a second`, `${chart.notes.length} notes`];
  return [set.artist, credits(chart).version, ...about, mapped, '[del] remove'].filter(Boolean).join(' / ');
}
