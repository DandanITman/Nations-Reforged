import { menuAction, setMenuAction } from '../menu/menuAction';
import { MAP_KINDS, MAPS } from '../data/maps';
import { combatControls } from '../menu/combatRules';
import { NAME_MAX } from '../menu/lobby';
import { el, withIcon } from '../ui/dom';
import { ACCESS_NAME, button, field, input, select } from './controls';
import { onlineState, parseInvitation, waitingFor } from './onlineLobby';
import type { Access, ClientMessage, Listing, Room, ServerMessage } from './protocol';
import { RoomSetup } from './RoomSetup';
import './lobby.css';

export { onlineOptions } from './onlineLobby';

const NAME_KEY = 'nations-reforged.multiplayer.name';
const ACCESS_INFO: Record<Access, string> = {
  open: 'Anyone can join from the room list or with the code.',
  password: 'The room is listed. An invite link lets friends skip the password.',
  invite: 'Hidden from the room list. Only people with your invite link can join.',
};

/** Owns only the visible menu. Starting the match hands the live connection to the game. */
export class LobbyView {
  private readonly root = el('div', 'rw-menu-page rw-setup rw-online');
  private readonly header = el('header', 'rw-setup-header');
  private readonly body = el('div', 'rw-setup-cols');
  private readonly footer = el('footer', 'rw-menu-actions rw-setup-footer');
  private readonly message = el('div', 'rw-online-message');
  private readonly network = el('span', 'rw-online-network');
  private readonly listings = el('div', 'rw-online-list');
  private readonly pages = el('div', 'rw-online-pages');
  private readonly search = input('Search rooms', 80, 'search');
  private readonly filterMap = select('Filter by map', ['all', ...MAP_KINDS, 'random'] as const, 'all',
    key => key === 'all' ? 'All maps' : key === 'random' ? 'Random map' : MAPS[key].name);
  private readonly filterAccess = select('Filter by access', ['all', 'open', 'password'] as const, 'all',
    key => key === 'all' ? 'All access' : key === 'password' ? 'Password' : 'Open');
  private readonly hideFull = el('input', 'rw-settings-box');
  private page = 0;
  private directoryRooms: Listing[] = [];
  private readonly count = el('span', 'rw-setup-count');
  private readonly name = input('Your name', NAME_MAX);
  private readonly code = input('Room code or invite link', 2048);
  private readonly password = input('Room password', 128, 'password');
  private readonly title = input('Room name', 48);
  private readonly createPassword = input('Set password', 128, 'password');
  private readonly form = el('form', 'rw-setup-battlefield rw-online-form');
  private readonly joinButton = menuAction('Join game', 'commands/joinArmy', () => this.submit(), 'rw-menu-btn-primary');
  private readonly back = menuAction('Back', 'hud/slower', () => this.onBack());
  private readonly help = el('span', 'rw-online-help');
  private readonly modeHost = button('Host game', () => this.switchMode(false), 'rw-setup-format');
  private readonly modeJoin = button('Join by code', () => this.switchMode(true), 'rw-setup-format');
  private readonly hostFields = el('div', 'rw-online-fields');
  private readonly joinFields = el('div', 'rw-online-fields');
  private readonly passwordRow = field('Room password', this.password);
  private readonly inviteHint = el('div', 'rw-online-help');
  private readonly access = select<Access>('Access', ['open', 'password', 'invite'], 'open', key => ACCESS_NAME[key]);
  private readonly capacity = select('Human players', [2, 3, 4], 2, n => `${n} players`);
  private readonly combat = combatControls({});
  private invitation?: { code: string; invite?: string };
  private joinedInvite?: string;
  private joining = false;
  private seat = -1;
  private setup: RoomSetup | null = null;
  private room?: Room;
  private online?: number;
  private latency?: number;

