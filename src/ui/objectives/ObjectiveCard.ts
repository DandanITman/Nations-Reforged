// The selected objective's card (docs/TECH.md section 26.6): its kind, holder and hold bar, what it gives
// its holder now, and per kind the unique unit and quest of a city-state, the camp cooldown, the ruins'
// state, the relic at a relic site, the dam's integrity, and the age tables of the signal tower and the
// landmark. Bribe, Hire and Explore buttons show their price and why they are greyed. Shares the bottom
// strip with the squad and building panels; built when the objective or what it offers changes, patched
// at about 10 Hz. Icon round: the head shows the painted icon (the landmark at its holder's stage, the relic
// lying at a relic site), the button the kind's.

import { MERCENARY, OBJECTIVES, RUIN_EXPLORE_TIME, THIEF_CAMPS, type ThiefKind } from '../../data/objectives';
import { getUnitType, UNIT_TYPES } from '../../data/units';
import type { Selection } from '../../input/Selection';
import { keyLabel, PANEL_KEYS, type HotkeyAction } from '../../input/UiState';
import type { RTSCamera } from '../../render/camera/RTSCamera';
import { allied, hostile } from '../../sim/cities/sides';
import { objectiveOffer } from '../../sim/objectives';
import type { Cost } from '../../data/resources';
import type { Command, Objective } from '../../sim/types';
import type { World } from '../../sim/World';
import { unitTypeIconUrl } from '../badge';
import { captureOnObjectiveCard } from '../cityText';
import { CLOSE_ICON, cssColor, el, isolatePointer, NEUTRAL_COLOR, playerColor, setText } from '../dom';
import { CAPTURE_ICON } from '../icons';
import { ActionSet, bar, captionedButton, costRow, panelButton, svgSpan, type Action } from '../panelKit';
import { iconOr } from '../iconFiles';
import { costText } from '../econText';
import { objectiveCardIcon, objectiveIcon } from './objectiveIcons';
import { freeCityKey, freeCityTreaties } from './FreeCities';
import { choicesOf, thievesActions, thievesClock } from './ThievesCard';
import {
  actionKindOf,
  ageOf,
  ageRows,
  bonusAge,
  bribeCostFor,
  clockText,
  contestSeen,
  cooldownText,
  costKey,
  damBroken,
  damIntegrityText,
  exploreReason,
  givesLines,
  heldByPlayer,
  holdBar,
  holdCapturer,
  holderName,
  holdLine,
  holdRule,
  offerCost,
  offerReason,
  placeName,
  QUEST_RULE,
  questText,
  relicAtSite,
  relicDef,
  scoutsFor,
  type ActionKind,
} from './objectiveText';

export interface ObjectiveCardDeps {
  production?: import('../pausedProduction').PausedProduction;
  world: World;
  selection: Selection;
  camera: RTSCamera;
  humanPlayer: number;
  issue: (cmd: Command) => void;
}

/** Seconds a refused click's reason stays under the button. */
const NOTE_TIME = 2.5;
/** Hotkey owner name for UiState. */
const HOTKEY_OWNER = 'objective';

const unitIds = new Set(UNIT_TYPES.map((u) => u.id));

/** True for objectives that someone holds (a holder row shows). */
const isHeldKind = (o: Objective): boolean =>
  OBJECTIVES[o.kind].holdRadius > 0 || o.kind === 'cityState' || o.kind === 'goldMine' || o.kind === 'dam';

export class ObjectiveCard {
  readonly root: HTMLDivElement;
  private readonly deps: ObjectiveCardDeps;
  private patchTrade?: () => void;
  private readonly actions: ActionSet;
  private readonly hotkeys = new Map<string, HotkeyAction>();
  private builtId = -1;
  private builtKey = '';

  // Patched values (null when the card has no such row).
  private holderDot: HTMLSpanElement | null = null;
  private holderText: HTMLSpanElement | null = null;
  private capture: { box: HTMLDivElement; key: HTMLSpanElement; text: HTMLSpanElement; fill: HTMLDivElement } | null = null;
  private quest: HTMLSpanElement | null = null;
  private cooldown: HTMLSpanElement | null = null;
  private integrity: { fill: HTMLDivElement; text: HTMLSpanElement } | null = null;
  private rush: { row: HTMLDivElement; text: HTMLSpanElement } | null = null;
  private reason: HTMLDivElement | null = null;
  private action: Action | null = null;
  /** Bribe and Hire: the price shown and where, re-read at about 10 Hz. */
  private price: { box: HTMLSpanElement; key: string; read: () => Cost } | null = null;
  private note: HTMLDivElement | null = null;
  private noteLeft = 0;
  private shownCapture = -1;
  private shownCapturer = -2;
  private shownHolder = -2;
  private shownIntegrity = -1;

