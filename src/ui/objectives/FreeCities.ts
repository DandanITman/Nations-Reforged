import { TREATIES, treatyProblem, type Policy } from '../../sim/objectives/freeCities';
import { isNeutral } from '../../sim/economy/players';
import { freeCityRoute, idleCaravan, marketOf } from '../../sim/economy/trade';
import { civilTypeId } from '../../sim/economy/skirmish';
import { unitCost, unitType } from '../../sim/economy/training';
import { TRAIN_QUEUE_MAX } from '../../sim/economy/tuning';
import { pendingCaravan, type ProductionQueues } from '../../sim/economy/production';
import type { City, Command, Objective } from '../../sim/types';
import type { World } from '../../sim/World';
import type { Selection } from '../../input/Selection';
import { el, setText } from '../dom';
import { costRow, panelButton, svgSpan, type ActionSet } from '../panelKit';
import { costText } from '../econText';
import { iconOr } from '../iconFiles';
import { resourceIcon } from '../icons';
import { trainBlockReason } from '../trainGrid';
import type { PausedProduction } from '../pausedProduction';

interface Deps {
  world: World;
  selection: Selection;
  humanPlayer: number;
  issue: (cmd: Command) => void;
  production?: PausedProduction;
}

export function freeCityKey(world: World, player: number, o: Objective): string {
  const city = world.getCity(o.city);
  const f = city?.freeCity;
  if (!city || !f) return '';
  return [city.owner, city.ruined, f.protector, f.level, f.embassies.includes(player)].join('/');
}

/** Both the market and the town card dispatch from the actual route origin. */
function caravanButton(parent: HTMLElement, deps: Deps, actions: ActionSet, city: City) {
  const { world, humanPlayer: player } = deps;
  const type = unitType(civilTypeId(world.players[player]!.nation, 'caravan'))!;
  const cost = unitCost(world, player, type);
  const button = panelButton('rw-league-btn rw-caravan');
  const status = el('span', 'rw-caravan-status');
  const labels = el('span', 'rw-caravan-label');
  labels.append(el('strong', '', city.name), status);
  button.append(svgSpan('rw-caravan-icon', resourceIcon(city.freeCity!.specialty)), labels);
  parent.append(button);

  function offer() {
    const queues: ProductionQueues = deps.production?.queues ?? world;
    const route = freeCityRoute(world, player, city.id);
    const from = route && world.getCity(route.from);
    const market = from && marketOf(world, from);
    if (!route || !market) {
      const reason = city.ruined ? 'In ruins' : !isNeutral(world, city.owner) ? 'Annexed' :
        !world.buildings.some(b => b.type === 'market' && b.owner === player && b.state === 'done') ? 'Build a Market' : 'No open route';
      return { status: reason, reason };
    }
    if (route.caravan >= 0) return { status: 'Trading', reason: 'Caravan already trading' };
    const item = pendingCaravan(queues, player, city.id);
    if (item === 'sending') return { status: 'Sending', reason: 'Already dispatched' };
    if (item) {
      if (item.progress >= item.time) return { status: 'Needs room', reason: 'Build houses to release the caravan' };
      const status = item.progress ? 'Training ' + Math.floor(item.progress / item.time * 100) + '%' : 'Queued';
      return { status, reason: 'Caravan already ordered' };
    }
    const idle = idleCaravan(world, player, queues.dispatches);
    const reason = idle ? '' : trainBlockReason(world, market, type, 0, TRAIN_QUEUE_MAX, queues);
    const label = idle ? 'Send' : 'Train';
    const title = label + ' caravan to ' + city.name + '\nFrom ' + from.name + (idle ? ' · Free' : ' · ' + costText(cost)) +
      '\nDelivers ' + city.freeCity!.specialty + ' and wealth';
    return { status: label, reason, title, market };
  }
  const action = actions.add(button, city.name, () => offer().reason, () => {
    const { market } = offer();
    if (market) deps.issue({ kind: 'train', building: market.id, player, typeId: type.id, count: 1, tradeTo: city.id });
  });
  return () => {
    const next = offer();
    actions.retitle(action, next.title ?? city.name);
    button.classList.toggle('trading', next.status === 'Trading');
    setText(status, next.status);
  };
}

