import { RESULTS } from './effectsConfig';
import { escapeHtml } from './html';
import { HIT_WINDOWS } from './judge';
import { timingHistogram, type Rank, type Results } from './results';
import { sfx, type Sound } from './sfx';

/** Rank letters as pixel art, one string per row. */
const LETTERS: Record<Rank, string[]> = {
  S: ['.#####.', '##...##', '##.....', '##.....', '.#####.', '.....##', '.....##', '##...##', '.#####.'],
  A: ['..###..', '.##.##.', '##...##', '##...##', '#######', '##...##', '##...##', '##...##', '##...##'],
  B: ['######.', '##...##', '##...##', '##...##', '######.', '##...##', '##...##', '##...##', '######.'],
  C: ['.#####.', '##...##', '##.....', '##.....', '##.....', '##.....', '##.....', '##...##', '.#####.'],
  D: ['#####..', '##..##.', '##...##', '##...##', '##...##', '##...##', '##...##', '##..##.', '#####..'],
};
/** Width of the dotted leader that lines the values up, in characters. */
const LABEL_WIDTH = 13;

export interface ResultsOptions {
  /** The song's stable name, shown as the command's argument. */
  id: string;
  /** The mods it was played with, as command flags. */
  flags: string;
  title: string;
  /** True if the song was cut short by a miss. */
  failed: boolean;
  results: Results;
  /** Why the score is worth a remark, if it is. */
  remark: 'new best' | 'auto, not saved' | 'failed, not saved' | null;
  onRetry: () => void;
  onSongs: () => void;
}

/** The end of a song, printed out like a terminal command's output. */
export class ResultsScreen {
  private readonly root = document.createElement('div');
  /** Steps still waiting to be printed, each with the delay before it. */
  private queue: { delay: number; run: () => void; sound?: Sound }[] = [];
  private timer: number | undefined;
  private readonly actions: HTMLButtonElement[];

  constructor(
    container: HTMLElement,
    private readonly options: ResultsOptions,
  ) {
    const { results, remark } = options;
    const { counts, holds, meanError } = results;
    const ms = Math.round(meanError * 1000);
    const fullCombo = results.award !== null;
    const rows: [string, string, string?][] = [
      ['score', results.score.toLocaleString('en-US'), remark ?? undefined],
      ['· accuracy', results.breakdown.accuracy.toLocaleString('en-US')],
      ['· flow', results.breakdown.flow.toLocaleString('en-US')],
      // Rounded down, so nothing short of flawless reads as 100%
      ['accuracy', `${(Math.floor(results.accuracy * 1000) / 10).toFixed(1)}%`],
      ['max combo', `${results.maxCombo} / ${results.fullCombo}`, results.award ?? undefined],
      ['perfect', String(counts.perfect)],
      ['good', String(counts.good)],
      ['miss', String(counts.miss)],
      ['holds', `${holds.completed} / ${holds.total}`],
      ['timing', results.errors.length ? `${Math.abs(ms)}ms ${ms < 0 ? 'early' : 'late'}` : '-----'],
    ];
    const bins = timingHistogram(results.errors, HIT_WINDOWS.good, RESULTS.bins);
    const tallest = Math.max(...bins, 1);

    this.root.className = 'results';
    if (results.rank === 'S') this.root.style.setProperty('--accent', RESULTS.gold);
    this.root.innerHTML = `
      <p class="results-command"><span></span></p>
      <p class="results-line pending">&gt; ${options.failed ? 'failed' : 'finished'}: ${escapeHtml(options.title.toLowerCase())}</p>
      <div class="results-body">
        <div class="results-rank" role="img" aria-label="Rank ${results.rank}">
          ${LETTERS[results.rank]
            .map((row) => [...row].map((cell) => `<i${cell === '#' ? ' class="ink"' : ''}></i>`).join(''))
            .join('')}
        </div>
        <div>
          <dl class="results-stats">
            ${rows
              .map(
                ([label, shown, note]) => `<div class="results-line pending${label === 'max combo' && fullCombo ? ' full' : ''}">
                  <dt>${`${label} `.padEnd(LABEL_WIDTH, '.')}</dt>
                  <dd>${shown}${note ? ` <em>(${note})</em>` : ''}</dd>
                </div>`,
              )
              .join('')}
          </dl>
          <div class="results-timing results-line pending" aria-hidden="true">
            <div class="results-chart">
              ${bins.map((count) => `<i style="height: ${(count / tallest) * 100}%"></i>`).join('')}
            </div>
            <div class="results-axis"><span>early</span><span>late</span></div>
          </div>
        </div>
      </div>
      <div class="results-actions results-line pending">
        <button type="button" data-action="songs">[esc] songs</button>
        <button type="button" data-action="retry">[r] retry</button>
      </div>
    `;
    container.append(this.root);

    this.actions = [...this.root.querySelectorAll<HTMLButtonElement>('button')];
    const [songs, retry] = this.actions;
    retry.addEventListener('click', () => this.choose('retry'));
    songs.addEventListener('click', () => this.choose('songs'));
    for (const button of this.actions) {
      button.addEventListener('pointerenter', () => button.focus({ preventScroll: true }));
    }
    this.root.addEventListener('pointerdown', () => this.skip());
  }