  constructor(
    parent: HTMLElement, private readonly onBack: () => void, private readonly send: (m: ClientMessage) => void,
    invitation?: { code: string; invite?: string },
  ) {
    this.message.setAttribute('role', 'status');
    this.search.placeholder = 'Search by room, code or map';
    this.hideFull.type = 'checkbox';
    for (const control of [this.search, this.filterMap, this.filterAccess, this.hideFull]) {
      control.addEventListener('input', () => {
        this.page = 0;
        this.showListings(this.directoryRooms);
      });
    }
    this.root.append(this.header, this.body, this.footer);
    parent.append(this.root);
    try { this.name.value = localStorage.getItem(NAME_KEY) ?? ''; } catch { /* Browser storage is optional. */ }
    this.name.placeholder = 'Commander name';
    const suggestTitle = () => { this.title.placeholder = this.defaultTitle(); };
    this.name.addEventListener('input', suggestTitle);
    suggestTitle();
    this.invitation = invitation;
    this.code.value = invitation?.code ?? '';
    this.code.placeholder = '6-character code or invite link';
    this.code.autocapitalize = 'characters';
    this.code.addEventListener('input', () => {
      this.invitation = undefined;
      this.updateInvitation();
    });
    this.password.placeholder = 'Only for locked rooms';
    this.createPassword.autocomplete = 'new-password';
    const lockRow = field('Set password', this.createPassword);
    const syncLock = () => {
      lockRow.hidden = this.access.value !== 'password';
      this.help.textContent = ACCESS_INFO[this.access.value as Access];
    };
    this.access.addEventListener('change', syncLock);
    syncLock();
    this.combat.supported(undefined);
    const access = el('div', 'rw-online-access-row');
    access.append(field('Players', this.capacity), field('Access', this.access));
    this.hostFields.append(field('Room name', this.title), access, lockRow, this.help, this.combat.root);
    this.joinFields.append(field('Room code or invite link', this.code), this.passwordRow, this.inviteHint);
    const modes = el('div', 'rw-setup-formats');
    modes.append(this.modeHost, this.modeJoin);
    const submit = el('button');
    submit.type = 'submit';
    submit.hidden = true;
    this.form.append(field('Your name', this.name), modes, this.hostFields, this.joinFields, submit);
    this.form.addEventListener('submit', event => { event.preventDefault(); this.submit(); });
    this.directory(Boolean(invitation));
    this.showListings([]);
    this.name.focus();
  }

  status(message: string): void {
    this.message.textContent = message;
    this.message.classList.toggle('rw-online-error', Boolean(message));
  }

  update(msg: ServerMessage): void {
    switch (msg.type) {
      case 'list':
        this.combat.supported(msg.supportsCombatRules === true);
        this.online = msg.online;
        this.connectionInfo();
        if (!this.room) this.showListings(msg.rooms);
        break;
      case 'joined':
        this.seat = msg.seat;
        this.joinedInvite = msg.invite;
        this.invitation = undefined;
        this.code.value = this.password.value = this.createPassword.value = '';
        break;
      case 'invite':
        this.joinedInvite = msg.invite;
        if (this.room) {
          this.showRoom(this.room);
          this.message.textContent = 'New invite link created. Copy it to invite more players.';
        }
        break;
      case 'room':
        this.showRoom(msg.room);
        break;
      case 'chat':
        this.setup?.chat(msg.name, msg.text);
        break;
      case 'pong':
        this.latency = Math.max(0, Math.round((msg.time > 1e12 ? Date.now() : performance.now()) - msg.time));
        this.connectionInfo();
        break;
      case 'closed':
        this.setup?.dispose();
        this.setup = null;
        this.room = this.joinedInvite = undefined;
        this.directory(false);
        this.showListings([]);
        this.status(msg.message);
        break;
      case 'error':
        if (!this.room && this.joining && this.passwordRow.hidden && /password/i.test(msg.message)) {
          // An expired link can still identify a listed room for an ordinary password join.
          this.code.value = this.invitation?.code ?? parseInvitation(this.code.value)?.code ?? '';
          this.invitation = undefined;
          this.updateInvitation();
          this.password.focus();
          this.status('This link no longer works. Enter the match password or ask for a new link.');
          return;
        }
        this.status(msg.message);
    }
  }

  escape(): void {
    if (this.root.querySelector('dialog[open]')) return; // Native Escape closes the top dialog.
    if (!this.room) this.onBack();
    else this.confirmLeave();
  }

