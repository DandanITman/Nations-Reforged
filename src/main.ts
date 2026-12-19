// Boot (docs/TECH.md section 28.1): load the settings, then open the main menu. Dev shortcuts skip it:
// ?battle=1 (the milestone 2 battle sandbox) and ?skirmish=1 (a default skirmish against 1 AI).
// ?seed=123 sets the seed and ?debug=1 the debug overlay. ?replaycheck=1 checks now and then that the
// running match replays true (TECH 17; window.replayCheck() checks at once). window.game is the match
// being played.

import './ui/styles.css';
import './menu/menu.css';
import './menu/skirmish.css';
import './ui/imperial.css';
import './ui/buildingDock.css';
import './ui/objectives/cityDock.css';
import './ui/armyDock.css';
import './menu/squareActions.css';
import { App } from './game/App';
import { buildOptions, defaultLobby, parseSeed, randomSeed } from './menu/lobby';
import { loadSettings } from './settings/settings';

loadSettings();

const params = new URLSearchParams(location.search);
const seed = parseSeed(params.get('seed') ?? '') ?? undefined;
const debug = params.get('debug') === '1';
const replayCheck = import.meta.env.DEV && params.get('replaycheck') === '1';

// No browser context menu anywhere in the game (right click is the order button).
document.addEventListener('contextmenu', (e) => e.preventDefault());

const host = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (found !== null) return found;
  const made = document.createElement('div');
  made.id = id;
  document.getElementById('app')!.append(made);
  return made;
};

const app = new App({ app: host('app'), ui: host('ui'), menu: host('menu') }, debug, { replayCheck, initialSeed: seed });
if (params.get('battle') === '1') app.startGame({ seed: seed ?? randomSeed(), debug, mode: 'battle' });
else if (params.get('skirmish') === '1') app.startGame(buildOptions(defaultLobby(seed), debug));
else app.showMenu();

// Handy for debugging in the browser console (window.game is kept up to date by the app).
(window as unknown as { app: App }).app = app;
