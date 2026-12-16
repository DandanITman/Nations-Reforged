// The city menus above the building panel (docs/TECH.md section 23.4, GDD 8.2 and 8.8): Fortify (one button
// per layout the sim offers: Tight, Roomy and the nation's specials, with the ring's style name, price, help
// and the reason when greyed; hovering one shows its ghost; then Upgrade walls) and Traps (the traps the
// nation has at its age: name, trigger, numbers and price; a click starts trap placement).
// Play-test icons (2026-10-29): the head shows the painted Fortify or Traps icon before its title.
// Play-test round 16: the menu opens complete. While an own Town Hall is selected its city's plans are
// made in idle time (a few ms per refresh, and the forts tick goes on with them), the menu finishes any
// plan still missing when it opens, and a plan made stale by a city change while it is open keeps the
// shown buttons until the new one is made. Every button shows the plan's own price, which the order pays.

import { eraOfAge } from '../data/ages';
import type { NationId } from '../data/nations';
import type { Cost } from '../data/resources';
import { getTrap, trapsFor } from '../data/traps';
import type { Selection } from '../input/Selection';
import { keyLabel, PANEL_KEYS, type DefenseMenu as MenuKind, type HotkeyAction } from '../input/UiState';
import { fortifyOffers, upgradeOffer, warmFortify, type FortifyOffer } from '../sim/forts';
import type { World } from '../sim/World';
import type { Command } from '../sim/types';
import type { PausedProduction } from './pausedProduction';
import { BUILDING_ICONS } from './buildingIcons';
import {
  fortifyOfferView,
  hasOldPieces,
  nationOf,
  styleOf,
  trapStatsText,
  TRIGGER_NAMES,
  upgradeView,
} from './cityText';
import { CLOSE_ICON, el, isolatePointer, setText } from './dom';
import { costText, formatDuration, shortfallText } from './econText';
import { iconOr } from './iconFiles';
import { REBUILD_ICON, TRAP_ICON } from './icons';
import { ActionSet, costRow, panelButton, svgSpan, timeTag, type Action } from './panelKit';

/** Seconds between Fortify offer fetches while the menu is open (cheap once the plans are made). */
const OFFER_INTERVAL = 0.2;
/** Wall-clock ms a refresh (about 10 Hz) spends making the selected Town Hall's plans before Fortify opens. */
const WARM_MS = 4;
/** The same while the menu is open and a city change made a plan stale. */
const STALE_MS = 6;

export interface DefenseMenuDeps {
  production?: PausedProduction;
  world: World;
  selection: Selection;
  humanPlayer: number;
  issue: (cmd: Command) => void;
  toast: (text: string) => void;
}

interface OfferButton {
  offer: FortifyOffer;
  action: Action;
}

export class DefenseMenu {
  readonly root: HTMLDivElement;
  private readonly deps: DefenseMenuDeps;
  private readonly title: HTMLSpanElement;
  /** The menu's icon before the title (Fortify or Traps). */
  private readonly headIcon: HTMLSpanElement;
  private readonly hint: HTMLSpanElement;
  private readonly grid: HTMLDivElement;
  private readonly actions: ActionSet;
  private readonly hotkeys = new Map<string, HotkeyAction>();
  private readonly offerButtons: OfferButton[] = [];

  private mode: MenuKind | null = null;
  private city = -1;
  private builtKey = '';
  private offerClock = 0;
  /** Layout under the mouse (its plan is the ghost), or null. */
  private hovered: FortifyOffer['layout'] | null = null;

