import type { LegacyChoice } from '../data/legacy';
import type { Building } from '../sim/types';
import { traditionChoices, traditionInfo, traditionProblem } from '../sim/nations/traditions';
import { CYCLE, manufactureInfo, RECIPES } from '../sim/nations/easternManufacture';
import { amount, has, ministries, officials } from '../sim/nations/easternRules';
import { missing, notEnough } from '../sim/economy/players';
import type { BuildingPanelDeps } from './BuildingPanel';
import { districtTile } from './districtProjects';
import { el, setText } from './dom';
import { iconOr } from './iconFiles';
import { bar, costRow, type ActionSet } from './panelKit';

// A shared building illustration does not distinguish the actions it offers.
// These are the same paintings the player sees for a resource, unit or technology elsewhere.
const ART: Record<string, [string, string]> = {
  cn_porcelain_use: ['commands', 'porcelainDomestic'], cn_porcelain_sell: ['commands', 'porcelainExport'],
  cn_ministry_war: ['techs', 'iron_weapons'], cn_ministry_works: ['techs', 'architecture'],
  cn_ministry_farms: ['districts', 'rice'], cn_ministry_trade: ['units', 'cn_merchant'],
  cn_ministry_schools: ['districts', 'university_2'],
  mx_fire: ['commands', 'newFire'], mx_stage2: ['districts', 'temple_2'],
  mx_stage3: ['commands', 'lineUpgrade'], mx_stage4: ['legacy', 'mx_tribute'], mx_stage5: ['relics', 'sun_disk'],
  mx_tribute: ['districts', 'tribute'], mx_annex: ['notes', 'cityCaptured'],
  kh_inner: ['districts', 'temple_1'], kh_outer: ['districts', 'temple_2'],
  in_expand: ['districts', 'extension'], in_fortify: ['commands', 'fortify'],
  by_cellar_treasury: ['districts', 'treasury'], by_cellar_food: ['districts', 'stock'],
  by_cellar_supply: ['objectives', 'supplyDepot'], by_cellar_cistern: ['relics', 'healing_spring'],
  by_cellar_escape: ['commands', 'ringBell'], by_industry_armour: ['districts', 'forge_2'],
  by_industry_weapons: ['districts', 'forge_1'], by_industry_siege: ['buildings', 'siege_works'],
  by_industry_supply: ['units', 'en_supply'], kr_fair_district: ['districts', 'market_1'],
  kr_guild_smith: ['districts', 'forge_1'], kr_guild_carpenter: ['techs', 'woodcutter_1'],
  kr_guild_armorer: ['districts', 'forge_2'], kr_guild_merchant: ['units', 'kr_merchant'],
  kr_guild_furrier: ['districts', 'fur'], kr_hetman_settler: ['units', 'kr_citizen'],
  kr_hetman_trader: ['units', 'kr_merchant'], kr_hetman_captain: ['units', 'kr_general'],
  kr_muster: ['units', 'kr_cossack'], mo_pack: ['skills', 'strikeCamp'],
  mo_council_war: ['units', 'mo_elite'], mo_council_migration: ['units', 'mo_caravan'],
  mo_council_breeding: ['legacy', 'mo_horse'], mo_council_trade: ['units', 'mo_merchant'],
  mo_council_expansion: ['commands', 'build'], pe_import_peSteel: ['districts', 'forge_2'],
  pe_import_peRiders: ['rares', 'horses'], pe_import_peLearning: ['techs', 'science_1'],
};

function painting(c: LegacyChoice): string {
  if (c.techs?.[0]) return iconOr('techs', c.techs[0], '');
  const art = ART[c.id];
  if (art) return iconOr(...art, '');
  if (c.id.endsWith('_sell')) return iconOr('commands', 'sell', '');
  if (c.id.endsWith('_pause')) return iconOr('hud', 'pause', '');
  return '';
}

function groupOf(c: LegacyChoice): string {
  if (c.site) return 'City services';
  if (c.prestige && c.techs) return 'Prestige';
  if (c.techs) return 'Equipment';
  const groups: Record<string, string> = {
    cn_ministry: 'Ministries', mx_stage: 'Pyramid tiers', mx_fire: 'New Fire',
    mx_tribute: 'Settlement', mx_colony: 'Settlement', mx_annex: 'Settlement', mx_: 'Warrior societies',
    kh_inner: 'Enclosures', kh_outer: 'Enclosures', kh_: 'Temple services',
    ha_: 'Longhouse wings', in_share: 'Llama caravans', in_exchange: 'Llama caravans',
    in_road: 'Royal road', in_fortify: 'Garrison', in_expand: 'Village',
    by_cellar: 'Cellar', by_industry: 'Industry', by_: 'Shops',
    kr_fair: 'Fair district', kr_guild: 'Guild Street', kr_hetman: 'Hetman', kr_muster: 'Recruitment',
    mo_council: 'Kurultai', mo_dispatch: 'Wagons', mo_pack: 'Move wagon', mo_: 'Remounts',
    pe_import: 'Imports', pe_: 'Visitor attraction',
  };
  for (const prefix in groups) if (c.id.startsWith(prefix)) return groups[prefix]!;
  return 'Services';
}

