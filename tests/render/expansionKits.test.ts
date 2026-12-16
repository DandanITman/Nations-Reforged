import { describe, expect, it } from 'vitest';
import { EXPANSION_IDS, nationKit } from '../../src/data/nations';
import { pieceKey } from '../../src/render/units/artillery/gunModels';
import { draftFor } from '../../src/render/units/cart/draftModel';
import { CHARIOT_DIMS } from '../../src/render/units/chariot/chariotRig';
import { buildHorse } from '../../src/render/units/mount/horseModel';

describe('expansion unit rendering', () => {
  it.each(EXPANSION_IDS)('%s inherits chariot dimensions, draft animal, horse tack and siege models', nation => {
    const kit = nationKit(nation);
    expect(CHARIOT_DIMS[nation]).toBe(CHARIOT_DIMS[kit]);
    expect(draftFor(nation)).toBe(draftFor(kit));
    expect(pieceKey('ram', nation)).toBe(pieceKey('ram', kit));
    expect(pieceKey('ballista', nation)).toBe(pieceKey('ballista', kit));
    const horse = buildHorse(nation), base = buildHorse(kit);
    expect(horse.triangles).toBe(base.triangles);
    horse.geometry.dispose();
    base.geometry.dispose();
  });
});
