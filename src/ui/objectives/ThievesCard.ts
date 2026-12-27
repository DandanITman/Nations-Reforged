// The thieves' camp part of the objective card (play-test round 17): the three prizes for the player who
// beat them, or the price a trader nation may pay them to go. Each choice is a button with what it gives
// on the line under it. ObjectiveCard builds the rest of the card.

import { THIEF_PRIZES, THIEVES, type ThiefPrize } from '../../data/objectives';
import { getUnitType } from '../../data/units';
import { PANEL_KEYS, keyLabel, type HotkeyAction } from '../../input/UiState';
import { cartOf, paysThieves, thievesOffer } from '../../sim/objectives';
import type { Command, Objective } from '../../sim/types';
import type { World } from '../../sim/World';
import { el } from '../dom';
import { costText } from '../econText';
import { iconOr } from '../iconFiles';
import { captionedButton, costRow, type ActionSet } from '../panelKit';
import { objectiveIcon } from './objectiveIcons';
import { clockText } from './objectiveText';

type Choice = ThiefPrize | 'pay';

const NAMES: Record<Choice, string> = { cart: 'Keep the cart', join: 'Take them in', enemy: 'Rob your enemy', pay: 'Pay them to go' };

/** What a choice does, in one short line. */
export function choiceText(world: World, player: number, o: Objective, choice: Choice): string {
  switch (choice) {
    case 'cart':
      return `It rolls to your town with ${costText(cartOf(world, player))}.`;
    case 'join': {
      const t = getUnitType(o.unit);
      return `${t.squadSize} ${t.name.toLowerCase()} fight for you.`;
    }
    case 'enemy':
      return `See the nearest enemy town for ${THIEVES.showTime} s. They steal ${THIEVES.rob} wealth from their caravans.`;
    case 'pay':
      return 'No fight. Then you pick a prize.';
  }
}

/** The choices `player` sees now: the prizes once the camp is his, the price for a trader before that. */
export const choicesOf = (world: World, player: number, o: Objective): readonly Choice[] =>
  o.used ? [] : o.owner === player ? THIEF_PRIZES : world.players[o.owner]?.neutral === true && paysThieves(world, player) ? ['pay'] : [];

/** "They leave in 4:10", "Choose within 1:52". */
export function thievesClock(world: World, player: number, o: Objective): string {
  if (o.used) return 'Gone';
  if (o.owner === player) return `Choose within ${clockText(o.timer)}`;
  return world.players[o.owner]?.neutral === true ? (o.timer > 0 ? `They leave in ${clockText(o.timer)}` : 'They leave now') : 'Beaten by another player';
}

export function thievesActions(
  deps: { world: World; humanPlayer: number; issue: (cmd: Command) => void },
  actions: ActionSet,
  hotkeys: Map<string, HotkeyAction>,
  o: Objective,
): HTMLDivElement | null {
  const { world, humanPlayer: player } = deps;
  const choices = choicesOf(world, player, o);
  if (choices.length === 0) return null;
  const icons: Record<Choice, string> = {
    cart: iconOr('units', 'en_caravan', objectiveIcon(o.kind)),
    join: iconOr('units', o.unit, objectiveIcon(o.kind)),
    enemy: iconOr('orders', 'raid', objectiveIcon(o.kind)),
    pay: iconOr('notes', 'bribed', objectiveIcon(o.kind)),
  };
  const side = el('div', 'rw-bside rw-thieves');
  side.append(el('div', 'rw-bsection-head', choices.length > 1 ? 'Pick one prize' : 'Or'));
  const row = el('div', 'rw-thieves-row');
  choices.forEach((choice, i) => {
    const code = PANEL_KEYS[i]!;
    const command = captionedButton('rw-obj-btn', icons[choice], NAMES[choice], keyLabel(code));
    const text = choiceText(world, player, o, choice);
    if (choice === 'cart') command.caption.append(costRow(cartOf(world, player)));
    else command.caption.append(...(choice === 'pay' ? [costRow(THIEVES.pay)] : []), el('span', 'rw-binfo-hint', text));
    const action = actions.add(command.root, `${NAMES[choice]}\n${text}`, () => thievesOffer(world, player, o.id, choice) ?? '', () =>
      deps.issue({ kind: 'thieves', player, objective: o.id, choice }),
    );
    hotkeys.set(code, (shift) => actions.press(action, shift));
    row.append(command.label);
  });
  side.append(row);
  return side;
}
