// Skirmish setup screen (GDD 15, docs/TECH.md section 28.1): map and size, 1 to 3 AIs, each player's
// name, nation, colour, team and AI difficulty, starting and last age, starting resources, the relic
// and wonder victory toggles and a seed reroll. Battlefield and players/rules sit above a persistent
// action footer, with a preview of the exact map the match will play (MapPreviewPanel).

import { ageDef, LAST_AGE } from '../data/ages';
import { MAP_KINDS, MAP_SIDE, MAPS, START_RESOURCE_SCALE } from '../data/maps';
import { HORIZON, isExpansion, NATIONS, type NationId } from '../data/nations';
import { PLAYER_COLORS, type Difficulty } from '../data/players';
import { cssColor, el, labelIcon, withIcon } from '../ui/dom';
import { iconOr } from '../ui/iconFiles';
import {
  aiCount,
  buildOptions,
  cloneLobby,
  DIFFICULTIES,
  DIFFICULTY_NAMES,
  EXPERT_NOTE,
  lobbyProblems,
  MAX_AIS,
  MAX_TEAMS,
  MIN_AIS,
  NAME_MAX,
  NATION_ORDER,
  parseSeed,
  rerollSeed,
  RESOURCE_CHOICES,
  RESOURCE_NAMES,
  setAiCount,
  setColor,
  setLastAge,
  setNation,
  setStartAge,
  SIZE_NAMES,
  SIZES,
  teamName,
  type LobbyPlayer,
  type LobbyState,
  type MapChoice,
} from './lobby';
import type { GameOptions } from '../game/Game';
import { MapPreviewPanel } from './MapPreviewPanel';

// Painted icons (hud/dice.png, hud/removePlayer.png) where the files exist, else the SVGs.
const DICE_ICON = iconOr(
  'hud',
  'dice',
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
  '<rect x="2" y="2" width="12" height="12" rx="2.4" fill="none" stroke="#d6dbe1" stroke-width="1.3"/>' +
  '<g fill="#d6dbe1"><circle cx="5.3" cy="5.3" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="10.7" cy="10.7" r="1.1"/></g></svg>',
);

const REMOVE_ICON = iconOr(
  'hud',
  'removePlayer',
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
  '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="#d6dbe1" stroke-width="1.5" stroke-linecap="round"/></svg>',
);

export interface SkirmishSetupDeps {
  onBack(state: LobbyState): void;
  onStart(options: GameOptions, state: LobbyState): void;
  debug: boolean;
}

function option(value: string, text: string, selected: boolean): HTMLOptionElement {
  const o = el('option', '', text);
  o.value = value;
  o.selected = selected;
  return o;
}