  dispose(): void {
    this.setup?.dispose();
    this.root.remove();
  }

  private connectionInfo(): void {
    const parts = [];
    if (this.online !== undefined && !this.room) parts.push(`${this.online} online`);
    if (this.latency !== undefined) parts.push(`${this.latency} ms to lobby`);
    this.network.textContent = parts.join(' · ');
  }

  private directory(joining: boolean): void {
    this.root.classList.add('rw-online-directory');
    this.header.replaceChildren(withIcon(el('h2', 'rw-menu-heading', 'Multiplayer'), 'hud', 'pop'), this.back);
    const left = el('div', 'rw-online-host');
    const right = el('section', 'rw-setup-right');
    const rooms = el('div', 'rw-setup-section-heading');
    rooms.append(el('h3', 'rw-settings-title', 'Available games'), this.network,
      menuAction('Refresh', 'commands/repeat', () => this.send({ type: 'list' })));
    const filters = el('div', 'rw-online-filters');
    const hide = el('label', '', 'Hide full');
    hide.append(this.hideFull);
    filters.append(this.search, this.filterMap, this.filterAccess, hide);
    const columns = el('div', 'rw-online-listing rw-online-columns');
    for (const label of ['Room', 'Map', 'Access', 'Players', '']) columns.append(el('span', '', label));
    right.append(rooms, filters, columns, this.listings, this.pages);
    this.footer.replaceChildren(this.message, this.joinButton);
    left.append(this.header, this.form, this.footer);
    this.body.replaceChildren(left, right);
    this.switchMode(joining);
    this.connectionInfo();
  }

  private switchMode(joining: boolean): void {
    this.joining = joining;
    this.modeHost.setAttribute('aria-pressed', String(!joining));
    this.modeJoin.setAttribute('aria-pressed', String(joining));
    this.hostFields.hidden = joining;
    this.joinFields.hidden = !joining;
    setMenuAction(this.joinButton, joining ? 'Join game' : 'Create room', joining ? 'commands/joinArmy' : 'commands/makeArmy');
    this.status('');
    this.updateInvitation();
  }

  private updateInvitation(): void {
    const invited = Boolean(this.invitation?.invite ?? parseInvitation(this.code.value)?.invite);
    this.passwordRow.hidden = invited;
    this.inviteHint.textContent = invited ? 'Joining with an invite link. No password needed.' :
      'Ask the host for a room code or a private invite link.';
  }

  private defaultTitle(): string {
    return this.name.value.trim() ? `${this.name.value.trim()}’s game` : 'My game';
  }

  private submit(): void {
    const name = this.name.value.trim();
    if (!name) {
      this.status('Enter your name to play.');
      this.name.focus();
      return;
    }
    const invalid = (message: string, field: HTMLInputElement) => { this.status(message); field.focus(); };
    let request: ClientMessage;
    if (this.joining) {
      const entry = this.invitation ?? parseInvitation(this.code.value);
      if (!entry) return invalid('Enter a six-character code or a full invite link.', this.code);
      request = { type: 'join', ...entry, name, supportsCombatRules: true };
      if (!entry.invite && this.password.value) request.password = this.password.value;
    } else {
      const access = this.access.value as Access;
      const capacity = Number(this.capacity.value);
      request = { type: 'create', title: this.title.value.trim() || this.defaultTitle(), name, access, capacity,
        state: { ...onlineState(name, capacity), ...this.combat.values() } };
      if (access === 'password') {
        if (!this.createPassword.value.trim()) return invalid('Choose a password for this room.', this.createPassword);
        request.password = this.createPassword.value;
      }
    }
    try { localStorage.setItem(NAME_KEY, name); } catch { /* No persistence in restricted storage. */ }
    this.status('');
    this.send(request);
  }

