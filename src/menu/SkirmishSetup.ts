// Skirmish setup screen (GDD 15, docs/TECH.md section 28.1): map and size, 1 to 3 AIs, each player's
// name, nation, colour, team and AI difficulty, starting and last age, starting resources, the relic
// and wonder victory toggles and the seed with a dice button. Start builds the GameOptions. Under the
// players, a preview of the map the match will play (MapPreviewPanel, play-test round 11).

import { ageDef, LAST_AGE } from '../data/ages';
import { MAP_KINDS, MAPS } from '../data/maps';
import { NATIONS, type NationId } from '../data/nations';
import { PLAYER_COLORS, type Difficulty } from '../data/players';
import { cssColor, el, labelIcon } from '../ui/dom';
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
  randomSeed,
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

export class SkirmishSetup {
  readonly root: HTMLDivElement;
  private readonly deps: SkirmishSetupDeps;
  private readonly state: LobbyState;
  private readonly rows: HTMLDivElement;
  private readonly addBtn: HTMLButtonElement;
  private readonly rules: HTMLElement;
  private readonly problems: HTMLDivElement;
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
    this.root.append(el('h2', 'rw-menu-heading', 'Skirmish'));
    const cols = el('div', 'rw-setup-cols');

    const players = el('section', 'rw-setup-section rw-setup-players');
    players.append(el('h3', 'rw-settings-title', 'Players'));
    const head = el('div', 'rw-setup-row rw-setup-head');
    for (const h of ['', 'Name', 'Nation', 'Team', 'AI', '']) head.append(el('span', '', h));
    this.rows = el('div', 'rw-setup-rows');
    this.addBtn = el('button', 'rw-menu-btn rw-menu-btn-quiet rw-setup-add', 'Add AI');
    this.addBtn.type = 'button';
    this.addBtn.addEventListener('click', () => {
      setAiCount(this.state, aiCount(this.state) + 1);
      this.renderPlayers();
    });
    players.append(head, this.rows, this.addBtn, el('div', 'rw-settings-note', `Easy and Normal gather slower and attack in small waves. Hard plays fair. ${EXPERT_NOTE}.`));

    // The left column: the players, then the map preview.
    const left = el('div', 'rw-setup-left');
    this.preview = new MapPreviewPanel();
    left.append(players, this.preview.root);
    this.rules = el('section', 'rw-setup-section rw-setup-rules');
    cols.append(left, this.rules);
    this.root.append(cols);

    this.problems = el('div', 'rw-setup-problems');
    const bar = el('div', 'rw-menu-actions');
    const back = el('button', 'rw-menu-btn', 'Back');
    back.type = 'button';
    back.addEventListener('click', () => deps.onBack(cloneLobby(this.state)));
    this.startBtn = el('button', 'rw-menu-btn rw-menu-btn-primary', 'Start');
    this.startBtn.type = 'button';
    this.startBtn.addEventListener('click', () => this.start());
    bar.append(back, this.startBtn);
    this.root.append(this.problems, bar);
    parent.append(this.root);
    window.addEventListener('pointerdown', this.closePalette, true);

