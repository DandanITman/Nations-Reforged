import type { Building } from '../sim/types';
import { traditionChoices, traditionInfo, traditionProblem } from '../sim/nations/traditions';
import { missing, notEnough } from '../sim/economy/players';
import type { BuildingPanelDeps } from './BuildingPanel';
import { districtTile } from './districtProjects';
import { el, setText } from './dom';
import type { ActionSet } from './panelKit';

// Buying a wing or appointing an official rebuilds the panel. Keep the
// selected building on the same page as long as it has choices there.
const pages = new WeakMap<Building,number>();

export function traditionPanel(body:HTMLElement, deps:BuildingPanelDeps, b:Building, actions:ActionSet) {
  const {world, humanPlayer, issue} = deps;
  const choices = traditionChoices(world,b);
  if (!choices.length && !traditionInfo(world,b)) return null;
  const section = el('div','rw-bsection rw-projects rw-traditions');
  const header = el('div','rw-tradition-header');
  const info = el('div','rw-project-state');
  const row = el('div','rw-district-row');
  const tiles = choices.map(c => {
    const tile = districtTile(c.icon ?? c.id,c.name,c.cost,c.prestige);
    tile.button.classList.remove('rw-district-btn');
    tile.button.classList.add('rw-tradition-action');
    tile.button.dataset.tradition = c.id;
    actions.add(tile.button,[c.name,c.description,tile.quote].filter(Boolean).join('\n'), () => {
      if (deps.production?.pendingTradition(b.id,c.id)) return 'Queued';
      const why = traditionProblem(world,b,c);
      if (why || !deps.production) return why;
      const lack = missing(deps.production.queues.player(humanPlayer),c.cost);
      return lack ? notEnough(lack) : '';
    }, () => issue({kind:'tradition',player:humanPlayer,building:b.id,choice:c.id}));
    if (c.active) {
      tile.root.classList.add('rw-project-done');
      tile.amounts.hidden = true;
      tile.details.append(el('span','rw-project-status', c.site ? 'Commissioned' : 'Active'));
    }
    return tile.root;
  });
  const size = 4;
  let offset = Math.min(pages.get(b) ?? 0, Math.floor(Math.max(0,tiles.length-1)/size)*size);
  const label = el('strong','', 'Traditions');
  const show = () => {
    row.replaceChildren(...tiles.slice(offset,offset+size));
    if (tiles.length>size) setText(label,'Traditions · '+(offset/size+1)+' / '+Math.ceil(tiles.length/size));
  };
  header.append(label);
  if (tiles.length>size) {
    for (const dir of [-1,1]) {
      const next = el('button','rw-tradition-page',dir<0 ? '‹' : '›');
      next.type = 'button';
      next.ariaLabel = dir<0 ? 'Previous traditions' : 'More traditions';
      next.addEventListener('click',()=>{
        const total = Math.ceil(tiles.length/size)*size;
        offset = (offset+dir*size+total)%total;
        pages.set(b,offset);
        show();
      });
      header.append(next);
    }
  }
  show();
  section.append(header,row,info);
  body.append(section);
  return () => {
    const status = traditionInfo(world,b);
    setText(info,status);
    info.hidden = !status;
  };
}