  private showListings(rooms: Listing[]): void {
    this.directoryRooms = rooms;
    this.listings.replaceChildren();
    const query = this.search.value.trim().toLowerCase();
    const filtered = rooms.filter(r => {
      if (this.hideFull.checked && r.humans >= r.capacity) return false;
      if (this.filterMap.value !== 'all' && r.map !== this.filterMap.value) return false;
      if (this.filterAccess.value !== 'all' && r.access !== this.filterAccess.value) return false;
      const map = r.map === 'random' ? 'Random map' : MAPS[r.map].name;
      return `${r.title} ${r.code} ${map}`.toLowerCase().includes(query);
    });
    const perPage = 8;
    const last = Math.max(0, Math.ceil(filtered.length / perPage) - 1);
    this.page = Math.min(this.page, last);
    const start = this.page * perPage;
    const visible = filtered.slice(start, start + perPage);
    this.pages.replaceChildren();
    if (!visible.length) {
      const empty = withIcon(el('div', 'rw-online-empty'), 'menu', 'skirmish');
      empty.append(el('strong', '', rooms.length ? 'No matching games' : 'No rooms yet'),
        el('span', '', rooms.length ? 'Try another map or clear the filters.' : 'Host a game or join with an invite link.'));
      this.listings.append(empty);
      return;
    }
    this.count.textContent = `${start + 1}–${start + visible.length} of ${filtered.length} ${filtered.length === 1 ? 'game' : 'games'}`;
    this.pages.append(this.count);
    if (last > 0) {
      const go = (label: string, page: number) => {
        const arrow = label === 'Previous' || label === 'Next';
        const move = () => {
          this.page = page;
          this.listings.scrollTop = 0;
          this.showListings(rooms);
        };
        const control = arrow ? menuAction(label, label === 'Previous' ? 'hud/slower' : 'hud/faster', move) : button(label, move, 'rw-page-number');
        if (arrow) control.title = label;
        control.disabled = page < 0 || page > last;
        if (page === this.page) control.setAttribute('aria-current', 'page');
        this.pages.append(control);
      };
      const first = Math.max(0, Math.min(last - 4, this.page - 2));
      go('Previous', this.page - 1);
      for (let i = first; i <= Math.min(last, first + 4); i++) go(String(i + 1), i);
      go('Next', this.page + 1);
    }
    for (const room of visible) {
      const row = el('div', 'rw-online-listing');
      const info = el('div');
      info.title = room.title;
      const map = room.map === 'random' ? 'Random map' : MAPS[room.map].name;
      info.append(el('strong', '', room.title), el('div', 'rw-online-help', room.code));
      const rules = [];
      if (room.peaceMinutes) rules.push(`${room.peaceMinutes} min peace`);
      if (room.raiders === false) rules.push('No neutral raiders');
      if (rules.length) info.append(el('div', 'rw-online-help', rules.join(' · ')));
      const locked = room.access === 'password';
      const full = room.humans >= room.capacity;
      const action = menuAction(full ? 'Full' : locked ? 'Unlock' : 'Join', full ? 'hud/pop' : locked ? 'menu/quit' : 'commands/joinArmy', () => {
        this.invitation = undefined;
        this.code.value = room.code;
        this.password.value = '';
        this.switchMode(true);
        if (!this.name.value.trim()) this.name.focus();
        else if (locked) this.password.focus();
        else this.submit();
      });
      action.disabled = full;
      action.setAttribute('aria-label', `${action.textContent} ${room.title}`);
      row.append(info, el('span', '', map), el('span', locked ? 'rw-locked' : 'rw-open', locked ? 'Password' : ACCESS_NAME[room.access]),
        el('span', '', `${room.humans} / ${room.capacity}`), action);
      this.listings.append(row);
    }
  }