  constructor(parent: HTMLElement, deps: ObjectiveCardDeps) {
    this.deps = deps;
    this.actions = new ActionSet((text) => this.flash(text, false));
    this.root = el('div', 'rw-panel rw-bpanel rw-objpanel');
    this.root.hidden = true;
    isolatePointer(this.root);
    parent.append(this.root);
  }

  /** The objective shown, or -1. */
  get shown(): number {
    return this.builtId;
  }

  /** Show the selected objective at once, or hide (call every frame; cheap when nothing changed). */
  sync(): void {
    const { world, selection } = this.deps;
    const id = selection.objective;
    const o = id >= 0 ? world.getObjective(id) : undefined;
    // A finished thieves' camp is gone from the map.
    if (!o || (o.kind === 'thievesCamp' && o.used)) {
      if (o) selection.objective = -1;
      if (this.builtId !== -1 || !this.root.hidden) this.hide();
      return;
    }
    // A market opens the same city without its hall. Picking the hall afterwards
    // changes the layout even though the selected objective id stays the same.
    const hall = o.kind === 'cityState' && selection.building >= 0 ? world.getBuilding(selection.building) : undefined;
    const paired = !!hall && captureOnObjectiveCard(world, o.id, hall);
    if (o.id !== this.builtId || paired !== this.root.classList.contains('rw-city-pair')) {
      this.root.classList.toggle('rw-city-pair', paired);
      this.build(o, this.keyOf(o));
    }
  }

  /** Age the refused-click note (every frame). */
  tick(dt: number): void {
    if (this.noteLeft <= 0) return;
    this.noteLeft -= dt;
    if (this.noteLeft > 0) return;
    if (this.note) this.note.hidden = true;
    this.reason?.classList.remove('deny');
  }

  /** Rebuild when what it offers changed, else patch bars, timers and the button (about 10 Hz). */
  refresh(): void {
    this.sync();
    if (this.builtId < 0) return;
    const o = this.deps.world.getObjective(this.builtId);
    if (!o) return;
    const key = this.keyOf(o);
    if (key !== this.builtKey) {
      this.build(o, key);
      return;
    }
    this.patch(o);
  }

  /** What decides the card's rows and button: holder, spent state, the ages its bonus and price follow, its relic. */
  private keyOf(o: Objective): string {
    const { world, humanPlayer } = this.deps;
    const relic = o.kind === 'relicSite' ? (relicAtSite(world, o)?.id ?? -1) : -1;
    const broken = o.kind === 'dam' && damBroken(world, o) ? 1 : 0;
    return (
      `${o.id}|${o.owner}|${o.used ? 1 : 0}|${bonusAge(world, o, humanPlayer)}|${ageOf(world, humanPlayer)}|` +
      `${relic}|${broken}|${Math.round(o.sight)}|${o.unit}|${actionKindOf(world, o)}|${freeCityKey(world, humanPlayer, o)}|${choicesOf(world, humanPlayer, o).join()}`
    );
  }

  /** Hide and leave the DOM. */
  dispose(): void {
    this.hide();
    this.root.remove();
  }

  private hide(): void {
    this.builtId = -1;
    this.builtKey = '';
    this.root.hidden = true;
    this.root.replaceChildren();
    this.actions.clear();
    this.action = null;
    this.price = null;
    this.deps.selection.ui.setHotkeys(HOTKEY_OWNER, null);
  }

  /** A refused click or a sent scout: a short note under the button for NOTE_TIME seconds. */
  private flash(text: string, good: boolean): void {
    if (!this.note) return;
    const reason = this.reason;
    reason?.classList.remove('deny');
    // A refusal the reason line already says: light that line up instead of saying it twice.
    if (!good && reason && !reason.hidden && reason.textContent === text) {
      void reason.offsetWidth;
      reason.classList.add('deny');
      this.note.hidden = true;
      this.noteLeft = NOTE_TIME;
      return;
    }
    setText(this.note, text);
    this.note.classList.toggle('good', good);
    this.note.hidden = false;
    this.noteLeft = NOTE_TIME;
  }

  // ---- Build ----

