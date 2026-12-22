// Painted icon wiring of the HUD, menus and empire screens (play-test icon wiring 2026-10-29, builder B2):
// each place picks its PNG from src/assets/icons (import.meta.glob finds the real files in vitest), keeps
// its text label, and the match result names how it was won.

import { describe, expect, it, vi } from 'vitest';
import { world } from './armyFixtures';
import { asHtml, FakeEl, installFakeDom } from './fakeDom';

installFakeDom();
// The setup screen and the menus look up child inputs by tag, and listen on the window.
const plainQuery = FakeEl.prototype.querySelector;
FakeEl.prototype.querySelector = function (this: FakeEl, sel: string): FakeEl | null {
  if (/^[a-z]+$/.test(sel)) return this.all().find((e) => e.tagName === sel.toUpperCase()) ?? null;
  return plainQuery.call(this, sel);
};
(globalThis as unknown as { window: unknown }).window = {
  addEventListener() {},
  removeEventListener() {},
  devicePixelRatio: 1,
};

const { TimeControls } = await import('../../src/game/TimeControls');
const { IdleButton } = await import('../../src/ui/IdleButton');
const { GovernorPanel } = await import('../../src/ui/GovernorPanel');
const { TopBar } = await import('../../src/ui/TopBar');
const { OutcomeOverlay } = await import('../../src/ui/OutcomeOverlay');
const { victoryKind, outcomeOf } = await import('../../src/ui/outcomeText');
const { CLOSE_ICON } = await import('../../src/ui/dom');
const { GameMenu } = await import('../../src/menu/GameMenu');
const { MainMenu } = await import('../../src/menu/MainMenu');
const { SkirmishSetup } = await import('../../src/menu/SkirmishSetup');
const { defaultLobby } = await import('../../src/menu/lobby');
const { summarize } = await import('../../src/game/summary');
const { PostMatch } = await import('../../src/menu/PostMatch');
const { tutorialMenu } = await import('../../src/tutorial/menu');
const { TUTORIAL_SPECS } = await import('../../src/tutorial/defs');

/** The painted icon `category/id` in some HTML (Vite's URL keeps the folder and file name). */
const painted = (html: string, category: string, id: string): boolean =>
  html.includes('rw-picon') && html.includes(`${category}/${id}.webp`);

/** The painted icon of a label (its rw-licon child). */
const iconOf = (e: FakeEl): string => e.children.find((c) => c.className.split(' ').includes('rw-licon'))?.innerHTML ?? '';

/** A button by its label. */
const byText = (root: FakeEl, text: string): FakeEl => {
  const b = root.all().find((e) => e.tagName === 'BUTTON' && e.textContent === text);
  if (b === undefined) throw new Error(`no button "${text}"`);
  return b;
};

describe('HUD painted icons', () => {
  it('places mouse lock beside the menu and swaps pause to play while paused', () => {
    const parent = new FakeEl('div');
    const tc = new TimeControls(asHtml(parent), { togglePause() {}, stepSpeed() {}, openMenu() {} });
    const [menu, lock, pause, slower, faster] = parent.find('rw-time-btn');
    expect(painted(menu!.innerHTML, 'hud', 'menu')).toBe(true);
    expect(lock).toBe(tc.mouseLock);
    expect(lock!.title).toContain('F8');
    expect(lock!.innerHTML).toContain('<svg');
    const [pauseIcon, playIcon] = parent.find('rw-time-icon');
    expect(painted(pauseIcon!.innerHTML, 'hud', 'pause')).toBe(true);
    expect(painted(slower!.innerHTML, 'hud', 'slower')).toBe(true);
    expect(painted(faster!.innerHTML, 'hud', 'faster')).toBe(true);
    tc.sync({ paused: true, speed: 1 } as never);
    expect(painted(playIcon!.innerHTML, 'hud', 'play')).toBe(true);
    expect([pauseIcon!.hidden, playIcon!.hidden]).toEqual([true, false]);
  });

  it('the idle citizen button shows hud/idleCitizen', () => {
    const parent = new FakeEl('div');
    new IdleButton(asHtml(parent), { world: world(), humanPlayer: 0, next() {} });
    expect(painted(parent.find('rw-ibtn-ico')[0]!.innerHTML, 'hud', 'idleCitizen')).toBe(true);
  });

  it('the governor panel shows a focus icon on each button and the painted close', () => {
    const parent = new FakeEl('div');
    new GovernorPanel(asHtml(parent), { player: 0, issue() {}, close() {} });
    const foci = parent.find('rw-gov-focus');
    expect(foci.map((b) => b.textContent)).toEqual(['Boom', 'Military', 'Balanced', 'Custom', 'Off']);
    ['boom', 'military', 'balanced', 'custom', 'off'].forEach((f, i) => expect(painted(iconOf(foci[i]!), 'governor', f)).toBe(true));
    expect(painted(parent.find('rw-x')[0]!.innerHTML, 'hud', 'close')).toBe(true);
    expect(painted(CLOSE_ICON, 'hud', 'close')).toBe(true);
  });

  it('counts truce seconds up to expiry alongside the normal clock', () => {
    const parent = new FakeEl('div');
    const bar = new TopBar(asHtml(parent));
    const peace = parent.find('rw-peace')[0]!;
    bar.setTime(0);
    expect(peace.hidden).toBe(true);
    bar.setTime(0, 300);
    expect(peace.textContent).toBe('Peace 05:00');
    bar.setTime(240.1, 59.9);
    expect(peace.classList.contains('ending')).toBe(true);
    expect(peace.textContent).toBe('Peace 01:00');
    bar.setTime(299.95, .05);
    expect(peace.textContent).toBe('Peace 00:01');
    bar.setTime(300);
    expect(peace.hidden).toBe(true);
    expect(parent.find('rw-clock')[0]!.textContent).toContain('05:00');
  });

  it('the top bar shows the age icon beside the age name and follows the player age', () => {
    const parent = new FakeEl('div');
    const bar = new TopBar(asHtml(parent));
    const age = parent.find('rw-age')[0]!;
    const icon = age.find('rw-age-ico')[0]!;
    expect(age.textContent).toBe('Ancient Age');
    expect(painted(icon.innerHTML, 'ages', 'age_1')).toBe(true);
    const w = world();
    const ps = w.player(0);
    ps.age = 3;
    bar.update(ps, 'Medieval Age');
    expect(age.textContent).toBe('Medieval Age');
    expect(painted(icon.innerHTML, 'ages', 'age_3')).toBe(true);
    expect(icon.hidden).toBe(false);
  });
});

