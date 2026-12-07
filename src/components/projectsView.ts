import { projects } from '../data/projects';
import type { LineRenderer } from '../lines/LineRenderer';

/**
 * The projects page: a stack of rows, one per project, with the lines of the
 * background as the dividers between them. Opening a row grows the gap between its
 * two lines, and every line below follows.
 */
export class ProjectsView {
  private readonly root: HTMLElement;
  private readonly scroller: HTMLElement;
  private readonly rows: HTMLElement[];
  private readonly tabs: HTMLButtonElement[];
  private openRow = -1;
  private hovered = -1;
  private visible = false;
  private suspended = false;

  constructor(
    container: HTMLElement,
    private readonly lines: LineRenderer,
    private readonly canvas: HTMLCanvasElement,
    private readonly onClose: () => void,
  ) {
    this.root = document.createElement('section');
    this.root.className = 'projects-view';
    this.root.setAttribute('aria-label', 'Projects');
    this.root.inert = true;
    this.root.innerHTML = `
      <header class="pv-header">
        <button class="pv-back" type="button"><kbd>Esc</kbd><span>Back</span></button>
      </header>
      <div class="pv-scroll">
        <ol class="pv-stack">${projects.map((project, index) => this.rowHtml(project, index)).join('')}</ol>
      </div>`;
    container.append(this.root);

    this.scroller = this.root.querySelector<HTMLElement>('.pv-scroll')!;
    this.rows = Array.from(this.root.querySelectorAll<HTMLElement>('.pv-row'));
    this.tabs = Array.from(this.root.querySelectorAll<HTMLButtonElement>('.pv-tab'));
    this.root.querySelectorAll('.pv-drawer').forEach((drawer) => ((drawer as HTMLElement).inert = true));

    this.tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => this.toggle(index));
      tab.addEventListener('pointerenter', () => this.hover(index));
      tab.addEventListener('pointerleave', () => this.hover(-1));
      tab.addEventListener('focus', () => this.hover(index));
      tab.addEventListener('blur', () => this.hover(-1));
    });
    this.root.querySelector('.pv-back')!.addEventListener('click', () => this.close());
    window.addEventListener('keydown', (event) => this.onKey(event));
    // A broken image should leave the text alone, not a hole
    this.root.querySelectorAll<HTMLImageElement>('.pv-image img').forEach((image) =>
      image.addEventListener('error', () => image.parentElement?.remove()),
    );
  }

  /** Put the page out of reach while something else (the contact card) is over it. */
  suspend(on: boolean): void {
    this.suspended = on;
    if (this.visible) this.root.inert = on;
  }

  get isOpen(): boolean {
    return this.visible;
  }

  /** `handoff`: another stacked page is taking over, so the lines stay straight and glide across. */
  open(handoff = false): void {
    if (this.visible) return;
    this.visible = true;
    this.scroller.scrollTop = 0;
    this.root.inert = false;
    this.root.classList.add('visible');
    if (handoff) this.lines.swapStack(this.lineYs, this.reducedMotion ? 0 : 0.7);
    else {
      this.lines.stackSource = this.lineYs;
      this.lines.setStack(true, this.reducedMotion ? 0 : 0.9);
    }
    this.pushGlow();
    setTimeout(() => this.tabs[0]?.focus({ preventScroll: true }), 450);
  }

  close(handoff = false): void {
    if (!this.visible) return;
    this.visible = false;
    this.setOpen(-1);
    this.hovered = -1;
    this.pushGlow();
    this.root.classList.remove('visible');
    this.root.inert = true;
    if (handoff) return;
    this.lines.setStack(false, this.reducedMotion ? 0 : 0.9);
    this.onClose();
  }

  private get reducedMotion(): boolean {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private rowHtml(project: (typeof projects)[number], index: number): string {
    const number = String(index + 1).padStart(2, '0');
    const image = project.image
      ? `<div class="pv-image" style="max-width: ${project.imageMaxWidth ?? '260px'}">
           <img src="${project.image}" alt="${project.title}" loading="lazy">
         </div>`
      : '';
    const link = project.githubUrl
      ? `<a class="pv-link" href="${project.githubUrl}" target="_blank" rel="noopener noreferrer">GitHub →</a>`
      : '';
    const side = project.image && project.imageAlignment === 'right' ? ' pv-panel--image-right' : '';
    return `
      <li class="pv-row">
        <button class="pv-tab" type="button" aria-expanded="false" aria-controls="pv-drawer-${index}">
          <span class="pv-num">${number}</span>
          <span class="pv-title">${project.title}</span>
          <span class="pv-mark" aria-hidden="true"></span>
        </button>
        <div class="pv-drawer" id="pv-drawer-${index}" role="region" aria-label="${project.title}">
          <div class="pv-clip">
            <div class="pv-panel${side}">
              ${image}
              <div class="pv-text">
                ${project.description.map((paragraph) => `<p>${paragraph}</p>`).join('')}
                ${link}
              </div>
            </div>
          </div>
        </div>
      </li>`;
  }

  /** Where the lines between the rows are right now: each row's top, then the last row's bottom. */
  private lineYs = (): number[] => {
    const top = this.canvas.getBoundingClientRect().top;
    const ys = this.rows.map((row) => row.getBoundingClientRect().top - top);
    ys.push(this.rows[this.rows.length - 1].getBoundingClientRect().bottom - top);
    return ys;
  };

  private toggle(index: number): void {
    const closing = this.openRow;
    this.setOpen(this.openRow === index ? -1 : index);
    if (!this.reducedMotion) {
      if (closing >= 0) this.lines.stackKick(closing, false);
      if (this.openRow === index) this.lines.stackKick(index, true);
    }
    if (this.openRow !== index) return;
    // Once it has finished opening, bring all of it into view
    setTimeout(() => {
      if (this.openRow === index) this.rows[index].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, this.reducedMotion ? 0 : 620);
  }

  private setOpen(index: number): void {
    this.openRow = index;
    this.rows.forEach((row, i) => {
      const open = i === index;
      row.classList.toggle('open', open);
      row.querySelector('.pv-tab')!.setAttribute('aria-expanded', String(open));
      (row.querySelector('.pv-drawer') as HTMLElement).inert = !open;
    });
    this.pushGlow();
  }

  private hover(index: number): void {
    this.hovered = index;
    this.pushGlow();
  }

  /** Light the two lines around the open row, and a little more around the one under the cursor. */
  private pushGlow(): void {
    const glow = new Array(this.rows.length + 1).fill(0);
    const light = (row: number, amount: number) => {
      if (row < 0) return;
      glow[row] = Math.max(glow[row], amount);
      glow[row + 1] = Math.max(glow[row + 1], amount);
    };
    light(this.openRow, 0.65);
    light(this.hovered, 1);
    this.lines.setStackGlow(glow);
  }

  private onKey(event: KeyboardEvent): void {
    if (!this.visible || this.suspended || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const current = this.tabs.indexOf(document.activeElement as HTMLButtonElement);
      const next = current === -1 ? 0 : current + (event.key === 'ArrowDown' ? 1 : -1);
      this.tabs[Math.min(Math.max(next, 0), this.tabs.length - 1)].focus();
    }
  }
}
