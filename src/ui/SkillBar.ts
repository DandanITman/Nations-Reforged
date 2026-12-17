// General skills (docs/TECH.md sections 24.3, 24.7 and 32, GDD 10.2): shown beside the army panel while a
// general is selected, or an army with a general. One icon button per skill (Rally, Inspire, Forced March)
// with its cooldown as a dark shade that drains from the top and the seconds left, greyed while it cools
// down; a click casts it (generalSkill). Each has a small "A" auto-cast switch in its corner for the
// general's army (armySettings autoSkills).
// Play-test round 5: a fourth button, Siege Camp (no auto-cast switch), that reads Strike Camp while the
// general has a camp. Each button has a panel key while the bar shows (SKILL_KEYS).
// Icon wiring (2026-10-29): painted skill icons; the Siege Camp button shows skills/strikeCamp.png while the camp stands.
// Play-test round 10: the general's own abilities in one compact group (a grid three buttons wide, two
// rows). A hero leads like a general, so his war cry (sim/heroes, WAR_CRY_KEY) joins the same group
// (the old hero bar): the selected hero's, else the shown general's when he is a hero. The group is
// hidden when no general or hero is selected and the selected army has none.

import { AUTO_SKILLS, GENERAL_SKILLS, type AutoSkill, type GeneralSkill } from '../data/armies';
import { WAR_CRY_KEY } from '../input/commandKeys';
import type { Selection } from '../input/Selection';
import { keyLabel, shiftKey, type HotkeyAction } from '../input/UiState';
import type { Command, Squad } from '../sim/types';
import type { World } from '../sim/World';
import { selectedGeneral, SKILL_ORDER, skillViews } from './armyText';
import { HERO_CRY_ICON, heroCryIcon, SKILL_ICONS, STRIKE_CAMP_ICON } from './commandIcons';
import { el, isolatePointer, setText } from './dom';
import { formatDuration } from './econText';
import { setAuraHover } from './generalAura';
import { heroView, selectedHero } from './heroText';
import { iconOr } from './iconFiles';
import { GENERAL_ICON, HERO_ICON } from './icons';

/** Skill grid head: painted general and hero marks (play-test round 10), the MONO badges as fallback. */
const GENERAL_HEAD = iconOr('commands', 'generalSkills', GENERAL_ICON);
const HERO_HEAD = iconOr('commands', 'heroSkills', HERO_ICON);
import { iconButton, setKeyCap, svgSpan } from './panelKit';

/** Hotkey owner of the skill buttons (and the war cry). */
const SKILL_KEYS_OWNER = 'skills';
/** True for a skill with an auto-cast switch (Siege Camp and Nagashino Volley have none). */
const autoSkill = (s: GeneralSkill): s is AutoSkill => (AUTO_SKILLS as readonly GeneralSkill[]).includes(s);
/** Panel keys of the skill buttons: late in PANEL_KEYS, so the squad bar's buttons (first keys) never clash. */
/** Nagashino Volley (play-test round 10b, Japan only) has no key: every panel key and its Shift layer is taken. */
export const SKILL_KEYS: Readonly<Record<Exclude<GeneralSkill, 'nagashino'>, string>> = { rally: 'KeyJ', inspire: 'KeyK', forcedMarch: 'KeyL', siegeCamp: 'KeyN' };
/** The panel key of a skill button, or '' for none. */
const skillKey = (s: GeneralSkill): string => (s === 'nagashino' ? '' : SKILL_KEYS[s]);

export interface SkillBarDeps {
  world: World;
  selection: Selection;
  humanPlayer: number;
  issue: (cmd: Command) => void;
}

interface SkillButton {
  skill: GeneralSkill;
  /** The button and its auto-cast switch (hidden when only a hero's war cry shows). */
  box: HTMLDivElement;
  root: HTMLButtonElement;
  /** The icon box (Siege Camp swaps to the Strike Camp icon). */
  ico: HTMLSpanElement;
  fill: HTMLDivElement;
  time: HTMLSpanElement;
  auto: HTMLInputElement;
  autoRow: HTMLLabelElement;
  reason: string;
  pct: number;
  /** Siege Camp shows Strike Camp. */
  strike: boolean;
}

