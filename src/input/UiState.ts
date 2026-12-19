// UI mode shared by the input controller and the HUD (docs/TECH.md sections 22.5, 23.4 and 24.7): the build
// menu, the Economy Governor panel, the Fortify and trap menus of a city, building and trap placement, the
// Fortify ghost, panel hotkeys, and (milestone 5) the target tools: an army order waiting for its target,
// Dig In and Disarm. Selection owns one, so every module that already gets the selection can read and change
// it. It also carries two small hubs: toasts (refusals by default; input, panels and the shell raise them, the
// HUD shows them as corner cards) and the place of the last alert (the HUD records it, Backspace jumps there).

import type { ArmyOrderKind } from '../data/armies';
import type { BuildingTypeId } from '../data/buildings';
import type { FortPlan } from '../sim/forts';

/**
 * Keys free for panel buttons (not camera, order, build or audio keys), in button order. P belongs to the
 * game shell (pause). The letters run out at 12, so the 4 keys beside the letter block follow (TECH 30: every
 * build menu button has a key), then the key left of 1 for the House (play-test round 6). The shell's speed
 * keys also read the typed character, so on the few layouts where one of these types a + or - (Portuguese,
 * Dutch) the speed key wins (routeKey).
 */
export const PANEL_KEYS: readonly string[] = [
  'KeyZ',
  'KeyX',
  'KeyC',
  'KeyT',
  'KeyY',
  'KeyU',
  'KeyI',
  'KeyO',
  'KeyJ',
  'KeyK',
  'KeyL',
  'KeyN',
  'BracketLeft',
  'Semicolon',
  'Quote',
  'Backslash',
  // Play-test round 6: the House button takes the key left of 1.
  'Backquote',
];

/** Key caps of the panel keys that are not letters (a US layout, like the letters). */
const KEY_CAPS: Readonly<Record<string, string>> = {
  BracketLeft: '[',
  Semicolon: ';',
  Quote: "'",
  Backslash: '\\',
  Backquote: '`',
  // Play-test round 10b: the squad ability key (ui/AbilityBar.ts ABILITY_KEYS; routed in hotkeys.ts).
  Digit0: '0',
  // Play-test round 11: the panels' Delete button (ui/deleteButton.ts).
  Delete: 'Del',
};

/** Prefix of a hotkey code that needs Shift held (play-test round 8: the army panel's second layer). */
export const SHIFT_PREFIX = 'Shift+';

/** The Shift layer code of a key ('KeyC' -> 'Shift+KeyC'). */
export const shiftKey = (code: string): string => SHIFT_PREFIX + code;

/** Key cap label for a key code ('KeyZ' -> 'Z', 'Semicolon' -> ';', 'Shift+KeyC' -> the Shift arrow and C). */
export const keyLabel = (code: string): string => {
  if (code.startsWith(SHIFT_PREFIX)) return `⇧${keyLabel(code.slice(SHIFT_PREFIX.length))}`;
  return code.startsWith('Key') ? code.slice(3) : (KEY_CAPS[code] ?? code);
};

/** How a HUD toast reads: a refusal (red, the default), plain information, or good news. */
export type ToastTone = 'bad' | 'info' | 'good';

/** A panel hotkey: called with Shift held or not. */
export type HotkeyAction = (shift: boolean) => void;

/** The city menu open above the building panel (milestone 4): the Fortify layouts, or the trap list. */
export type DefenseMenu = 'fortify' | 'traps';

/**
 * Hotkey owner of the panel buttons that open and close a menu above the panel (Fortify, Traps). Their keys
 * win over the open menu's, so pressing the same key again closes the menu; the menu leaves those keys free.
 */
export const MENU_TOGGLES = 'menuToggles';

/** Hotkey owner of the Send All order popover (play-test round 8): while it is open its order keys win. */
export const SEND_ALL_KEYS = 'sendAll';

