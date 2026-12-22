import './factions.css';
import { introductions } from '../data/legacy';
import { HORIZON, isExpansion, NATIONS, type NationId } from '../data/nations';
import { STARTS } from '../data/starts';
import { el, labelIcon } from '../ui/dom';
import { NATION_ORDER } from './lobby';

const focus: Record<NationId, string> = {
  england: 'Moated Square Forts', japan: 'Stealth and speed', egypt: 'Chariots and Nile harvests', rome: 'Veteran legions',
  inca: 'Simple army · Terraced farms', mexica: 'Warrior societies', mongols: 'Migrating settlements',
  haudenosaunee: 'Simple army · Woodland villages', khmer: 'Elephants and temple estates',
  byzantines: 'Connected city districts', kievan_rus: 'Cityforts and Cossacks',
  chinese: 'The Great Wall', persians: 'Free City trade',
};

/** A native modal keeps the choice list above the scrolling lobby and traps focus. */
export function factionPicker(current: NationId, player: number, onPick: (id: NationId) => void): HTMLElement {
  const root = el('div', 'rw-faction-picker');
  const trigger = el('button', 'rw-setup-nation');
  trigger.type = 'button';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-label', 'Player ' + player + ' nation, ' + NATIONS[current].name);
  trigger.title = NATIONS[current].name + ' · ' + focus[current] + '\nStart: ' + STARTS[current].short;
  const crest = labelIcon('nations', current, 'rw-setup-crest');
  if (crest) trigger.append(crest);
  trigger.append(el('span', 'rw-setup-nation-name', NATIONS[current].name), el('i', '', '▾'));
  const panel = document.createElement('dialog');
  panel.className = 'rw-faction-dialog';
  panel.setAttribute('aria-label', 'Choose a civilization for player ' + player);
  const head = el('div', 'rw-faction-head');
  const close = el('button', '', '×');
  close.type = 'button';
  close.ariaLabel = 'Close';
  head.append(el('strong', '', 'Choose a civilization'), el('span', '', 'Player ' + player), close);
  const list = el('div', 'rw-faction-list');
  const choices = NATION_ORDER.map(id => {
    const button = el('button', 'rw-faction-choice');
    button.type = 'button';
    button.dataset.nation = id;
    button.setAttribute('aria-pressed', String(current === id));
    const detail = el('span', 'rw-faction-copy');
    detail.append(el('strong', '', NATIONS[id].name), el('small', '', focus[id]));
    const icon = labelIcon('nations', id, 'rw-faction-image');
    if (icon) button.append(icon);
    button.append(detail);
    button.title = (isExpansion(id) ? introductions[id] + '\n' + HORIZON[id].help + '\n' + HORIZON[id].hero + ' · ' + HORIZON[id].elite + '\n' : '') + 'Start: ' + STARTS[id].short;
    button.onclick = () => {
      panel.close();
      if (id !== current) onPick(id);
    };
    list.append(button);
    return button;
  });
  panel.append(head, list);
  trigger.onclick = () => {
    panel.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    choices[NATION_ORDER.indexOf(current)]?.focus();
  };
  close.onclick = () => panel.close();
  panel.onclose = () => trigger.setAttribute('aria-expanded', 'false');
  panel.onclick = e => { if (e.target === panel) panel.close(); };
  panel.onkeydown = e => {
    const index = choices.indexOf(document.activeElement as HTMLButtonElement);
    const cols = getComputedStyle(list).gridTemplateColumns.split(' ').length;
    const moves: Record<string, number> = { ArrowDown: cols, ArrowUp: -cols, ArrowLeft: -1, ArrowRight: 1, Home: -index, End: choices.length - index - 1 };
    if (Object.hasOwn(moves, e.key)) {
      e.preventDefault();
      choices[Math.max(0, Math.min(choices.length - 1, index + moves[e.key]!))]?.focus();
    }
  };
  root.append(trigger, panel);
  return root;
}
