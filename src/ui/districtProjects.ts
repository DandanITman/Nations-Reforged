import type { Cost } from '../data/resources';
import { projectsFor, projectProblem } from '../sim/nations/projects';
import type { BuildingPanelDeps } from './BuildingPanel';
import type { Building } from '../sim/types';
import { el, setText } from './dom';
import { costEntries, costText } from './econText';
import { iconOr } from './iconFiles';
import { BUILD_ICON } from './commandIcons';
import { costRow, panelButton, svgSpan, type ActionSet } from './panelKit';

/** Keep the whole illustration clickable. Names and prices stay visible outside the square. */
export function districtTile(id: string, name: string, cost: Cost, prestige = 0) {
  const root = el('div', 'rw-district-tile');
  const button = panelButton('rw-ibtn rw-ptile rw-district-btn');
  button.append(svgSpan('rw-ibtn-ico', iconOr('districts', id, BUILD_ICON)));
  button.setAttribute('aria-label', name);
  const details = el('div', 'rw-district-details');
  details.append(el('strong', 'rw-district-name', name));
  const priced = costEntries(cost).length > 0;
  const amounts = priced ? costRow(cost) : el('span', 'rw-cost');
  const costs = priced ? [costText(cost)] : [];
  if (prestige) {
    const part = el('span', 'rw-cost-part');
    part.append(svgSpan('rw-cost-ico', iconOr('relics', 'sun_disk', '★')), el('span', '', String(prestige)));
    amounts.append(part);
    costs.push(prestige + ' prestige');
  }
  const quote = costs.join(', ');
  if (quote) {
    button.setAttribute('aria-description', quote);
    amounts.title = quote;
    details.append(amounts);
  }
  root.append(button, details);
  return { root, button, details, quote };
}

export function districtProjects(body: HTMLElement, deps: BuildingPanelDeps, b: Building, actions: ActionSet): (() => void) | null {
  const { world, humanPlayer, issue } = deps;
  const list = projectsFor(world, b);
  if (!list.length) return null;
  const box = el('div', 'rw-bsection rw-projects');
  const row = el('div', 'rw-district-row');
  const info = el('div', 'rw-project-state');
  const buttons = list.map(p => {
    const tile = districtTile(p.id, p.name, p.cost, p.prestige);
    tile.button.classList.add('rw-project-action');
    actions.add(tile.button, [p.name, p.description, tile.quote].filter(Boolean).join('\n'),
      () => projectProblem(world, b, p),
      () => issue({ kind: 'districtProject', player: humanPlayer, building: b.id, project: p.id }));
    row.append(tile.root);
    return tile.button;
  });
  box.append(row, info);
  body.append(box);
  return () => {
    const current = list.find(p => p.id === b.practice);
    const text = [];
    if (world.players[b.owner]?.nation === 'mexica') text.push((world.player(b.owner).prestige ?? 0) + ' prestige');
    if (b.gardenSections) text.push(`${b.gardenSections}/3 sections · ${2 * b.gardenSections} workers`);
    if (b.reserve || b.practice === 'stock') text.push(Math.floor(b.reserve ?? 0) + '/300 food');
    if (current) text.push(current.name + (b.practiceUntil ? ' · ' + Math.max(0, Math.ceil(b.practiceUntil - world.time)) + 's' : ' active'));
    setText(info, text.join(' · '));
    info.hidden = !text.length;
    buttons.forEach((btn, i) => {
      btn.classList.toggle('active', list[i] === current);
    });
  };
}
