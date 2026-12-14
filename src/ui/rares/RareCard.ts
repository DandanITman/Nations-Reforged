// The selected rare site's card (docs/TECH.md section 31, GDD 6.3): its kind and place, who works it and how
// many merchants share it (only what the human may see), whose land it lies in, what holding the kind gives
// and what one more merchant would earn there, and Send a merchant (the nearest idle one; greyed with the
// reason, only when the site is full or no merchant is idle). Shares the bottom strip with the squad,
// building and objective panels; built when the selected site changes, patched at about 10 Hz. Icon round:
// the head shows the kind's painted icon, the button the painted Send merchant icon (RARE_ICON as fallback).

import './rares.css';
import { nearestIdle } from '../../input/civilQueries';
import { RARE_UNSEEN, rareAtWork, rareSite, rareWorkersAt, seenWorkerOwner, workRareCommand } from '../../input/rarePick';
import type { Selection } from '../../input/Selection';
import { keyLabel, PANEL_KEYS, type HotkeyAction } from '../../input/UiState';
import type { RTSCamera } from '../../render/camera/RTSCamera';
import { rareEnemyLand } from '../../sim/economy';
import type { RareSite } from '../../sim/map/types';
import type { Command, Squad } from '../../sim/types';
import type { World } from '../../sim/World';
import { CLOSE_ICON, cssColor, el, isolatePointer, NEUTRAL_COLOR, playerColor, setText } from '../dom';
import { placeName } from '../objectives/objectiveText';
import { ActionSet, panelButton, svgSpan, type Action } from '../panelKit';
import {
  holdsKind,
  RARE_COLORS,
  RARE_RULE,
  rareBonusText,
  rareIcon,
  rareCrewText,
  rareJoinText,
  rareLandText,
  rareName,
  rareRoomText,
  SEND_HINT,
  SEND_MERCHANT_ICON,
  sendMerchantReason,
} from './rareText';

export interface RareCardDeps {
  world: World;
  selection: Selection;
  camera: RTSCamera;
  humanPlayer: number;
  issue: (cmd: Command) => void;
}

/** Seconds a refused press's reason or a sent merchant's note stays under the button. */
const NOTE_TIME = 2.5;
/** Hotkey owner name for UiState. */
const HOTKEY_OWNER = 'rare';

export class RareCard {
  readonly root: HTMLDivElement;
  private readonly deps: RareCardDeps;
  private readonly actions: ActionSet;
  private readonly hotkeys = new Map<string, HotkeyAction>();
  private builtId = -1;

  // Patched parts (null before the first build).
  private workerDot: HTMLSpanElement | null = null;
  private workerText: HTMLSpanElement | null = null;
  private roomText: HTMLSpanElement | null = null;
  private joinText: HTMLDivElement | null = null;
  private landText: HTMLSpanElement | null = null;
  private yours: HTMLSpanElement | null = null;
  private active: HTMLSpanElement | null = null;
  private reason: HTMLDivElement | null = null;
  private note: HTMLDivElement | null = null;
  private action: Action | null = null;
  private noteLeft = 0;
  /** Worker text and dot owner shown (-3 = nothing shown yet). */
  private shownCrew = '';
  private shownOwner = -3;
  /** Scratch: the merchants holding the site, and the owners of those the human sees. */
  private readonly crew: Squad[] = [];
  private readonly owners: number[] = [];

  constructor(parent: HTMLElement, deps: RareCardDeps) {
    this.deps = deps;
    this.actions = new ActionSet((text) => this.flash(text, false));
    this.root = el('div', 'rw-panel rw-bpanel rw-rarepanel');
    this.root.hidden = true;
    isolatePointer(this.root);
    parent.append(this.root);
  }

  /** The site shown, or -1. */
  get shown(): number {
    return this.builtId;
  }

  /** Show the selected site at once, or hide (call every frame; cheap when nothing changed). */
  sync(): void {
    const id = this.deps.selection.rare;
    const s = rareSite(this.deps.world, id);
    if (s === undefined) {
      if (this.builtId !== -1 || !this.root.hidden) this.hide();
      return;
    }
    if (id !== this.builtId) this.build(id, s);
  }

  /** Patch who works it, the land, the bonus tag and the button (about 10 Hz). */
  refresh(): void {
    this.sync();
    if (this.builtId < 0) return;
    const s = rareSite(this.deps.world, this.builtId);
    if (s !== undefined) this.patch(this.builtId, s);
  }