    this.renderPlayers();
    this.renderRules();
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
    this.problems.replaceChildren(...list.map((p) => el('div', 'rw-setup-problem', p)));
    this.startBtn.disabled = list.length > 0;
    this.preview.update(this.state);
  }

  private renderPlayers(): void {
    this.hidePalette();
    const s = this.state;
    this.rows.replaceChildren();
    s.players.forEach((p, i) => {
      const row = el('div', 'rw-setup-row');
      const swatch = el('button', 'rw-swatch');
      swatch.type = 'button';
      swatch.title = 'Colour';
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
      // The nation's crest (nations/<id>.png) before its pick, when the file exists.
      const crest = labelIcon('nations', p.nation, 'rw-setup-crest');
      let nation: HTMLElement = pick;
      if (crest !== null) {
        nation = el('div', 'rw-setup-nation-pick');
        nation.append(crest, pick);
      }
      const teams: HTMLOptionElement[] = [];
      for (let t = 0; t <= MAX_TEAMS; t++) teams.push(option(String(t), teamName(t), t === p.team));
      const team = select('rw-setup-team', teams, (v) => {
        p.team = Number(v);
        this.check();
      });

      let ai: HTMLElement;
      if (i === 0) ai = el('span', 'rw-setup-human', 'Human');
      else {
        ai = select(
          'rw-setup-ai',
          DIFFICULTIES.map((d) => option(d, d === 'expert' ? `${DIFFICULTY_NAMES[d]} (small bonuses)` : DIFFICULTY_NAMES[d], d === p.difficulty)),
          (v) => {
            p.difficulty = v as Difficulty;
          },
        );
        ai.title = EXPERT_NOTE;
      }

      const remove = el('button', 'rw-setup-remove');
      remove.innerHTML = REMOVE_ICON;
      remove.type = 'button';
      remove.title = 'Remove this AI';
      remove.hidden = i === 0;
      remove.disabled = aiCount(s) <= MIN_AIS;
      remove.addEventListener('click', () => {
        s.players.splice(i, 1);
        this.renderPlayers();
      });
      row.append(swatch, name, nation, team, ai, remove);
      this.rows.append(row);
    });
    this.addBtn.disabled = aiCount(s) >= MAX_AIS;
    this.check();
  }

  private renderRules(): void {
    const s = this.state;
    const r = this.rules;
    r.replaceChildren(el('h3', 'rw-settings-title', 'Match'));

    const maps: HTMLOptionElement[] = MAP_KINDS.map((k) => option(k, MAPS[k].name, s.map === k));
    maps.push(option('random', 'Random', s.map === 'random'));
    // The map's name and hook line show beside the preview (MapPreviewPanel).
    const map = select('', maps, (v) => {
      s.map = v as MapChoice;
      this.check();
    });
    r.append(this.field('Map', map));

    r.append(
      this.field(
        'Map size',
        this.segment(SIZES.map((z) => [z, SIZE_NAMES[z]]), () => s.size, (v) => {
          s.size = v;
          this.check();
        }),
      ),
    );

    const ageOptions = (max: number, sel: number): HTMLOptionElement[] => {
      const out: HTMLOptionElement[] = [];
      for (let a = 1; a <= max; a++) out.push(option(String(a), ageDef(a).name, a === sel));
      return out;
    };
    const startAge = select('', ageOptions(s.lastAge, s.startAge), (v) => {
      setStartAge(s, Number(v));
      this.check();
    });
    const lastAge = select('', ageOptions(LAST_AGE, s.lastAge), (v) => {
      setLastAge(s, Number(v));
      startAge.replaceChildren(...ageOptions(s.lastAge, s.startAge));
      this.check();
    });
    r.append(this.field('Starting age', startAge), this.field('Last age', lastAge));

    r.append(
      this.field(
        'Resources',
        this.segment(RESOURCE_CHOICES.map((c) => [c, RESOURCE_NAMES[c]]), () => s.resources, (v) => (s.resources = v)),
      ),
    );

    const wins = el('div', 'rw-setup-wins');
    const capital = this.check2('Capital (always on)', true, () => undefined, 'conquest');
    capital.querySelector('input')!.disabled = true;
    wins.append(
      capital,
      this.check2('Relics', s.relicVictory, (on) => (s.relicVictory = on), 'relic'),
      this.check2('Wonder', s.wonderVictory, (on) => (s.wonderVictory = on), 'wonder'),
    );
    r.append(this.field('Victory', wins));

    const seedRow = el('div', 'rw-setup-seed');
    const seed = el('input', 'rw-input rw-setup-seed-input');
    seed.type = 'text';
    seed.inputMode = 'numeric';
    // A seed left bad on the last visit shows as an empty, marked field (never "NaN").
    seed.value = Number.isFinite(s.seed) ? String(s.seed) : '';
    seed.classList.toggle('bad', parseSeed(seed.value) === null);
    seed.spellcheck = false;
    seed.addEventListener('input', () => {
      const v = parseSeed(seed.value);
      seed.classList.toggle('bad', v === null);
      s.seed = v ?? Number.NaN;
      this.check();
    });
    const dice = el('button', 'rw-dice');
    dice.type = 'button';
    dice.title = 'Random seed';
    dice.innerHTML = DICE_ICON;
    dice.addEventListener('click', () => {
      s.seed = randomSeed();
      seed.value = String(s.seed);
      seed.classList.remove('bad');
      this.check();
    });
    seedRow.append(seed, dice);
    r.append(this.field('Seed', seedRow));
  }

  private field(label: string, control: HTMLElement): HTMLDivElement {
    const f = el('div', 'rw-setup-field');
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
    const sync = (): void => items.forEach(([v], i) => buttons[i]!.classList.toggle('on', get() === v));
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
    for (const c of PLAYER_COLORS) {
      const b = el('button', 'rw-swatch');
      b.type = 'button';
      b.style.background = cssColor(c);
      const holder = this.state.players.findIndex((p) => p.color === c);
      b.classList.toggle('taken', holder >= 0 && holder !== i);
      b.classList.toggle('on', holder === i);
      b.title = holder >= 0 && holder !== i ? `Swap with ${this.state.players[holder]!.name}` : 'Free';
      b.addEventListener('click', () => {
        setColor(this.state, i, c);
        this.renderPlayers();
      });
      pal.append(b);
    }
    const rect = anchor.getBoundingClientRect();
    const host = this.root.getBoundingClientRect();
    pal.style.left = `${Math.round(rect.left - host.left)}px`;
    pal.style.top = `${Math.round(rect.bottom - host.top + 4)}px`;
    this.root.append(pal);
    this.palette = pal;
    this.paletteAnchor = anchor;
  }

  private hidePalette(): void {
    this.palette?.remove();
    this.palette = null;
    this.paletteAnchor = null;
  }
}