/** Hotkey owners checked first: the menu toggles, then the menus that float over the panels. */
const MENU_OWNERS: readonly string[] = [MENU_TOGGLES, 'defense', 'build', SEND_ALL_KEYS];
/** Keep troop commands available in Armies without forwarding keys to covered menus or Delete. */
const ROSTER_OWNERS = ['armies', 'army', 'skills', 'abilities', 'troops'];

/**
 * A target tool (milestone 5). `army`: an army order waiting for its target (`army` -1 sends it to every
 * army, `push` is Front Line's push mode). `digIn`: the selected squads dig in where they stand. `disarm`:
 * the selected engineers and scouts disarm the enemy trap clicked next. `attackMove` (play-test round 1): the
 * selected military squads march to the ground clicked next and fight every enemy on the way. `armyPick`
 * (play-test round 10): the squads clicked next, or boxed, join army `army` (`add`) or leave it (-1: any army).
 * `attackArea` (play-test round 11): the selected military squads attack everything in the circle clicked
 * next (squads outside armies as an Attack Area group, the armies of the others with the army order).
 */
export type Tool =
  | { kind: 'plantForest'; building: number }
  | { kind: 'rallyPoint'; building: number }
  | { kind: 'army'; army: number; order: ArmyOrderKind; push: boolean }
  | { kind: 'digIn' }
  | { kind: 'disarm' }
  | { kind: 'attackMove' }
  | { kind: 'attackArea' }
  | { kind: 'armyPick'; army: number; add: boolean };

/**
 * A map point picked off the 3D view (the minimap): `button` 0 left, 2 right. Returns true when the active
 * tool used it. The input controller registers the picker; the minimap calls it.
 */
export type ToolPicker = (x: number, z: number, button: number) => boolean;

export class UiState {
  private rosterOpen = false;
  private buildMenuOpen = false;
  private buildCityId = -1;
  private governorOpen = false;
  private placingType: BuildingTypeId | null = null;
  private placingVariantId: string | null = null;
  private placingTrapId: string | null = null;
  private defenseOpen: DefenseMenu | null = null;
  private defenseCityId = -1;
  private ghostPlan: FortPlan | null = null;
  private ghostValid = false;
  private ghostVer = 0;
  private activeTool: Tool | null = null;
  private picker: ToolPicker | null = null;
  private alertX = Number.NaN;
  private alertZ = Number.NaN;
  private readonly hotkeys = new Map<string, Map<string, HotkeyAction>>();
  private readonly listeners = new Set<() => void>();
  private readonly toastListeners = new Set<(text: string, tone?: ToastTone) => void>();
  /** Small popovers Escape closes (alert mutes, Send All); each returns true when it closed. */
  private readonly closers: (() => boolean)[] = [];

  /** The Square Fort city placing orders automatically, or -1 for citizen placement. */
  get buildCity(): number {
    return this.buildCityId;
  }

  /** True while a citizen or Town Hall build menu is open. */
  get buildMenu(): boolean {
    return this.buildMenuOpen;
  }

  get armyRoster(): boolean {
    return this.rosterOpen;
  }

  setArmyRoster(open: boolean): void {
    if (this.rosterOpen === open) return;
    this.rosterOpen = open;
    this.emit();
  }

  get governor(): boolean {
    return this.governorOpen;
  }

  /** Building type being placed, or null. The input controller runs placement while this is set. */
  get placing(): BuildingTypeId | null {
    return this.placingType;
  }

  /** The wonder id being placed with a 'wonder' (milestone 7), else null. */
  get placingVariant(): string | null {
    return this.placingVariantId;
  }

  /** Trap type id being placed, or null. The input controller runs trap placement while this is set. */
  get placingTrap(): string | null {
    return this.placingTrapId;
  }

  /** The city menu shown (Fortify layouts or the trap list), or null. */
  get defenseMenu(): DefenseMenu | null {
    return this.defenseOpen;
  }

  /** City the defense menu is for, or -1. */
  get defenseCity(): number {
    return this.defenseCityId;
  }

