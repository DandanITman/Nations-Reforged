// Objectives UI (docs/TECH.md section 26.6): the selected objective's card (holder, hold bar, what it gives;
// Bribe, Hire and Explore with prices and reasons; quests, cooldowns, relics, the dam, age tables), and at
// the top centre for everyone the relic strip and the countdown and event banners. The wonder build list
// lives in the citizens' build menu.
// The card shows at once when the selection changes; numbers refresh at about 10 Hz.

import './objectives.css';
import type { Selection } from '../../input/Selection';
import type { RTSCamera } from '../../render/camera/RTSCamera';
import type { Command } from '../../sim/types';
import type { World } from '../../sim/World';
import { el } from '../dom';
import { ObjectiveBanners } from './ObjectiveBanners';
import { ObjectiveCard } from './ObjectiveCard';
import { RelicStrip } from './RelicStrip';

export interface ObjectiveHudDeps {
  production?: import('../pausedProduction').PausedProduction;
  world: World;
  selection: Selection;
  camera: RTSCamera;
  humanPlayer: number;
  issue: (cmd: Command) => void;
}

/** Seconds between number refreshes (about 10 Hz). */
const REFRESH_INTERVAL = 0.1;

export class ObjectiveHud {
  private readonly card: ObjectiveCard;
  private readonly banners: ObjectiveBanners;
  private readonly relics: RelicStrip;
  private readonly top: HTMLDivElement;
  private acc = REFRESH_INTERVAL;

  constructor(root: HTMLElement, deps: ObjectiveHudDeps) {
    const { world, camera, humanPlayer } = deps;
    // The card joins the bottom strip of the squad and building panels when there is one.
    let strip = root.querySelector<HTMLElement>(':scope > .rw-bottom');
    if (!strip) {
      strip = el('div', 'rw-bottom');
      root.append(strip);
    }
    this.card = new ObjectiveCard(strip, deps);
    const top = el('div', 'rw-obj-top');
    root.append(top);
    this.top = top;
    this.relics = new RelicStrip(top, { world, viewer: humanPlayer });
    this.banners = new ObjectiveBanners(top, { world, camera, viewer: humanPlayer });
  }

  /** dt: render frame seconds. */
  update(dt: number): void {
    this.card.sync();
    this.card.tick(dt);
    this.acc += dt;
    if (this.acc < REFRESH_INTERVAL) return;
    this.acc = this.acc >= 2 * REFRESH_INTERVAL ? 0 : this.acc - REFRESH_INTERVAL;
    this.card.refresh();
    this.relics.refresh();
    this.banners.refresh();
  }

  /** Remove the card and the top-centre DOM and drop the card's hotkeys. */
  dispose(): void {
    this.card.dispose();
    this.top.remove();
  }
}
