import { legacyPainting } from './legacyIcons';
import type { Cost } from '../data/resources';
import { PLANT_FOREST } from '../data/districts';
import { projectsFor, projectProblem } from '../sim/nations/projects';
import type { BuildingPanelDeps } from './BuildingPanel';
import type { Building } from '../sim/types';
import { el, setText } from './dom';
import { costEntries, costText } from './econText';
import { iconOr } from './iconFiles';
import { BUILD_ICON } from './commandIcons';
import { costRow, panelButton, svgSpan, type ActionSet } from './panelKit';

/** Keep the whole illustration clickable. Names and prices stay visible outside the square. */
export function districtTile(id: string, name: string, cost: Cost, prestige = 0, art?: string) {
  const root = el('div', 'rw-district-tile');
  const button = panelButton('rw-ibtn rw-ptile rw-district-btn');
  button.append(svgSpan('rw-ibtn-ico', art || legacyPainting(id,iconOr('districts', id, BUILD_ICON))));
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
  return { root, button, details, amounts, quote };
}

export function districtProjects(body: HTMLElement, deps: BuildingPanelDeps, b: Building, actions: ActionSet): (() => void) | null {
  const { world, humanPlayer, issue } = deps;
  const list = projectsFor(world, b);
  if (!list.length) return null;
  const box = el('div', 'rw-bsection rw-projects');
  const title = b.service === 'mx_pyramid' ? 'Ceremonies'
    : b.type === 'woodcutter' ? 'Forest' : b.type === 'farm' ? 'Cultivation'
    : b.type === 'market' ? 'Trade' : 'Projects';
  box.append(el('div', 'rw-bsection-head', title));
  const row = el('div', 'rw-district-row');
  const info = el('div', 'rw-project-state');
  const host = () => deps.production?.queues.getBuilding(b.id) ?? b;
  const buttons = list.map(p => {
    const tile = districtTile(p.id, p.name, p.cost, p.prestige);
    tile.button.classList.add('rw-project-action');
    const status = el('span', 'rw-project-status');
    tile.details.append(status);
    actions.add(tile.button, [p.name, p.description, tile.quote, p.buildTime && p.buildTime + ' s'].filter(Boolean).join('\n'),
      () => projectProblem(world, host(), p, deps.production?.queues.player(humanPlayer)),
      () => {
        if (p.id === PLANT_FOREST.id) {
          const ui = deps.selection.ui;
          ui.setTool(ui.tool?.kind === 'plantForest' ? null : {kind: 'plantForest', building: b.id});
        } else issue({ kind: 'districtProject', player: humanPlayer, building: b.id, project: p.id });
      });
    row.append(tile.root);
    return { ...tile, status, p };
  });
  box.append(row, info);
  body.append(box);
  return () => {
    const live = host();
    const current = list.find(p => p.id === live.practice || (p.id === 'logging' && !live.practice));
    const text = [];
    if (world.players[b.owner]?.nation === 'mexica') text.push((world.player(b.owner).prestige ?? 0) + ' prestige');
    if (b.gardenSections) text.push(`${b.gardenSections}/3 sections · ${2 * b.gardenSections} workers`);
    if (b.reserve || b.practice === 'stock') text.push(Math.floor(b.reserve ?? 0) + ' food stored');
    if (current && b.practiceUntil) text.push(current.name + ' · ' + Math.max(0, Math.ceil(b.practiceUntil - world.time)) + 's');
    if (current?.id === 'maple' || current?.id === 'basket') text.push((current.id === 'maple' ? 'Food' : 'Wealth') + ' + 20% timber');
    setText(info, text.join(' · '));
    info.hidden = !text.length;
    buttons.forEach(({ button, amounts, status, p, root }) => {
      const running = live.project?.id === p.id ? live.project : undefined;
      const growing = p.id === PLANT_FOREST.id ? (live.plantReadyAt ?? 0) - world.time : 0;
      const selected = p === current && !b.practiceUntil && !['paper','kiln','stock'].includes(p.id);
      const complete = selected || (p.id === 'sow' && live.gardenSections === 3);
      const mode = ['logging','maple','basket'].includes(p.id);
      const label = running ? (running.progress ? Math.ceil(running.time - running.progress) + ' s left' : 'Queued')
        : growing > 0 ? Math.ceil(growing) + ' s left'
        : complete ? (mode ? 'Active' : p.id === 'sow' ? 'Fully planted' : p.id === 'extension' || p.id === 'herbs' ? 'Extended' : 'Completed') : '';
      button.disabled = !!running || complete || growing > 0;
      button.classList.toggle('active', !button.disabled && (p === current ||
        (p.id === PLANT_FOREST.id && deps.selection.ui.tool?.kind === 'plantForest')));
      root.classList.toggle('rw-project-done', complete);
      amounts.hidden = !!label;
      status.hidden = !label;
      setText(status, label);
    });
  };
}