/** The war cry button: the hero it is for and what it showed last. */
interface CryButton {
  box: HTMLDivElement;
  root: HTMLButtonElement;
  ico: HTMLSpanElement;
  fill: HTMLDivElement;
  time: HTMLSpanElement;
  hero: number;
  reason: string;
  pct: number;
}

export class SkillBar {
  readonly root: HTMLDivElement;
  private readonly deps: SkillBarDeps;
  private readonly head: HTMLDivElement;
  private readonly headIco: HTMLSpanElement;
  private readonly title: HTMLSpanElement;
  private readonly buttons: SkillButton[] = [];
  private readonly cry: CryButton;
  private general = -1;
  private dirty = true;
  private readonly hotkeys = new Map<string, HotkeyAction>();

  constructor(parent: HTMLElement, deps: SkillBarDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-panel rw-skills');
    this.root.hidden = true;
    this.head = el('div', 'rw-skills-head');
    this.title = el('span', 'rw-skills-title rw-sr');
    this.headIco = svgSpan('rw-bico', GENERAL_HEAD);
    this.head.append(this.headIco, this.title);
    const row = el('div', 'rw-skills-row rw-skills-grid');
    for (const skill of SKILL_ORDER) {
      const def = GENERAL_SKILLS[skill];
      const box = el('div', 'rw-skill');
      const code = skillKey(skill);
      const ib = iconButton('rw-skillbtn', SKILL_ICONS[skill], def.name, code === '' ? '' : keyLabel(code));
      if (code !== '') this.hotkeys.set(code, () => this.cast(skill));
      // Play-test round 8: Shift + the skill key switches its auto-cast.
      if (autoSkill(skill)) this.hotkeys.set(shiftKey(code), () => this.toggleAuto(skill));
      const b = ib.root;
      const fill = el('div', 'rw-skill-cd');
      const time = el('span', 'rw-skill-time');
      b.append(fill, time);
      b.addEventListener('click', () => this.cast(skill));
      // Play-test round 12: the ground ring shows this skill's radius while the pointer is over it.
      b.addEventListener('pointerenter', () => setAuraHover(deps.selection, skill));
      b.addEventListener('pointerleave', () => setAuraHover(deps.selection, null));
      const autoRow = el('label', 'rw-skill-auto');
      const auto = el('input');
      auto.type = 'checkbox';
      auto.tabIndex = -1;
      auto.addEventListener('change', () => this.setAuto(skill, auto.checked));
      autoRow.title = `Auto-cast ${def.name} (Shift + ${keyLabel(code)}): the army uses it on its own when it helps. Click to switch.`;
      autoRow.append(auto, el('span', '', 'A'));
      box.append(b, autoRow);
      row.append(box);
      this.buttons.push({ skill, box, root: b, ico: ib.ico, fill, time, auto, autoRow, reason: '\u0000', pct: -1, strike: false });
    }
    // The hero's war cry, last in the group (the backslash key casts it too, play-test round 8).
    const cryBox = el('div', 'rw-skill rw-skill-cry');
    const ib = iconButton('rw-skillbtn', HERO_CRY_ICON, 'War cry');
    setKeyCap(ib.kbd, WAR_CRY_KEY);
    const fill = el('div', 'rw-skill-cd');
    const time = el('span', 'rw-skill-time');
    ib.root.append(fill, time);
    ib.root.addEventListener('click', () => this.castCry());
    cryBox.append(ib.root);
    cryBox.hidden = true;
    row.append(cryBox);
    this.cry = { box: cryBox, root: ib.root, ico: ib.ico, fill, time, hero: -1, reason: '\u0000', pct: -1 };
    this.hotkeys.set(WAR_CRY_KEY, () => this.castCry());
    this.root.append(this.head, row);
    isolatePointer(this.root);
    parent.append(this.root);
    deps.selection.onChange(() => {
      this.dirty = true;
    });
  }