function select(className: string, options: HTMLOptionElement[], onChange: (v: string) => void): HTMLSelectElement {
  const s = el('select', `rw-input ${className}`.trim());
  s.append(...options);
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

const FORMATS = [
  { label: 'Duel', teams: [0, 0] },
  // Slots 1 and 2 face each other on corner maps.
  { label: '2 vs 2', teams: [1, 2, 1, 2] },
  { label: 'Free-for-all', teams: [0, 0, 0, 0] },
];

export class SkirmishSetup {
  readonly root: HTMLDivElement;
  private readonly deps: SkirmishSetupDeps;
  private readonly state: LobbyState;
  private readonly rows: HTMLDivElement;
  private readonly addBtn: HTMLButtonElement;
  private readonly rules: HTMLElement;
  private readonly battlefield: HTMLElement;
  private readonly problems: HTMLDivElement;
  private readonly sizeLabel = el('span', 'rw-setup-distance');
  private readonly formats: HTMLButtonElement[];
  private reserves: LobbyPlayer[] = [];
  private readonly playerCount: HTMLSpanElement;
  private readonly startBtn: HTMLButtonElement;
  private readonly preview: MapPreviewPanel;
  private palette: HTMLDivElement | null = null;
  /** The colour button the open palette belongs to (a second click on it closes the palette). */
  private paletteAnchor: HTMLElement | null = null;
  private readonly closePalette = (e: PointerEvent): void => {
    if (this.palette === null) return;
    const t = e.target instanceof Node ? e.target : null;
    if (t !== null && (this.palette.contains(t) || this.paletteAnchor?.contains(t) === true)) return;
    this.hidePalette();
  };

  constructor(parent: HTMLElement, state: LobbyState, deps: SkirmishSetupDeps) {
    this.deps = deps;
    this.state = cloneLobby(state);
    this.root = el('div', 'rw-menu-page rw-setup');
    const header = el('header', 'rw-setup-header');
    const heading = withIcon(el('h2', 'rw-menu-heading', 'Skirmish'), 'menu', 'skirmish');
    const formats = el('div', 'rw-setup-formats');
    formats.setAttribute('role', 'group');
    formats.setAttribute('aria-label', 'Player presets');
    this.formats = FORMATS.map(({ label, teams }) => {
      const button = el('button', 'rw-setup-format', label);
      button.type = 'button';
      button.title = `Set up ${teams.length} players for ${label}`;
      button.addEventListener('click', () => {
        const players = this.state.players;
        if (teams.length < players.length) this.reserves = players.splice(teams.length);
        while (players.length < teams.length && this.reserves.length) {
          const reserve = this.reserves.shift()!;
          if (!players.some(p => p.color === reserve.color || p.name === reserve.name)) players.push(reserve);
        }
        setAiCount(this.state, teams.length - 1);
        players.forEach((player, i) => { player.team = teams[i]!; });
        this.renderPlayers();
      });
      formats.append(button);
      return button;
    });
    header.append(heading, el('div', 'rw-setup-engraving'), formats);
    this.root.append(header);
    const cols = el('div', 'rw-setup-cols');
    cols.addEventListener('scroll', () => this.hidePalette());

    const players = el('section', 'rw-setup-section rw-setup-players');
    const playersHeading = el('div', 'rw-setup-section-heading');
    this.playerCount = el('span', 'rw-setup-count');
    playersHeading.append(el('h3', 'rw-settings-title', 'Players'), this.playerCount);
    const head = el('div', 'rw-setup-row rw-setup-head');
    for (const h of ['', 'Commander', 'Nation', 'Team', 'Difficulty', '']) head.append(el('span', '', h));
    this.rows = el('div', 'rw-setup-rows');
    this.addBtn = el('button', 'rw-menu-btn rw-menu-btn-quiet rw-setup-add', 'Add AI');
    this.addBtn.type = 'button';
    this.addBtn.setAttribute('aria-label', 'Add AI');
    this.addBtn.addEventListener('click', () => {
      setAiCount(this.state, aiCount(this.state) + 1);
      this.renderPlayers();
    });
    playersHeading.append(this.addBtn);
    const note = el('div', 'rw-setup-ai-note', 'Easy and Normal attack in smaller waves. Hard plays fair. Expert gets small bonuses.');
    players.append(playersHeading, head, this.rows, note);

    this.battlefield = el('section', 'rw-setup-section rw-setup-battlefield');
    this.preview = new MapPreviewPanel();
    const right = el('div', 'rw-setup-right');
    this.rules = el('section', 'rw-setup-section rw-setup-rules');
    right.append(players, this.rules);
    cols.append(this.battlefield, right);
    this.root.append(cols);

    this.problems = el('div', 'rw-setup-problems');
    this.problems.setAttribute('role', 'status');
    const bar = el('footer', 'rw-menu-actions rw-setup-footer');
    const back = el('button', 'rw-menu-btn', 'Back');
    back.type = 'button';
    back.setAttribute('aria-label', 'Back');
    back.addEventListener('click', () => deps.onBack(cloneLobby(this.state)));
    const status = el('div', 'rw-setup-status');
    status.append(this.preview.caption, this.problems);
    this.startBtn = el('button', 'rw-menu-btn rw-menu-btn-primary', 'Start match');
    this.startBtn.type = 'button';
    this.startBtn.addEventListener('click', () => this.start());
    bar.append(back, status, this.startBtn);
    this.root.append(bar);
    parent.append(this.root);
    window.addEventListener('pointerdown', this.closePalette, true);

    this.renderPlayers();
    this.renderRules();
  }

  /** Let Escape dismiss the topmost control before leaving the setup screen. */
  dismissOverlay(): boolean {
    if (this.preview.dismiss()) return true;
    if (!this.palette) return false;
    this.paletteAnchor?.focus();
    this.hidePalette();
    return true;
  }

  /** A copy of the choices as they stand. */
  snapshot(): LobbyState {
    return cloneLobby(this.state);
  }

  dispose(): void {
    window.removeEventListener('pointerdown', this.closePalette, true);
    this.preview.dispose();
    this.root.remove();
  }

  private start(): void {
    if (lobbyProblems(this.state).length > 0) {
      this.check();
      return;
    }
    this.deps.onStart(buildOptions(this.state, this.deps.debug), cloneLobby(this.state));
  }

  /** Show what stops the start, grey Start while anything does, and bring the map preview up to date. */
  private check(): void {
    const list = lobbyProblems(this.state);
    this.problems.textContent = list[0] ?? '';
    this.startBtn.disabled = list.length > 0;
    this.sizeLabel.textContent = `${MAP_SIDE[this.state.size]} m`;
    const players = this.state.players;
    FORMATS.forEach(({ teams }, i) => {
      const active = teams.length === players.length && teams.every((team, slot) => players[slot]!.team === team);
      this.formats[i]!.setAttribute('aria-pressed', String(active));
    });
    this.preview.update(this.state);
  }

  private renderPlayers(): void {
    this.hidePalette();
    const s = this.state;
    this.playerCount.textContent = `${s.players.length} / ${MAX_AIS + 1}`;
    this.rows.replaceChildren();
    s.players.forEach((p, i) => {
      const row = el('div', 'rw-setup-row');
      const swatch = el('button', 'rw-swatch');
      swatch.type = 'button';
      swatch.title = 'Change player colour';
      swatch.setAttribute('aria-expanded', 'false');
      swatch.setAttribute('aria-label', `Player ${i + 1} colour`);
      swatch.style.background = cssColor(p.color);
      // The slot number, as on the map preview's start positions.
      swatch.textContent = String(i + 1);
      swatch.addEventListener('click', () => {
        if (this.paletteAnchor === swatch) this.hidePalette();
        else this.showPalette(i, swatch);
      });

      const name = el('input', 'rw-input rw-setup-name');
      name.type = 'text';
      name.maxLength = NAME_MAX;
      name.value = p.name;
      name.spellcheck = false;
      name.setAttribute('aria-label', `Player ${i + 1} name`);
      name.addEventListener('input', () => {
        p.name = name.value;
        this.check();
      });

      const pick = select(
        'rw-setup-nation',
        NATION_ORDER.map((n) => option(n, NATIONS[n].name, n === p.nation)),
        (v) => {
          setNation(s, i, v as NationId);
          this.renderPlayers();
        },
      );
      pick.setAttribute('aria-label', `Player ${i + 1} nation`);
      if (isExpansion(p.nation)) {
        const info = HORIZON[p.nation];
        pick.title = [info.perk, info.help, info.hero + ' · ' + info.elite].join('\n');
      }
      // The nation's crest (nations/<id>.png) before its pick, when the file exists.
      const crest = labelIcon('nations', p.nation, 'rw-setup-crest');
      let nation: HTMLElement = pick;
      if (crest !== null) {
        nation = el('div', 'rw-setup-nation-pick');
        nation.append(crest, pick);
      }
      const teams: HTMLOptionElement[] = [];
      for (let t = 0; t <= MAX_TEAMS; t++) teams.push(option(String(t), t === 0 ? 'Solo' : teamName(t), t === p.team));
      const team = select('rw-setup-team', teams, (v) => {
        p.team = Number(v);
        this.check();
      });
      team.setAttribute('aria-label', `Player ${i + 1} team`);
      team.title = 'Players on the same team are allies. Solo players fight for themselves.';

      let ai: HTMLElement;
      if (i === 0) ai = el('span', 'rw-setup-human', 'You');
      else {
        ai = select(
          'rw-setup-ai',
          DIFFICULTIES.map((d) => option(d, DIFFICULTY_NAMES[d], d === p.difficulty)),
          (v) => {
            p.difficulty = v as Difficulty;
          },
        );
        ai.title = EXPERT_NOTE;
        ai.setAttribute('aria-label', `Player ${i + 1} difficulty`);
      }

      const remove = el('button', 'rw-setup-remove');
      remove.innerHTML = REMOVE_ICON;
      remove.type = 'button';
      remove.title = 'Remove this AI';
      remove.setAttribute('aria-label', `Remove player ${i + 1}`);
      remove.hidden = i === 0;
      remove.disabled = aiCount(s) <= MIN_AIS;
      remove.addEventListener('click', () => {
        s.players.splice(i, 1);
        this.renderPlayers();
      });
      row.append(swatch, name, nation, team, ai, remove);
      this.rows.append(row);
    });
    const nation = s.players[0]!.nation;
    if (isExpansion(nation)) {
      const info = HORIZON[nation];
      const card = el('div', 'rw-setup-perk');
      card.setAttribute('aria-live', 'polite');
      const headline = el('div', 'rw-setup-perk-title');
      headline.append(el('strong', '', info.perk), el('span', '', info.hero + ' · ' + info.elite));
      card.append(headline, el('div', '', info.help));
      this.rows.append(card);
    }
    this.addBtn.disabled = aiCount(s) >= MAX_AIS;
    this.check();
  }

  private renderRules(): void {
    const s = this.state;
    const r = this.rules;
    r.replaceChildren(el('h3', 'rw-settings-title', 'Match rules'));
    const battlefield = this.battlefield;
    const choices: MapChoice[] = [...MAP_KINDS, 'random'];
    const maps = choices.map(k => option(k, k === 'random' ? 'Random map' : MAPS[k].name, s.map === k));
    const map = select('rw-setup-map', maps, (v) => {
      s.map = v as MapChoice;
      this.check();
    });
    map.setAttribute('aria-label', 'Map type');
    const cycle = (step: number) => {
      const arrow = el('button', 'rw-setup-cycle', step > 0 ? '›' : '‹');
      arrow.type = 'button';
      arrow.setAttribute('aria-label', step > 0 ? 'Next map type' : 'Previous map type');
      arrow.addEventListener('click', () => {
        s.map = choices[(choices.indexOf(s.map) + step + choices.length) % choices.length]!;
        map.value = s.map;
        this.check();
      });
      return arrow;
    };
    const heading = el('div', 'rw-setup-map-heading');
    heading.append(cycle(-1), map, cycle(1));
    const sizes = this.field(
      'Map size',
      this.segment(SIZES.map(z => [z, SIZE_NAMES[z]]), () => s.size, (v) => {
        s.size = v;
        this.check();
      }),
    );
    sizes.append(this.sizeLabel);
    battlefield.replaceChildren(heading, this.preview.root, sizes);

    const ageOptions = (max: number, sel: number): HTMLOptionElement[] => {
      const out: HTMLOptionElement[] = [];
      for (let a = 1; a <= max; a++) out.push(option(String(a), ageDef(a).name, a === sel));
      return out;
    };
    const ageField = (label: string, picker: HTMLSelectElement) => {
      picker.setAttribute('aria-label', label);
      const control = el('div', 'rw-setup-age');
      const icon = el('span', 'rw-setup-age-icon');
      control.append(icon, picker);
      r.append(this.field(label, control));
      return icon;
    };
    const startAge = select('', ageOptions(s.lastAge, s.startAge), (v) => {
      setStartAge(s, Number(v));
      syncAges();
    });
    const lastAge = select('', ageOptions(LAST_AGE, s.lastAge), (v) => {
      setLastAge(s, Number(v));
      startAge.replaceChildren(...ageOptions(s.lastAge, s.startAge));
      syncAges();
    });
    const first = ageField('Starting age', startAge);
    const last = ageField('Final age', lastAge);
    const syncAges = () => {
      first.innerHTML = iconOr('ages', `age_${s.startAge}`, '');
      last.innerHTML = iconOr('ages', `age_${s.lastAge}`, '');
    };
    syncAges();
    const scale = el('span', 'rw-setup-scale');
    const setResources = (v: LobbyState['resources']) => {
      s.resources = v;
      scale.textContent = `${START_RESOURCE_SCALE[v]}×`;
    };
    setResources(s.resources);
    const resources = this.field('Starting resources',
      this.segment(RESOURCE_CHOICES.map(c => [c, RESOURCE_NAMES[c]]), () => s.resources, setResources));
    resources.append(scale);
    r.append(resources);

    const wins = el('div', 'rw-setup-wins');
    wins.title = 'Win by conquering enemy capitals or completing any enabled objective.';
    const capital = el('div', 'rw-setup-conquest');
    const conquestIcon = labelIcon('victory', 'conquest', 'rw-licon rw-setup-win-ico');
    if (conquestIcon !== null) capital.append(conquestIcon);
    capital.append(el('span', '', 'Capitals'), el('span', 'rw-setup-required', 'Always on'));
    wins.append(
      capital,
      this.check2('Relics', s.relicVictory, (on) => (s.relicVictory = on), 'relic'),
      this.check2('Wonder', s.wonderVictory, (on) => (s.wonderVictory = on), 'wonder'),
    );
    r.append(this.field('Ways to win', wins));

    const seedRow = el('div', 'rw-setup-seed');
    const seed = el('input', 'rw-input rw-setup-seed-input');
    seed.type = 'text';
    seed.inputMode = 'numeric';
    // A seed left bad on the last visit shows as an empty, marked field (never "NaN").
    seed.value = Number.isFinite(s.seed) ? String(s.seed) : '';
    seed.classList.toggle('bad', parseSeed(seed.value) === null);
    seed.setAttribute('aria-invalid', String(parseSeed(seed.value) === null));
    seed.spellcheck = false;
    seed.setAttribute('aria-label', 'Map seed');
    const keep = el('input', 'rw-settings-box');
    keep.type = 'checkbox';
    keep.checked = s.keepSeed;
    keep.addEventListener('change', () => { s.keepSeed = keep.checked; });
    const pin = el('label', 'rw-setup-pin');
    pin.title = 'Use this seed again for the next skirmish';
    pin.append(keep, el('span', '', 'Keep seed'));
    seed.addEventListener('input', () => {
      const v = parseSeed(seed.value);
      seed.classList.toggle('bad', v === null);
      seed.setAttribute('aria-invalid', String(v === null));
      s.seed = v ?? Number.NaN;
      s.keepSeed = keep.checked = v !== null;
      this.check();
    });
    const dice = el('button', 'rw-dice');
    dice.type = 'button';
    dice.title = 'Random seed';
    dice.setAttribute('aria-label', 'Generate a new random map');
    dice.innerHTML = DICE_ICON;
    dice.append(el('span', '', 'New map'));
    dice.addEventListener('click', () => {
      s.seed = rerollSeed(s.seed);
      s.keepSeed = keep.checked = false;
      seed.value = String(s.seed);
      seed.classList.remove('bad');
      seed.setAttribute('aria-invalid', 'false');
      this.check();
    });
    seedRow.append(seed, dice);
    const seedSection = this.field('Map seed', seedRow);
    seedSection.append(pin);
    battlefield.append(seedSection);
  }

  private field(label: string, control: HTMLElement): HTMLDivElement {
    const f = el('div', 'rw-setup-field');
    if (control.matches('select, input')) control.setAttribute('aria-label', label);
    else { control.setAttribute('role', 'group'); control.setAttribute('aria-label', label); }
    f.append(el('span', 'rw-settings-label', label), control);
    return f;
  }

  private segment<T extends string>(items: [T, string][], get: () => T, set: (v: T) => void): HTMLDivElement {
    const seg = el('div', 'rw-seg');
    const buttons = items.map(([v, text]) => {
      const b = el('button', 'rw-seg-btn', text);
      b.type = 'button';
      b.addEventListener('click', () => {
        set(v);
        sync();
      });
      seg.append(b);
      return b;
    });
    const sync = (): void => items.forEach(([v], i) => {
      buttons[i]!.classList.toggle('on', get() === v);
      buttons[i]!.setAttribute('aria-pressed', String(get() === v));
    });
    sync();
    return seg;
  }

  /** A checkbox with its label, and the victory icon (victory/<icon>.png) between them when given. */
  private check2(label: string, on: boolean, set: (on: boolean) => void, icon = ''): HTMLLabelElement {
    const row = el('label', 'rw-settings-check rw-setup-check');
    const input = el('input', 'rw-settings-box');
    input.type = 'checkbox';
    input.checked = on;
    input.addEventListener('change', () => set(input.checked));
    row.append(input);
    const ico = icon === '' ? null : labelIcon('victory', icon, 'rw-licon rw-setup-win-ico');
    if (ico !== null) row.append(ico);
    row.append(el('span', '', label));
    return row;
  }

  /** Six swatches under a player's colour button; a taken colour swaps with its holder. */
  private showPalette(i: number, anchor: HTMLElement): void {
    this.hidePalette();
    const pal = el('div', 'rw-panel rw-palette');
    const names = ['Blue', 'Red', 'Yellow', 'Green', 'Purple', 'Orange'];
    anchor.setAttribute('aria-expanded', 'true');
    for (const [index, c] of PLAYER_COLORS.entries()) {
      const b = el('button', 'rw-swatch');
      b.type = 'button';
      b.style.background = cssColor(c);
      const holder = this.state.players.findIndex((p) => p.color === c);
      b.classList.toggle('taken', holder >= 0 && holder !== i);
      b.classList.toggle('on', holder === i);
      const swap = holder >= 0 && holder !== i ? ` (swap with ${this.state.players[holder]!.name})` : '';
      b.title = names[index]! + swap;
      b.setAttribute('aria-label', b.title);
      b.setAttribute('aria-pressed', String(holder === i));
      b.addEventListener('click', () => {
        setColor(this.state, i, c);
        this.renderPlayers();
      });
      pal.append(b);
    }
    const rect = anchor.getBoundingClientRect();
    const host = this.root.getBoundingClientRect();
    this.root.append(pal);
    pal.style.left = `${Math.max(4, Math.min(rect.left - host.left, host.width - pal.offsetWidth - 4))}px`;
    pal.style.top = `${rect.bottom - host.top + 4}px`;
    pal.querySelector('button')?.focus();
    this.palette = pal;
    this.paletteAnchor = anchor;
  }

  private hidePalette(): void {
    this.paletteAnchor?.setAttribute('aria-expanded', 'false');
    this.palette?.remove();
    this.palette = null;
    this.paletteAnchor = null;
  }
}