describe('how a match was won', () => {
  it('names a relic or wonder countdown that ran out, else conquest, and the overlay shows its icon', () => {
    const w = world();
    expect(victoryKind(w)).toBeNull();
    w.outcome = { winner: 0, time: 900 };
    expect(victoryKind(w)).toBe('conquest');
    // A countdown of the loser, or one still running at the outcome, does not count.
    w.countdowns.push({ kind: 'wonder', player: 1, endsAt: 880, building: 5 });
    w.countdowns.push({ kind: 'relic', player: 0, endsAt: 950, building: -1 });
    expect(victoryKind(w)).toBe('conquest');
    w.countdowns.push({ kind: 'relic', player: 0, endsAt: 900, building: -1 });
    expect(victoryKind(w)).toBe('relic');
    const view = outcomeOf(w, 0, 0)!;
    expect(view.how).toBe('relic');
    expect(view.sub).toBe('Your side held every relic to the end of the countdown.');

    const parent = new FakeEl('div');
    const overlay = new OutcomeOverlay(asHtml(parent), { world: w, humanPlayer: 0, actions: { postMatch() {}, mainMenu() {} } });
    overlay.update();
    const title = parent.find('rw-outcome-title')[0]!;
    expect(title.textContent).toBe('Victory');
    expect(painted(title.find('rw-outcome-icon')[0]!.innerHTML, 'victory', 'relic')).toBe(true);
    expect(painted(iconOf(byText(parent, 'Post-match')), 'menu', 'postMatch')).toBe(true);
    expect(painted(iconOf(byText(parent, 'Main Menu')), 'menu', 'mainMenu')).toBe(true);
    expect(painted(iconOf(byText(parent, 'Close')), 'hud', 'close')).toBe(true);
  });

  it('a player whose own capital fell lost by conquest', () => {
    const w = world();
    w.player(0).defeated = true;
    expect(outcomeOf(w, 0, 10)!.how).toBe('conquest');
  });
});