  constructor(parent: HTMLElement, deps: DefenseMenuDeps) {
    this.deps = deps;
    this.actions = new ActionSet(deps.toast);
    this.root = el('div', 'rw-panel rw-defmenu');
    this.root.hidden = true;
    const head = el('div', 'rw-build-head');
    this.title = el('span', 'rw-build-title');
    this.headIcon = el('span', 'rw-bico rw-defmenu-ico');
    this.hint = el('span', 'rw-build-hint');
    const close = el('button', 'rw-x');
    close.type = 'button';
    close.tabIndex = -1;
    close.title = 'Close (Esc)';
    close.innerHTML = CLOSE_ICON;
    close.addEventListener('click', () => deps.selection.ui.setDefenseMenu(null));
    head.append(this.headIcon, this.title, this.hint, close);
    this.grid = el('div', 'rw-defgrid');
    // Hover by delegation: buttons are rebuilt while the mouse may rest on one, and a removed button never
    // reports a mouse leave. Any move over the grid names the layout under it (or none).
    this.grid.addEventListener('mouseover', (e) => {
      const t = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-layout]') : null;
      this.setHovered(this.mode === 'fortify' && t ? this.layoutOf(t.dataset.layout) : null);
    });
    this.root.addEventListener('mouseleave', () => this.setHovered(null));
    this.root.append(head, this.grid);
    isolatePointer(this.root);
    parent.append(this.root);
  }

  /** Follow the UI state: open, switch or close (call every frame; cheap when nothing changed). */
  sync(): void {
    const ui = this.deps.selection.ui;
    let mode = ui.defenseMenu;
    const city = ui.defenseCity;
    // The menu belongs to the selected own Town Hall of its city.
    if (mode !== null && !this.ownHallSelected(city)) {
      ui.setDefenseMenu(null);
      mode = null;
    }
    if (mode === this.mode && city === this.city) return;
    this.mode = mode;
    this.city = city;
    this.builtKey = '';
    this.setHovered(null);
    if (mode === null) {
      this.root.hidden = true;
      ui.setHotkeys('defense', null);
      return;
    }
    this.offerClock = OFFER_INTERVAL;
    this.refresh(0);
    this.root.hidden = false;
  }

  /** Re-fetch offers once a second and patch greyed states (call at about 10 Hz). */
  refresh(dt: number): void {
    if (this.mode === null) {
      // An own Town Hall is selected: make its city's plans now, so Fortify opens with every price.
      const hall = this.selectedHall();
      if (hall >= 0) warmFortify(this.deps.world, hall, WARM_MS);
      return;
    }
    const { world, humanPlayer } = this.deps;
    const ps = world.player(humanPlayer);
    if (this.mode === 'fortify') {
      this.offerClock += dt;
      if (this.offerClock >= OFFER_INTERVAL) {
        this.offerClock = 0;
        this.updateOffers();
      }
    } else {
      const key = `traps|${ps.age}`;
      if (key !== this.builtKey) this.buildTraps(key);
    }
    this.actions.patch();
  }

  // ---- Fortify ----

  private updateOffers(): void {
    const { world } = this.deps;
    // Opening: finish every plan now (the selected Town Hall made them in idle time, so this is
    // usually nothing). Open: a city change made a plan stale; keep the shown buttons until it is made.
    const first = this.builtKey === '';
    if (!warmFortify(world, this.city, first ? Infinity : STALE_MS) && !first) {
      this.actions.patch();
      return;
    }
    const offers = fortifyOffers(world, this.city);
    const up = upgradeOffer(world, this.city);
    const city = world.getCity(this.city);
    // The Upgrade walls text changes with the ring's era and England's steps, not only with its price.
    const walls = city ? `${city.fortLayout ?? '-'}:${city.fortEra}:${city.fortStep}` : '-';
    const age = world.player(this.deps.humanPlayer).age;
    let key = `fortify|${this.city}|${age}|${walls}|${up ? costText(up.cost) : '-'}`;
    for (const o of offers) {
      const p = o.plan;
      key += `|${o.layout}:${p ? `${costText(p.cost)}:${p.buildTime}:${p.pieces.length}` : '-'}`;
    }
    if (key !== this.builtKey) {
      this.buildFortify(key, offers);
      return;
    }
    // Same layouts, prices and piece counts: take the fresh problems, but keep the plans already shown, so
    // a hovered ghost is not rebuilt every second for the same ring.
    for (const ob of this.offerButtons) {
      const fresh = offers.find((o) => o.layout === ob.offer.layout);
      if (fresh) ob.offer = { layout: fresh.layout, problem: fresh.problem, plan: ob.offer.plan ?? fresh.plan };
    }
    if (this.hovered !== null) this.showGhost(this.hovered);
  }

  private buildFortify(key: string, offers: FortifyOffer[]): void {
    const { world, humanPlayer } = this.deps;
    this.builtKey = key;
    this.actions.clear();
    this.hotkeys.clear();
    this.offerButtons.length = 0;
    this.grid.replaceChildren();
    const city = world.getCity(this.city);
    const ps = world.player(humanPlayer);
    const nation = nationOf(world, humanPlayer);
    const era = eraOfAge(ps.age);
    setText(this.title, city ? `Fortify ${city.name}` : 'Fortify');
    this.headIcon.innerHTML = iconOr('commands', 'fortify', BUILDING_ICONS.wall);
    setText(this.hint, 'Hover a layout to see its ring. Citizens build gates and towers first.');
    if (offers.length === 0) this.grid.append(el('div', 'rw-binfo-hint', 'No wall layouts can be offered here.'));
    for (const offer of offers) this.grid.append(this.offerButton(offer, nation, era));
    if (city) {
      const up = this.upgradeViewNow(city.id, nation);
      if (up) this.grid.append(this.upgradeButton(up.effect, up.cost, nation, era));
    }
    this.deps.selection.ui.setHotkeys('defense', this.hotkeys);
    if (this.hovered !== null) this.showGhost(this.hovered);
  }

  private offerButton(offer: FortifyOffer, nation: NationId, era: number): HTMLButtonElement {
    const { world, humanPlayer } = this.deps;
    const { production } = this.deps;
    const stock = (production?.queues ?? world).player(humanPlayer).resources;
    const v = fortifyOfferView(offer, nation, era, stock);
    const btn = panelButton('rw-rbtn rw-fortbtn');
    const top = el('span', 'rw-rbtn-top');
    top.append(svgSpan('rw-bico', iconOr('layouts', offer.layout, BUILDING_ICONS.wall)), el('span', 'rw-rbtn-name', v.name));
    const code = this.nextKey();
    if (code) top.append(el('kbd', '', keyLabel(code)));
    btn.append(top);
    if (v.style) btn.append(el('span', 'rw-rbtn-sub', v.style));
    btn.append(el('span', 'rw-rbtn-effect', v.help));
    if (v.detail) btn.append(el('span', 'rw-rbtn-detail', v.detail));
    const bottom = el('span', 'rw-tbtn-bottom');
    if (v.cost) bottom.append(costRow(v.cost), timeTag(v.time));
    btn.append(bottom);
    const ob: OfferButton = { offer, action: null! };
    const price = v.cost ? `\n${costText(v.cost)}, ${formatDuration(v.time)} of work for one citizen.` : '';
    const title = `${v.name}${v.style ? `: ${v.style}` : ''}. ${v.help}${price}`;
    ob.action = this.actions.add(
      btn,
      title,
      () => production?.pendingFort(this.city)
        ? 'Fortification already queued'
        : fortifyOfferView(ob.offer, nation, era, (production?.queues ?? world).player(humanPlayer).resources).problem,
      () => this.fortify(ob.offer),
    );
    if (code) this.hotkeys.set(code, (shift) => this.actions.press(ob.action, shift));
    btn.dataset.layout = offer.layout;
    this.offerButtons.push(ob);
    return btn;
  }

  private upgradeButton(effect: string, cost: Cost, nation: NationId, era: number): HTMLButtonElement {
    const btn = panelButton('rw-rbtn rw-fortbtn rw-upwalls');
    const top = el('span', 'rw-rbtn-top');
    top.append(svgSpan('rw-bico', iconOr('commands', 'upgradeWalls', REBUILD_ICON)), el('span', 'rw-rbtn-name', 'Upgrade walls'));
    const code = this.nextKey();
    if (code) top.append(el('kbd', '', keyLabel(code)));
    const style = styleOf(nation, era);
    btn.append(top, el('span', 'rw-rbtn-effect', effect));
    const bottom = el('span', 'rw-tbtn-bottom');
    bottom.append(costRow(cost));
    btn.append(bottom);
    const action = this.actions.add(
      btn,
      `Upgrade walls: ${effect}\nNew walls of this era: ${style.tightName} or ${style.roomyName}. ${costText(cost)}.`,
      () => this.upgradeReason(),
      () => this.deps.issue({ kind: 'upgradeWalls', player: this.deps.humanPlayer, city: this.city }),
    );
    if (code) this.hotkeys.set(code, (shift) => this.actions.press(action, shift));
    return btn;
  }

  /** Why Upgrade walls is greyed ('' when it can be used): the sim's problem, then the price. */
  private upgradeReason(): string {
    const { world, humanPlayer } = this.deps;
    const city = world.getCity(this.city);
    if (!city) return 'No city';
    const up = upgradeOffer(world, this.city);
    if (up === null || city.fortLayout === null) return 'No walls to upgrade';
    return up.problem ?? shortfallText(up.cost, world.player(humanPlayer).resources);
  }

  /** The Upgrade walls button for a city now (null when it has no walls). */
  private upgradeViewNow(cityId: number, nation: NationId): ReturnType<typeof upgradeView> {
    const { world, humanPlayer } = this.deps;
    const city = world.getCity(cityId);
    if (!city) return null;
    const age = world.player(humanPlayer).age;
    const era = Math.max(1, Math.min(4, eraOfAge(age)));
    return upgradeView(upgradeOffer(world, cityId), city, nation, age, hasOldPieces(world, cityId, era));
  }

  private fortify(offer: FortifyOffer): void {
    const { world, selection, humanPlayer } = this.deps;
    // The order pays for the ring the city has now. When a city change a moment ago made that a ring
    // other than the one shown, show its price first instead of paying it unseen.
    warmFortify(world, this.city, Infinity);
    const now = fortifyOffers(world, this.city).find((o) => o.layout === offer.layout);
    const shown = offer.plan;
    if (now !== undefined && now.plan !== null && shown !== null && costText(now.plan.cost) !== costText(shown.cost)) {
      this.builtKey = '';
      this.updateOffers();
      this.deps.toast('The walls changed. Check the new price.');
      return;
    }
    this.deps.issue({ kind: 'fortify', player: humanPlayer, city: this.city, layout: offer.layout });
    selection.ui.setDefenseMenu(null);
  }

  /** The offered layout named `id`, or null. */
  private layoutOf(id: string | undefined): FortifyOffer['layout'] | null {
    for (const ob of this.offerButtons) if (ob.offer.layout === id) return ob.offer.layout;
    return null;
  }

  /** Hover: the hovered layout's plan is the ghost (green when the sim allows it), else none. */
  private setHovered(layout: FortifyOffer['layout'] | null): void {
    if (layout === this.hovered && layout === null) return;
    this.hovered = layout;
    if (layout === null) this.deps.selection.ui.setFortGhost(null, false);
    else this.showGhost(layout);
  }

  private showGhost(layout: FortifyOffer['layout']): void {
    const ob = this.offerButtons.find((o) => o.offer.layout === layout);
    const plan = ob ? ob.offer.plan : null;
    this.deps.selection.ui.setFortGhost(plan, ob !== undefined && ob.offer.problem === null);
  }

  // ---- Traps ----

  private buildTraps(key: string): void {
    const { world, humanPlayer } = this.deps;
    this.builtKey = key;
    this.actions.clear();
    this.hotkeys.clear();
    this.offerButtons.length = 0;
    this.grid.replaceChildren();
    const ps = world.player(humanPlayer);
    const nation = nationOf(world, humanPlayer);
    setText(this.title, 'Traps');
    this.headIcon.innerHTML = iconOr('commands', 'traps', TRAP_ICON);
    setText(this.hint, 'Hidden until they fire. Step traps go on your land; the others on your gates and towers.');
    for (const def of trapsFor(nation, ps.age)) {
      const btn = panelButton('rw-rbtn rw-trapbtn');
      const top = el('span', 'rw-rbtn-top');
      top.append(svgSpan('rw-bico', iconOr('traps', def.id, TRAP_ICON)), el('span', 'rw-rbtn-name', def.name));
      const code = this.nextKey();
      if (code) top.append(el('kbd', '', keyLabel(code)));
      const bottom = el('span', 'rw-tbtn-bottom');
      bottom.append(costRow(def.cost));
      const trigger = TRIGGER_NAMES[def.trigger];
      btn.append(top, el('span', 'rw-rbtn-sub', trigger), el('span', 'rw-rbtn-effect', trapStatsText(def)), bottom);
      const id = def.id;
      const action = this.actions.add(
        btn,
        `${def.name} (${trigger.toLowerCase()}): ${trapStatsText(def)}\n` +
          `${costText(def.cost)}. Re-arm: ${costText(def.rearmCost)}.`,
        () => {
          const t = getTrap(id);
          return t ? shortfallText(t.cost, this.deps.world.player(this.deps.humanPlayer).resources) : 'Unknown trap';
        },
        () => this.deps.selection.ui.setPlacingTrap(id),
      );
      if (code) this.hotkeys.set(code, (shift) => this.actions.press(action, shift));
      this.grid.append(btn);
    }
    this.deps.selection.ui.setHotkeys('defense', this.hotkeys);
  }

  // ---- Helpers ----

  /** The next free panel key, skipping the keys of the panel buttons that open and close this menu. */
  private nextKey(): string {
    const ui = this.deps.selection.ui;
    for (const code of PANEL_KEYS) {
      if (!this.hotkeys.has(code) && !ui.isMenuToggleKey(code)) return code;
    }
    return '';
  }

  /** City of the selected own finished Town Hall, or -1. */
  private selectedHall(): number {
    const { world, selection, humanPlayer } = this.deps;
    const b = selection.building >= 0 ? world.getBuilding(selection.building) : undefined;
    return b !== undefined && b.type === 'town_hall' && b.owner === humanPlayer && b.state === 'done' ? b.city : -1;
  }

  private ownHallSelected(city: number): boolean {
    return city >= 0 && this.selectedHall() === city;
  }
}
