import { menuAction } from '../menu/menuAction';
import { AGES, ageDef, LAST_AGE } from '../data/ages';
import { MAP_KINDS, MAPS, MAX_PLAYERS } from '../data/maps';
import { PLAYER_COLORS } from '../data/players';
import { combatControls } from '../menu/combatRules';
import { factionPicker } from '../menu/factionPicker';
import {
  cloneLobby, DIFFICULTIES, DIFFICULTY_NAMES, EXPERT_NOTE, parseSeed, rerollSeed, RESOURCE_CHOICES, RESOURCE_NAMES,
  setAiCount, setLastAge, setNation, SIZE_NAMES, SIZES, teamName, type LobbyState, type MapChoice,
} from '../menu/lobby';
import { MapPreviewPanel } from '../menu/MapPreviewPanel';
import { cssColor, el, labelIcon, withIcon } from '../ui/dom';
import { button, field, input, select } from './controls';
import { resizeSeats } from './onlineLobby';
import type { ClientMessage, Room } from './protocol';

const COLORS = ['Blue', 'Red', 'Yellow', 'Green', 'Purple', 'Orange'];
const AGES_IN_PLAY = AGES.slice(0, LAST_AGE).map(a => a.age);
const age = (value: number) => ageDef(value).name.replace(' Age', '');

/** Chat and preview survive settings updates. Only server-confirmed lobby data starts a match. */
export class RoomSetup {
  private readonly preview = new MapPreviewPanel();
  private readonly map = el('section', 'rw-setup-battlefield');
  private readonly players = el('section', 'rw-online-players');
  private readonly chatLog = el('div', 'rw-online-history');
  private readonly chatBox = input('Lobby chat message', 240);
  private room!: Room;
  private previousMap = '';

  constructor(parent: HTMLElement, private readonly seat: number, private readonly send: (m: ClientMessage) => void) {
    const right = el('section', 'rw-setup-right');
    this.chatLog.setAttribute('role', 'log');
    this.chatLog.setAttribute('aria-label', 'Lobby messages');
    this.chatBox.placeholder = 'Write a message…';
    const chat = el('form', 'rw-online-chat');
    const submit = menuAction('Send', 'commands/sendAll');
    submit.type = 'submit';
    chat.append(el('h3', 'rw-settings-title', 'Lobby chat'), this.chatLog, this.chatBox, submit);
    chat.addEventListener('submit', event => {
      event.preventDefault();
      const text = this.chatBox.value.trim();
      if (text) this.send({ type: 'chat', text });
      this.chatBox.value = '';
      this.chatBox.focus();
    });
    right.append(this.players, chat);
    parent.replaceChildren(this.map, right);
  }

  dispose(): void {
    this.preview.dispose();
  }

  chat(name: string, text: string): void {
    const line = el('div');
    line.append(el('strong', '', name), el('span', '', text));
    this.chatLog.append(line);
    if (this.chatLog.childElementCount > 100) this.chatLog.firstElementChild?.remove();
    this.chatLog.scrollTop = this.chatLog.scrollHeight;
  }

  update(room: Room): void {
    this.room = room;
    const olderPlayer = room.members.some(m => !m.supportsCombatRules);
    const mapKey = JSON.stringify([room.host, olderPlayer, { ...room.state, players: undefined }]);
    if (this.previousMap !== mapKey) {
      this.battlefield(olderPlayer);
      this.previousMap = mapKey;
    }
    this.preview.update(room.state);
    this.roster();
  }

  private get host(): boolean {
    return this.room.host === this.seat;
  }

  private edit(change: (state: LobbyState) => void): void {
    const state = cloneLobby(this.room.state);
    change(state);
    this.send({ type: 'settings', state, capacity: this.room.capacity });
  }