  private build(o: Objective, key: string): void {
    const { world, humanPlayer } = this.deps;
    this.builtId = o.id;
    this.builtKey = key;
    this.actions.clear();
    this.hotkeys.clear();
    this.root.replaceChildren();
    this.holderDot = null;
    this.holderText = null;
    this.capture = null;
    this.quest = null;
    this.cooldown = null;
    this.integrity = null;
    this.rush = null;
    this.reason = null;
    this.action = null;
    this.price = null;
    this.note = null;
    this.noteLeft = 0;
    this.shownCapture = -1;
    this.shownCapturer = -2;
    this.shownHolder = -2;
    this.shownIntegrity = -1;

    const color = o.owner >= 0 ? playerColor(world.players, o.owner) : NEUTRAL_COLOR;
    this.root.style.setProperty('--rw-player', cssColor(color));
    this.root.classList.toggle('rw-enemy', heldByPlayer(world, o.owner) && hostile(world, o.owner, humanPlayer));
    this.root.classList.toggle('rw-city-card', o.kind === 'cityState');

    const info = this.buildInfo(o);
    this.root.append(info);
    const body = el('div', 'rw-bbody');
    body.append(this.buildGives(o));
    this.patchTrade = freeCityTreaties(body, this.deps, this.actions, o);
    this.buildKindRows(o, body);
    this.root.append(body);
    const kind = actionKindOf(world, o);
    if (kind === 'bribe') info.append(this.buildAction(o, kind));
    else if (kind !== 'none') this.root.append(this.buildAction(o, kind));
    const prizes = o.kind === 'thievesCamp' ? thievesActions(this.deps, this.actions, this.hotkeys, o) : null;
    if (prizes) {
      this.note = el('div', 'rw-obj-note');
      this.note.hidden = true;
      prizes.append(this.note);
      this.root.append(prizes);
    }
    this.deps.selection.ui.setHotkeys(HOTKEY_OWNER, this.hotkeys.size > 0 ? this.hotkeys : null);
    this.root.hidden = false;
    this.patch(o);
  }

  private buildInfo(o: Objective): HTMLDivElement {
    const { world, camera } = this.deps;
    const def = OBJECTIVES[o.kind];
    const info = el('div', 'rw-binfo rw-obj-info');
    const head = el('div', 'rw-binfo-head');
    const title = el('div', 'rw-binfo-title');
    const name = el('div', 'rw-binfo-name rw-obj-name', this.titleOf(o));
    name.title = 'Click to look at it';
    name.addEventListener('click', () => camera.focus(o.x, o.z));
    const sub = el('div', 'rw-binfo-sub');
    const free = o.kind === 'cityState' && world.getCity(o.city)?.freeCity;
    if (name.textContent !== def.name) sub.append(el('span', '', free ? 'Free City' : def.name));
    const place = placeName(world, o.x, o.z);
    if (place !== '') sub.append(el('span', '', place));
    if (o.owner === this.deps.humanPlayer) sub.append(el('span', 'rw-obj-tag', 'Yours'));
    if (o.kind === 'ruins') sub.append(el('span', o.used ? 'rw-obj-tag rw-obj-spent' : 'rw-obj-tag', o.used ? 'Explored' : 'Not explored'));
    if (o.kind === 'thievesCamp') sub.append(el('span', '', THIEF_CAMPS[o.unit as ThiefKind].name));
    if (o.kind === 'dam' && damBroken(world, o)) sub.append(el('span', 'rw-tag-razed', 'Destroyed'));
    title.append(name, sub);
    const close = panelButton('rw-x');
    close.title = 'Close';
    close.ariaLabel = 'Close';
    close.innerHTML = CLOSE_ICON;
    close.addEventListener('click', () => {
      this.deps.selection.objective = -1;
      this.hide();
    });
    head.append(svgSpan('rw-bico rw-bico-lg', objectiveCardIcon(world, o)), title, close);
    info.append(head);

    // A paired Town Hall already identifies its owner.
    if (isHeldKind(o) && !this.root.classList.contains('rw-city-pair')) {
      const row = el('div', 'rw-binfo-row');
      const val = el('span', 'rw-binfo-val rw-obj-holder');
      this.holderDot = el('span', 'rw-obj-dot');
      this.holderText = el('span', '');
      val.append(this.holderDot, this.holderText);
      row.append(el('span', 'rw-binfo-key', 'Holder'), val);
      info.append(row);
    }
    if (def.holdRadius > 0) {
      const box = el('div', 'rw-capture-bar rw-obj-capture');
      const row = el('div', 'rw-binfo-row rw-capture-head');
      const key = el('span', 'rw-binfo-key', 'Taking it');
      const text = el('span', 'rw-binfo-val');
      row.append(svgSpan('rw-mico', CAPTURE_ICON), key, text);
      const p = bar('rw-pbar-capture');
      box.append(row, p.root);
      box.hidden = true;
      info.append(box);
      this.capture = { box, key, text, fill: p.fill };
    }
    if (o.kind === 'cityState' && heldByPlayer(world, o.owner)) return info;
    const noQuest = o.kind === 'cityState' && (free || world.rules.raiders === false);
    const rule = noQuest ? 'Hold the city square or pay a bribe' : holdRule(o);
    if (rule !== '') info.append(el('div', 'rw-binfo-hint', `${rule}.`));
    if (o.kind !== 'cityState') info.append(el('div', 'rw-binfo-hint', def.help));
    else if (!free && noQuest) info.append(el('div', 'rw-binfo-hint', 'Neutral raiders are disabled.'));
    return info;
  }