  private showRoom(room: Room): void {
    this.room = room;
    const host = room.host === this.seat;
    if (!this.setup) {
      this.root.classList.remove('rw-online-directory');
      this.root.replaceChildren(this.header, this.body, this.footer);
      this.setup = new RoomSetup(this.body, this.seat, this.send);
    }
    this.connectionInfo();
    const title = el('h2', 'rw-menu-heading', room.title);
    title.title = room.title;
    const key = el('strong', 'rw-online-code', room.code);
    key.title = 'Room code';
    const lock = host ? menuAction(ACCESS_NAME[room.access], 'hud/settings', () => this.changeAccess(room.access)) :
      el('span', 'rw-online-access', ACCESS_NAME[room.access]);
    if (host) {
      lock.setAttribute('aria-label', 'Change room access');
      lock.title = 'Change the lock or reset your invite link';
    }
    this.header.replaceChildren(title, el('div', 'rw-setup-engraving'), this.network,
      lock, key);
    if (host && this.joinedInvite) {
      const link = `${location.origin}${location.pathname}#join=${room.code}.${this.joinedInvite}`;
      this.header.append(menuAction('Copy invite link', 'menu/loadGame', () => this.copyInvite(link)));
    }
    this.setup.update(room);
    const ready = room.members.find(m => m.seat === this.seat)?.ready ?? false;
    const action = menuAction(host ? 'Start match' : ready ? 'Unready' : 'Ready', host ? 'menu/skirmish' : ready ? 'commands/cancel' : 'hud/check',
      () => this.send(host ? { type: 'start' } : { type: 'ready', ready: !ready }), 'rw-menu-btn-primary');
    const wait = waitingFor(room);
    action.disabled = room.started || (host && Boolean(wait));
    this.status('');
    this.message.textContent = wait || (host ? 'Everyone is ready.' : 'Waiting for the host to start.');
    this.footer.replaceChildren(menuAction('Leave', 'menu/quit', () => this.confirmLeave()), this.message, action);
  }

  private dialog(title: string): HTMLDialogElement {
    const dialog = el('dialog', 'rw-mapprev-dialog rw-online-dialog');
    dialog.setAttribute('aria-label', title);
    dialog.append(el('h3', 'rw-menu-heading', title));
    dialog.addEventListener('close', () => dialog.remove());
    this.root.append(dialog);
    return dialog;
  }

  private confirmLeave(): void {
    const dialog = this.dialog('Leave this room?');
    const actions = el('div', 'rw-menu-actions');
    actions.append(menuAction('Stay', 'menu/resume', () => dialog.close()), menuAction('Leave room', 'menu/quit', this.onBack, 'rw-menu-btn-danger'));
    dialog.append(actions);
    dialog.showModal();
  }

  private changeAccess(current: Access): void {
    const dialog = this.dialog('Room access');
    const options = select<Access>('New access', ['open', 'password', 'invite'], current, key => ACCESS_NAME[key]);
    const password = input('New password', 128, 'password');
    password.autocomplete = 'new-password';
    const lock = field('New password', password);
    const hint = el('span', 'rw-online-help');
    const refresh = () => {
      lock.hidden = options.value !== 'password';
      hint.textContent = ACCESS_INFO[options.value as Access];
    };
    options.addEventListener('change', refresh);
    refresh();
    const actions = el('div', 'rw-menu-actions');
    const apply = () => {
      const access = options.value as Access;
      if (access === 'password' && !password.value.trim()) {
        hint.textContent = 'Enter a new password or reset just the invite link below.';
        password.focus();
        return;
      }
      this.send({ type: 'access', access, password: access === 'password' ? password.value : undefined });
      dialog.close();
    };
    password.addEventListener('keydown', e => { if (e.key === 'Enter') apply(); });
    actions.append(menuAction('Cancel', 'commands/cancel', () => dialog.close()), menuAction('Apply', 'hud/check', apply, 'rw-menu-btn-primary'));
    dialog.append(field('Access', options), lock, hint,
      el('span', 'rw-online-help', 'Applying changes resets the invite link. Players already in the room keep their seats.'));
    if (current !== 'open') {
      dialog.append(menuAction('Reset invite link only', 'commands/repeat', () => {
        this.send({ type: 'rotate' });
        dialog.close();
      }));
    }
    dialog.append(actions);
    dialog.showModal();
  }

  private async copyInvite(url: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(url);
      this.status('');
      this.message.textContent = 'Invite link copied. Share it only with players you trust.';
    } catch {
      if (!this.root.isConnected || !this.room) return;
      const dialog = this.dialog('Copy invite link');
      const copy = input('Invite link', url.length);
      copy.value = url;
      copy.readOnly = true;
      dialog.append(copy, el('span', 'rw-online-help', 'Copy this link and share it only with players you trust.'),
        menuAction('Done', 'hud/check', () => dialog.close()));
      dialog.showModal();
      copy.select();
    }
  }
}