  /** Fortify plan the ghost shows (a hovered Fortify button), or null. */
  get fortGhost(): FortPlan | null {
    return this.ghostPlan;
  }

  get fortGhostValid(): boolean {
    return this.ghostValid;
  }

  /** Bumps whenever the Fortify ghost changes (the input controller forwards it to the renderer). */
  get fortGhostVersion(): number {
    return this.ghostVer;
  }

  /** The active target tool, or null. */
  get tool(): Tool | null {
    return this.activeTool;
  }

  /** Where the last alert was (Backspace jumps there), or null before any. */
  get lastAlert(): { x: number; z: number } | null {
    return Number.isNaN(this.alertX) ? null : { x: this.alertX, z: this.alertZ };
  }

  setBuildMenu(open: boolean, city = -1): void {
    if (!open) city = -1;
    if (open === this.buildMenuOpen && city === this.buildCityId) return;
    if (city >= 0) this.closeDefense();
    if (open) this.rosterOpen = false;
    this.buildMenuOpen = open;
    this.buildCityId = city;
    this.emit();
  }

  setGovernor(open: boolean): void {
    if (open === this.governorOpen) return;
    this.governorOpen = open;
    this.emit();
  }

  /**
   * Start placing a building type (the build menu closes, trap placement and any tool stop), or stop with
   * null. `variant` names the wonder for a 'wonder'.
   */
  setPlacing(type: BuildingTypeId | null, variant: string | null = null): void {
    const v = type === 'wonder' ? variant : null;
    if (type === this.placingType && v === this.placingVariantId) return;
    this.placingType = type;
    this.placingVariantId = type === null ? null : v;
    if (type !== null) {
      this.buildMenuOpen = false;
      this.buildCityId = -1;
      this.placingTrapId = null;
      this.activeTool = null;
    }
    this.emit();
  }

  /** Start placing a trap (the defense menu closes and building placement stops), or stop with null. */
  setPlacingTrap(id: string | null): void {
    if (id === this.placingTrapId) return;
    this.placingTrapId = id;
    if (id !== null) {
      this.placingType = null;
      this.placingVariantId = null;
      this.activeTool = null;
      this.closeDefense();
    }
    this.emit();
  }

  /** Open a city's Fortify or trap menu, or close it with null. Closing also hides the Fortify ghost. */
  setDefenseMenu(menu: DefenseMenu | null, city = -1): void {
    if (menu === this.defenseOpen && (menu === null || city === this.defenseCityId)) return;
    if (menu === null) this.closeDefense();
    else {
      if (this.buildCityId >= 0) {
        this.buildMenuOpen = false;
        this.buildCityId = -1;
      }
      this.defenseOpen = menu;
      this.defenseCityId = city;
      this.setFortGhost(null, false);
    }
    this.emit();
  }

  /** Show a Fortify plan as the ghost (valid: green, else red), or hide it with null. */
  setFortGhost(plan: FortPlan | null, valid: boolean): void {
    if (plan === this.ghostPlan && (plan === null || valid === this.ghostValid)) return;
    this.ghostPlan = plan;
    this.ghostValid = plan !== null && valid;
    this.ghostVer++;
  }

  /** Start a target tool (placement stops), or stop it with null. */
  setTool(tool: Tool | null): void {
    if (tool === this.activeTool) return;
    if (tool !== null && this.activeTool !== null && sameTool(tool, this.activeTool)) return;
    this.activeTool = tool;
    if (tool !== null) {
      this.placingType = null;
      this.placingVariantId = null;
      this.placingTrapId = null;
    }
    this.emit();
  }

  /** The input controller registers how a map point completes the active tool (null to drop it). */
  setToolPicker(picker: ToolPicker | null): void {
    this.picker = picker;
  }

  /** Offer a map point (from the minimap) to the active tool. True when it was used. */
  pickToolPoint(x: number, z: number, button: number): boolean {
    if (this.activeTool === null || this.picker === null) return false;
    return this.picker(x, z, button);
  }