describe('menu painted icons', () => {
  it('opens the hosted lobby in a separate tab on embedded builds', () => {
    const url = 'https://dandanitman.github.io/Nations-Reforged/?multiplayer=1';
    vi.stubEnv('VITE_MULTIPLAYER_PAGE', url);
    try {
      const root = new FakeEl('div');
      new MainMenu(asHtml(root), () => undefined);
      expect(root.find('rw-menu-list')[0].children[1]).toMatchObject({
        tagName: 'A', href: url, target: '_blank', rel: 'noopener noreferrer',
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('opens the community invite from the home footer without replacing the game', () => {
    const root = new FakeEl('div');
    new MainMenu(asHtml(root), () => undefined);
    const [home] = root.find('rw-menu-home');
    const [footer] = home.find('rw-menu-links');
    expect(footer.children[0]).toMatchObject({
      tagName: 'A', textContent: 'Join Our Discord', href: 'https://discord.gg/xBcv72CBAM',
      target: '_blank', rel: 'noopener noreferrer',
    });
    expect(footer.children[1].textContent).toBe('Credits and licenses');
  });

  it('the main menu buttons keep their labels and show their icons', () => {
    const root = new FakeEl('div');
    new MainMenu(asHtml(root), () => undefined);
    for (const [label, cat, id] of [
      ['Skirmish', 'menu', 'skirmish'],
      ['Multiplayer', 'hud', 'pop'],
      ['Tutorial', 'menu', 'tutorial'],
      ['Load Game', 'menu', 'loadGame'],
      ['Settings', 'hud', 'settings'],
      ['Return to title', 'menu', 'quit'],
    ] as const) {
      const b = byText(root, label);
      expect(painted(iconOf(b), cat, id)).toBe(true);
      expect(b.classList.contains('rw-has-licon')).toBe(true);
    }
  });

  it('the game menu buttons show their icons, and the confirm button keeps its icon when relabelled', () => {
    const parent = new FakeEl('div');
    const menu = new GameMenu(asHtml(parent), {
      onClose() {},
      onSurrender() {},
      onQuit() {},
      onPostMatch() {},
      surrenderBlock: () => '',
      matchOver: () => false,
      saveBlock: () => '',
      saveName: () => 'Save',
      onSave: () => Promise.resolve(),
      onLoad: () => Promise.resolve(''),
    });
    for (const [label, cat, id] of [
      ['Resume', 'menu', 'resume'],
      ['Post-match', 'menu', 'postMatch'],
      ['Settings', 'hud', 'settings'],
      ['Save Game', 'menu', 'saveGame'],
      ['Load Game', 'menu', 'loadGame'],
      ['Surrender', 'menu', 'surrender'],
      ['Quit to Menu', 'menu', 'quit'],
    ] as const) {
      expect(painted(iconOf(byText(parent, label)), cat, id)).toBe(true);
    }
    (menu as unknown as { show(v: string): void }).show('quit');
    const yes = parent.find('rw-confirm')[0]!.find('rw-menu-btn-danger')[0]!;
    expect(yes.textContent).toBe('Quit to Menu');
    expect(painted(iconOf(yes), 'menu', 'quit')).toBe(true);
    (menu as unknown as { show(v: string): void }).show('surrender');
    expect(yes.textContent).toBe('Surrender');
    expect(painted(iconOf(yes), 'menu', 'surrender')).toBe(true);
  });

  it('the skirmish setup shows nation crests, the victory icons, the dice and the remove icon', () => {
    const parent = new FakeEl('div');
    const lobby = defaultLobby();
    new SkirmishSetup(asHtml(parent), lobby, { onBack() {}, onStart() {}, debug: false });
    const crests = parent.find('rw-setup-crest');
    expect(crests.length).toBe(lobby.players.length);
    lobby.players.forEach((p, i) => expect(painted(crests[i]!.innerHTML, 'nations', p.nation)).toBe(true));
    const wins = parent.find('rw-setup-win-ico').map((e) => e.innerHTML);
    expect(painted(wins[0]!, 'victory', 'conquest')).toBe(true);
    expect(painted(wins[1]!, 'victory', 'relic')).toBe(true);
    expect(painted(wins[2]!, 'victory', 'wonder')).toBe(true);
    expect(painted(parent.find('rw-dice')[0]!.innerHTML, 'hud', 'dice')).toBe(true);
    expect(painted(parent.find('rw-setup-remove')[0]!.innerHTML, 'hud', 'removePlayer')).toBe(true);
  });

  it('the post-match screen shows the result icon, crests, age icons and the button icons', () => {
    const w = world();
    w.outcome = { winner: 0, time: 600 };
    const s = summarize(w, {} as never, 0);
    expect(s.how).toBe('conquest');
    const parent = new FakeEl('div');
    new PostMatch(asHtml(parent), s, { onMenu() {}, onRematch() {} });
    expect(painted(iconOf(parent.find('rw-postmatch-title')[0]!), 'victory', 'conquest')).toBe(true);
    const cells = parent.find('rw-pm-cell');
    const nation = s.players[0]!.info.nation;
    expect(cells.some((c) => painted(iconOf(c), 'nations', nation))).toBe(true);
    expect(cells.some((c) => painted(iconOf(c), 'ages', `age_${s.players[0]!.age}`))).toBe(true);
    expect(painted(iconOf(byText(parent, 'Main Menu')), 'menu', 'mainMenu')).toBe(true);
    expect(painted(iconOf(byText(parent, 'Rematch')), 'menu', 'rematch')).toBe(true);
  });

  it('the tutorial list marks a finished lesson with hud/check', () => {
    (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: () => JSON.stringify([TUTORIAL_SPECS[0]!.id]) };
    const host = new FakeEl('div');
    tutorialMenu(asHtml(host), () => undefined);
    expect(painted(host.find('rw-tutmenu-done')[0]!.innerHTML, 'hud', 'check')).toBe(true);
    delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
  });
});
