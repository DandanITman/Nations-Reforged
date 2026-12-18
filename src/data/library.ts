import type { NationId } from './nations';
import type { TechDef } from './techs';

export const MILITARY_POP = 8;
export const COMMERCE_WEALTH = 12; // per minute from each level starting at Coinage

export const libraryLimit = (nation: NationId): 3 | 4 => nation === 'chinese' || nation === 'rome' ? 4 : 3;

// Schools follow the nation itself, even when it borrows another nation's roster.
const subjects: Record<NationId, readonly string[]> = {
  chinese: ['wheelbarrow', 'masonry', 'shaft_mining', 'guilds', 'conscription', 'sanitation'],
  rome: ['wheelbarrow', 'masonry', 'herbal_medicine', 'architecture', 'hoardings', 'sanitation'],
  japan: ['wheelbarrow', 'masonry', 'herbal_medicine', 'architecture'],
  england: ['wheelbarrow', 'masonry', 'shaft_mining', 'hoardings'],
  egypt: ['wheelbarrow', 'masonry', 'architecture', 'guilds'],
  inca: ['wheelbarrow', 'masonry', 'shaft_mining', 'architecture'],
  mexica: ['wheelbarrow', 'herbal_medicine', 'shaft_mining', 'conscription'],
  mongols: ['wheelbarrow', 'herbal_medicine', 'guilds', 'conscription'],
  haudenosaunee: ['wheelbarrow', 'herbal_medicine', 'shaft_mining', 'guilds'],
  khmer: ['wheelbarrow', 'masonry', 'architecture', 'conscription'],
  byzantines: ['masonry', 'architecture', 'guilds', 'hoardings'],
  kievan_rus: ['wheelbarrow', 'masonry', 'guilds', 'hoardings'],
  persians: ['wheelbarrow', 'masonry', 'herbal_medicine', 'guilds'],
};

export function libraryOffers(nation: NationId, tech: TechDef): boolean {
  return tech.track !== null ? tech.level <= libraryLimit(nation) : subjects[nation].includes(tech.id);
}