  private titleOf(o: Objective): string {
    const { world } = this.deps;
    if (o.kind === 'cityState' && o.city >= 0) {
      const c = world.getCity(o.city);
      if (c) return c.name;
    }
    if (o.kind === 'relicSite') {
      const r = relicAtSite(world, o);
      const d = r ? relicDef(r.type) : undefined;
      return d ? d.name : 'Relic Site';
    }
    return OBJECTIVES[o.kind].name;
  }

  /** What it gives its holder now (or its effect, or its reward). */
  private buildGives(o: Objective): HTMLDivElement {
    const { world, humanPlayer } = this.deps;
    const box = el('div', 'rw-bsection rw-obj-gives');
    const head = o.kind === 'dam' ? 'Effect' : o.kind === 'ruins' ? 'Reward' : o.kind === 'mercenaryCamp' ? 'Offers' : o.kind === 'thievesCamp' ? 'The camp' : o.kind === 'relicSite' ? 'Bonus while housed' : 'Gives its holder';
    box.append(el('div', 'rw-bsection-head', o.kind === 'cityState' ? 'City benefits' : head));
    for (const line of givesLines(world, o, humanPlayer)) box.append(el('div', 'rw-obj-line', line));
    return box;
  }

  private buildKindRows(o: Objective, body: HTMLDivElement): void {
    const { world, humanPlayer } = this.deps;
    const gives = body.firstElementChild as HTMLDivElement;
    switch (o.kind) {
      case 'cityState': {
        if (unitIds.has(o.unit)) {
          const type = getUnitType(o.unit);
          const row = el('div', 'rw-obj-unit');
          row.title = `The Town Hall trains ${type.name} alongside citizens.`;
          const img = el('img', 'rw-tbtn-icon');
          img.src = unitTypeIconUrl(playerColor(world.players, heldByPlayer(world, o.owner) ? o.owner : humanPlayer), type);
          img.alt = '';
          img.draggable = false;
          const text = el('div', '');
          text.append(el('div', 'rw-obj-unit-name', type.name), el('div', 'rw-muted', 'Unique Town Hall unit'));
          row.append(img, text);
          gives.append(row);
        }
        if (world.getCity(o.city)?.freeCity && !heldByPlayer(world, o.owner)) {
          gives.append(el('div', 'rw-binfo-hint', 'Annexation ends trade and pays 40 wealth/min after unrest.'));
        }
        if (world.rules.raiders !== false && !heldByPlayer(world, o.owner) && !world.getCity(o.city)?.freeCity) {
          const box = el('div', 'rw-bsection rw-obj-quest');
          box.append(el('div', 'rw-bsection-head', 'Quest'));
          this.quest = el('span', 'rw-obj-quest-text');
          box.append(this.quest, el('div', 'rw-binfo-hint', `${QUEST_RULE}.`));
          body.append(box);
        }
        break;
      }
      case 'mercenaryCamp':
      case 'thievesCamp':
        this.cooldown = this.row(gives, o.kind === 'thievesCamp' ? 'Time' : 'Camp');
        break;
      case 'relicSite': {
        const r = relicAtSite(world, o);
        gives.append(
          el(
            'div',
            'rw-binfo-hint',
            r ? 'A priest picks it up and houses it in a temple outside your capital.' : 'A priest carried it off.',
          ),
        );
        break;
      }
      case 'dam': {
        if (damBroken(world, o)) break;
        const text = this.row(gives, 'Integrity');
        const p = bar('rw-pbar-hp');
        gives.append(p.root);
        this.integrity = { fill: p.fill, text };
        break;
      }
      case 'goldMine': {
        const row = el('div', 'rw-binfo-row');
        const text = el('span', 'rw-binfo-val');
        row.append(el('span', 'rw-binfo-key', 'Gold rush'), text);
        row.hidden = true;
        gives.append(row);
        this.rush = { row, text };
        break;
      }
      case 'signalTower':
      case 'landmark':
        body.append(this.buildAges(o, o.kind));
        break;
      default:
        break;
    }
  }

