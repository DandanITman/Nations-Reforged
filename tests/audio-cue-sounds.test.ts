// Every cue the campaign audio plays names a sound it can find, recorded-only ones included.
import { describe, expect, it } from 'vitest';
import { CampaignAudio, type SoundSink } from '../src/audio/campaignAudio';
import { AUDIO_LIST } from '../src/audio/samples';
import { ABILITIES } from '../src/data/abilities';
import { EXPANSION_IDS, NATIONS } from '../src/data/nations';
import { FogFilter } from '../src/render/effects/fog';
import type { SimEvent } from '../src/sim/types';
import { World } from '../src/sim/World';
import { flatMap, PLAYERS } from './sim/helpers';

describe('campaign cue sounds', () => {
  it('plays a known sound for every ability, war move, hero cry and last stand', () => {
    const world = new World(flatMap(), { players: PLAYERS, seed: 1 });
    const played: number[] = [];
    const sink: SoundSink = { at: (s) => played.push(s), ui: (s) => played.push(s), beat: (s) => played.push(s) };
    const audio = new CampaignAudio(world, 0, new FogFilter(world, 0), sink);
    const send = (e: Record<string, unknown>) => audio.handle({ seq: 1, tick: 0, owner: 0, x: 0, z: 0, ...e } as unknown as SimEvent);
    let sent = 0;
    for (const { id: ability } of ABILITIES) sent += Number(send({ kind: 'abilityUsed', ability }));
    // Only the expansion nations have war moves and cries of their own.
    for (const nation of EXPANSION_IDS) {
      send({ kind: 'heroAbility', nation });
      send({ kind: 'warMove', nation });
      sent += 2;
    }
    // The last bell tolls and then sounds the nation's stand.
    for (const nation of Object.keys(NATIONS)) {
      send({ kind: 'lastBell', nation });
      sent += 2;
    }
    expect(played.length).toBe(sent);
    for (const s of played) expect(AUDIO_LIST[s]).toBeDefined();
  });
});
