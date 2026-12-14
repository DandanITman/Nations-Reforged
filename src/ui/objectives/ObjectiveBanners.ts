// Banners at the top centre for everyone (docs/TECH.md section 26.6, GDD 12.3 and 13.2): the relic and
// wonder victory countdowns (who, time left, how to stop it) and the announced or running map events
// (raiders, gold rush: what, where, when). A banner with a place jumps the camera there on click. The list
// is rebuilt when its countdowns or events change (matched by what they are, so a sim that replaces the
// objects keeps the banners), the lines are patched at about 10 Hz. Icon round: the wonder and relic
// countdowns and the gold rush show their painted icon beside the title.

import type { RTSCamera } from '../../render/camera/RTSCamera';
import type { MapEvent, VictoryCountdown } from '../../sim/types';
import type { World } from '../../sim/World';
import { el, isolatePointer, setText } from '../dom';
import { bannerIcon } from './objectiveIcons';
import { countdownBanner, eventBanner, type BannerTone, type BannerView } from './objectiveText';

/** Most banners shown at once (countdowns first). */
const MAX_BANNERS = 4;

export interface ObjectiveBannersDeps {
  world: World;
  camera: RTSCamera;
  viewer: number;
}

interface Banner {
  /** The live countdown or event (re-pointed when the sim replaces it). */
  src: VictoryCountdown | MapEvent;
  /** The event state it was built for ('' for countdowns). */
  state: string;
  root: HTMLDivElement;
  title: HTMLSpanElement;
  text: HTMLSpanElement;
  hint: HTMLSpanElement;
  tone: BannerTone | null;
  x: number;
  z: number;
}

export class ObjectiveBanners {
  readonly root: HTMLDivElement;
  private readonly deps: ObjectiveBannersDeps;
  private readonly list: Banner[] = [];

  constructor(parent: HTMLElement, deps: ObjectiveBannersDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-obj-banners');
    isolatePointer(this.root);
    parent.append(this.root);
  }

  /** Banners shown now. */
  get count(): number {
    return this.list.length;
  }

  /** Rebuild when the countdowns or events changed, then patch every line (about 10 Hz). */
  refresh(): void {
    if (!this.matches()) this.rebuild();
    for (const b of this.list) this.patch(b);
  }

  /** True when the shown banners are still the live countdowns and events, in order (re-points their sources). */
  private matches(): boolean {
    const { world } = this.deps;
    let i = 0;
    for (const c of world.countdowns) {
      if (i >= MAX_BANNERS) return i === this.list.length;
      const b = this.list[i];
      if (b === undefined || !sameCountdown(b, c)) return false;
      b.src = c;
      i++;
    }
    for (const e of world.mapEvents) {
      if (e.state === 'over') continue;
      if (i >= MAX_BANNERS) return i === this.list.length;
      const b = this.list[i];
      if (b === undefined || !sameEvent(b, e)) return false;
      b.src = e;
      i++;
    }
    return i === this.list.length;
  }

  private rebuild(): void {
    const { world } = this.deps;
    this.list.length = 0;
    this.root.replaceChildren();
    for (const c of world.countdowns) {
      if (this.list.length >= MAX_BANNERS) break;
      this.add(c, '');
    }
    for (const e of world.mapEvents) {
      if (this.list.length >= MAX_BANNERS) break;
      if (e.state !== 'over') this.add(e, e.state);
    }
  }

  private add(src: VictoryCountdown | MapEvent, state: string): void {
    const root = el('div', 'rw-panel rw-obj-banner');
    const title = el('span', 'rw-obj-banner-title');
    const text = el('span', 'rw-obj-banner-text');
    const hint = el('span', 'rw-obj-banner-hint');
    const icon = bannerIcon(src.kind);
    if (icon !== '') {
      const head = el('div', 'rw-obj-banner-head');
      const ico = el('span', 'rw-obj-banner-ico');
      ico.innerHTML = icon;
      head.append(ico, title);
      root.append(head, text, hint);
    } else {
      root.append(title, text, hint);
    }
    const b: Banner = { src, state, root, title, text, hint, tone: null, x: NaN, z: NaN };
    root.addEventListener('click', () => {
      if (Number.isFinite(b.x) && Number.isFinite(b.z)) this.deps.camera.focus(b.x, b.z);
    });
    this.list.push(b);
    this.root.append(root);
  }

  private view(b: Banner): BannerView | null {
    const { world, viewer } = this.deps;
    const src = b.src;
    return 'endsAt' in src ? countdownBanner(world, src, viewer) : eventBanner(world, src, viewer);
  }

  private patch(b: Banner): void {
    const v = this.view(b);
    if (v === null) {
      b.root.hidden = true;
      return;
    }
    b.root.hidden = false;
    if (v.tone !== b.tone) {
      b.tone = v.tone;
      b.root.dataset.tone = v.tone;
    }
    setText(b.title, v.title);
    setText(b.text, v.text);
    setText(b.hint, v.hint);
    b.hint.hidden = v.hint === '';
    const jump = Number.isFinite(v.x) && Number.isFinite(v.z);
    b.x = v.x;
    b.z = v.z;
    if (b.root.classList.contains('rw-obj-jump') !== jump) {
      b.root.classList.toggle('rw-obj-jump', jump);
      b.root.title = jump ? 'Click to look there' : '';
    }
  }
}

/** The banner shows this countdown: the same object, or one for the same kind, player and building. */
function sameCountdown(b: Banner, c: VictoryCountdown): boolean {
  const s = b.src;
  if (s === c) return true;
  if (!('endsAt' in s)) return false;
  return s.kind === c.kind && s.player === c.player && s.building === c.building;
}

/** The banner shows this event (by id) in the state it has now. */
function sameEvent(b: Banner, e: MapEvent): boolean {
  const s = b.src;
  return !('endsAt' in s) && s.id === e.id && b.state === e.state;
}
