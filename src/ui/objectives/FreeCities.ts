import { TREATIES, treatyProblem, type Policy } from '../../sim/objectives/freeCities';
import { isNeutral } from '../../sim/economy/players';
import type { City, Command, Objective } from '../../sim/types';
import type { World } from '../../sim/World';
import type { Selection } from '../../input/Selection';
import { el, setText } from '../dom';
import { panelButton, type ActionSet } from '../panelKit';

interface Deps {
  world: World;
  selection: Selection;
  humanPlayer: number;
  issue: (cmd: Command) => void;
}

function routeText(world: World, player: number, c: City): string {
  if (c.ruined) return 'In ruins';
  if (!isNeutral(world, c.owner)) return c.owner === player ? 'Annexed · +40 wealth/min' : 'Annexed';
  const route = world.routes.find(r => r.to === c.id && r.owner === player);
  if (!route) return 'Needs an open market route';
  return route.caravan < 0 ? 'Train a caravan' : 'Trading';
}

export function freeCityKey(world: World, player: number, o: Objective): string {
  const city = world.getCity(o.city);
  const f = city?.freeCity;
  if (!city || !f) return '';
  return [city.owner, f.protector, f.level, f.embassies.includes(player), routeText(world, player, city)].join('/');
}

export function freeCityTreaties(body: HTMLElement, deps: Deps, actions: ActionSet, o: Objective): void {
  const { world, humanPlayer: player } = deps;
  const c = world.getCity(o.city);
  const f = c?.freeCity;
  if (!c || !f) return;
  const persian = world.players[player]?.nation === 'persians';
  const panel = el('div','rw-bsection rw-league');
  panel.append(el('div','rw-bsection-head', 'Free City · ' + f.specialty + ' · ' + f.level));
  const neutral = isNeutral(world, c.owner);
  const rate = Math.round((persian ? f.protector === player ? 90 : 60 : 25) * (1 + .15 * (f.level - 1)));
  const bonus = f.embassies.includes(player) ? 12 : 6;
  const info = el('span','rw-league-hint', routeText(world, player, c) +
    (neutral ? ' · ~' + rate + ' wealth/min. Each delivery brings ' + bonus + ' ' + f.specialty + '.' : ''));
  panel.append(info);
  body.append(panel);
  if (!persian) return;
  const options: Policy[] = neutral ? ['embassy','protect','develop'] : c.owner === player ? ['liberate'] : [];
  for (const policy of options) {
    const t = TREATIES[policy];
    const paid = policy === 'embassy' && f.embassies.includes(player) || policy === 'protect' && f.protector === player;
    const cost = Object.entries(t.cost).map(([res, n]) => n + ' ' + res).join(', ');
    const button = panelButton('rw-league-btn', t.name + (paid ? ' ✓' : cost ? ' · ' + cost : ''));
    const confirm = policy === 'liberate';
    let armed = false;
    actions.add(button, t.help, () => treatyProblem(world, player, c, policy), () => {
      if (confirm && !armed) {
        button.textContent = 'Confirm liberation';
        armed = true;
        return;
      }
      deps.issue({ kind: 'freeCity', player, objective: o.id, policy });
    });
    panel.append(button);
  }
}

/** Accessible from every market, even when the holder changes. */
export function tradeDirectory(body: HTMLElement, deps: Deps): (() => void) | null {
  const { world, humanPlayer: player } = deps;
  const rows: Array<{ button: HTMLButtonElement; city: City }> = [];
  const group = el('div', 'rw-bsection rw-league');
  group.append(el('div','rw-bsection-head','Free Cities'));
  for (const o of world.objectives) {
    const city = world.getCity(o.city);
    if (!city?.freeCity) continue;
    const button = panelButton('rw-league-btn');
    button.title = 'Select ' + city.name + ' for trade and diplomacy. Caravans take free routes automatically.';
    button.addEventListener('click', () => deps.selection.selectObjective(o.id));
    group.append(button);
    rows.push({ button, city });
  }
  if (!rows.length) return null;
  body.append(group);
  return () => {
    for (const { button, city } of rows) setText(button, city.name + ' · ' + routeText(world, player, city));
  };
}
