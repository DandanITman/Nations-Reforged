import type { LegacyChoice } from '../../data/legacy';
import type { Cost, Resource } from '../../data/resources';
import { missing, pay } from '../economy/players';
import type { Building } from '../types';
import type { World } from '../World';
import { earn } from './easternIncome';
import { frontOf } from './errands';
import { add, amount, choice, has, home, ministries, officials, stock } from './easternRules';

interface Recipe {
  key: string;
  name: string;
  input: Cost;
  price: number;
  benefit: string;
}
export const RECIPES: Partial<Record<Building['type'], Recipe>> = {
  library: {key:'cn_paper',name:'Paper',input:{timber:10},price:19,benefit:'Supply one ream for printing and earn 15 knowledge.'},
  market: {key:'cn_porcelain',name:'Porcelain',input:{stone:8},price:20,benefit:'Equip local kitchens for 26 food.'},
  forge: {key:'cn_arms',name:'Weapons',input:{metal:10},price:23,benefit:'Equip your army for +5% melee kill chance.'},
  farm: {key:'cn_silk',name:'Silk',input:{food:12},price:20,benefit:'Improve outgoing trade income by 25%.'},
  university: {key:'cn_print',name:'Printed books',input:{},price:34,benefit:'Local research runs 20% faster.'},
};
const OFFICES = {
  war: ['War','Train soldiers in 20% less time.'],
  works: ['Construction','Build 25% faster.'],
  farms: ['Agriculture','Gather 20% more from farms.'],
  trade: ['Commerce','Earn 25% more from outgoing trade.'],
  schools: ['Education','Research and study 20% faster.'],
};
export const CYCLE = 30;
/** Seconds of work in one batch when the workshop makes anything (its porter carries each one to the hall), else 0. */
export const easternPorter = (b: Building): number => RECIPES[b.type] && mode(b) ? CYCLE : 0;
const PAPER_CAP = 12;
const MINISTRY = 'cn_ministry_';
const mode = (b: Building) => amount(b,'cnMode');
const paper = (w: World, b: Building) => amount(home(w,b),'cnSheets');
function requires(recipe: Recipe): string {
  if (recipe.key === 'cn_print') return 'one domestic paper ream';
  const [r,n] = Object.entries(recipe.input)[0]!;
  return n+' '+r;
}
export function manufactureChoices(w: World, b: Building): LegacyChoice[] {
  const out: LegacyChoice[] = [];
  const r = RECIPES[b.type];
  if (r) {
    const cost = has(b,r.key) ? {} : {timber:45,wealth:20};
    const use = 'Every '+CYCLE+' s use '+requires(r)+'. ';
    out.push(choice(r.key+'_use',r.name+' · Domestic',use+r.benefit,cost,r.key,mode(b)===1));
    out.push(choice(r.key+'_sell',r.name+' · Export',use+'Automatically sell each batch for '+r.price+' wealth.',cost,r.key,mode(b)===2));
    if (mode(b)) out.push(choice(r.key+'_pause','Pause production','Keep the workshop and its unfinished goods.',{},r.key));
  }
  if (b.type === 'university') for (const [key,[title,help]] of Object.entries(OFFICES)) {
    const appointed = has(b,MINISTRY+key);
    out.push(choice(MINISTRY+key,(appointed ? 'Dismiss · ' : '') + title,
      'Ministry of '+title+'. One local official per ministry. '+help,appointed ? {} : {knowledge:60},'cn_ministry'));
  }
  return out;
}
export function manufactureProblem(w: World, b: Building, id: string): string {
  if (id.startsWith(MINISTRY) && !has(b,id) && officials(w,b)<=ministries(b).length) return 'Assign another scholar to serve as an official';
  if (id.startsWith('cn_silk_') && !id.endsWith('_pause') && !b.workers.length) return 'Assign a farmer to the silk fields';
  return '';
}
export function applyManufacture(w: World, b: Building, id: string): void {
  const hall = home(w,b);
  if (!hall) return;
  if (id.startsWith(MINISTRY)) {
    if (has(b,id)) {
      b.additions = b.additions!.filter(x => x !== id);
      if (!ministries(b).length) b.additions = b.additions.filter(x => x !== 'cn_ministry');
    } else {
      add(b,'cn_ministry');
      add(b,id);
      stock(hall).cnAcademy = b.id + 1;
    }
    return;
  }
  const r = RECIPES[b.type];
  if (!r) return;
  add(b,r.key);
  stock(b).cnMode = id === r.key+'_use' ? 1 : id === r.key+'_sell' ? 2 : 0;
}
function shortage(w: World, b: Building, r: Recipe): string {
  if (r.key === 'cn_silk' && !b.workers.length) return 'Assign a farmer';
  if (r.key === 'cn_print' && !paper(w,b)) return 'Make domestic paper at a Paper Mill';
  if (r.key === 'cn_paper' && mode(b)===1 && paper(w,b)>=PAPER_CAP) return 'Print books to use stored paper';
  const resource = missing(w.player(b.owner),r.input);
  return resource ? 'Waiting for '+resource : '';
}
export function stepManufacture(w: World, b: Building): void {
  const r = RECIPES[b.type];
  if (!r || !mode(b)) return;
  const hall = home(w,b);
  if (!hall || shortage(w,b,r)) return;
  stock(b).cnProgress = amount(b,'cnProgress')+1;
  if (amount(b,'cnProgress') < CYCLE) return;
  stock(b).cnProgress = 0;
  pay(w.player(b.owner),r.input);
  if (r.key === 'cn_print') stock(hall).cnSheets--;
  const at = frontOf(hall);
  const got = (res: Resource, n: number) => {
    const amount = earn(w,b.owner,res,n);
    if (amount >= 1) w.events.push({kind:'delivered',owner:b.owner,res,amount,...at},w.tick);
  };
  if (mode(b)===2) return got('wealth',r.price);
  switch (r.key) {
    case 'cn_print': stock(hall).cnBooks = w.time + CYCLE + .1; break;
    case 'cn_arms': stock(b).cnWeapons = w.time + CYCLE + .1; break;
    case 'cn_silk': stock(hall).cnSilk = w.time + CYCLE + .1; break;
    case 'cn_porcelain': got('food',26); break;
    case 'cn_paper':
      stock(hall).cnSheets = paper(w,b)+1;
      got('knowledge',15);
      break;
  }
}
export function manufactureInfo(w: World, b: Building, includeOfficials = true): string {
  if (b.type === 'temple') return 'Ancestral Hall · Six additional homes for families.';
  const messages: string[] = [];
  const r = RECIPES[b.type];
  if (r && mode(b)) {
    const label = r.name+(mode(b)===1 ? ' for home' : ' for export');
    messages.push(label+' · '+(shortage(w,b,r) || amount(b,'cnProgress')+'/'+CYCLE+' s'));
  }
  if (b.type === 'university' || b.type === 'library') messages.push('Paper '+paper(w,b)+'/'+PAPER_CAP);
  if (b.type === 'university' && includeOfficials) {
    const offices = ministries(b);
    const n = officials(w,b);
    messages.push('Officials '+Math.min(n,offices.length)+'/'+n);
    if (n < offices.length) messages.push((offices.length-n)+' ministries suspended');
  }
  return messages.join(' · ');
}
