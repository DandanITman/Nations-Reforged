import { costText } from './econText';
import { el } from './dom';
import { projectsFor, projectProblem } from '../sim/nations/projects';
import type { BuildingPanelDeps } from './BuildingPanel';
import type { Building } from '../sim/types';

export function districtProjects(body: HTMLElement, deps: BuildingPanelDeps, b: Building): (()=>void) | null {
  const list = projectsFor(deps.world,b);
  if (!list.length) return null;
  const box = el('div','rw-projects');
  const info = el('div','rw-project-state');
  const buttons = list.map(p => {
    const btn = el('button','rw-project-action',p.name);
    btn.type = 'button';
    const cost = p.prestige ? p.prestige + ' prestige' : Object.keys(p.cost).length ? costText(p.cost) : '';
    if (cost) btn.append(el('small','',cost));
    btn.onclick = () => deps.issue({kind:'districtProject',player:deps.humanPlayer,building:b.id,project:p.id});
    box.append(btn);
    return btn;
  });
  box.append(info);
  body.append(box);
  const update = () => {
    const world = deps.world;
    const current = list.find(p=>p.id===b.practice);
    const text = [];
    if (world.players[b.owner]?.nation === 'mexica') text.push((world.player(b.owner).prestige ?? 0) + ' prestige');
    if (b.gardenSections) text.push(b.gardenSections+'/3 sections · '+2*b.gardenSections+' workers');
    if (b.reserve || b.practice==='stock') text.push(Math.floor(b.reserve ?? 0) + '/300 food');
    if (current) text.push(current.name + (b.practiceUntil ? ' · '+Math.max(0,Math.ceil(b.practiceUntil-world.time))+'s' : ''));
    const status = text.join(' · ');
    if (info.textContent!==status) info.textContent=status;
    info.hidden = !status;
    buttons.forEach((btn,i)=>{
      const p=list[i]!;
      const why=projectProblem(world,b,p);
      const tip=p.description+(why ? '\n'+why : '');
      if (btn.title!==tip) btn.title=tip;
      btn.disabled=!!why;
      btn.classList.toggle('active',p.id===b.practice);
    });
  };
  update();
  return update;
}