  /** Sight or bonus per age, the age it follows now lit. */
  private buildAges(o: Objective, kind: 'signalTower' | 'landmark'): HTMLDivElement {
    const { world, humanPlayer } = this.deps;
    const box = el('div', 'rw-bsection');
    box.append(el('div', 'rw-bsection-head', kind === 'signalTower' ? 'Sight by age' : 'Bonus by age'));
    const grid = el('div', 'rw-obj-ages');
    const now = bonusAge(world, o, humanPlayer);
    for (const r of ageRows(kind, world.rules.lastAge)) {
      const cls = r.age === now ? 'rw-obj-age now' : 'rw-obj-age';
      grid.append(el('span', cls, r.name), el('span', `${cls} rw-obj-age-val`, r.value));
    }
    box.append(grid);
    return box;
  }

  private row(parent: HTMLElement, key: string): HTMLSpanElement {
    const r = el('div', 'rw-binfo-row');
    const val = el('span', 'rw-binfo-val');
    r.append(el('span', 'rw-binfo-key', key), val);
    parent.append(r);
    return val;
  }

  /** Bribe, Hire or Explore: the price, what it does, and why it is greyed. */
  private buildAction(o: Objective, kind: Exclude<ActionKind, 'none'>): HTMLDivElement {
    const side = el('div', 'rw-bside rw-obj-side');
    const section = el('div', 'rw-bsection');
    const head = kind === 'bribe' ? 'Bribe' : kind === 'hire' ? 'Hire' : 'Explore';
    if (kind !== 'bribe') section.append(el('div', 'rw-bsection-head', head));
    const label = kind === 'bribe' ? 'Bribe' : kind === 'hire' ? 'Hire mercenaries' : 'Explore with a scout';
    const code = PANEL_KEYS[0]!;
    const icon = kind === 'bribe' ? iconOr('notes', 'bribed', objectiveIcon(o.kind)) : objectiveIcon(o.kind);
    const command = captionedButton('rw-obj-btn', icon, label, keyLabel(code));
    const btn = command.root;
    const effect =
      kind === 'bribe'
        ? 'Pay it to join you now. Refused while enemy squads stand in its square.'
        : kind === 'hire'
          ? 'A strong squad joins you at the camp. Needs a squad of yours near it.'
          : `A scout stands there ${RUIN_EXPLORE_TIME} s for a one-time reward. Sends your nearest idle scout.`;
    section.append(command.label);
    if (kind !== 'bribe') section.append(el('span', 'rw-binfo-hint', effect));
    const id = o.id;
    let title: string;
    let check: () => string;
    let run: () => void;
    if (kind === 'explore') {
      title = 'Send a scout to explore the ruins';
      check = () => {
        const cur = this.deps.world.getObjective(id);
        return cur ? exploreReason(this.deps.world, cur, this.deps.humanPlayer) : 'Gone';
      };
      run = () => this.explore(id);
    } else {
      const read = (): Cost => {
        const w = this.deps.world;
        const fallback = kind === 'bribe' ? bribeCostFor(ageOf(w, this.deps.humanPlayer)) : MERCENARY.cost;
        return offerCost(objectiveOffer(w, this.deps.humanPlayer, id), fallback);
      };
      const cost = read();
      const bottom = el('span', 'rw-obj-price');
      bottom.append(costRow(cost));
      command.caption.append(bottom);
      btn.ariaDescription = costText(cost);
      this.price = { box: bottom, key: costKey(cost), read };
      title = kind === 'bribe' ? effect : 'Hire a mercenary squad';
      const missing = kind === 'bribe' ? 'It cannot be bribed now' : 'Nothing to hire now';
      check = () => {
        const w = this.deps.world;
        const player = this.deps.humanPlayer;
        const stock = player >= 0 ? w.playerStates[player]?.resources : undefined;
        return offerReason(objectiveOffer(w, player, id), missing, stock);
      };
      run = () => {
        const player = this.deps.humanPlayer;
        this.deps.issue(kind === 'bribe' ? { kind: 'bribe', player, objective: id } : { kind: 'hireMercenaries', player, objective: id });
      };
    }
    const action = this.actions.add(btn, title, check, () => run());
    this.action = action;
    this.hotkeys.set(code, (shift) => this.actions.press(action, shift));
    this.reason = el('div', 'rw-obj-reason');
    this.reason.hidden = true;
    this.note = el('div', 'rw-obj-note');
    this.note.hidden = true;
    section.append(this.reason, this.note);
    side.append(section);
    return side;
  }

