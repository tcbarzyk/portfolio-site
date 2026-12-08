import { experience, type Role } from '../data/experience';
import { resume } from '../data/resume';
import type { LineRenderer } from '../lines/LineRenderer';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A bar narrower than this share of the timeline gets its name beside it instead of inside. */
const NARROW = 0.14;

/** "2026-06" as a month count, so dates can be placed on a line. This is the start of the month. */
function monthOf(date: string): number {
  const [year, month] = date.split('-').map(Number);
  return year * 12 + (month - 1);
}

function label(month: number): string {
  return `${MONTHS[month % 12]} ${Math.floor(month / 12)}`;
}

function span(role: Role): string {
  return `${label(monthOf(role.start))} – ${label(monthOf(role.end))}`;
}

/**
 * The experience page: a timeline drawn like a piano roll. Each place you have worked is
 * a lane between two of the background's lines, each role a bar along it, and a playhead
 * marks today. Opening a lane grows it, and every line below follows, as on Projects.
 */
export class ExperienceView {
  private readonly root: HTMLElement;
  private readonly scroller: HTMLElement;
  private readonly lanes: HTMLElement[];
  private readonly tabs: HTMLButtonElement[][];
  private openLane = -1;
  private hovered = -1;
  private visible = false;
  private suspended = false;

  constructor(
    container: HTMLElement,
    private readonly lines: LineRenderer,
    private readonly canvas: HTMLCanvasElement,
    private readonly onClose: () => void,
  ) {
    const now = new Date();
    const today = now.getFullYear() * 12 + now.getMonth() + (now.getDate() - 1) / 31;
    const starts = experience.flatMap((place) => place.roles.map((role) => monthOf(role.start)));
    const ends = experience.flatMap((place) => place.roles.map((role) => monthOf(role.end) + 1));
    // A little room either side of the first and last bar
    const from = Math.min(...starts) - 1;
    const to = Math.max(...ends) + 1;
    const share = (month: number) => ((month - from) / (to - from)) * 100;

    const years: string[] = [];
    const ticks: string[] = [];
    for (let month = from; month <= to; month++) {
      if (month % 12 === 0) {
        ticks.push(`<i class="xv-tick xv-tick--year" style="left:${share(month)}%"></i>`);
        years.push(`<span class="xv-year" style="left:${share(month)}%">${month / 12}</span>`);
      } else if (month % 3 === 0) {
        ticks.push(`<i class="xv-tick" style="left:${share(month)}%"></i>`);
      }
    }
    const playhead =
      today >= from && today <= to
        ? `<div class="xv-now" style="left:${share(today)}%"><span>Now</span></div>`
        : '';

    this.root = document.createElement('section');
    this.root.className = 'experience-view';
    this.root.setAttribute('aria-label', 'Experience');
    this.root.inert = true;
    this.root.innerHTML = `
      <header class="xv-header">
        <button class="xv-back" type="button"><kbd>Esc</kbd><span>Back</span></button>
        <a class="xv-download" href="${resume.pdfPath}" download>Resume <span aria-hidden="true">↓</span></a>
      </header>
      <div class="xv-scroll">
        <div class="xv-board">
          <div class="xv-overlay" aria-hidden="true">
            <div class="xv-axis">${years.join('')}</div>
            <div class="xv-ticks">${ticks.join('')}</div>
            ${playhead}
          </div>
          <ol class="xv-lanes">${experience.map((place, index) => this.laneHtml(place, index, share, today)).join('')}</ol>
        </div>
      </div>`;
    container.append(this.root);

    this.scroller = this.root.querySelector<HTMLElement>('.xv-scroll')!;
    this.lanes = Array.from(this.root.querySelectorAll<HTMLElement>('.xv-lane'));
    this.tabs = this.lanes.map((lane) => Array.from(lane.querySelectorAll<HTMLButtonElement>('.xv-bar, .xv-name')));
    this.root.querySelectorAll('.xv-drawer').forEach((drawer) => ((drawer as HTMLElement).inert = true));

    this.lanes.forEach((lane, index) => {
      lane.querySelectorAll<HTMLButtonElement>('.xv-bar, .xv-name').forEach((tab) => {
        tab.addEventListener('click', () => this.toggle(index, tab.dataset.step ? Number(tab.dataset.step) : -1));
        tab.addEventListener('pointerenter', () => this.hover(index));
        tab.addEventListener('pointerleave', () => this.hover(-1));
        tab.addEventListener('focus', () => this.hover(index));
        tab.addEventListener('blur', () => this.hover(-1));
        // Pointing at a role's bar picks out its description, for as long as you point
        if (tab.dataset.step) {
          const step = Number(tab.dataset.step);
          tab.addEventListener('pointerenter', () => this.preview(index, step));
          tab.addEventListener('pointerleave', () => this.preview(index, -1));
          tab.addEventListener('focus', () => this.preview(index, step));
          tab.addEventListener('blur', () => this.preview(index, -1));
        }
      });
    });
    // The whole row opens the lane, not just its name and bars
    this.lanes.forEach((lane, index) => {
      const main = lane.querySelector<HTMLElement>('.xv-main')!;
      main.addEventListener('click', (event) => {
        if (!(event.target as HTMLElement).closest('.xv-bar, .xv-name')) this.toggle(index, -1);
      });
      main.addEventListener('pointerenter', () => this.hover(index));
      main.addEventListener('pointerleave', () => this.hover(-1));
    });
    this.root.querySelector('.xv-back')!.addEventListener('click', () => this.close());
    window.addEventListener('keydown', (event) => this.onKey(event));
  }

