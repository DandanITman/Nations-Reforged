import { iconOr, iconFile } from './iconFiles';

/** Painted national buildings and actions use the same URL resolver as the build menu. */
export function legacyIcon(key: string): string | undefined {
  if (key === 'by_arcade') return iconFile('districts', 'market_2') ?? undefined;
  return iconFile('legacy', key) ?? undefined;
}

export function legacyPainting(key:string,fallback:string) {
  return key === 'by_arcade' ? iconOr('districts','market_2',fallback) : iconOr('legacy',key,fallback);
}
