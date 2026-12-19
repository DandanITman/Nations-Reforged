import { packProblem } from '../sim/nations/migration';
import { grassLeft, grazingYield } from '../sim/nations/pasture';
import type { Building, Command } from '../sim/types';
import type { World } from '../sim/World';
import { el, setText } from './dom';
import { iconOr } from './iconFiles';
import { bar, panelButton, svgSpan, type ActionSet } from './panelKit';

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
  const move = panelButton('rw-ibtn rw-ptile');
  move.setAttribute('aria-label', 'Pack and move');
  move.append(svgSpan('rw-ibtn-ico', iconOr('skills', 'strikeCamp', '')));
  const seasonal = panelButton('rw-ibtn rw-ptile');
  seasonal.append(svgSpan('rw-ibtn-ico', iconOr('commands', 'repeat', '')));
  const options = el('div', 'rw-prow');
  options.append(move, seasonal);
  const detail = el('span','rw-league-hint');
  box.append(el('div', 'rw-bsection-head', 'Migrate'), options, text, detail);
  parent.append(box);
  const why = () => packProblem(world,hall.owner,city);
  const run = (repeat:boolean) => issue({ kind:'moveCamp', player:hall.owner, city:city.id, seasonal:repeat });
  actions.add(move,
    'Right-click to set a rally flag. Green means the whole camp can move there. Red means the move is blocked. Mines, woodcutters and standalone forts stay behind. If the caravan is lost, the damaged camp returns home.',
    why, () => run(false));
  const cycle = actions.add(seasonal,
    'Migrate now and alternate between the two camps every five minutes.', () => city.seasonalCamp ? '' : why(), () => run(true));
  return () => {
    const active = !!city.seasonalCamp;
    const flag = active ? city.seasonalCamp : hall.rally;
    const where = flag ? Math.round(Math.hypot(flag.x-hall.x,flag.z-hall.z)) + ' m' : 'Right-click to set flag';
    const reason = why();
    const marked = !!flag && !active;
    text.classList.toggle('camp-ready', marked && !reason);
    text.classList.toggle('camp-blocked', marked && !!reason);
    detail.hidden = !marked || !reason;
    setText(detail, marked ? reason : '');
    setText(text, active ? 'Seasonal camp · ' + where + '. Return in ' +
      Math.max(0,Math.ceil((city.campReadyAt ?? 0)-world.time)) + ' s.' :
      (marked ? (reason ? 'Blocked · ' : 'Ready · ') : '') + where);
    seasonal.setAttribute('aria-label', active ? 'Stop seasonal migration' : 'Seasonal migration');
    seasonal.setAttribute('aria-pressed', String(active));
    actions.retitle(cycle, active ? 'Keep the camp here.' : 'Migrate now and alternate between the two camps every five minutes.');
  };
}
