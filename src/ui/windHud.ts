import { h } from './dom';

/**
 * The wind gauge shown while a throw is lined up: an arrow for the way the
 * wind blows relative to the line of the pitch (up = toward the stake), its
 * speed now, and how far the gusts swing this match.
 */

export interface WindReading {
  /** Tailwind (+) / headwind (−) component, m/s. */
  along: number;
  /** Toward the pitcher's right (+), m/s. */
  right: number;
  /** Speed right now, m/s. */
  speed: number;
  /** Typical gust range this match, m/s. */
  gust: [number, number];
  rain: boolean;
  metric: boolean;
}

const CSS = `
.windhud { position: absolute; left: 50%; top: calc(var(--safe-top) + 78px); transform: translateX(-50%); display: flex; align-items: center; gap: 9px;
  padding: 5px 13px 5px 6px; border-radius: 999px; background: var(--panel); border: 1px solid var(--line); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
  pointer-events: none; transition: opacity 0.3s; white-space: nowrap; }
.windhud .dial { width: 32px; height: 32px; border-radius: 50%; border: 1px solid var(--line); display: grid; place-items: center; background: rgba(255,255,255,0.06); }
.windhud .dial svg { width: 22px; height: 22px; transition: transform 0.5s; }
.windhud .spd { font: 600 17px/1 var(--head); letter-spacing: 0.02em; color: var(--text); }
.windhud .spd small { font-size: 11px; color: var(--muted); margin-left: 2px; }
.windhud .sub { font: 500 10.5px/1.25 var(--body); color: var(--muted); margin-top: 2px; }
.windhud.strong .spd, .windhud.strong .dial svg { color: var(--gold); }
`;

/** An arrow pointing up the screen (toward the stake). */
const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V5"/><path d="M6 10.5 12 4.5l6 6"/></svg>';

let styled = false;

export class WindHud {
  readonly el: HTMLElement;
  private readonly arrow: HTMLElement;
  private readonly spd: HTMLElement;
  private readonly sub: HTMLElement;

  constructor() {
    if (!styled) {
      document.head.append(h('style', null, CSS));
      styled = true;
    }
    this.arrow = h('div', { class: 'dial', html: ARROW });
    this.spd = h('div', { class: 'spd' });
    this.sub = h('div', { class: 'sub' });
    this.el = h('div', { class: 'windhud', style: 'opacity:0' }, this.arrow, h('div', null, this.spd, this.sub));
  }

  set(r: WindReading | null) {
    if (!r || !Number.isFinite(r.speed)) {
      this.el.style.opacity = '0';
      return;
    }
    const k = r.metric ? 3.6 : 2.237;
    const unit = r.metric ? 'km/h' : 'mph';
    // Clockwise from up: tailwind points at the stake, a wind to the right points right.
    const deg = (Math.atan2(r.right, r.along) * 180) / Math.PI;
    (this.arrow.firstElementChild as SVGElement | null)?.style.setProperty('transform', `rotate(${deg.toFixed(1)}deg)`);
    const a = Math.abs(r.along), c = Math.abs(r.right);
    const kind = c > 2 * a ? 'Crosswind' : a > 2 * c ? (r.along > 0 ? 'Tailwind' : 'Headwind') : r.along > 0 ? 'Quartering tail' : 'Quartering head';
    this.spd.replaceChildren(String(Math.round(r.speed * k)), h('small', null, unit), h('small', null, ` · ${kind}`));
    this.sub.textContent = `${r.rain ? 'Rain · ' : ''}gusts ${Math.round(r.gust[0] * k)}–${Math.round(r.gust[1] * k)} ${unit}`;
    this.el.classList.toggle('strong', r.speed > 5.5);
    this.el.style.opacity = '1';
  }
}