  private roster(): void {
    const { members, state, capacity } = this.room;
    const title = el('div', 'rw-setup-section-heading');
    title.append(el('h3', 'rw-settings-title', 'Players'), el('span', 'rw-setup-count', `${members.length} / ${capacity} joined`));
    if (this.host) {
      const available = [2, 3, 4].filter(n => n + state.players.length - capacity <= MAX_PLAYERS && members.every(m => m.seat < n));
      const size = select('Human seats', available, capacity, n => `${n} human seats`,
        n => this.send({ type: 'settings', state: resizeSeats(this.room, n), capacity: n }));
      size.classList.add('rw-online-seats');
      size.disabled = available.length < 2;
      const add = menuAction('Add AI', 'commands/workerAdd', () => this.edit(s => setAiCount(s, s.players.length)), 'rw-setup-add');
      add.disabled = state.players.length === MAX_PLAYERS;
      title.append(size, add);
    }
    const head = el('div', 'rw-setup-row rw-setup-head');
    for (const label of ['', 'Commander', 'Nation', 'Team', 'Status', '']) head.append(el('span', '', label));
    const rows = el('div', 'rw-setup-rows');
    state.players.forEach((p, i) => {
      const row = el('div', 'rw-setup-row');
      const me = i === this.seat;
      const bot = i >= capacity;
      const member = members.find(m => m.seat === i);
      const controls = this.host || me;
      const label = `Player ${i + 1}`;
      const swatch = el('span', 'rw-swatch rw-online-swatch', String(i + 1));
      swatch.style.background = cssColor(p.color);
      if (controls) {
        const free = PLAYER_COLORS.filter(c => c === p.color || !state.players.some(other => other.color === c));
        const colour = select(`${label} colour`, free, p.color, c => COLORS[PLAYER_COLORS.indexOf(c)],
          c => this.edit(s => { s.players[i].color = c; }));
        swatch.append(colour);
      }
      const name = el('div', 'rw-online-name');
      const commander = member?.name ?? (bot ? p.name : 'Open seat');
      name.title = commander;
      name.append(el('strong', '', commander));
      if (me || bot) name.append(el('small', '', me ? 'You' : 'AI'));
      if (!member && !bot) name.classList.add('rw-online-empty-seat');
      const nation = factionPicker(p.nation, i + 1, id => this.edit(s => {
        if (bot) setNation(s, i, id);
        else s.players[i].nation = id;
      }));
      nation.querySelector('button')!.disabled = !controls;
      const team = select(`${label} team`, [0, 1, 2, 3, 4], p.team, n => n ? teamName(n) : 'Solo',
        n => this.edit(s => { s.players[i].team = n; }));
      team.classList.add('rw-setup-team');
      team.disabled = !controls;
      row.append(swatch, name, nation, team);
      if (bot) {
        const ai = select(`${label} difficulty`, DIFFICULTIES, p.difficulty, v => DIFFICULTY_NAMES[v],
          v => this.edit(s => { s.players[i].difficulty = v; }));
        ai.classList.add('rw-setup-ai');
        ai.title = EXPERT_NOTE;
        ai.disabled = !this.host;
        row.append(ai);
        if (this.host) {
          const remove = withIcon(button('', () => this.edit(s => s.players.splice(i, 1)), 'rw-setup-remove'), 'hud', 'removePlayer');
          remove.setAttribute('aria-label', `Remove AI player ${i + 1}`);
          row.append(remove);
        }
      } else {
        const label = !member ? 'Waiting' : !member.connected ? 'Offline' : i === this.room.host ? 'Host' :
          member.ready ? 'Ready' : 'Not ready';
        const status = el('span', 'rw-setup-human', label);
        if (member?.ready && member.connected) status.classList.add('rw-online-ready');
        row.append(status);
      }
      rows.append(row);
    });
    const note = capacity < state.players.length ? 'Match teammates by choosing the same team. Expert AI gets small bonuses.' :
      'Choose the same team to play together. Solo players fight for themselves.';
    this.players.replaceChildren(title, head, rows, el('div', 'rw-setup-ai-note', note));
  }

  private battlefield(olderPlayer: boolean): void {
    const s = this.room.state;
    const options: MapChoice[] = [...MAP_KINDS, 'random'];
    const map = select('Map type', options, s.map, v => v === 'random' ? 'Random map' : MAPS[v].name,
      v => this.edit(next => { next.map = v; }));
    map.classList.add('rw-setup-map');
    const rules = el('div', 'rw-online-rules');
    rules.append(
      field('Map size', select('Map size', SIZES, s.size, v => SIZE_NAMES[v], v => this.edit(next => { next.size = v; }))),
      field('Resources', select('Resources', RESOURCE_CHOICES, s.resources, v => RESOURCE_NAMES[v],
        v => this.edit(next => { next.resources = v; }))),
      field('Starting age', select('Starting age', AGES_IN_PLAY.slice(0, s.lastAge), s.startAge, age,
        v => this.edit(next => { next.startAge = v; }))),
      field('Final age', select('Final age', AGES_IN_PLAY, s.lastAge, age, v => this.edit(next => setLastAge(next, v)))),
    );
    const seedRow = el('div', 'rw-setup-seed');
    const seed = input('Map seed', 9);
    seed.inputMode = 'numeric';
    seed.value = String(s.seed);
    seed.addEventListener('change', () => {
      const value = parseSeed(seed.value);
      if (value === null || value === s.seed) seed.value = String(s.seed);
      else this.edit(next => { next.seed = value; });
    });
    seedRow.append(seed);
    if (this.host) {
      const dice = menuAction('New map', 'hud/dice', () => this.edit(next => { next.seed = rerollSeed(next.seed); }), 'rw-dice');
      seedRow.append(dice);
    }
    const wins = el('div', 'rw-online-wins');
    for (const [kind, title, key] of [['relic', 'Relics', 'relicVictory'], ['wonder', 'Wonder', 'wonderVictory']] as const) {
      const row = el('label', 'rw-settings-check rw-setup-check');
      const toggle = el('input', 'rw-settings-box');
      toggle.type = 'checkbox';
      toggle.checked = s[key];
      toggle.addEventListener('change', () => this.edit(next => { next[key] = toggle.checked; }));
      const icon = labelIcon('victory', kind, 'rw-licon rw-setup-win-ico');
      if (icon) row.append(icon);
      row.append(el('span', '', title), toggle);
      wins.append(row);
    }
    const combat = combatControls(s, patch => this.edit(next => Object.assign(next, patch)));
    const supported = s.peaceMinutes !== undefined && s.raiders !== undefined;
    combat.supported(supported && !olderPlayer, supported && olderPlayer);
    this.map.replaceChildren(map, this.preview.root, this.preview.teams, rules, combat.root, seedRow, wins);
    if (!this.host) {
      for (const control of this.map.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select')) control.disabled = true;
    }
  }
}