  get isOpen(): boolean {
    return this.visible;
  }

  /** Put the page out of reach while something else (the contact card) is over it. */
  suspend(on: boolean): void {
    this.suspended = on;
    if (this.visible) this.root.inert = on;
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
    setTimeout(() => this.tabs[0]?.[0]?.focus({ preventScroll: true }), 450);
  }

  close(handoff = false): void {
    if (!this.visible) return;
    this.visible = false;
    this.setOpen(-1, -1);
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

  private laneHtml(
    place: (typeof experience)[number],
    index: number,
    share: (month: number) => number,
    today: number,
  ): string {
    const bars = place.roles
      .map((role, step) => {
        const start = monthOf(role.start);
        const end = monthOf(role.end) + 1;
        const width = share(end) - share(start);
        const upcoming = start > today;
        const underway = start <= today && end >= today;
        // A label beside a short bar would land on the next role if that follows straight on
        const followed = place.roles.some((other) => monthOf(other.start) === end);
        const narrow = width < NARROW * 100 && !followed;
        const caption = `${role.title}${upcoming ? ' · upcoming' : ''}`;
        // Short bars can't hold their name, so it sits beside them, on whichever side has room
        const side = share(start) > 55 ? 'before' : 'after';
        return `
          <button class="xv-bar${upcoming ? ' upcoming' : ''}${underway ? ' underway' : ''}${narrow ? ' narrow' : ''}" type="button"
            style="left:${share(start)}%;width:${width}%" data-step="${step}" aria-expanded="false" aria-controls="xv-drawer-${index}"
            aria-label="${role.title}, ${place.org}, ${span(role)}${upcoming ? ', upcoming' : ''}">
            ${narrow ? '' : `<span class="xv-bar-text">${caption}</span>`}
          </button>
          ${narrow ? `<span class="xv-cap xv-cap--${side}" style="${side === 'after' ? `left:${share(end)}%` : `right:${100 - share(start)}%`}">${caption}</span>` : ''}`;
      })
      .join('');

    const steps = place.roles
      .map((role, step) => {
        const upcoming = monthOf(role.start) > today;
        return `
          <li class="xv-step" data-step="${step}">
            <div class="xv-step-head">
              <span class="xv-step-title">${role.title}</span>
              <span class="xv-step-dates">${span(role)}${upcoming ? ' · upcoming' : ''}</span>
            </div>
            <p>${role.summary}</p>
          </li>`;
      })
      .join('');
    const bullets = place.bullets.length ? `<ul class="xv-bullets">${place.bullets.map((b) => `<li>${b}</li>`).join('')}</ul>` : '';
    const groups = (place.groups ?? [])
      .map(
        (group) => `
          <div class="xv-group">
            <h3>${group.label}</h3>
            <ul>${group.items.map((item) => `<li>${item}</li>`).join('')}</ul>
          </div>`,
      )
      .join('');
    const tags = place.tags.length ? `<ul class="xv-tags">${place.tags.map((t) => `<li>${t}</li>`).join('')}</ul>` : '';

    const school = place.education;
    const detail = school
      ? `
          <div class="xv-school">${school.body.map((part) => (typeof part === 'string' ? `<p>${part}</p>` : `<ul>${part.map((item) => `<li>${item}</li>`).join('')}</ul>`)).join('')}</div>
          <p class="xv-cheer">${school.cheer}</p>`
      : `
          <p class="xv-blurb">${place.blurb}</p>
          <ol class="xv-steps">${steps}</ol>
          ${bullets}
          ${groups ? `<div class="xv-groups">${groups}</div>` : ''}
          ${tags}`;

    return `
      <li class="xv-lane">
        <div class="xv-main">
          <button class="xv-name" type="button" aria-expanded="false" aria-controls="xv-drawer-${index}">
            <span class="xv-org">${place.org}</span>
            <span class="xv-kind">${place.kind}</span>
          </button>
          <div class="xv-track">${bars}</div>
        </div>
        <div class="xv-drawer" id="xv-drawer-${index}" role="region" aria-label="${place.org}">
          <div class="xv-clip">
            <div class="xv-detail">${detail}
            </div>
          </div>
        </div>
      </li>`;
  }

  /** Where the lines between the lanes are right now: each lane's top, then the last lane's bottom. */
  private lineYs = (): number[] => {
    const top = this.canvas.getBoundingClientRect().top;
    const ys = this.lanes.map((lane) => lane.getBoundingClientRect().top - top);
    ys.push(this.lanes[this.lanes.length - 1].getBoundingClientRect().bottom - top);
    return ys;
  };

  /** Open a lane (or close it if it is the one already open); `step` is the role that was clicked. */
  private toggle(index: number, step: number): void {
    const closing = this.openLane;
    // Choosing another role in the lane that is already open only changes which one is lit
    if (index === this.openLane && step >= 0 && this.activeStep(index) !== step) {
      this.setOpen(index, step);
      return;
    }
    this.setOpen(this.openLane === index ? -1 : index, step);
    if (!this.reducedMotion) {
      if (closing >= 0) this.lines.stackKick(closing, false);
      if (this.openLane === index) this.lines.stackKick(index, true);
    }
    if (this.openLane !== index) return;
    // Once it has finished opening, bring all of it into view
    setTimeout(() => {
      if (this.openLane === index) this.lanes[index].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, this.reducedMotion ? 0 : 620);
  }

  private activeStep(index: number): number {
    const lit = this.lanes[index].querySelector<HTMLElement>('.xv-step.lit');
    return lit ? Number(lit.dataset.step) : -1;
  }

  private setOpen(index: number, step: number): void {
    this.openLane = index;
    this.lanes.forEach((lane, i) => {
      const open = i === index;
      lane.classList.toggle('open', open);
      lane.querySelectorAll('.xv-bar, .xv-name').forEach((tab) => tab.setAttribute('aria-expanded', String(open)));
      (lane.querySelector('.xv-drawer') as HTMLElement).inert = !open;
      lane.querySelectorAll<HTMLElement>('.xv-step').forEach((item) => {
        item.classList.toggle('lit', open && Number(item.dataset.step) === step);
      });
      lane.querySelectorAll<HTMLElement>('.xv-bar').forEach((bar) => {
        bar.classList.toggle('lit', open && Number(bar.dataset.step) === step);
      });
      lane.classList.toggle('has-lit', open && step >= 0);
    });
    this.pushGlow();
  }

  private preview(index: number, step: number): void {
    const lane = this.lanes[index];
    lane.querySelectorAll<HTMLElement>('.xv-step').forEach((item) => {
      item.classList.toggle('preview', Number(item.dataset.step) === step);
    });
    lane.classList.toggle('previewing', step >= 0);
  }

  private hover(index: number): void {
    this.hovered = index;
    this.pushGlow();
  }

  /** Light the two lines around the open lane, and a little more around the one under the cursor. */
  private pushGlow(): void {
    const glow = new Array(this.lanes.length + 1).fill(0);
    const light = (row: number, amount: number) => {
      if (row < 0) return;
      glow[row] = Math.max(glow[row], amount);
      glow[row + 1] = Math.max(glow[row + 1], amount);
    };
    light(this.openLane, 0.65);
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
      const focused = document.activeElement as HTMLButtonElement;
      const current = this.lanes.findIndex((lane) => lane.contains(focused));
      const next = current === -1 ? 0 : current + (event.key === 'ArrowDown' ? 1 : -1);
      this.tabs[Math.min(Math.max(next, 0), this.lanes.length - 1)][0].focus();
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const focused = document.activeElement as HTMLButtonElement;
      const lane = this.lanes.findIndex((item) => item.contains(focused));
      if (lane === -1) return;
      event.preventDefault();
      const bars = this.tabs[lane];
      const at = bars.indexOf(focused);
      bars[Math.min(Math.max(at + (event.key === 'ArrowRight' ? 1 : -1), 0), bars.length - 1)].focus();
    }
  }
}