function tradeHeading(deps: Deps, label: string) {
  const { world, humanPlayer: player } = deps;
  const type = unitType(civilTypeId(world.players[player]!.nation, 'caravan'))!;
  const head = el('div','rw-trade-title');
  head.append(svgSpan('rw-caravan-icon', iconOr('units', type.id, '')), el('strong', '', label), costRow(unitCost(world, player, type)));
  return head;
}

export function freeCityTreaties(body: HTMLElement, deps: Deps, actions: ActionSet, o: Objective) {
  const { world, humanPlayer: player } = deps;
  const c = world.getCity(o.city);
  const f = c?.freeCity;
  if (!c || !f) return;
  const persian = world.players[player]?.nation === 'persians';
  const panel = el('div','rw-bsection rw-league');
  panel.append(el('div', 'rw-bsection-head', f.specialty + ' trade · Lv ' + f.level));
  const neutral = isNeutral(world, c.owner);
  if (neutral) panel.append(tradeHeading(deps, 'Caravan'));
  const patch = neutral ? caravanButton(panel, deps, actions, c) : undefined;
  const rate = Math.round((persian ? f.protector === player ? 90 : 60 : 25) * (1 + .15 * (f.level - 1)));
  const bonus = f.embassies.includes(player) ? 12 : 6;
  const info = el('span', 'rw-league-hint', c.ruined ? 'In ruins' : neutral ?
    '~' + rate + ' wealth/min · ' + bonus + ' ' + f.specialty + '/trip' :
    c.owner === player ? 'Annexed · +40 wealth/min' : 'Annexed');
  panel.append(info);
  body.append(panel);
  if (!persian) return patch;
  const options: Policy[] = neutral ? ['embassy','protect','develop'] : c.owner === player ? ['liberate'] : [];
  if (!options.length) return patch;
  const treaties = el('div', 'rw-bsection rw-treaties');
  treaties.append(el('div', 'rw-bsection-head', 'Diplomacy'));
  body.append(treaties);
  for (const policy of options) {
    const t = TREATIES[policy];
    const paid = policy === 'embassy' && f.embassies.includes(player) || policy === 'protect' && f.protector === player;
    const button = panelButton('rw-league-btn rw-treaty', t.name + (paid ? ' ✓' : ''));
    if (!paid && policy !== 'liberate') {
      button.append(costRow(t.cost));
      button.setAttribute('aria-description', costText(t.cost));
    }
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
    treaties.append(button);
  }
  return patch;
}

/** Accessible from every market, even when the holder changes. */
export function tradeDirectory(body: HTMLElement, deps: Deps, actions: ActionSet): (() => void) | null {
  const { world } = deps;
  const rows: Array<() => void> = [];
  const group = el('div', 'rw-bsection rw-trade');
  const grid = el('div', 'rw-trade-grid');
  for (const o of world.objectives) {
    const city = world.getCity(o.city);
    if (!city?.freeCity) continue;
    const row = el('div', 'rw-trade-town');
    rows.push(caravanButton(row, deps, actions, city));
    const inspect = panelButton('rw-league-btn rw-trade-number', String(rows.length));
    inspect.title = 'View ' + city.name + ' · ' + city.freeCity.specialty + ' and diplomacy';
    inspect.setAttribute('aria-label', 'View ' + city.name);
    inspect.addEventListener('click', () => deps.selection.selectObjective(o.id));
    row.append(inspect);
    grid.append(row);
  }
  if (!rows.length) return null;
  group.append(tradeHeading(deps, 'Free Cities'), grid);
  body.append(group);
  return () => { for (const patch of rows) patch(); };
}