  /** Age the note under the button (every frame). */
  tick(dt: number): void {
    if (this.noteLeft <= 0) return;
    this.noteLeft -= dt;
    if (this.noteLeft > 0) return;
    if (this.note) this.note.hidden = true;
    this.reason?.classList.remove('deny');
  }

  /** Hide and leave the DOM. */
  dispose(): void {
    this.hide();
    this.root.remove();
  }

  private hide(): void {
    this.builtId = -1;
    this.root.hidden = true;
    this.root.replaceChildren();
    this.actions.clear();
    this.action = null;
    this.deps.selection.ui.setHotkeys(HOTKEY_OWNER, null);
  }

  /** A refused press or a sent merchant: a short note under the button for NOTE_TIME seconds. */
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

  private build(id: number, s: RareSite): void {
    this.builtId = id;
    this.actions.clear();
    this.hotkeys.clear();
    this.root.replaceChildren();
    this.noteLeft = 0;
    this.shownCrew = '';
    this.shownOwner = -3;
    const color = cssColor(RARE_COLORS[s.kind]);
    this.root.style.setProperty('--rw-rare', color);
    this.root.style.setProperty('--rw-player', color);

    this.root.append(this.buildInfo(s));
    const body = el('div', 'rw-bbody');
    body.append(this.buildGives(s));
    this.root.append(body, this.buildSend(id, s));
    this.deps.selection.ui.setHotkeys(HOTKEY_OWNER, this.hotkeys);
    this.root.hidden = false;
    this.patch(id, s);
  }

  private buildInfo(s: RareSite): HTMLDivElement {
    const { world, camera } = this.deps;
    const info = el('div', 'rw-binfo rw-rare-info');
    const head = el('div', 'rw-binfo-head');
    const title = el('div', 'rw-binfo-title');
    const name = el('div', 'rw-binfo-name rw-rare-name', rareName(s.kind));
    name.title = 'Click to look at it';
    name.addEventListener('click', () => camera.focus(s.x, s.z));
    const sub = el('div', 'rw-binfo-sub');
    sub.append(el('span', '', 'Rare resource'));
    const place = placeName(world, s.x, s.z);
    if (place !== '') sub.append(el('span', '', place));
    this.yours = el('span', 'rw-rare-tag', 'Yours');
    this.yours.hidden = true;
    sub.append(this.yours);
    title.append(name, sub);
    const close = panelButton('rw-x');
    close.title = 'Close';
    close.innerHTML = CLOSE_ICON;
    close.addEventListener('click', () => {
      this.deps.selection.selectRare(-1);
      this.hide();
    });
    head.append(svgSpan('rw-bico rw-bico-lg rw-rare-ico', rareIcon(s.kind)), title, close);
    info.append(head);

    const worker = el('div', 'rw-binfo-row');
    const val = el('span', 'rw-binfo-val rw-rare-worker');
    this.workerDot = el('span', 'rw-rare-dot none');
    this.workerText = el('span', '');
    val.append(this.workerDot, this.workerText);
    worker.append(el('span', 'rw-binfo-key', 'Worked by'), val);
    const room = el('div', 'rw-binfo-row');
    this.roomText = el('span', 'rw-binfo-val');
    room.append(el('span', 'rw-binfo-key', 'Merchants'), this.roomText);
    const land = el('div', 'rw-binfo-row');
    this.landText = el('span', 'rw-binfo-val');
    land.append(el('span', 'rw-binfo-key', 'Land'), this.landText);
    info.append(worker, room, land, el('div', 'rw-binfo-hint', RARE_RULE));
    return info;
  }

  /** What holding the kind gives, and the wealth one more merchant would earn there (patched). */
  private buildGives(s: RareSite): HTMLDivElement {
    const box = el('div', 'rw-bsection rw-rare-gives');
    const head = el('div', 'rw-bsection-head', 'While held ');
    this.active = el('span', 'rw-rare-tag', 'Active');
    this.active.hidden = true;
    this.active.title = 'You hold this kind: its bonus is on';
    head.append(this.active);
    this.joinText = el('div', 'rw-rare-line');
    box.append(
      head,
      el('div', 'rw-rare-line', rareBonusText(s.kind)),
      this.joinText,
      el('div', 'rw-binfo-hint', 'More sites of one kind add wealth, not a second bonus.'),
    );
    return box;
  }

