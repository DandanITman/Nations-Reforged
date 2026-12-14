// The relic strip (GDD 13.2): while the relic victory is on, a small row under the top bar with one dot
// per relic in its holder's colour: filled when housed in a temple, a ring while a priest carries it, a
// pale ring on the ground. The tooltip names the relic, where it is and its bonus. Patched at about 10 Hz.
// Icon round: each dot holds the relic's painted icon (relics/<id>) inside its ring, and the label has the
// relic victory icon; plain dots and text when a file is missing.

import { RELIC_HOLD } from '../../data/relics';
import { allied } from '../../sim/cities/sides';
import type { Relic } from '../../sim/types';
import type { World } from '../../sim/World';
import { cssColor, el, isolatePointer, playerColor, setText } from '../dom';
import { iconOr } from '../iconFiles';
import { relicIcon } from './objectiveIcons';
import { relicState, relicTip, type RelicState } from './objectiveText';

export interface RelicStripDeps {
  world: World;
  viewer: number;
}

interface Chip {
  relic: Relic;
  dot: HTMLSpanElement;
  owner: number;
  state: RelicState | null;
  tip: string;
}

/** How many relics `player`'s side holds in temples (the strip's count). */
export function housedBy(world: World, player: number): number {
  let n = 0;
  for (const r of world.relics) if (r.temple >= 0 && r.owner >= 0 && player >= 0 && allied(world, r.owner, player)) n++;
  return n;
}

export class RelicStrip {
  readonly root: HTMLDivElement;
  private readonly deps: RelicStripDeps;
  private readonly dots: HTMLDivElement;
  private readonly count: HTMLSpanElement;
  private readonly chips: Chip[] = [];

  constructor(parent: HTMLElement, deps: RelicStripDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-panel rw-obj-relics');
    this.root.hidden = true;
    this.dots = el('div', 'rw-obj-relic-dots');
    this.count = el('span', 'rw-obj-relics-count');
    this.count.title = "Relics in your side's temples";
    const label = el('span', 'rw-obj-relics-label');
    const head = iconOr('victory', 'relic', '');
    if (head !== '') {
      const ico = el('span', 'rw-obj-relics-ico');
      ico.innerHTML = head;
      label.append(ico);
    }
    label.append(el('span', '', 'Relics'));
    this.root.append(label, this.dots, this.count);
    this.root.title = `Relic victory: hold every relic in temples outside your capital for ${Math.round(RELIC_HOLD / 60)} minutes.`;
    isolatePointer(this.root);
    parent.append(this.root);
  }

  refresh(): void {
    const { world } = this.deps;
    const on = world.rules.relicVictory && world.relics.length > 0;
    if (this.root.hidden === on) this.root.hidden = !on;
    if (!on) return;
    if (!this.matches()) this.rebuild();
    for (const c of this.chips) this.patch(c);
    setText(this.count, `${housedBy(world, this.deps.viewer)} / ${world.relics.length}`);
  }

  private matches(): boolean {
    const relics = this.deps.world.relics;
    if (relics.length !== this.chips.length) return false;
    for (let i = 0; i < relics.length; i++) if (this.chips[i]!.relic !== relics[i]) return false;
    return true;
  }

  private rebuild(): void {
    this.chips.length = 0;
    this.dots.replaceChildren();
    for (const r of this.deps.world.relics) {
      const dot = el('span', 'rw-obj-relic');
      const pic = relicIcon(r.type);
      if (pic !== '') {
        dot.innerHTML = pic;
        dot.dataset.pic = '1';
      }
      this.dots.append(dot);
      this.chips.push({ relic: r, dot, owner: -2, state: null, tip: '' });
    }
  }

  private patch(c: Chip): void {
    const { world, viewer } = this.deps;
    const r = c.relic;
    const state = relicState(r);
    if (state !== c.state || r.owner !== c.owner) {
      c.state = state;
      c.owner = r.owner;
      c.dot.className = `rw-obj-relic ${state}`;
      if (state === 'ground' || r.owner < 0) c.dot.style.removeProperty('--rw-dot');
      else c.dot.style.setProperty('--rw-dot', cssColor(playerColor(world.players, r.owner)));
    }
    const tip = relicTip(world, r, viewer);
    if (tip !== c.tip) {
      c.tip = tip;
      c.dot.title = tip;
    }
  }
}