  /** Remember where the last alert was (Backspace jumps there). */
  setLastAlert(x: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    this.alertX = x;
    this.alertZ = z;
  }

  /** Raise a short card the HUD shows: a refusal by default, or plain information or good news. */
  toast(text: string, tone?: ToastTone): void {
    // A refusal reaches listeners as the text alone, as before toasts had tones.
    for (const cb of this.toastListeners) {
      if (tone === undefined) cb(text);
      else cb(text, tone);
    }
  }

  /** Listen for toasts (the HUD shows them as corner cards; no tone means a refusal); returns the unsubscribe. */
  onToast(cb: (text: string, tone?: ToastTone) => void): () => void {
    this.toastListeners.add(cb);
    return () => this.toastListeners.delete(cb);
  }

  /** Register a popover for Escape: `close` returns true when it was open and closed. */
  addCloser(close: () => boolean): void {
    this.closers.push(close);
  }

  /**
   * Escape: close the innermost UI mode. A target tool first, then placement (building or trap), then a
   * popover, then the defense menu, then the governor panel, then the build menu. Returns false when nothing
   * was open.
   */
  closeTop(): boolean {
    if (this.activeTool !== null) {
      this.setTool(null);
      return true;
    }
    if (this.placingType !== null) {
      this.setPlacing(null);
      return true;
    }
    if (this.placingTrapId !== null) {
      this.setPlacingTrap(null);
      return true;
    }
    for (const close of this.closers) if (close()) return true;
    if (this.defenseOpen !== null) {
      this.setDefenseMenu(null);
      return true;
    }
    if (this.governorOpen) {
      this.setGovernor(false);
      return true;
    }
    if (this.buildMenuOpen) {
      this.setBuildMenu(false);
      return true;
    }
    return false;
  }

  /** Replace the hotkeys of one panel (`owner`). Pass null or an empty map to drop them. */
  setHotkeys(owner: string, keys: Map<string, HotkeyAction> | null): void {
    if (keys && keys.size > 0) this.hotkeys.set(owner, keys);
    else this.hotkeys.delete(owner);
  }

  /** True when `code` opens or closes a menu above the panel (an open menu must not bind it). */
  isMenuToggleKey(code: string): boolean {
    return this.hotkeys.get(MENU_TOGGLES)?.has(code) ?? false;
  }

  /**
   * Run the panel hotkey bound to `code`; menu toggles and open menus first. With Shift held a binding on
   * the Shift layer (shiftKey) wins; without one the plain binding runs with `shift` (train 5). False when
   * none is bound.
   */
  runHotkey(code: string, shift: boolean): boolean {
    if (shift && !code.startsWith(SHIFT_PREFIX) && this.runHotkey(shiftKey(code), true)) return true;
    for (const owner of this.rosterOpen ? ROSTER_OWNERS : MENU_OWNERS) {
      const action = this.hotkeys.get(owner)?.get(code);
      if (action) {
        action(shift);
        return true;
      }
    }
    if (this.rosterOpen) return false;
    for (const [owner, keys] of this.hotkeys) {
      if (MENU_OWNERS.includes(owner)) continue;
      const action = keys.get(code);
      if (action) {
        action(shift);
        return true;
      }
    }
    return false;
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private closeDefense(): void {
    this.defenseOpen = null;
    this.defenseCityId = -1;
    this.setFortGhost(null, false);
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }
}

/** True when two tools do the same thing (an army order for the same army, kind and mode). */
function sameTool(a: Tool, b: Tool): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'plantForest' && b.kind === 'plantForest') return a.building === b.building;
  if (a.kind === 'rallyPoint' && b.kind === 'rallyPoint') return a.building === b.building;
  if (a.kind !== 'army' || b.kind !== 'army') return true;
  return a.army === b.army && a.order === b.order && a.push === b.push;
}