  /** Send a merchant: the nearest idle one goes to work here. */
  private buildSend(id: number, s: RareSite): HTMLDivElement {
    const side = el('div', 'rw-bside rw-rare-side');
    const section = el('div', 'rw-bsection');
    section.append(el('div', 'rw-bsection-head', 'Trade'));
    const btn = panelButton('rw-rbtn rw-rare-btn');
    const top = el('span', 'rw-rbtn-top');
    top.append(svgSpan('rw-bico', SEND_MERCHANT_ICON), el('span', 'rw-rbtn-name', 'Send a merchant'));
    const code = PANEL_KEYS[0]!;
    top.append(el('kbd', '', keyLabel(code)));
    btn.append(top, el('span', 'rw-rbtn-effect', 'Your nearest idle merchant goes to work here.'));
    const action = this.actions.add(
      btn,
      `Send a merchant to the ${rareName(s.kind)}`,
      () => this.sendReason(id, s),
      () => this.send(id, s),
    );
    this.action = action;
    this.hotkeys.set(code, (shift) => this.actions.press(action, shift));
    this.reason = el('div', 'rw-rare-reason');
    this.reason.hidden = true;
    this.note = el('div', 'rw-rare-note');
    this.note.hidden = true;
    section.append(btn, this.reason, this.note, el('div', 'rw-binfo-hint', SEND_HINT));
    side.append(section);
    return side;
  }

  private sendReason(id: number, s: RareSite): string {
    const { world, humanPlayer } = this.deps;
    const seen = this.seenCrew(id, s);
    const merchant = humanPlayer >= 0 ? nearestIdle(world, humanPlayer, 'merchant', s.x, s.z) : null;
    return sendMerchantReason(humanPlayer, seen, merchant);
  }

  /** Fill `owners` with the owner of each merchant on the site the human may see; returns how many. */
  private seenCrew(id: number, s: RareSite): number {
    const { world, humanPlayer } = this.deps;
    const owners = this.owners;
    owners.length = 0;
    const crew = rareWorkersAt(world, id, this.crew);
    for (let i = 0; i < crew.length; i++) {
      const o = seenWorkerOwner(world, s, crew[i]!, humanPlayer);
      if (o >= 0) owners.push(o);
    }
    return owners.length;
  }

  private send(id: number, s: RareSite): void {
    const { world, humanPlayer, issue } = this.deps;
    const merchant = nearestIdle(world, humanPlayer, 'merchant', s.x, s.z);
    if (merchant === null) return;
    issue(workRareCommand(humanPlayer, [merchant.id], id));
    this.flash('Merchant on its way', true);
  }

  // ---- Patch ----

  private patch(id: number, s: RareSite): void {
    const { world, humanPlayer } = this.deps;
    const seen = this.seenCrew(id, s);
    const owners = this.owners;
    const mine = humanPlayer >= 0 && owners.includes(humanPlayer);
    // A lone merchant not yet standing at work (walking there, or waiting for a way) reads "on the way".
    const lone = seen === 1 ? this.crew.find((q) => seenWorkerOwner(world, s, q, humanPlayer) >= 0) : undefined;
    const moving = lone !== undefined && !rareAtWork(world, lone);
    const unseen = seen === 0 && seenWorkerOwner(world, s, null, humanPlayer) === RARE_UNSEEN;
    const text = rareCrewText(world, owners, humanPlayer, moving, unseen);
    const owner = mine ? humanPlayer : seen > 0 ? owners[0]! : -1;
    if (text !== this.shownCrew || owner !== this.shownOwner) {
      this.shownCrew = text;
      this.shownOwner = owner;
      if (this.workerText) setText(this.workerText, text);
      if (this.workerDot) {
        this.workerDot.style.background = cssColor(owner >= 0 ? playerColor(world.players, owner) : NEUTRAL_COLOR);
        this.workerDot.classList.toggle('none', owner < 0);
      }
      if (this.yours) this.yours.hidden = !mine;
    }
    if (this.roomText) setText(this.roomText, rareRoomText(seen));
    if (this.joinText) setText(this.joinText, rareJoinText(seen, humanPlayer >= 0 && rareEnemyLand(world, humanPlayer, s)));
    if (this.landText) setText(this.landText, rareLandText(world, s, humanPlayer));
    if (this.active) this.active.hidden = humanPlayer < 0 || !holdsKind(world, humanPlayer, s.kind);
    this.actions.patch();
    if (this.reason && this.action) {
      const r = this.action.reason;
      this.reason.hidden = r === '';
      setText(this.reason, r);
    }
  }
}