  get printing(): boolean {
    return this.queue.length > 0;
  }

  /** Type the command, then bring in the rank and the figures. */
  print(): void {
    const { typing, line, pixel } = RESULTS.delay;
    const command = this.root.querySelector<HTMLElement>('.results-command span')!;
    const text = `$ results ${this.options.id}${this.options.flags}`;
    this.queue = [...text].map((_, i) => ({
      delay: typing,
      run: () => (command.textContent = text.slice(0, i + 1)),
      sound: 'type',
    }));

    const lines = [...this.root.querySelectorAll<HTMLElement>('.results-line')];
    const reveal = (element: HTMLElement) => () => element.classList.remove('pending');
    const [heading, ...rest] = lines;
    const actions = rest.pop()!;
    this.queue.push({ delay: line * 2, run: reveal(heading), sound: 'print' });

    // The letter draws a pixel at a time, with a figure arriving every few pixels
    const ink = [...this.root.querySelectorAll<HTMLElement>('.results-rank .ink')];
    const every = Math.max(Math.floor(ink.length / rest.length), 1);
    ink.forEach((cell, i) => {
      this.queue.push({ delay: pixel, run: () => cell.classList.add('drawn') });
      if (i % every === every - 1 && rest.length) this.queue.push({ delay: 0, run: reveal(rest.shift()!), sound: 'print' });
    });
    for (const element of rest) this.queue.push({ delay: line, run: reveal(element), sound: 'print' });
    this.queue.push({
      delay: line * 2,
      run: () => {
        reveal(actions)();
        // Retry stays the one Enter picks
        this.actions[1].focus({ preventScroll: true });
        if (this.options.results.rank === 'S') sfx.play('fanfare');
      },
    });
    this.next();
  }

  /** Finish printing at once. */
  skip(): void {
    window.clearTimeout(this.timer);
    for (const step of this.queue.splice(0)) step.run();
  }

  /** Keys other than Esc, which the game handles. */
  key(event: KeyboardEvent): void {
    if (this.printing) {
      // Stops the same press from also activating the button that gains focus
      event.preventDefault();
      this.skip();
      return;
    }
    if (event.code === 'KeyR') return this.choose('retry');
    if (!event.code.startsWith('Arrow')) return;
    event.preventDefault();
    const current = this.actions.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.code === 'ArrowLeft' || event.code === 'ArrowUp' ? -1 : 1;
    this.actions[(Math.max(current, 0) + step + this.actions.length) % this.actions.length].focus();
    sfx.play('move');
  }

  private choose(action: 'retry' | 'songs'): void {
    sfx.play(action === 'retry' ? 'confirm' : 'back');
    if (action === 'retry') this.options.onRetry();
    else this.options.onSongs();
  }

  remove(): void {
    window.clearTimeout(this.timer);
    this.queue = [];
    this.root.remove();
  }

  private next(): void {
    const step = this.queue[0];
    if (!step) return;
    this.timer = window.setTimeout(() => {
      this.queue.shift();
      step.run();
      if (step.sound) sfx.play(step.sound);
      this.next();
    }, step.delay);
  }
}
