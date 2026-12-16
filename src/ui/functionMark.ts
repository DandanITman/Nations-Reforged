import type { BuildingTypeId } from '../data/buildings';

// High contrast silhouettes remain legible on the 36px build tiles, including the dimmed state.
const marks = {
  swords: '<path d="M5 4l4 1 11 11-4 4L5 9zM27 4l-4 1-11 11 4 4L27 9z"/><path d="M5 19l8 8m6 0 8-8M6 26l4-4m12 0 4 4" fill="none" stroke-width="3"/>',
  scales: '<path d="M16 6v20m-6 0h12M5 10h22M4 18l4-8 4 8m8 0 4-8 4 8" fill="none"/><path d="M3 18h10q-5 8-10 0zm16 0h10q-5 8-10 0z"/><circle cx="16" cy="7" r="2"/>',
  horseshoe: '<path d="M5 6h6l-1 10a6 6 0 0 0 12 0L21 6h6l1 10a12 12 0 0 1-24 0z"/><path stroke="#241808" d="M8 10v1m16-1v1M7 17v1m18-1v1m-14 5 1 1m8 0 1-1"/>',
  hammer: '<path d="M5 24l12-12 3 3L8 28zM9 8l5-5 14 14-5 5z"/>',
  wheat: '<path d="M16 12v16M16 5q-5 5 0 8 5-3 0-8zM7 10q8 1 8 8-7-1-8-8zm18 0q-8 1-8 8 7-1 8-8zM7 18q8 1 8 7-7-1-8-7zm18 0q-8 1-8 7 7-1 8-7z"/>',
  cross: '<path d="M14 5h4v6h7v4h-7v12h-4V15H7v-4h7z"/>',
  river: '<path d="M4 12q3-4 8-1t8 0 8 0M4 18q3-4 8-1t8 0 8 0M5 24q3-4 8-1t8 0 6 0" fill="none" stroke-width="3" stroke="#89e5ff"/>',
  catapult: '<path d="M5 22h21M10 21l6-9 6 9M7 20L24 8" fill="none" stroke-width="3"/><path d="M18 6h10q-4 10-10 0z"/><circle cx="9" cy="25" r="2"/><circle cx="23" cy="25" r="2"/>',
};
const byType: Partial<Record<BuildingTypeId | 'merchant', keyof typeof marks>> = {
  barracks: 'swords', castra: 'swords', market: 'scales', merchant: 'scales', stable: 'horseshoe',
  royal_stables: 'horseshoe', forge: 'hammer', farm: 'wheat', temple: 'cross', river_fort: 'river',
  siege_works: 'catapult', siege_camp: 'catapult',
};

export function functionMark(type: BuildingTypeId | 'merchant'): string {
  const mark = byType[type];
  if (!mark) return '';
  return `<span class="rw-function" aria-hidden="true" data-role="${mark}"><svg viewBox="0 0 32 32" fill="currentColor" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${marks[mark]}</svg></span>`;
}
