// Skirmish setup screen (GDD 15, docs/TECH.md section 28.1): map and size, 1 to 3 AIs, each player's
// name, nation, colour, team and AI difficulty, starting and last age, starting resources, the relic
// and wonder victory toggles and a seed reroll. Battlefield and players/rules sit above a persistent
// action footer, with a preview of the exact map the match will play (MapPreviewPanel).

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
  rerollSeed,
  resolveMap,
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
  private readonly battlefield: HTMLElement;
  private readonly problems: HTMLDivElement;
  private readonly summary: HTMLDivElement;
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
    const heading = el('div', '');
    heading.append(el('div', 'rw-setup-eyebrow', 'Single player'), el('h2', 'rw-menu-heading', 'Skirmish'));
    header.append(heading, el('p', 'rw-setup-intro', 'Choose your battlefield. Assemble your rivals.'));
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
    this.addBtn.addEventListener('click', () => {
      setAiCount(this.state, aiCount(this.state) + 1);
      this.renderPlayers();
    });
    playersHeading.append(this.addBtn);
    players.append(playersHeading, head, this.rows, el('div', 'rw-settings-note rw-setup-ai-note', `Easy / Normal: gentler attacks. Hard: fair economy. Expert: small bonuses.`));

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
    back.addEventListener('click', () => deps.onBack(cloneLobby(this.state)));
    this.summary = el('div', 'rw-setup-summary');
    const status = el('div', 'rw-setup-status');
    status.append(this.summary, this.problems);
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
    this.summary.textContent = `${this.state.players.length} players · ${MAPS[resolveMap(this.state.map, Number.isFinite(this.state.seed) ? this.state.seed : 0)].name} · ${SIZE_NAMES[this.state.size]}`;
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
      swatch.title = 'Colour';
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
      team.setAttribute('aria-label', `Player ${i + 1} team`);
      team.title = 'Players on the same team are allies. None means fighting for yourself.';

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
    this.addBtn.disabled = aiCount(s) >= MAX_AIS;
    this.check();
  }

  private renderRules(): void {
    const s = this.state;
    const r = this.rules;
    r.replaceChildren(el('h3', 'rw-settings-title', 'Match rules'));
    const battlefield = this.battlefield;
    battlefield.replaceChildren(el('h3', 'rw-settings-title', 'Battlefield'));

    const maps: HTMLOptionElement[] = MAP_KINDS.map((k) => option(k, MAPS[k].name, s.map === k));
    maps.push(option('random', 'Random map type', s.map === 'random'));
    // The map's name and hook line show beside the preview (MapPreviewPanel).
    const map = select('', maps, (v) => {
      s.map = v as MapChoice;
      this.check();
    });
    battlefield.append(this.field('Map type', map));

    battlefield.append(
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
    const ages = el('div', 'rw-setup-ages');
    ages.append(this.field('Starting age', startAge), this.field('Final age', lastAge));
    r.append(ages);

    r.append(
      this.field(
        'Starting resources',
        this.segment(RESOURCE_CHOICES.map((c) => [c, RESOURCE_NAMES[c]]), () => s.resources, (v) => { s.resources = v; }),
      ),
    );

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

    battlefield.append(this.preview.root);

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
    seed.setAttribute('aria-describedby', 'rw-seed-help');
    seed.addEventListener('input', () => {
      const v = parseSeed(seed.value);
      seed.classList.toggle('bad', v === null);
      seed.setAttribute('aria-invalid', String(v === null));
      s.seed = v ?? Number.NaN;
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
      seed.value = String(s.seed);
      seed.classList.remove('bad');
      seed.setAttribute('aria-invalid', 'false');
      this.check();
    });
    seedRow.append(seed, dice);
    const seedSection = el('div', 'rw-setup-seed-section');
    const seedHelp = el('div', 'rw-settings-note', 'New map rolls a fresh seed. Keep a seed to play the same layout again.');
    seedHelp.id = 'rw-seed-help';
    seedSection.append(this.field('Map seed', seedRow), seedHelp);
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