  /** Follow the selection at once (call every frame; cheap when nothing changed). */
  sync(): void {
    const { world, selection, humanPlayer } = this.deps;
    const gone = (this.general >= 0 && !world.getSquad(this.general)) || (this.cry.hero >= 0 && !world.getSquad(this.cry.hero));
    if (!this.dirty && !gone) return;
    this.dirty = false;
    const g = selectedGeneral(world, selection.selected, humanPlayer);
    const id = g ? g.id : -1;
    const h = this.heroFor(g);
    const hid = h ? h.id : -1;
    if (id === this.general && hid === this.cry.hero) return;
    this.general = id;
    this.cry.hero = hid;
    // A button hidden under the pointer sends no pointerleave: drop the hovered skill's ring.
    setAuraHover(selection, null);
    this.root.hidden = id < 0 && hid < 0;
    selection.ui.setHotkeys(SKILL_KEYS_OWNER, this.root.hidden ? null : this.hotkeys);
    for (const b of this.buttons) {
      b.reason = '\u0000';
      b.pct = -1;
      b.box.hidden = id < 0;
    }
    this.cry.reason = '\u0000';
    this.cry.pct = -1;
    this.cry.box.hidden = h === null;
    if (h) this.cry.ico.innerHTML = heroCryIcon(h.type.id);
    this.headIco.innerHTML = g?.type.special === 'general' ? iconOr('generals', g.type.id, GENERAL_HEAD) : HERO_HEAD;
    if (!this.root.hidden) this.refresh();
  }

  /** The hero whose war cry shows: the first selected own hero, else the shown general when he is a hero. */
  private heroFor(g: Squad | null): Squad | null {
    const { world, selection, humanPlayer } = this.deps;
    const h = selectedHero(world, selection.selected, humanPlayer) ?? (g !== null && g.type.special === 'hero' ? g : null);
    return h !== null && heroView(world, h) !== null ? h : null;
  }

  /** Patch cooldowns, greyed states and auto-cast switches (about 10 Hz). */
  refresh(): void {
    this.dirty = true;
    this.sync();
    this.refreshCry();
    const g = this.general >= 0 ? this.deps.world.getSquad(this.general) : undefined;
    const lead = g ?? (this.cry.hero >= 0 ? this.deps.world.getSquad(this.cry.hero) : undefined);
    if (lead) {
      const army = lead.army >= 0 ? this.deps.world.getArmy(lead.army) : undefined;
      const who = army ? `${lead.name}, ${army.name}` : lead.name;
      if (this.title.textContent !== who) {
        this.title.textContent = who;
        this.head.title = g ? `${who}: general skills. Each has an auto-cast switch (A).` : `${who}: hero.`;
      }
    }
    if (!g) return;
    const views = skillViews(this.deps.world, g);
    for (let i = 0; i < this.buttons.length; i++) {
      const b = this.buttons[i]!;
      const v = views[i]!;
      const def = GENERAL_SKILLS[v.skill];
      const pct = v.left > 0 ? Math.round((v.left / Math.max(1, def.cooldown)) * 100) : 0;
      if (pct !== b.pct) {
        b.pct = pct;
        b.fill.style.height = `${pct}%`;
      }
      setText(b.time, v.left > 0 ? formatDuration(v.left) : '');
      b.box.hidden = !v.shown;
      b.autoRow.hidden = v.auto === null;
      b.autoRow.classList.toggle('on', v.auto === true);
      if (v.auto !== null && b.auto.checked !== v.auto) b.auto.checked = v.auto;
      if (v.reason === b.reason && v.strike === b.strike) continue;
      b.reason = v.reason;
      b.strike = v.strike;
      b.root.classList.toggle('off', v.reason !== '');
      b.root.classList.toggle('strike', v.strike);
      if (v.skill === 'siegeCamp') b.ico.innerHTML = v.strike ? STRIKE_CAMP_ICON : SKILL_ICONS.siegeCamp;
      const code = skillKey(v.skill);
      const key = code === '' ? '' : ` (${keyLabel(code)})`;
      if (v.strike) {
        b.root.title = `${v.name}${key}: ${v.help}`;
        continue;
      }
      const lasts = def.duration > 0 ? ` Lasts ${formatDuration(def.duration)}.` : '';
      const reach = def.radius > 0 ? ` Within ${def.radius} m.` : '';
      b.root.title = `${v.name}${key}: ${v.help}${lasts}${reach} Cooldown ${formatDuration(def.cooldown)}.` + (v.reason !== '' ? `\n${v.reason}` : '');
    }
  }

