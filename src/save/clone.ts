// Plain-data helpers for saves (docs/TECH.md section 17): a deep copy of commands and options, and a
// JSON codec for the localStorage fallback that keeps numbers JSON cannot hold (Infinity, NaN, -0).

/** Deep copy of plain data (objects, arrays, primitives). Commands and GameOptions are plain data. */
export function clonePlain<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) {
    const n = value.length;
    const out = new Array<unknown>(n);
    for (let i = 0; i < n; i++) out[i] = clonePlain(value[i] as unknown);
    return out as T;
  }
  const src = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(src)) out[k] = clonePlain(src[k]);
  return out as T;
}

/** Marker key for a number JSON cannot hold. */
const NUM = '~n';

function replacer(_key: string, v: unknown): unknown {
  if (typeof v !== 'number') return v;
  if (Number.isNaN(v)) return { [NUM]: 'NaN' };
  if (!Number.isFinite(v)) return { [NUM]: v > 0 ? 'Infinity' : '-Infinity' };
  if (Object.is(v, -0)) return { [NUM]: '-0' };
  return v;
}

function reviver(_key: string, v: unknown): unknown {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return v;
  const o = v as Record<string, unknown>;
  const s = o[NUM];
  if (typeof s !== 'string') return v;
  for (const k in o) if (k !== NUM) return v;
  return Number(s);
}

/** JSON text for plain data, keeping Infinity, NaN and -0. */
export function encodeJson(value: unknown): string {
  return JSON.stringify(value, replacer);
}

/** Plain data from encodeJson text. Throws on text that is not JSON. */
export function decodeJson<T>(text: string): T {
  return JSON.parse(text, reviver) as T;
}
