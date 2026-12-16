import { packProblem } from '../sim/nations/migration';
import { grassLeft, grazingYield } from '../sim/nations/pasture';
import type { Building, Command } from '../sim/types';
import type { World } from '../sim/World';
import { el, setText } from './dom';
import { bar, panelButton, type ActionSet } from './panelKit';

export function campPanel(
  parent: HTMLElement, world: World, hall: Building, actions: ActionSet, issue: (cmd:Command) => void,
): (() => void) | null {
  const city = world.getCity(hall.city);
  if (!city || world.players[hall.owner]?.nation !== 'mongols') return null;
  const box = el('div','rw-bsection rw-league');
  const text = el('span','rw-league-hint');
  if (hall.type === 'farm') {
    const fill = bar('rw-pbar-hp');
    box.append(el('div','rw-bsection-head','Grazing'), fill.root, text,
      el('span','rw-league-hint','One herder lets grass regrow. Move the camp to find fresh pasture.'));
    parent.append(box);
    return () => {
      const grass = grassLeft(world,hall);
      fill.fill.style.width = Math.round(100*grass) + '%';
      setText(text, Math.round(100*grass) + '% grass · ' + Math.round(100*grazingYield(grass)) + '% yield');
    };
  }
  if (hall.type !== 'town_hall' || city.freeCity) return null;
  const move = panelButton('rw-league-btn', 'Pack and move');
  const seasonal = panelButton('rw-league-btn', 'Seasonal migration');
  box.append(el('div', 'rw-bsection-head', 'Migrate camp'), text, move, seasonal);
  parent.prepend(box);
  const why = () => packProblem(world,hall.owner,city);
  const run = (repeat:boolean) => issue({ kind:'moveCamp', player:hall.owner, city:city.id, seasonal:repeat });
  actions.add(move,
    'Move the camp and its people to the rally flag. Mines, woodcutters and standalone forts stay behind. If the caravan is lost, the damaged camp returns home.',
    why, () => run(false));
  const cycle = actions.add(seasonal,
    'Migrate now and alternate between the two camps every five minutes.', () => city.seasonalCamp ? '' : why(), () => run(true));
  return () => {
    const active = !!city.seasonalCamp;
    const flag = active ? city.seasonalCamp : hall.rally;
    const where = flag ? Math.round(Math.hypot(flag.x-hall.x,flag.z-hall.z)) + ' m away' : 'No destination';
    setText(text, active ? 'Seasonal camp · ' + where + '. Return in ' +
      Math.max(0,Math.ceil((city.campReadyAt ?? 0)-world.time)) + ' s.' : 'Right-click open ground to set the rally flag. ' + where + '.');
    setText(seasonal, active ? 'Stop seasonal migration' : 'Seasonal migration');
    actions.retitle(cycle, active ? 'Keep the camp here.' : 'Migrate now and alternate between the two camps every five minutes.');
  };
}