  /** The war cry's cooldown and greyed state. */
  private refreshCry(): void {
    const c = this.cry;
    const h = c.hero >= 0 ? this.deps.world.getSquad(c.hero) : undefined;
    if (!h) return;
    const v = heroView(this.deps.world, h);
    if (!v) return;
    const pct = v.left > 0 ? Math.round((v.left / Math.max(1, v.cooldown)) * 100) : 0;
    if (pct !== c.pct) {
      c.pct = pct;
      c.fill.style.height = `${pct}%`;
    }
    setText(c.time, v.left > 0 ? formatDuration(v.left) : '');
    if (v.reason === c.reason) return;
    c.reason = v.reason;
    c.root.classList.toggle('off', v.reason !== '');
    c.root.title = v.help + (v.reason !== '' ? `\n${v.reason}` : '');
  }

  private cast(skill: GeneralSkill): void {
    const { world, humanPlayer, issue, selection } = this.deps;
    const g = this.general >= 0 ? world.getSquad(this.general) : undefined;
    if (!g) return;
    const v = skillViews(world, g).find((s) => s.skill === skill);
    if (!v?.shown) return;
    const b = this.buttons.find((x) => x.skill === skill);
    if (v.reason !== '') {
      selection.ui.toast(v.reason);
      if (b) deny(b.root);
      return;
    }
    issue({ kind: 'generalSkill', player: humanPlayer, squad: g.id, skill });
  }

  private castCry(): void {
    const { world, humanPlayer, issue, selection } = this.deps;
    const h = this.cry.hero >= 0 ? world.getSquad(this.cry.hero) : undefined;
    if (!h) return;
    const v = heroView(world, h);
    if (!v || v.reason !== '') {
      if (v) selection.ui.toast(v.reason);
      deny(this.cry.root);
      return;
    }
    issue({ kind: 'heroAbility', player: humanPlayer, squad: h.id });
  }

  /** Shift + skill key: switch the skill's auto-cast (the general's army only). */
  private toggleAuto(skill: GeneralSkill): void {
    const { world } = this.deps;
    const g = this.general >= 0 ? world.getSquad(this.general) : undefined;
    const army = g && g.army >= 0 ? world.getArmy(g.army) : undefined;
    if (!army || !autoSkill(skill)) return;
    this.setAuto(skill, !army.autoSkills[skill]);
  }

  private setAuto(skill: GeneralSkill, on: boolean): void {
    const { world, humanPlayer, issue } = this.deps;
    const g = this.general >= 0 ? world.getSquad(this.general) : undefined;
    if (!g || g.army < 0) return;
    issue({
      kind: 'armySettings',
      player: humanPlayer,
      army: g.army,
      doctrine: null,
      reinforce: null,
      autoSkills: { [skill]: on },
    });
  }
}

/** Shake a button that cannot be pressed now. */
function deny(b: HTMLButtonElement): void {
  b.classList.remove('deny');
  void b.offsetWidth;
  b.classList.add('deny');
}
