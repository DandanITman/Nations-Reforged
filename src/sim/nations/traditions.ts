import { PERSONALITY, planBuilding } from '../../data/ai';
import type { BuildingTypeId } from '../../data/buildings';
import { legacyService, type LegacyChoice } from '../../data/legacy';
import type { Building, Command } from '../types';
import type { World } from '../World';
import { missing, notEnough, pay, refreshPlayer } from '../economy/players';
import { annexChoices, annexSite, startAnnex } from './annex';
import { easternChoices, easternProblem, easternInfo, applyEastern, stepEastern } from './eastern';
import { FULL_STORE, has, ready, sealed } from './easternRules';
import { applyVisit, visitorChoices, visitorInfo, stepVisitors } from './visitors';
import { westernChoices, westernProblem, westernInfo, applyWestern, stepWestern } from './western';

export function traditionChoices(w: World, b: Building): LegacyChoice[] {
  if (!ready(w,b)) return [];
  return [...annexChoices(w,b), ...visitorChoices(w,b), ...westernChoices(w,b), ...easternChoices(w,b)];
}
export function traditionInfo(w: World, b: Building): string {
  return [westernInfo(w,b) || easternInfo(w,b), visitorInfo(w,b)].filter(Boolean).join(' · ');
}
export function traditionProblem(w: World, b: Building, c: LegacyChoice): string {
  if (!ready(w,b)) return 'Needs a completed building under your control';
  if (sealed(b)) return FULL_STORE;
  if (c.active) return c.site ? 'Already built or under construction' : 'Already active';
  const ps = w.player(b.owner);
  if (ps.age < (c.age ?? 1)) return 'Requires age ' + c.age;
  const why = westernProblem(w,b,c) || (c.site ? '' : easternProblem(w,b,c));
  if (why) return why;
  if ((ps.prestige ?? 0) < (c.prestige ?? 0)) return 'Earn prestige through squad promotions';
  const lack = missing(ps,c.cost);
  return lack ? notEnough(lack) : '';
}

export function applyTradition(w: World, cmd: Extract<Command, {kind:'tradition'}>): void {
  const b = w.getBuilding(cmd.building);
  if (!b || b.owner !== cmd.player || !ready(w,b)) return;
  const c = traditionChoices(w,b).find(x => x.id === cmd.choice);
  if (!c) return;
  const problem = traditionProblem(w,b,c);
  const at = !problem && c.site ? annexSite(w,b,c.site) : undefined;
  if (problem || typeof at === 'string') {
    w.events.push({kind:'refused', owner:b.owner, reason:typeof at === 'string' ? at : problem},w.tick);
    return;
  }
  const ps = w.player(b.owner);
  pay(ps,c.cost);
  if (c.prestige) ps.prestige = (ps.prestige ?? 0) - c.prestige;
  if (at) startAnnex(w,b,c,at);
  else if (c.id === 'kr_fair_district') applyVisit(w,b,c);
  else if (/^(ha|in|mx|kh)_/.test(c.id)) applyWestern(w,b,c);
  else applyEastern(w,b,c);
  refreshPlayer(w,b.owner);
}

function automatic(b: Building, c: LegacyChoice) {
  if (c.active || /_(pause|sell|off|pack|muster)$/.test(c.id) || has(b,c.id) && !c.techs) return false;
  for (const prefix of ['mo_council_', 'by_industry_', 'kr_guild_', 'by_cellar_', 'kr_hetman_']) {
    if (c.id.startsWith(prefix) && b.additions?.some(k => k.startsWith(prefix))) return false;
  }
  return true;
}
export function stepTraditions(w: World, dt: number): void {
  stepEastern(w,dt);
  if (Math.floor(w.time) === Math.floor(w.time-dt)) return;
  stepWestern(w);
  stepVisitors(w);
  if (w.replaying) return;
  for (const ps of w.playerStates) {
    const p = w.players[ps.id];
    if (!p || p.isHuman || p.neutral || p.difficulty === undefined || ps.defeated ||
        w.time < 35 || (Math.floor(w.time)+ps.id) % 19 !== 0) continue;
    let selected: {b: Building;c: LegacyChoice;score:number} | undefined;
    // What opens a missing service goes first: soldiers, the building the nation's plan is built round,
    // wealth (a Market, for every age) and knowledge (a University, for the later ones).
    const plan = planBuilding(PERSONALITY[p.nation]);
    const lacks = (t: BuildingTypeId) => !w.buildings.some(b => b.owner === ps.id && b.type === t && b.state !== 'razed');
    const unarmed = w.time >= 180 && lacks('barracks');
    // Nothing else takes the timber the first Barracks waits for, unless its host has no room for one.
    const saving = unarmed && !w.buildings.some(b => b.owner === ps.id && ready(w,b) &&
      annexChoices(w,b).some(c => c.site === 'barracks' && typeof annexSite(w,b,'barracks') === 'string'));
    const first = ([unarmed && 'barracks', ps.age >= 2 && plan, 'market', ps.age >= 3 && 'university'] as const).filter(t => t && lacks(t));
    // A Khmer temple has few courtyards: they go to these four first, and a wider enclosure makes room for more.
    const crowded = p.nation === 'khmer' && (['barracks','stable','market','forge'] as const).some(lacks);
    for (const b of w.buildings) {
      if (b.owner !== ps.id || !ready(w,b)) continue;
      for (const c of traditionChoices(w,b)) {
        if (crowded && /^(attach_house|kh_grain|kh_monastery)$/.test(c.id)) continue;
        const widen = c.id === 'kh_inner' || c.id === 'kh_outer';
        const rank = widen ? first.length : first.findIndex(t => c.site === t || t && legacyService(p.nation,t) === c.id);
        const needed = rank >= 0;
        if (saving && !needed || !automatic(b,c) || traditionProblem(w,b,c) || !needed && ps.resources.timber < (c.cost.timber ?? 0)+60) continue;
        const score = (needed ? 12-rank : c.site === 'barracks' && !c.active ? 6 : c.site ? 4 : 1) + ((b.id*37 + w.tick + c.id.length)%23)/23;
        if (selected && selected.score >= score) continue;
        if (c.site && typeof annexSite(w,b,c.site) === 'string') continue;
        selected = {b,c,score};
      }
    }
    if (selected) w.issue({kind:'tradition',player:ps.id,building:selected.b.id,choice:selected.c.id});
  }
}
