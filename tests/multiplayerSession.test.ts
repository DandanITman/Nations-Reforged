import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/data/maps';
import type { GameOptions } from '../src/game/Game';
import { createMatch } from '../src/game/match';
import { viewerOf, setViewer } from '../src/game/viewer';
import { Journal, migrationKey, reconstruct, seal, unseal } from '../src/multiplayer/recovery';
import { pack, Reassembly } from '../src/multiplayer/packets';
import { iceConfig } from '../src/multiplayer/Peer';
import { allowedOrder } from '../src/multiplayer/orders';
import { worldHash } from '../src/save/hash';
import type { Command } from '../src/sim/types';
import { PLAYERS } from './sim/helpers';

const options: GameOptions = {
  mode:'skirmish', seed:1337, debug:false, rules:{ ...DEFAULT_RULES, map:'goldenBasin', size:'small' },
  players:PLAYERS.slice(0,2).map(p => ({ ...p, isHuman:true })),
};

describe('online commands', () => {
  it('binds orders to the sending seat, including orders without a player field', () => {
    const {world} = createMatch(options);
    setViewer(world, 1);
    expect(viewerOf(world)).toBe(1);
    expect(world.players.filter(p => p.isHuman)).toHaveLength(2);
    const own = world.squads.find(s => s.owner === 1)!.id;
    const other = world.squads.find(s => s.owner === 0)!.id;
    const command = { kind:'move', squadIds:[own], target:{x:22,z:33}, facing:null, frontage:null };
    expect(allowedOrder(world,1,command)).toBe(true);
    expect(allowedOrder(world,0,command)).toBe(false);
    expect(allowedOrder(world,1,{...command,squadIds:[own,other]})).toBe(false);
    expect(allowedOrder(world,1,{...command,target:{x:Infinity,z:2}})).toBe(false);
    expect(allowedOrder(world,1,{...command,kind:'constructor'})).toBe(false);
    expect(allowedOrder(world,1,{kind:'greatWall',player:1,route:[null,null]})).toBe(false);
    expect(allowedOrder(world,1,{kind:'deleteBuilding',player:0,building:1})).toBe(false);
    expect(allowedOrder(world,1,{kind:'sendAllArmies',player:1,order:{kind:'patrol',points:[{},{}]}})).toBe(false);
  });

  it('recovers a co-op match with AI and a pending order, and fails closed on divergent history', async () => {
    const players = options.players!.map(p => ({ ...p, team:1 }));
    players.push({ ...players[0], id:2, team:2, isHuman:false, difficulty:'normal', name:'AI' });
    const game = { ...options, players };
    const {world} = createMatch(game);
    const book = new Journal();
    for(let t=0;t<5;t++) world.step();
    const squadIds = world.squads.filter(s => s.owner===1 && s.type.role==='scout').map(s => s.id);
    const move: Command = {kind:'move',squadIds,target:{x:260,z:260},facing:null,frontage:null};
    expect(book.submit(world,1,move)).toBe(true);
    for(let t=0;t<140;t++) world.step();
    expect(book.submit(world,0,null)).toBe(true);
    expect(book.submit(world,1,{kind:'stop',squadIds})).toBe(true);
    const checkpoint = book.capture(world,true,1.5);
    const key = migrationKey();
    const blob = await seal(checkpoint,key);
    expect(blob).not.toContain('squadIds');
    await expect(unseal(blob,migrationKey())).rejects.toThrow();
    const saved = await unseal(blob,key);
    const recovered = await reconstruct(game,saved,()=>true);
    expect(recovered.world.player(0).defeated).toBe(true);
    for(let t=0;t<20;t++) { recovered.world.step(); world.step(); }
    expect(worldHash(recovered.world)).toEqual(worldHash(world));
    await expect(reconstruct(game,{...saved,hash:'incorrect'},()=>true)).rejects.toThrow(/reproduce/);
  });

  it('handles reordered, duplicated and missing WebRTC fragments', async () => {
    const rx = new Reassembly();
    const text = Array.from(crypto.getRandomValues(new Uint8Array(40_000))).join(',');
    const frames = await pack(text,42);
    expect(frames.length).toBeGreaterThan(2);
    const first = frames.shift()!;
    await rx.receive(first);
    await rx.receive(first);
    const next = await pack('next',43);
    expect(await rx.receive(next[0])).toBe('next');
    let result;
    for (const frame of frames.reverse()) result = await rx.receive(frame);
    expect(result).toBe(text);
    expect(await rx.receive(new ArrayBuffer(1))).toBeUndefined();
  });

  it('uses TURN for public rooms when available and permits direct private matches', () => {
    const ice = [{ urls:['stun:example.org','turns:example.org'] }];
    expect(iceConfig(ice,true).iceTransportPolicy).toBe('relay');
    expect(iceConfig(ice,false).iceTransportPolicy).toBe('all');
    expect(iceConfig([],true).iceTransportPolicy).toBe('all');
  });
});
