// Top bar (docs/TECH.md section 22.5): each resource with its amount, rate per minute and a red mark when
// capped; population used and cap; the nation's crest, name and age; the game clock; and the Economy Governor button.

import { ageDef, LAST_AGE } from '../data/ages';
import { houseCapacity } from '../data/buildings';
import { MILITARY_POP } from '../data/library';
import { NATIONS, type NationId } from '../data/nations';
import type { Resource } from '../data/resources';
import type { GovernorFocus, PlayerState } from '../sim/types';
import { cssColor, el, isolatePointer, setText, shade } from './dom';
import { formatAmount, formatRate, OIL_AGE } from './econText';
import { iconOr } from './iconFiles';
import { CLOCK_ICON, GOVERNOR_ICON, POP_ICON, RESOURCES, type ResourceId } from './icons';

/** Format seconds as mm:ss (minutes keep counting past 59). */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
}

export const GOVERNOR_LABEL: Record<GovernorFocus, string> = {
  boom: 'Boom',
  military: 'Military',
  balanced: 'Balanced',
  custom: 'Custom',
  off: 'Off',
};

interface ResItem {
  id: Resource;
  name: string;
  root: HTMLDivElement;
  value: HTMLSpanElement;
  rate: HTMLSpanElement;
  // Last shown values (NaN = not shown yet).
  amount: number;
  perMin: number;
  cap: number;
  capped: boolean | null;
}

/** Text on the nation banner (imperial.css .rw-nation-name). */
export const BANNER_TEXT = 0xffeec4;

