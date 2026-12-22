// Painted icon files (docs/ICON_PROMPTS.md): a WebP at src/assets/icons/<category>/<id>.webp replaces the
// inline SVG of that icon. Vite finds the files at build time, so a missing file simply keeps the SVG.
// Play-test round 15: the icons are WebP (.claude/icons-webp.py makes them; the source PNGs live in
// art/icons-png). A PNG dropped here for a new icon id shows at once; a repainted PNG of an icon that already has
// a WebP shows only after the script has run (the WebP wins, see iconKeyMap). In the dev
// server the glob below becomes a plain object of URLs (devIconFiles in vite.config.ts): one module per icon
// made the first page load slow. The build packs the unit portraits, 8 to a file (unitPacks in vite.config.ts), so
// the URL of one can be `units-jp-<hash>.svg#jp_samurai`.

import { CAMP_UNITS, UNIT_TYPES } from '../data/units';
import { WONDERS } from '../data/wonders';

const FILES = import.meta.glob('../assets/icons/**/*.{webp,png}', { eager: true, query: '?url', import: 'default' }) as Record<
  string,
  string
>;

// All four nations use the same siege ladder. Its existing artwork is stored under Egypt's unit id.
const SHARED_ICONS: Readonly<Record<string, string>> = {
  'units/jp_ladder_crew': 'units/eg_ladder_crew',
  'units/en_ladder_crew': 'units/eg_ladder_crew',
  'units/ro_ladder_crew': 'units/eg_ladder_crew',
};

/**
 * URL of each icon by `category/id` from the globbed files. The WebP wins over a PNG of the same icon, whatever the
 * order: a repainted PNG beside an old WebP does not show until .claude/icons-webp.py re-encodes it.
 */
export function iconKeyMap(files: Record<string, string>): Map<string, string> {
  const byKey = new Map<string, string>();
  for (const path in files) {
    const m = /assets\/icons\/([^/]+)\/([^/]+)\.(webp|png)$/.exec(path);
    if (m === null) continue;
    const key = `${m[1]}/${m[2]}`;
    if (m[3] === 'webp' || !byKey.has(key)) byKey.set(key, files[path]!);
  }
  // A dedicated portrait takes priority if one is added later.
  for (const [key, source] of Object.entries(SHARED_ICONS)) {
    const url = byKey.get(source);
    if (!byKey.has(key) && url !== undefined) byKey.set(key, url);
  }
  return byKey;
}

const byKey = iconKeyMap(FILES);

// Each portrait frames its own headgear and face with an SVG clip path. The
// embedded WebP uses the original art, before the riders were reduced to HUD size.
const portraits = import.meta.glob('../assets/general-portraits/*.svg', {
  eager: true, query: '?url&no-inline', import: 'default',
}) as Record<string, string>;
for (const [path, url] of Object.entries(portraits)) {
  const id = path.slice(path.lastIndexOf('/') + 1, -4);
  byKey.set('generals/' + id, url);
}

// Prefer a dedicated painting when supplied. Otherwise share the kit's art without duplicating files.
function shareArt(category: string, id: string, source: string): void {
  const key = `${category}/${id}`;
  const url = byKey.get(`${category}/${source}`);
  if (url && !byKey.has(key)) byKey.set(key, url);
}
for (const u of [...UNIT_TYPES, ...CAMP_UNITS]) if (u.artId) {
  shareArt('units', u.id, u.artId);
  if (u.special === 'hero') {
    const portrait = byKey.get('units/' + u.id);
    if (portrait && !byKey.has('cries/' + u.id)) byKey.set('cries/' + u.id, portrait);
    shareArt('cries', u.id, u.artId);
  }
}
for (const w of WONDERS) if (w.artId) shareArt('wonders', w.id, w.artId);

/** URL of the painted icon `category/id`, or null when there is no file. */
export function iconFile(category: string, id: string): string | null {
  return byKey.get(`${category}/${id}`) ?? null;
}

/** The painted icon as an <img> when its file exists, else `fallback` (an inline SVG). */
export function iconOr(category: string, id: string, fallback: string): string {
  const url = iconFile(category, id);
  return url === null ? fallback : `<img class="rw-picon" src="${url}" alt="" draggable="false">`;
}

/**
 * A MONO icon file (flat white silhouette: badges, roles, markers, states) as a CSS mask filled with the text
 * colour, so CSS tints it like the inline SVG it replaces. Falls back to `fallback` when there is no file.
 */
export function monoOr(category: string, id: string, fallback: string): string {
  const url = iconFile(category, id);
  return url === null ? fallback : `<span class="rw-micon" style="--rw-mask:url('${url}')" aria-hidden="true"></span>`;
}

const images = new Map<string, HTMLImageElement>();

/**
 * The icon file `category/id` as an image for canvas drawing (badges, minimap marks), or null when there is no
 * file or it has not loaded yet. The first call starts the load; callers redraw on their next pass.
 */
export function iconImage(category: string, id: string): HTMLImageElement | null {
  const url = iconFile(category, id);
  if (url === null || typeof Image === 'undefined') return null;
  let img = images.get(url);
  if (img === undefined) {
    img = new Image();
    img.src = url;
    images.set(url, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}