  private explore(id: number): void {
    const { world, selection, humanPlayer } = this.deps;
    const o = world.getObjective(id);
    if (!o) return;
    const squads = scoutsFor(world, humanPlayer, selection.selected, o.x, o.z);
    if (squads.length === 0) return;
    this.deps.issue({ kind: 'exploreRuin', squadIds: squads, objective: id });
    this.flash(squads.length > 1 ? 'Scouts on their way' : 'Scout on its way', true);
  }

  // ---- Patch ----

  private patch(o: Objective): void {
    const { world, humanPlayer } = this.deps;
    if (this.holderText && this.holderDot && o.owner !== this.shownHolder) {
      this.shownHolder = o.owner;
      setText(this.holderText, holderName(world, o.owner, humanPlayer));
      this.holderDot.style.background = cssColor(o.owner >= 0 ? playerColor(world.players, o.owner) : NEUTRAL_COLOR);
      this.holderDot.classList.toggle('none', o.owner < 0);
    }
    if (this.capture) {
      // Who takes it shows only where the viewer may see it (fog of war).
      const by = holdCapturer(world, o);
      const who = by >= 0 && contestSeen(world, o, by, humanPlayer) ? by : -1;
      const pct = who >= 0 ? Math.floor(holdBar(world, o) * 100) : -1;
      if (pct !== this.shownCapture || who !== this.shownCapturer) {
        this.shownCapture = pct;
        this.shownCapturer = who;
        const c = this.capture;
        c.box.hidden = who < 0;
        if (who >= 0) {
          const ours = heldByPlayer(world, o.owner) && humanPlayer >= 0 && allied(world, o.owner, humanPlayer);
          setText(c.key, ours && !allied(world, who, humanPlayer) ? 'Under attack' : 'Taking it');
          setText(c.text, holdLine(world, o, humanPlayer));
          c.fill.style.width = `${pct}%`;
          c.fill.style.background = cssColor(playerColor(world.players, who));
        }
      }
    }
    if (this.quest) setText(this.quest, questText(world, o, humanPlayer));
    if (this.cooldown) setText(this.cooldown, o.kind === 'thievesCamp' ? thievesClock(world, humanPlayer, o) : cooldownText(o));
    if (this.integrity) {
      const b = o.building >= 0 ? world.getBuilding(o.building) : undefined;
      const v = b ? Math.round(b.integrity) : -2;
      if (v !== this.shownIntegrity) {
        this.shownIntegrity = v;
        const k = b ? Math.min(1, Math.max(0, b.integrity / Math.max(1, b.maxIntegrity))) : 1;
        this.integrity.fill.style.width = `${Math.round(k * 1000) / 10}%`;
        this.integrity.fill.classList.toggle('low', k < 0.35);
        setText(this.integrity.text, damIntegrityText(world, o));
      }
    }
    if (this.rush) {
      let text = '';
      for (const e of world.mapEvents) {
        if (e.kind !== 'goldRush' || e.state === 'over') continue;
        text = e.state === 'announced' ? `In ${clockText(e.startAt - world.time)}` : 'Paying out';
        break;
      }
      this.rush.row.hidden = text === '';
      setText(this.rush.text, text);
    }
    if (this.price) {
      const cost = this.price.read();
      const key = costKey(cost);
      if (key !== this.price.key) {
        this.price.key = key;
        this.price.box.replaceChildren(costRow(cost));
        if (this.action) this.action.root.ariaDescription = costText(cost);
      }
    }
    this.patchTrade?.();
    this.actions.patch();
    if (this.reason && this.action) {
      const r = this.action.reason;
      this.reason.hidden = r === '';
      setText(this.reason, r);
    }
  }
}