/** WCAG relative luminance of a 0xRRGGBB colour. */
export function luminance(hex: number): number {
  const c = (shift: number): number => {
    const v = ((hex >> shift) & 255) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(16) + 0.7152 * c(8) + 0.0722 * c(0);
}

/** Banner cloth and stripe. A bright main colour (Egypt's gold) is the stripe; the cloth is dark enough to read on. */
export function bannerColors(nation: NationId): { cloth: number; stripe: number } {
  const { primary, secondary } = NATIONS[nation];
  const bright = luminance(primary) > 0.3;
  let cloth = bright ? secondary : primary;
  while ((luminance(BANNER_TEXT) + 0.05) / (luminance(cloth) + 0.05) < 6) cloth = shade(cloth, -0.05);
  return { cloth, stripe: bright ? primary : secondary };
}

/** The bar's gold trim, dipping round the medallion: one line from the screen edge back into the bar's own border. */
const TRIM = 'M0 55H9A8 8 0 0 1 14.9 57.7A36 36 0 0 0 69.1 57.7A8 8 0 0 1 75 55H84';
const COLLAR = `<svg class="rw-nation-collar" viewBox="0 0 84 74" aria-hidden="true"><path d="${TRIM}"/><circle cx="42" cy="34" r="36"/></svg>`;

export class TopBar {
  readonly root: HTMLDivElement;
  /** Opens the Economy Governor panel (the HUD wires the click). */
  readonly governorButton: HTMLButtonElement;
  private readonly items: ResItem[] = [];
  private readonly byId = new Map<ResourceId, ResItem>();
  private readonly age: HTMLDivElement;
  private readonly ageIcon: HTMLSpanElement;
  private readonly ageText: HTMLSpanElement;
  private readonly clock: HTMLSpanElement;
  private readonly peace: HTMLSpanElement;
  private lastPeace = -1;
  private readonly pop: HTMLDivElement;
  private readonly popText: HTMLSpanElement;
  private readonly govLabel: HTMLSpanElement;
  /** The crest, name and age; null when the match has no nation. */
  private readonly identity: HTMLDivElement | null = null;
  private ageStep = -1;
  private lastSecond = -1;
  private popUsed = -1;
  private popCap = -1;
  private ageShown = -1;
  private oilShown: boolean | null = null;
  private focus: GovernorFocus | null = null;

  constructor(parent: HTMLElement, nation?: NationId, private readonly lastAge = LAST_AGE) {
    this.root = el('div', 'rw-panel rw-topbar');
    for (const r of RESOURCES) {
      const root = el('div', 'rw-res');
      const icon = el('span', 'rw-ico');
      icon.innerHTML = r.icon;
      const num = el('div', 'rw-res-num');
      const value = el('span', 'rw-val', '0');
      const rate = el('span', 'rw-rate', '0/m');
      num.append(value, rate);
      root.append(icon, num);
      this.root.append(root);
      const item: ResItem = { id: r.id, name: r.name, root, value, rate, amount: NaN, perMin: NaN, cap: NaN, capped: null };
      this.items.push(item);
      this.byId.set(r.id, item);
    }
    // Oil shows from the Industrial age.
    this.byId.get('oil')!.root.hidden = true;

    this.pop = el('div', 'rw-pop');
    this.pop.title = `Population used and cap. +${houseCapacity(nation)} per house, +${MILITARY_POP} per Military level.`
      + (nation === 'chinese' ? ' Chinese cities have 50% more base capacity.' : '');
    const popIcon = el('span', 'rw-ico');
    popIcon.innerHTML = POP_ICON;
    this.popText = el('span', 'rw-val', '0 / 0');
    this.pop.append(popIcon, this.popText);

    // The age's painted icon (ages/age_<n>.png) beside its name; hidden while there is no file.
    this.age = el('div', 'rw-age');
    this.ageIcon = el('span', 'rw-ico rw-age-ico');
    this.ageText = el('span', 'rw-age-name', 'Ancient Age');
    this.age.append(this.ageIcon, this.ageText);
    this.setAgeIcon(1);
    if (nation) {
      const { cloth, stripe } = bannerColors(nation);
      const identity = this.identity = el('div', 'rw-nation');
      identity.style.setProperty('--cloth', cssColor(cloth));
      identity.style.setProperty('--stripe', cssColor(stripe));
      identity.style.setProperty('--ages', String(lastAge));
      identity.addEventListener('animationend', (e) => { if (e.animationName === 'rw-age-gleam') identity.classList.remove('rw-age-up'); });
      const crest = el('span', 'rw-nation-crest');
      crest.innerHTML = COLLAR + '<i></i>' + iconOr('nations', nation, '');
      const caption = el('div', 'rw-nation-caption');
      caption.append(el('strong', 'rw-nation-name', NATIONS[nation].name), this.age);
      identity.append(caption, crest);
      this.root.append(identity);
    } else {
      this.age.title = 'Current age';
      this.root.append(this.age);
    }

    const clockItem = el('div', 'rw-clock');
    clockItem.title = 'Game time';
    const clockIcon = el('span', 'rw-ico');
    clockIcon.innerHTML = CLOCK_ICON;
    this.clock = el('span', 'rw-val', '00:00');
    const times = el('div', 'rw-res-num');
    this.peace = el('span', 'rw-peace');
    this.peace.hidden = true;
    this.peace.title = 'Peace time remaining. Scout, build and train. Combat and capture unlock when the timer runs out.';
    times.append(this.clock, this.peace);
    clockItem.append(clockIcon, times);

    const governor = el('label', 'rw-gov-control');
    this.governorButton = el('button', 'rw-gov-btn');
    this.governorButton.type = 'button';
    this.governorButton.tabIndex = -1;
    this.governorButton.title = 'Economy Governor · Set worker targets and check current assignments';
    this.governorButton.addEventListener('mousedown', (e) => e.preventDefault());
    const govIcon = el('span', 'rw-ico');
    govIcon.innerHTML = GOVERNOR_ICON;
    this.govLabel = el('span', 'rw-gov-label', 'Balanced');
    const focus = el('span', 'rw-focus');
    focus.append(this.govLabel, el('small', '', 'Governor'));
    this.governorButton.append(govIcon);
    governor.append(this.governorButton, focus);

    this.root.append(this.pop, governor, clockItem);
    isolatePointer(this.root);
    parent.append(this.root);
  }

  /** Update the clock from sim seconds. Touches the DOM once per second at most. */
  setTime(seconds: number, peaceRemaining = 0): void {
    const sec = Math.floor(seconds);
    if (sec !== this.lastSecond) {
      this.lastSecond = sec;
      this.clock.textContent = formatClock(sec);
    }
    const left = Math.max(0, Math.ceil(peaceRemaining - 1e-6));
    if (left === this.lastPeace) return;
    this.lastPeace = left;
    this.peace.hidden = left === 0;
    this.peace.classList.toggle('ending', left <= 60);
    this.peace.textContent = left ? `Peace ${formatClock(left)}` : '';
  }

  /** Show a resource amount. */
  setResource(id: ResourceId, value: number): void {
    const item = this.byId.get(id);
    if (!item) return;
    const v = Math.floor(value);
    if (v === item.amount) return;
    item.amount = v;
    setText(item.value, formatAmount(v));
  }

  setAge(name: string): void {
    setText(this.ageText, name);
  }

  /** Show age `age`'s painted icon beside the name (hidden when there is no file). */
  private setAgeIcon(age: number): void {
    const html = iconOr('ages', `age_${age}`, '');
    this.ageIcon.innerHTML = html;
    this.ageIcon.hidden = html === '';
  }

  /** Mark the governor button open or closed. */
  setGovernorOpen(open: boolean): void {
    this.governorButton.classList.toggle('on', open);
    this.governorButton.ariaExpanded = String(open);
  }

  /**
   * Patch amounts, rates, capped marks, population, age and governor focus from the player's state.
   * `advance` is the share done (0 to 1) of the research of the next age.
   * Writes the DOM only where a shown value changed (call at about 10 Hz).
   */
  update(ps: PlayerState, ageName: string, advance = 0): void {
    const showOil = ps.age >= OIL_AGE || ps.resources.oil > 0;
    if (showOil !== this.oilShown) {
      this.oilShown = showOil;
      this.byId.get('oil')!.root.hidden = !showOil;
    }
    for (const item of this.items) {
      if (item.id === 'oil' && !showOil) continue;
      this.setResource(item.id, ps.resources[item.id]);
      const perMin = Math.round(ps.rates[item.id]);
      const cap = Math.round(ps.caps[item.id]);
      const capped = ps.capped[item.id];
      if (perMin === item.perMin && cap === item.cap && capped === item.capped) continue;
      if (capped !== item.capped) item.root.classList.toggle('capped', capped);
      if (perMin !== item.perMin) {
        setText(item.rate, formatRate(perMin));
        item.rate.hidden = perMin === 0;
        item.rate.classList.toggle('negative', perMin < 0);
      }
      item.perMin = perMin;
      item.cap = cap;
      item.capped = capped;
      item.root.title =
        `${item.name}: ${formatRate(perMin).replace('/m', '')} per minute.` +
        (cap > 0 ? ` Gather cap ${cap} per minute.` : '') +
        (capped ? ' Capped: gathering above the cap is lost.' : '');
    }
    if (ps.pop !== this.popUsed || ps.popCap !== this.popCap) {
      this.popUsed = ps.pop;
      this.popCap = ps.popCap;
      setText(this.popText, `${ps.pop} / ${ps.popCap}`);
      this.pop.classList.toggle('full', ps.popCap > 0 ? ps.pop >= ps.popCap : ps.pop > 0);
    }
    const step = ps.age * 100 + Math.floor(Math.min(advance, 0.99) * 100);
    if (this.identity && step !== this.ageStep) {
      this.ageStep = step;
      this.identity.style.setProperty('--age', String(step / 100));
      const percent = step % 100;
      this.identity.title = `${ageName}, ${ps.age} of ${this.lastAge}`
        + (percent ? ` · Advancing to the ${ageDef(ps.age + 1).name}: ${percent}%` : '');
    }
    if (ps.age !== this.ageShown) {
      if (this.ageShown > 0 && ps.age > this.ageShown) this.identity?.classList.add('rw-age-up');
      this.ageShown = ps.age;
      this.setAge(ageName);
      this.setAgeIcon(ps.age);
    }
    if (ps.governor !== this.focus) {
      this.focus = ps.governor;
      setText(this.govLabel, GOVERNOR_LABEL[ps.governor]);
      this.governorButton.classList.toggle('off', ps.governor === 'off');
    }
  }
}