const domestic: Record<string, string> = {
  cn_paper: '+1 ream, +15 knowledge', cn_porcelain: '+26 food', cn_arms: '+5% melee',
  cn_silk: '+25% trade', cn_print: '+20% research',
};

/** Each available action gets one permanent position. Only the live simulation supplies choices. */
export function traditionPanel(body: HTMLElement, deps: BuildingPanelDeps, b: Building, actions: ActionSet) {
  const { world, humanPlayer, issue } = deps;
  const choices = traditionChoices(world, b);
  if (!choices.length && !traditionInfo(world, b)) return null;
  const recipe = world.players[b.owner]?.nation === 'chinese' ? RECIPES[b.type] : undefined;
  const groups = new Map<string, LegacyChoice[]>();
  for (const c of choices) {
    const name = recipe && c.id.startsWith(recipe.key + '_') ? recipe.name : groupOf(c);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(c);
  }
  if (!groups.size) groups.set('Status', []);

  const info = el('div', 'rw-project-state');
  let ministry: HTMLElement | undefined;
  let progress: HTMLElement | undefined;
  for (const [name, entries] of groups) {
    const section = el('div', 'rw-bsection rw-projects rw-traditions');
    const title = el('div', 'rw-bsection-head', name);
    const row = el('div', 'rw-district-row');
    const workshop = recipe && name === recipe.name;
    section.append(title, row);
    if (workshop) {
      section.classList.add('rw-workshop');
      const input = el('span', 'rw-workshop-input');
      if (recipe.key === 'cn_print') input.append(el('span', '', '1 ream'));
      else input.append(costRow(recipe.input));
      input.append(el('span', '', `every ${CYCLE} s`));
      title.append(input);
    } else if (name === 'Ministries') {
      const price = entries.find(c => c.cost.knowledge)?.cost;
      if (price) title.append(costRow(price));
      section.classList.add('rw-ministries');
    }
    for (const c of entries) {
      const tile = districtTile(c.icon ?? c.id, c.name, c.cost, c.prestige, painting(c));
      tile.button.classList.remove('rw-district-btn');
      tile.button.classList.add('rw-tradition-action');
      tile.button.dataset.tradition = c.id;
      const selected = !!c.active || (name === 'Ministries' && has(b, c.id));
      tile.button.setAttribute('aria-pressed', String(selected));
      if (c.prestige) tile.button.append(el('span', 'rw-prestige', `★${c.prestige}`));
      actions.add(tile.button, [c.name, c.description, tile.quote].filter(Boolean).join('\n'), () => {
        if (deps.production?.pendingTradition(b.id, c.id)) return 'Queued';
        const why = traditionProblem(world, b, c);
        if (why || !deps.production) return why;
        const lack = missing(deps.production.queues.player(humanPlayer), c.cost);
        return lack ? notEnough(lack) : '';
      }, () => issue({kind: 'tradition', player: humanPlayer, building: b.id, choice: c.id}));
      if (workshop) {
        if (c.id.endsWith('_pause')) {
          tile.button.classList.add('rw-workshop-pause');
        } else {
          const sell = c.id.endsWith('_sell');
          const desc = el('span', 'rw-workshop-mode');
          desc.append(el('strong', '', sell ? 'Export' : 'Domestic'),
            el('span', '', sell ? '+' + recipe.price + ' wealth' : domestic[recipe.key]));
          tile.button.append(desc);
        }
        row.append(tile.button);
      } else {
        if (selected) {
          tile.root.classList.add('rw-project-done');
          tile.amounts.hidden = true;
          tile.details.append(el('span', 'rw-project-status', c.site ? 'Commissioned' : 'Active'));
        }
        row.append(tile.root);
      }
    }
    if (workshop) {
      const strip = el('div', 'rw-workshop-state');
      const first = entries[0]!;
      if (Object.keys(first.cost).length) strip.append(el('span', '', 'Start'), costRow(first.cost));
      else {
        const gauge = bar('rw-pbar-build');
        progress = gauge.fill;
        strip.append(gauge.root);
      }
      strip.append(info);
      section.append(strip);
    } else if (name === 'Ministries') {
      ministry = el('div', 'rw-project-state');
      section.append(ministry);
    } else if (!recipe && !info.parentElement) section.append(info);
    body.append(section);
  }
  return () => {
    if (progress) progress.style.width = (100 * amount(b, 'cnProgress') / CYCLE) + '%';
    if (ministry) {
      const n = officials(world, b);
      const used = ministries(b).length;
      setText(ministry, `${used} appointed · ${n} officials${used > n ? ' · ' + (used - n) + ' suspended' : ''}`);
    }
    const status = ministry ? manufactureInfo(world, b, false) : traditionInfo(world, b);
    setText(info, status);
    info.hidden = !status;
  };
}
