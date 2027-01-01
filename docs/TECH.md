# Nations Reforged Technical Document

This doc says **how** we build the game. **What** the game is lives in [GDD.md](GDD.md).
If the two disagree on a game rule, the GDD wins and this doc gets fixed.

---

## Contents

1. Stack
2. How to run
3. Architecture
4. Units and conventions
5. Folder layout
6. Module contracts
7. Map and terrain data
8. Pathfinding
9. Squads and formation movement
10. Rendering
11. Unit models and animation
12. Strategic zoom
13. Input and selection
14. UI
15. Combat and physics plan
16. Performance budgets
17. Save and load plan
18. AI plan
19. Testing and debugging
20. Milestones
22. Economy, cities and ages
21. Change log

---

## 1. Stack

| Part | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) | Types catch contract breaks between modules |
| Build and dev server | Vite | Fast reload, simple config |
| 3D | three.js | Mature WebGL renderer, instancing, shadows |
| Physics (from milestone 2) | Rapier (`@dimforge/rapier3d-compat`, WebAssembly) | Ragdolls, debris, projectiles near the camera |
| Tests | Vitest | Same config as Vite, fast |
| Target | Desktop Chrome, Edge and Firefox | A desktop wrapper (Tauri) is a Future option |

Versions are pinned in `package.json`. No git for now: the project is local files only.

---

## 2. How to run

```bash
npm install
```

```bash
npm run dev
```

Then open `http://localhost:5173`.

| Script | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run typecheck` | Type-check the whole project |
| `npm test` | Run unit tests once |
| `npm run build` | Type-check, then build to `dist/` |

URL flags for debugging: `?debug=1` shows the nav grid overlay and sim stats. `?seed=123` changes the map seed.

---

## 3. Architecture

```
            commands                 read-only state
  Input ───────────────▶  Sim  ───────────────────────▶  Render (three.js)
  UI    ───────────────▶ (World)                         UI (DOM)
  AI    ───────────────▶  fixed 20 Hz tick
```

**Rules**

1. **The sim never imports three.js or touches the DOM.** It is plain TypeScript and plain data. This keeps it testable, saveable, and movable into a Web Worker later.
2. **Commands are the only way to change the sim.** Input, UI and (later) AI all build `Command` objects and call `world.issue(cmd)`. The sim applies them at the start of its next tick.
3. **Fixed tick.** The sim steps at 20 Hz (`SIM_DT = 0.05 s`). Rendering runs at display rate and interpolates between the previous and current sim state with `alpha`.
4. **Seeded randomness.** All sim randomness comes from `world.rng` (a seeded generator). Render-only randomness (leaf sway, idle fidgets) may use its own seeds.
5. **Render owns its own state.** Animation phase, instance buffers and effects live in render modules, never in the sim.
6. **One game clock.** `Game` owns the loop: input update, sim steps (accumulator), render sync, UI update.

---

## 4. Units and conventions

- **Meters, seconds, radians.** 1 world unit = 1 meter.
- **Axes:** y is up. The ground plane is x (east) and z (south). The map covers `x in [0, width]`, `z in [0, depth]`.
- **Facing:** an angle `f` in radians. The forward direction is `(sin f, cos f)` on (x, z). `f = 0` faces +z. A three.js object with `rotation.y = f` faces the same way. All models are built facing +z.
- **Local +x** for facing `f` is `(cos f, -sin f)`; `right(f)` in `core/math.ts` returns it. Formation offsets use local `(lx, lz)` with +lz forward. Watch out: in three.js (right-handed, y up) local +x is the soldier's **anatomical left** side. Models put the bow and shield in the left hand on +x. Formation code only needs to be consistent, so "+lx" simply means "local +x".
- **Distance scale:** speeds and reload times are real. Map distances and weapon ranges are scaled by `DIST_SCALE = 0.4` (GDD section 9.2). Range values in data are already scaled.
- **Soldier height:** about 1.75 m.

---

## 5. Folder layout

```
index.html
src/
  main.ts                  Boot: create Game, start loop
  game/Game.ts             Owns sim, renderer, input, UI; main loop
  game/sandbox.ts          Milestone 1 test scenario (spawns armies)
  core/                    math, rng, noise (no three.js)
  data/                    nations, players, unit types (no three.js)
  sim/                     World, commands, squads, map, nav (no three.js)
    map/                   MapData, generation, heightfield queries
    nav/                   NavGrid, A*, path smoothing
    units/                 formations, group moves, squad movement
  render/                  three.js only
    Renderer.ts            Scene, lights, shadows, fog, sky
    TerrainView.ts         Terrain mesh, water, trees, rocks, bridges
    camera/RTSCamera.ts    RTS camera
    units/                 Rigid-part models, animation, instanced renderer
    Markers.ts             Selection rings, move markers, drag preview
    StrategicView.ts       Icons for strategic zoom
    pick.ts                Ground picking against the heightfield
  input/                   Selection, input controller, hotkeys
  ui/                      DOM HUD, minimap, CSS
tests/                     Vitest unit tests
docs/                      GDD, TECH, CHECKLIST
```

---

## 6. Module contracts

The files below are the contracts. Each module may add private helpers, but the public signatures stay as written unless this doc changes first.

| Contract file | Owner module | Key exports |
|---|---|---|
| `src/core/math.ts` | core | `Vec2`, vector helpers, `forward`, `right`, `localToWorld`, `angleTo`, `wrapAngle` |
| `src/core/rng.ts` | core | `Rng` (seeded, mulberry32) |
| `src/data/nations.ts` | data | `NationId`, `NationDef`, `NATIONS` |
| `src/data/players.ts` | data | `PlayerInfo`, `PLAYER_COLORS` |
| `src/data/units.ts` | data | `UnitLine`, `UnitTypeDef`, `VisualId`, `UNIT_TYPES`, `getUnitType` |
| `src/sim/map/types.ts` | sim/map | `TerrainKind`, `MapData`, `TreeInstance`, `RockInstance`, `Bridge` |
| `src/sim/map/heightfield.ts` | sim/map | `heightAt` (ground on the mesh triangles), `surfaceAt` (walking surface incl. bridge decks), `splitBC` (cell diagonal rule shared with the terrain mesh), `normalAt`, `terrainAt`, `bridgeAt` |
| `src/sim/map/generate.ts` | sim/map | `generateMap(seed, options)`, `generateMapWithInfo` (adds river and crossing data) |
| `src/sim/nav/NavGrid.ts` | sim/nav | `NavGrid` (walkable, costs, `findPath`, `findPathLimited`, `nearestWalkable`, `lineWalkable`, `speedFactorAt`, landmarks) |
| `src/sim/types.ts` | sim | `Soldier`, `Squad`, `SquadOrder`, `FormationKind`, `MoveMode`, `Command` |
| `src/sim/units/formation.ts` | sim/units | `formationLayout`, `frontageOf`, `planGroupMove`, `SPACING` |
| `src/sim/units/movement.ts` | sim/units | `stepMovement` (alias `stepSquadMovement`) |
| `src/sim/World.ts` | sim | `World` (`spawnSquad`, `issue`, `step`, queries) |
| `src/render/Renderer.ts` | render | `GameRenderer` |
| `src/render/TerrainView.ts` | render | `TerrainView` |
| `src/render/units/UnitRenderer.ts` | render/units | `UnitRenderer` |
| `src/render/camera/RTSCamera.ts` | render/camera | `RTSCamera` |
| `src/render/pick.ts` | render | `screenToGround` (alias `pickGround`) |
| `src/render/Markers.ts` | render | `Markers` |
| `src/render/StrategicView.ts` | render | `StrategicView` |
| `src/input/Selection.ts` | input | `Selection` |
| `src/input/InputController.ts` | input | `InputController` |
| `src/ui/Hud.ts` | ui | `Hud` |
| `src/ui/Minimap.ts` | ui | `Minimap` |

---

## 7. Map and terrain data

**Milestone 1 map:** 600 m by 600 m (a real 1.5 km after the distance scale).

| Grid | Cell size | Size for 600 m | Used for |
|---|---|---|---|
| Height grid | 4 m | 151 by 151 vertices | Terrain mesh, `heightAt` (on the same 2 triangles per cell as the mesh, split by `splitBC`) |
| Terrain kind | 4 m | Same as height grid | Colours, nav costs |
| Nav grid | 2 m | 300 by 300 cells | Pathfinding, walkability |

**Terrain kinds:** Grass, Dirt, Sand, Rock, Forest floor, Shallow water (fords), Deep water, Cliff.

**Nav costs:**

| Kind | Walkable | Speed factor |
|---|---|---|
| Grass, Dirt, Sand | Yes | 1.0 |
| Forest floor | Yes | 0.75 |
| Rock (gentle) | Yes | 0.9 |
| Shallow water | Yes | 0.5 |
| Deep water, Cliff | No | 0 |
| Bridge deck (unused for now) | Yes | 1.0 (overrides water under it) |

Rocks and tree trunks block small nav cells around them. Slopes above about 35 degrees count as Cliff. A nav cell is blocked when any part of it is deeper than the shallow limit. On the bridge, only cells wholly on the deck are walkable; wet cells beside the span stay blocked. Trunk cells are never 8-neighbours of each other, so a forest never walls off a path. A flood fill from start 0 blocks unreachable pockets, so every walkable cell is reachable.

**Generation (seeded):**
1. Base hills from layered value noise.
2. Ridges with steep cliff faces in a few places.
3. A river crossing the map, carved below the water level, with 3 shallow fords (the choke points). Bridges are parked: the bridge code still works but maps place none (GDD section 21).
4. Two flattened start areas (south-west and north-east).
5. Forest clumps on noise masks, away from start areas and water.
6. Scattered rocks.
7. Terrain kinds from height, slope, water and forest masks.
8. Build the nav grid from kinds, slopes, trees, rocks and bridges.

The same seed always gives the same map.

---

## 8. Pathfinding

- **A\*** on the 8-connected nav grid. Step cost = step length x the mean of both cells' 1 / speed factor (symmetric). No corner cutting past blocked cells. Typed-array binary heap with buffers reused across searches.
- **Heuristic:** octile plus ALT landmark bounds (16 edge landmarks precomputed at map generation, the 6 best used per search), weight 1.1. Paths average about 0.5% longer than plain A*.
- **Path smoothing:** string pulling with a conservative grid ray test. A pulled leg may only cross cells at least as fast as the slowest cell it replaces, so smoothing never cuts back through a forest or ford that A* went around.
- **Unreachable targets:** a blocked goal uses the nearest walkable cell; an unreachable goal gets a path to the reachable cell closest to it. Off-map goals are clamped to the map.
- **Budget:** a single search is capped at 60,000 nodes. Soldier detours (section 9) share an 8,000-node budget per tick. A select-all move of 70 squads still costs about 30 ms in one tick; a per-tick order budget is planned for a later milestone.
- **Groups:** each squad paths on its own to its own formation slot (see section 9). Flow fields are a later option for very large groups.

---

## 9. Squads and formation movement

- A **squad** holds 12 to 16 soldiers (unit data sets the size).
- **Formation layout:** files (columns) by ranks (rows), centred on the squad anchor. Tight spacing about 1.1 m, loose about 2.2 m. Files are chosen from the frontage (width) when given, otherwise from the unit default.
- **Squad anchor** follows the path at the squad's speed (walk or run). Its facing turns toward the next leg at a limited turn rate, so the block wheels instead of snapping.
- **Soldiers** steer toward their slot (anchor plus rotated offset) with arrive behaviour, a bit faster than the anchor so they catch up, plus separation from nearby soldiers (spatial hash). They never step into blocked cells.
- **Wheeling:** the anchor turns at about 90 degrees a second walking (120 running) and slows smoothly when it has a lot of turn left. Turns over 135 degrees are an **about-face** (the rear rank leads) when the rear rank can see the waypoint; otherwise the block wheels.
- **Detours:** a soldier whose straight line to its slot is blocked follows a short local A* path (budgeted per tick, retried after 0.5 s if it fails).
- **Arrival:** the anchor stops at the target, turns to the ordered facing, and soldiers settle into slots. Squad state goes idle when all soldiers are near their slots, with a 6 s fallback for a stuck soldier.
- **Hidden per-squad state** (cached slot offsets, soldier velocities, detour paths, settle timer) lives in a WeakMap in `sim/units/motion.ts`. It rebuilds itself if missing. For bit-exact save and load, soldier velocities should move into `Soldier` later.
- **Group moves:** `planGroupMove` lays selected squads side by side along a line through the target, perpendicular to the facing. A right-drag sets facing and total frontage (Total War style). Without a drag, facing points from the group centre to the target.
- **Soldier state for render:** `pos`, `prevPos`, `facing`, `prevFacing`, `speed`, `gait` (idle, walk, run), `stride` (meters walked, used to drive leg cycles so feet never slide).

---

## 10. Rendering

- **Renderer:** `WebGLRenderer` with antialias, sRGB output, ACES tone mapping, PCF shadows with `shadow.radius` for soft edges (three r186 removed `PCFSoftShadowMap`). Shadow map 4096 (2048 on small GPUs), with texel snapping so shadows do not shimmer while panning.
- **Lights:** a warm sun (directional, casts shadows; its shadow box follows the camera target), sky-ground hemisphere light. Light fog fades distant terrain.
- **Terrain mesh:** one non-indexed, flat-shaded mesh from the 4 m height grid. Each triangle gets one colour from its terrain kind, slope and a little noise. This gives the low poly look.
- **Water:** low poly plane with gentle animated vertex waves and transparency.
- **Vegetation:** `InstancedMesh` for each tree and rock type. Pines are stacked cones, broadleaf trees are lumpy icosahedrons.
- **Bridges:** simple plank decks with posts (supported, but maps place none for now).
- **Draw calls:** instancing keeps the whole scene well under 300 draw calls.

---

## 11. Unit models and animation

**Rigid-part soldiers.** Each soldier is a set of low poly parts (pelvis, torso, head, upper arms, forearms, thighs, shins, plus headgear, weapon, shield, quiver). Each part hangs on a bone. There is no skinning. This keeps the look crisp, makes ragdolls easy later (one physics body per part), and lets us draw every part with `InstancedMesh`.

**Visual archetypes.** Each `VisualId` in `data/units.ts` maps to a part list in `render/units/visuals/`. A part names its bone, its geometry, its local transform and a colour slot: skin, cloth, metal, wood, leather, nation primary, nation secondary, or player colour.

**Instancing.** Each visual's parts are merged into one geometry. Every vertex carries its bone index, a paint mode (fixed colour, player colour, or per-soldier skin tone) and a shine value. One `InstancedMesh` per visual draws every soldier of it. The instance matrix holds the root (position, facing). The bone matrices, solved on the CPU, go in a float data texture that a patched `MeshStandardMaterial` (plus depth and distance materials for shadows) reads with `texelFetch`. So 9 visuals cost 9 draws plus 9 shadow draws. Only the texture rows in use are uploaded each frame.

**Animation clips.** Clips are keyframed bone rotations (and pelvis offset) with cubic easing between keys, written in code:
- `idle`: breathing, weight shift, small fidgets with a random phase per soldier.
- `walk`, `run` and a short-step clip for slow speeds: leg cycles driven by `stride` (distance walked) through a speed-indexed gait table (0.1 m/s steps, measured cycle lengths: walk 1.51 m, run 2.49 m, short step 0.96 m), so feet plant and never slide, even while blending. Backing up plays the gait in reverse. Arm swing and torso twist match the legs.
- **Ground following** within 150 m: hip tilt, per-foot leg IK and a smoothed body ground level keep feet planted on slopes. Foot lock within 60 m.
- Weapon carry poses per weapon type (spear upright, sword at the side, bow in hand) blended on the upper body.
- Blending: smooth cross-fade by speed between idle, walk and run.
- Milestone 2 adds: charge, attack swings, block, shoot and reload, hit reactions, death into ragdoll, and hit-stop.

**Level of detail.** Full pose every frame under 70 m, 30 Hz to 150 m, 15 Hz to 300 m, 6 Hz beyond. Soldiers are culled one by one against the camera view (with a 2 m margin for shadows). In strategic zoom, soldiers fade out and icons take over. A cheaper far-distance mesh is a later option: a full army on screen is about 1 million triangles per pass.

---

## 12. Strategic zoom

`RTSCamera.strategicT` goes from 0 (close) to 1 (far) between about 170 m and 260 m camera height. As it rises:
- soldiers fade out and squad icons fade in (a shield badge in player colour with a glyph for the unit line),
- selection rings turn into icon outlines,
- terrain colours shift slightly toward a map look.

---

## 13. Input and selection

| Input | Action |
|---|---|
| Left click | Select a squad (nearest soldier under the cursor) |
| Left drag | Box select own squads. When the box holds any military squad or supply wagon, only those are taken (citizens, merchants, priests, scouts, scholars and caravans are left out). A box of civil units only takes them all |
| Shift + click or drag | Add to or remove from selection |
| Double click | Select all own squads of that type on screen |
| Right click | Move (every unit runs). Near an enemy (within 28 px): attack it |
| Right drag | Move with facing and frontage set by the drag |
| Shift + right click | Queue the order (move, attack, structure attack, work) after the current one (section 32) |
| Shift + right drag | Queue a move with facing and frontage (slots planned from where each squad's queue ends) |
| Ctrl or Shift + 1 to 9 | Save control group (Shift works in Chrome, which keeps Ctrl + 1 to 8 for tabs) |
| 1 to 9 | Select control group (double tap to jump the camera) |
| Ctrl + A | Select all own military squads |
| H | Stop (halt) |
| F | Toggle tight and loose formation |
| R | Attack Move tool: left click a spot, squads march there and fight what they meet (section 32) |
| W A S D, arrows, screen edge | Pan camera |
| F8 or the cursor button | Toggle mouse confinement during a match. Escape releases it. |
| Q and E, or middle drag | Rotate camera |
| Mouse wheel | Zoom (into strategic zoom when far) |
| Space | Jump to the selection |
| Home | Jump to your start area |
| Escape | Clear the selection |
| Right click on an enemy squad | Attack it (Alt: attack at a run, a charge) |
| G | Toggle Hold Fire |
| V | Cycle stance: aggressive, defensive, stand ground, skirmish |
| M | Mute or unmute sound |
| B | Build menu for selected citizens |
| Period (.) | Next idle citizen (jumps the camera) |
| Ctrl + period | Select all idle citizens |
| Q and E while placing | Turn the building ghost (the camera does not turn) |
| Z X C T Y U I O P J K L N | Build menu and building panel buttons, in order |
| Shift + click or Shift + hotkey on a train button | Train 5 |
| Right click on a train button | Toggle repeat |
| Right click on an own building with civil units selected | Work there (caravans at a Market take a trade route) |

**Escape order:** a drag in progress, then placement, then the governor panel, then the build menu, then the selection.

**Toggle rule (F and R, hotkeys and HUD buttons):** if every selected own squad is tight (or walking), switch all to loose (or running); otherwise set all to tight (or walking).

**Right-drag facing:** the drag from A to B is the new front line; the troops face so that a left-to-right drag on screen makes them face away from the camera (`f = atan2(d.z, -d.x)` for the normalised A to B direction `d`).

---

## 14. UI

- Plain DOM and CSS over the canvas. Simple and clean for the prototype.
- **Top bar:** resource placeholders and the game clock.
- **Bottom panel:** a 56 px tile per selected squad (badge, soldiers alive with a health bar, rank, a state or job icon; the rest in its tooltip) in whole columns that scroll past two rows, and a row of icon commands with the stance row under it. Section 32 (compact HUD) has the details.
- **Minimap:** bottom right. Terrain colours, squad markers in player colour, the camera view outline. Left click jumps the camera. Right click orders a move and shows the same 3D move markers as a map right click.
- **FPS and sim time** in a corner when `?debug=1`.

---

## 15. Combat (milestone 2)

GDD section 9 is the game rule. This section is how the sim and render do it.

### 15.1 Rules

- **Outcomes are decided in the sim** with `world.rng`. Physics never decides who dies. Ragdolls, debris and stuck arrows are render-only.
- **Ragdolls are a small Verlet solver in render** (joints as points, bones as distance constraints, ground from `surfaceAt`). No physics engine yet; Rapier stays an option for wall debris in milestone 4.
- **Data:** weapons in `src/data/weapons.ts` (melee and ranged, armour deflect, shield block), unit combat fields in `src/data/units.ts`.
- **Contracts:** combat fields on `Soldier` and `Squad`, `Projectile`, `SimEvent` and the `attack` and `setStance` commands in `src/sim/types.ts`; `EventLog` in `src/sim/events.ts`; `World.projectiles`, `World.events`, `World.newProjectileId()`; `stepCombat`, `orderAttack`, `orderStance` and `hitChanceLabel` in `src/sim/combat/index.ts`.
- **Order of a tick:** commands, movement, combat, then destroyed squads leave `world.squads`.

### 15.2 Targets and engagement

- **Acquisition range** by stance: aggressive = ranged weapon range or 40 m for melee; defensive = 15 m or when attacked; stand ground = only what is within reach or range, the squad never moves (its free men still step out up to 6 m to a lone enemy and go back, play-test round 15 swarm); hold fire = never shoots, melee only when attacked; skirmish = ranged squads back away from melee enemies inside 25 m.
- Each squad keeps one `target` squad. An attack order sets it. Otherwise the stance picks the nearest enemy in acquisition range, preferring one that attacks this squad. Re-checked every 0.5 s.
- **Melee squads** with a target move their anchor toward it. Inside 30 m an attack order becomes a **charge** (15.4). Soldiers pair into **duels** when within reach + 0.6 m of a free enemy soldier: each soldier holds at most one `foe`; a soldier may be the foe of up to 2 enemies (flanked). Duellists stand about 0.8 x the longer reach apart, facing each other. Soldiers without a foe keep their formation slots, and the engaged squad's anchor creeps toward the enemy (0.2 m/s) to keep the line in contact.
- **Ranged squads** with a target in range stop, face it and shoot. Out of range under an attack order they move to 85 percent of range. Bows shoot one by one (staggered reloads). Volley weapons (`volley`) fire by rank: the front rank fires together, then the next rank, spread over the reload time. Japan's Teppō Ashigaru rotate ranks after each volley (rotating volley, GDD 5.1).
- **Line of fire:** bullets and round shot do not fire through friendly soldiers (any within 1.5 m of the first 70 percent of the line). Arrows arc and ignore this.
- Ranged squads caught in melee fight with their sidearm.

### 15.3 Hit tables

**Ranged shot** at a target soldier (a random living soldier of the target squad, biased to the nearest rank):

`p = accuracy x falloff x size x cover x height x moving x (1 - 0.5 x suppression) x wounded x rank`

- falloff = 1 - 0.65 x (distance / range)^1.5; size = 1.6 for cavalry, 1 for infantry; cover = 0.75 in forest; height = 1.15 when the shooter is more than 3 m higher, 0.9 when lower; moving = 0.85 walking, 0.75 running; wounded shooter 0.8; rank +5 percent per rank.
- **Streak smoothing** (GDD 9.1): each shooter keeps a miss count; p is raised by 15 percent per miss in a row (cap 0.95) and the count resets on a hit.
- A miss lands near the target. A hit then goes: **shield** (target has one, shot within 70 degrees of its front): `SHIELD_BLOCK x (1 - pierce)` (x 0.3 for bullets); **armour**: `ARMOR_DEFLECT x (1 - pierce)`; otherwise **kill** with `killShare`, else **wound**. A second wound kills.
- **Canister** (cannon target inside `canisterRange`): a 20 degree cone; each soldier in it has p = 0.35 x (1 - d / canisterRange), then kill 0.8 or wound.

**Melee swing** of A at B:

- Land chance = 0.55 + 0.3 x (skill A - skill B) - 0.2 x fatigue A + 0.25 if B faces away (more than 90 degrees) + 0.03 x rank A, clamped 0.1 to 0.9. Led squads (general's aura or Inspire) gain 0.05 skill; wounded soldiers lose 0.1.
- Not landed: **parry** or **miss** (weighted by B's skill).
- Landed: **shield** (from the front) `SHIELD_BLOCK x (1 - 0.5 x pierce)`; **armour** `ARMOR_DEFLECT x (1 - pierce)`; then **kill** with 2 x `kill`, **wound** with 2.5 x `wound`, else an armour glance. Per swing that is about 3 to 6 percent kills, so a 10 vs 10 fight of older ages lasts about 60 to 120 s (GDD 9.6).
- Swing interval: random in [swingMin, swingMax] x (1 + 0.6 x fatigue) x 1.2 when wounded.

### 15.4 Charges (GDD 9.5)

- A melee attack order inside 30 m sets `charging`: run speed, and `chargeSpeed` in the last 8 m (the burst).
- **Bracing:** a squad whose melee weapon has `brace` above 0.5, standing still, not engaged, with a charging enemy inside 20 m within 60 degrees of its front, sets its front soldiers to `brace`.
- **Impact** (a charger's first contact): force = mass x speed / 1000 (infantry about 0.4, cavalry about 6).
  - Into braced spears: cavalry soldiers die with chance 0.35 x brace, others are knocked down; the charging squad stops. Event `chargeImpact` with `braced`.
  - Unbraced: each defender within 1.5 m is knocked down with chance min(0.9, 0.25 x force) and killed with 0.15 (0.35 for lances); chargers swing at once.
  - Knockdown: action `knockdown` for 2.5 s (render ragdolls the body, then plays a get-up).
- After impact `charging` clears and the melee goes on as duels.

### 15.5 Artillery

- `squad.gun` moves with the squad. Moving limbers it (`deployed` false). After stopping, `setupLeft` counts down from the weapon's `setup` (25 s), then it is deployed. The crew's formation slots sit around the gun (2 at each wheel, behind).
- Reload time is scaled by 4 / living crew. Crew soldiers play `reload` (ramming and loading) and `fire`.
- **Round shot:** the aim point is the target squad's centre plus an error (standard deviation 3 percent of the distance + 1 m). The ball flies a flat arc to the aim point, then **skips**: each ground contact keeps 70 percent of its speed and loses most of its height, up to 3 skips or until it drops under 20 m/s. While under 2 m above the ground, any soldier (either side) within 0.6 m + body radius of the ball's path this tick is hit: kill (`killShare`) or wound, and the ball loses 15 percent speed per man (GDD 9.8). Events `bounce` and `impact`.
- `gun.firedAt` is set on every shot; render plays the recoil.

### 15.6 Suppression and fatigue

- There is no morale (play-test round 1). A fight ends when a squad dies or leaves by order (a move order, the army's retreat rule or the Retreat button).
- **Suppression** (0 to 1): a bullet passing within 3 m adds 0.04, round shot within 6 m adds 0.15, an arrow 0.01. It decays 0.1 per second. It only spoils aim.
- Recovery: +1.5 per second when not engaged, no enemy within 40 m, suppression under 0.2 and nothing hit or shot at the squad in the last 5 s, up to the starting value. (Without the 5 s rule, archery could never break a squad.)
- **Retreating** (`Squad.retreating`): the squad ignores orders, does not fight and runs. The retreat order sets and clears it.
- **Fatigue** per soldier: +0.004/s walking (never past 0.25 from walking alone), +0.02/s running, +0.03/s in melee, -0.04/s at rest. Speed x (1 - 0.3 x fatigue). A long march leaves troops a little tired, never spent.
- **Wounds:** speed x 0.8, accuracy x 0.8, skill -0.1; a short `hit` flinch.

### 15.7 Deaths and veterancy

- Death: `alive` false, `diedAt` set, event `death` with the push direction (attacker to victim) and force (melee 0.3, arrow 0.2, bullet 0.4, round shot 1, charge 0.8). Dead soldiers stay where they fell; movement ignores them; render keeps the corpse.
- The killer's squad gets `kills`; rank thresholds 10, 25 and 50 kills (event `rankUp`).
- All dead: `destroyed`, event `squadDestroyed`, and the squad leaves `world.squads` at the end of the tick.

### 15.8 Render, effects and audio

- **Units:** combat clips per weapon kind (swing variants, block, bow draw and release, gun aim, fire and reload, ramming, brace, flinch, knockdown and get-up, flee). Clips start from `actionStart`. Hit-stop: a kill or heavy hit freezes both soldiers for 2 to 4 frames (GDD 3). Deaths and knockdowns become Verlet ragdolls from the current pose, with the event's push. Corpses stay 90 s (cap 600, oldest fade first), then sink away.
- **Mounted soldiers:** `MountRenderer` draws the horse (walk, trot, canter and gallop from speed and stride) and returns the `Seat`; the rider sits on it with a straddle pose and upper-body combat clips.
- **Guns:** `GunRenderer` draws carriage, barrel and wheels (wheels roll with distance), the limbered look, and recoil from `firedAt`.
- **Effects:** arrows in flight and stuck in the ground and in shields, bullet tracers (very faint), muzzle smoke and flash, cannon smoke, round shot with dust at each skip, dust at charge impacts, splinters on shield blocks. Nearby cannon fire and cavalry impacts shake the camera. No gore.
- **Audio:** synthesised with WebAudio from events: bow twang, arrow thuds, sword clashes, shield knocks, musket cracks, cannon booms, charge rumble and horn. Distance falls off from the camera target; far views are quieter. M mutes. Audio starts after the first click (browser rule).

### 15.9 Input and UI for combat

- Right click on an enemy squad (with own squads selected) = **attack**; Alt + right click = attack at a run (charge). The cursor is a crosshair over an attackable enemy.
- **G** toggles Hold Fire. **V** cycles stance: aggressive, defensive, stand ground, skirmish.
- A thin line runs from each selected squad to its target.
- Squad cards show the name, the state (Ready, Engaged, Charging, Retreating), wounded count, kills and rank chevrons, and stance buttons.
- Hovering an enemy with own ranged squads selected shows **Hit chance: Low, Medium or High** (from `hitChanceLabel`).
- Strategic icons show an engaged mark (crossed swords) and a retreat mark (white flag).

### 15.10 Built details (milestone 2)

- **Sim files:** `src/sim/combat/` (targeting, melee, ranged, projectiles, charge, artillery, condition, damage, tables, state, scan, constants). `releaseCombat(world, squads)` takes squads out of combat on a move or stop. World adds `soldier(id)`, `squadOfSoldier(id)`, `soldierIdLimit` and `timings`. Formation adds `squadLayout(type, ...)` and `layoutInto` (per-type spacing and gun crew slots); markers and previews use `squadLayout`.
- **Timing:** a melee `swing` event is pushed when the blow lands, 0.45 s into the 0.8 s swing clip. Render times strikes to it.
- **Charges:** the unbraced kill chance applies to knocked-down defenders. Infantry charging braced spears stop, with no knockdowns. A charge that never makes contact ends after its run-in time. Mounted knockdowns rock the rider in the saddle; only deaths throw riders off.
- **Rotating volley:** a rank waits 5 s after firing before it rotates to the back.
- **Gun muzzles** live in `GUN_MUZZLE` in `src/data/units.ts`; the sim fires from there and effects put smoke there.
- **Events:** `wound` carries its cause; `squadDestroyed` carries the squad's last position.
- **Render:** gun, lance and rammer carry poses; the bow carry is a ready hold. Ragdolls: at most 64 at once within 120 m; beyond that a canned fall. Horses (`MountRenderer`, built with the map so they pitch to slopes) walk, trot, canter and gallop; `fallAt` fells a horse even when it was culled. Gunners finish their reload clip early and stand ready for the rest of a long reload.
- **Tests:** CPU-timing tests run only with `npm run test:perf` (serial, `PERF=1`), because they flake when the suite runs in parallel.

### 15.11 Budgets

Combat adds at most 2.5 ms per tick at 1,000 soldiers in melee and shooting. No per-tick allocations in steady state, except new projectiles and events.

## 16. Performance budgets

| Item | Target |
|---|---|
| Frame rate | 60 fps with 1,000 soldiers on screen on a mid-range GPU |
| Sim tick | Under 4 ms at 1,000 soldiers |
| Path search | Under 2 ms each on the 300 by 300 grid |
| Draw calls | Under 300 |
| Load to playable | Under 3 seconds for milestone 1 |

---

## 17. Save and load

A save is the match options (`GameOptions`: seed, rules, players, tutorial) plus the record of every command the World applied, each with its tick (`World.recorder`, started by Game at the first tick), and the tick it was saved at. The sim is deterministic (seeded `Rng`, no `Math.random` or `Date` in `src/sim`; tests check same seed, same result), so loading builds a new Game from the options and replays the record headless and fast: before each tick the commands recorded at that tick are issued, then the World steps. While replaying, `World.replaying` is true and the AI does not think (its commands are in the record); after the last recorded tick the AI starts thinking again from what it sees, with fresh internal plans. Render, audio and UI are rebuilt from the sim. Saves live in IndexedDB (localStorage fallback) with an autosave every few minutes and on Quit to Menu. The replay runs in chunks with a progress bar so the page stays responsive.

---

## 18. AI plan

The AI is a sim-side player that reads the world like a player would (fog of war applies) and issues the same `Command`s. It runs on its own schedule (for example every 0.5 s), never every tick. Difficulty changes reaction time, planning depth and mistakes. Only Expert gets resource bonuses (GDD section 14).

---

## 19. Testing and debugging

- **Unit tests** (Vitest) for sim logic: map determinism, nav paths, formation layout, group move plans, squad arrival.
- **Browser play-test** after each milestone in the dev server.
- **Debug flag** `?debug=1`: nav grid overlay and sim stats (FPS, sim ms, squad and soldier counts, camera height). A path overlay for selected squads is planned for later.

---

## 20. Milestones

| # | Milestone | Main modules |
|---|---|---|
| 1 | Map, camera, squads moving in formation, selection, orders, strategic zoom, minimap | core, data, sim/map, sim/nav, sim/units, render, input, ui |
| 2 | Combat: hit chance, duels, morale, charge, arrows, cannons, ragdolls | sim/combat, render/effects, Rapier |
| 3 | Economy, cities, ages, Auto Farms, caravans | sim/economy, sim/cities |
| 4 | Sieges, capture, Fortify, traps, rebuilds; all Ancient to Gunpowder units | sim/combat, sim/capture, sim/forts, render/forts, render/units |
| 5 | Armies, orders, generals, alerts | sim/armies, ui/alerts |
| 6 | AI opponent (section 25) | sim/ai |
| 7 | Map objectives, relics, wonders, events | sim/objectives |
| 8 | Post-MVP: late ages, their units and vehicles, rail (the MVP ends at the Enlightenment age, GDD 4) | |
| 9 | Menus, tutorial, save and load, polish | ui, game |

---

## 22. Economy, cities and ages (milestone 3)

GDD sections 4, 6 and 7 are the game rules. This section is how the sim, render and UI do them.

### 22.1 Data and contracts

- **Data:** `src/data/resources.ts` (resources, start stock, gather rates, cap formula numbers), `ages.ts` (8 ages, costs, times, arrival bonus, art era), `buildings.ts` (types, costs, build time in worker-seconds, footprints, workers, site needs, what each trains, farm slots, territory radius and population per city level, city spacing), `techs.ts` (4 Library tracks of 4 levels, city limit), `roster.ts` (unit line by nation and age, `unitForAge`), and the economy fields of `units.ts` (`role`, `cost`, `trainTime`, `pop`, civil units, the `cart` mount).
- **Sim types** (`src/sim/types.ts`): `PlayerState`, `City`, `FarmSlot`, `Building`, `TrainItem`, `ResearchItem`, `TradeRoute`, `Job` and `Squad.job` / `Squad.manualAt`, the economy commands (each carries `player`; the sim checks ownership) and economy events. Map: `Deposit` and `Region` on `MapData`.
- **World:** `playerStates` (index = player id) and `player(id)`, `cities`, `buildings`, `routes`, `territory`, lookups `getBuilding` and `getCity`, `addBuilding`, `removeBuilding`, `addCity`, `removeCity`, id allocators. Economy commands go to `applyEconomyCommand`; `stepEconomy` runs after combat each tick. A direct move order clears a civil unit's job and sets `manualAt`.
- **Modules:** `src/sim/economy/` (players, gathering, caps, governor, construction, training, research, ages, line upgrades, trade, attrition, supply, skirmish start) and `src/sim/cities/` (territory grid, placement checks, footprints on the nav grid, Auto Farms slots, city levels, regions, deposits, city names).

### 22.2 Economy rules

- **Gathering:** each citizen working at a finished gather building adds `GATHER_RATE[resource]` per second (scholars at the university gather knowledge). A woodcutter camp must stand within 25 m of at least 8 trees. A mine's centre must be on a stone or metal deposit; the deposit decides what it gives. Deposits never run out (Rise of Nations style). Farms only stand on a city's farm slots.
- **Gather caps (GDD 6.5):** per player per resource per minute: `(CAP_BASE + CAP_PER_CITY_LEVEL x sum of city levels) x (1 + 0.25 x Commerce level)`. Gathering above the cap is lost and the top bar marks that resource as capped. Trade income counts toward the wealth cap.
- **Economy Governor (GDD 6.2)** runs every 2 s and on changes. Idle citizens build and repair first. The governor divides gatherers among food, timber, stone, metal and wealth by preset or custom percentages. It counts direct work orders toward targets but leaves them in place. Full or missing sites redistribute their share among other positive targets. Only surplus gatherers move, with nearest openings first. Off keeps existing jobs. Scholars can be sent to universities separately. Caravans, merchants, priests and scouts are outside the gathering split.
- **Construction:** a `build` order pays the cost at once and places a site. Each building citizen adds 1 worker-second per second; the site is done at the type's `buildTime`. Cancelling refunds all before work starts and half after. Solid buildings block their nav footprint from the moment the site is placed; squads whose paths cross it re-path. Damaged buildings are repaired by citizens at 1 integrity per worker-second x 10.
- **Training (GDD 6.6):** the cost is paid when an item is queued (refunded on cancel). Time = `trainTime`, 15 percent less with Military 2. The new squad appears at the door and walks to the rally point. **Repeat** (right click a train button): the building keeps training that unit while affordable and under the population cap. A queue waits when the cap is reached.
- Each city contributes `POP_PER_CITY_LEVEL[level]` population capacity plus housing, research and nation bonuses. The total has no fixed ceiling. Each squad takes its type's `pop`.
- **Research (GDD 6.5, manual):** one item at a time per library: a tech or the next age. Science research shortens times. Ages: cost and time from `ages.ts` (10 percent cheaper with each of Science 3 and 4); on arrival the player gets the age's bonus resources, an `ageUp` event fires (render runs the wave) and new line units unlock.
- **Line upgrades (GDD 4):** when the player's age allows a newer unit in a line (`unitForAge`), the training building offers **Upgrade**: price = 3 x half the new unit's cost. On purchase every squad of that line swaps to the new type in place (same soldiers alive, new spacing and weapons) and new training uses it. Event `lineUpgraded`.
- **City levels:** 1 to 5 by the number of finished buildings in the city: 5, 9, 14 and 20 for levels 2 to 5. Level raises territory radius, population, farm slots and gather caps. Event `cityLevel`.
- **Founding cities:** citizens build a Town Hall at a site at least `CITY_MIN_SPACING` from every city, not in enemy territory, within the city limit (2 plus Civic research). The first city is the capital.
- **Territory:** a city owns the ground within its radius (`TERRITORY_RADIUS[level]`, +10 m per Civic 2 and 4); where two cities overlap, the nearer one wins. The `Territory` grid has 8 m cells and a `version` that bumps on change.
- **Attrition (GDD 7.1):** every second, each soldier standing in enemy territory and out of supply dies with chance 0.002 (about 11 percent a minute), halved by Military 3. Supply: own territory, or within 30 m of an own supply wagon (45 m with Military 3). Death cause `attrition`.
- **Supply wagons** heal: a wounded soldier within 15 m of one loses his wound after 20 s.
- **Trade (GDD 6.4):** each city with a finished Market has routes to the 2 nearest other own cities. A new caravan takes the nearest route that has none and runs it back and forth on its own. Each arrival pays `0.035 x path length x (1 + 0.15 per Commerce 1 and 3)` wealth (event `tradeArrived`). A route without a caravan fires `routeMissing` every 30 s with the region of its market city; the UI shows it. Killed caravans free their route.

- **Free Cities.** Persia adds independent trading towns shared by every player. These towns do not trigger defense raids. The Market lists them by number and specialty. Click a town to send an idle caravan or order a new one at the Market serving its route. The number opens diplomacy. The `tradeTo` field on a training order reserves the destination city through training, even if route IDs change. Cancelling releases the reservation.
- **Byzantine upgrades.** District buildings stay operational during the 30 s first upgrade and 60 s second upgrade. The order pays up front. New effects and artwork take effect on completion.

### 22.3 Skirmish start

Each player starts with a finished capital Town Hall at their start area (with its farm slots planned), 6 citizens, 1 scout, `START_RESOURCES`, Ancient age, and the city's territory. `?battle=1` keeps the milestone 2 battle sandbox.

New skirmishes start at zero wealth on every resource setting. At normal resources, selling a lot each of stone and metal at a Market funds the first age advance. Saves record the starting balance so older command logs can still spend their original opening wealth.

### 22.4 Render

- **Buildings:** a procedural low poly kit per nation and era (Japan: timber frames, white plaster, curved tiled hip roofs; Egypt: mudbrick and limestone, flat roofs, pylon gates, palm-log beams; England: timber frame and wattle with thatch, then stone and slate, later brick). Eras change materials and some forms (1 primitive, 2 medieval, 3 early modern, 4 modern concrete and steel). Each type reads at a glance: Town Hall biggest with a banner in player colour; Barracks with a training yard and weapon racks; Stable with stalls; Siege Works with a crane; Market with stalls and awnings; Library with a tower or dome; University with a courtyard; Temple per nation (shrine with a torii, temple with pylons, church with a spire); Woodcutter with log piles; Mine with a headframe and spoil heap; Farm a field with crop rows that grow and ripen.
- **Construction:** scaffolding, and the building rises with progress.
- **Age-up wave:** a ring of light sweeps out from the capital; each building swaps to the next era's model as the ring passes.
- **Territory:** soft border lines on the terrain in each owner's colour; minimap tint.
- **Deposits:** big pale stone boulders with cut blocks; dark metal rock with copper veins, crystals and glints; warm gold rock with yellow veins and nuggets; a ground bed under each (see section 32, deposits).
- **Civil units:** citizens with tools (hoe, axe, pick, hammer) and work clips; scholars with books; priests per nation; scouts on horses; caravans and supply wagons as carts pulled by a mule or ox, with the driver seated.

### 22.5 UI and input

- **Top bar:** each resource with its rate per minute and a red mark when capped; population used and cap; age name; clock; an Economy Governor button.
- **Building placement** starts on the world grid. A green ghost marks a legal position. Red comes with a reason. Q and E turn the ghost in 15° steps, and the search for a nearby legal position preserves that facing. Left click places, Shift keeps placing, and right click or Escape cancels. Workplaces show capacity during placement and construction, then assigned gatherers when selected.
- **A building selected:** its panel shows train buttons (cost, time; right click toggles repeat), the queue with progress and cancel, rally point (right click on the ground), research list and the age-up button (library), line upgrade buttons (training buildings), the Auto Farms button (Town Hall), worker count with add and remove (gather buildings), and construction progress for sites.
- **Notifications** (top right, under the top bar): stacked cards that fade after a while: route missing (with the region; click jumps there), research done, new age, building done, city level, not enough resources or population. Milestone 5 adds attack alerts.
- **Hotkeys:** B opens the build menu for selected citizens; period (.) selects the next idle citizen; Ctrl + period selects all idle citizens.
- **Picking:** left click on a building selects it (its footprint under the cursor). Right click on a building with civil units selected sends them to work there.

### 22.6 Budgets

The economy tick stays under 1 ms with 300 civil units and 150 buildings. Buildings draw in a few dozen draw calls (instanced or merged per nation, era and type).

### 22.7 Built details (milestone 3)

- **Nav grid:** `NavGrid` has `version` (bumped when a footprint blocks or frees cells), `addObstacle`, `removeObstacle` (ref counted, restores the terrain speed), `hasObstacle` and `terrainSpeed`. `src/sim/nav/repair.ts` `repairPath` splices a path around a new footprint, or plans it again when that fails. Soldier detours are dropped when `version` changes. A footprint blocks the cells whose centre is inside it.
- **Placement:** solid buildings need a ring of walkable cells around them. Slope limits: 14 degrees mean, 25 degrees local. One mine per deposit. Free farm slots (also ones that open at later levels) are reserved for farms. A new Town Hall keeps `CITY_MIN_SPACING` from founded cities and from Town Hall sites. `buildingAt(world, x, z, pad)` picks a building by footprint.
- **Regions and deposits:** `regionAt` returns -1 on a map without regions; region ids equal their index in `map.regions`. Each start has 1 stone and 1 metal deposit within 55 m; 6 to 10 more stone and metal deposits and 4 to 6 oil deposits are spread over the map, with 8 to 12 named regions.
- **Caps:** each gather cap is an allowance that refills at cap / 60 per second and holds 20 s of cap. Gathering above it is lost; lumpy trade income still fits. Rates are per minute over the last 60 s; the capped flag stays on for 3 s.
- **Governor:** at most 12 assignments per run, at most 4 path searches per tick across the economy. A worker that cannot reach its spot 3 times leaves and skips that building for 30 s.
- **Workers:** each gets a stable spot just outside a solid footprint (inside the field for a farm), faces the building and holds still with action `none`. Nobody works while retreating or in melee. Builders of a gather building stay on as its first workers. Workers of a razed or removed building walk home to the nearest own Town Hall. `civilPhase(world, squad)` (`idle`, `walking`, `working`) is exported for render and UI. Scholars gather at a university with job kind `gather`; repair is job kind `build` on a finished building; caravans use `trade`.
- **Civil units** spawn with stance `holdFire`: they defend themselves but never chase. A direct attack order clears a civil unit's job, like a move.
- **Training at the population cap:** the order is accepted and paid. When the item is ready it waits, and one "Population cap reached" notice fires per wait. The queue holds 10 items.
- **Research effects:** melee skill boosts go onto squads as per-player boosted copies of the unit type. Accuracy (Military 4) goes through `SquadCombat.accuracy` (default 1), used by ranged fire and `hitChanceLabel`. On `ageUp` every building of the owner gets its new `era` in the same tick, and the event carries the capital's x and z.
- **Line upgrades:** price 1.5 x the new unit's cost. Squads swap type in place and keep their living soldiers; queued items and repeat switch too. `World.squadName(owner, type)` gives the new ordinal name.
- **Trade:** each route keeps its nav path and plans it again when `NavGrid.version` moves. An arrival pays only within 20 m of the leg end. Routes are rebuilt when a hash of cities and finished Markets changes (checked once a second), so razed Markets and captured cities drop their routes. Caravans skip leg logic while in melee.
- **Stats:** soldiers lost, kills, units trained, buildings finished and resources gathered per player (`PlayerState.stats`). `World.timings.economy` gives the economy tick time.
- **Render, buildings:** models build on first use and are cached per type, nation and era (about 5 ms each). The renderer keeps its own displayed era per building and swaps it as the age-up ring passes, with 1.6 s of scaffolding; the next era's models are built ahead while a library researches the age. Sites clip by progress and hide props until finished; shadows clip the same way. Strategic zoom dithers models into footprint blocks. Two-sided cloth carries a flag in the layer value. Territory borders are smoothed contours of the owner grid with a fill in strategic zoom. Oil derricks show from the human player's age 6. `BuildingRenderer` exposes `drawCalls`, `drawnModels` and `waveRunning`.
- **Render, civil units:** shader encoding `rwPart.x = bone + 16 x item group`; the paint texel w = skin tone + 2 x item group. Item groups other than 0 collapse in the main and shadow passes unless the instance selects them (tool swapping). `CartRenderer` draws caravans and supply wagons with a seated driver. A work clip plays when the soldier stands still (speed 0.08 m/s or less) within footprint / 2 + 6 m of his job building (+24 m at woodcutter camps). Scouts ride horses with light tack (MountRenderer has 6 batches; `add` and `fallAt` take a light flag). Short staff items (books) use one-handed sword clips.
- **Effects and audio:** site dust, a dust burst on `buildingDone`, capped chimney smoke, wood chips, trade sparkles, the age-up light burst; work sounds (chop, pick, hammer), chime, coins, train horn, age-up fanfare, refused click and research page turn, rate limited, and notice sounds for the human player only.
- **UI:** the build menu, governor flag, placement type and panel hotkeys live in `Selection.ui` (`src/input/UiState.ts`); the selected building is `Selection.building`. Some UI numbers copy sim tuning (queue max 10, line upgrade x1.5, Science and Military discounts, 8 builder spots minimum); the sim stays the authority and refuses with a red card when they differ.
- **Tests:** vitest has a 30 s per-test timeout so the heavy combat tests pass when files run in parallel. `tests/sim/economySoak.test.ts` runs 330 s of a two-player skirmish driven by commands.

---

## 23. Sieges, forts and capture (milestone 4)

GDD sections 5.5 to 5.8, 7.2 to 7.4, 8 and 13 are the game rules. This section is how they are built. Milestone 4 also brings every unit of the Ancient to Gunpowder ages (moved up from milestone 8, so the AI and the player can field an army in every early age).

### 23.1 Data and contracts

- **Units** (`src/data/units.ts`): 51 new units for the Ancient to Gunpowder ages (the `ROSTER` rows of ages 1 to 4 are now all defined), 3 rams and the Warwolf. New weapon families `sling`, `throw` (fire pots) and `crew` (siege engine crews with empty hands); new mount `chariot` (2 horses, a driver and the fighter; one soldier per chariot). `GunId` now also names the siege engines (`oyumi`, `ballista`, `ishihajiki`, `manjaniq`, `trebuchet`, `warwolf`, `ozutsu`, `midfa`, `bombard`, `ram`, `ladder`); `SIEGE_ENGINES` lists them. A siege squad is a crew serving one engine, exactly like a gun crew (`Squad.gun`).
- **Weapons** (`src/data/weapons.ts`): melee `pike`, `axe`, `khopesh`, `ram`; ranged `shortbow`, `sling`, `firepot`, `great_crossbow`, `stone_thrower`, `trebuchet`, `warwolf`, `bombard`, `tower_bow`. Projectile kinds `sling`, `firepot`, `bolt`, `stone`. Every weapon has `structure` (integrity a hit takes off a structure; 0 = cannot hurt walls). Ranged weapons have `splash` (area radius; fire pots and stones).
- **Extras** (`src/data/roster.ts`): `EXTRA_UNITS` and `extrasFor(nation, building, age)`: units trained beside the line units, never line-upgraded (rams, Classical to Gunpowder; the Warwolf, one at a time). Generals and engineers join in milestone 5.
- **Buildings** (`src/data/buildings.ts`): `BuildingKind` `normal`, `piece` or `fort`. Pieces: `wall`, `gate`, `tower` (placed by Fortify; their size, cost, build time and integrity come from the plan). Standalone forts: `watch_fort`, `border_fort`, `supply_fort`, `siege_fort`, `river_fort`. Only `normal` buildings count toward a city level.
- **Forts** (`src/data/forts.ts`): layouts and nation specials, ring margins, wall styles per nation and era (names, material, heights, costs, integrity, tower weapon, build time per meter), `MAX_SEGMENT` (10 m), `GATE_WIDTH`, `TOWER_SIZE`, `GATES`, `UPGRADE_SHARE`, England's steps, `TOWER_WEAPON_ID`, `STRUCTURE_FIRE`, `STANDALONE`, `WATER`, `CAPTURE`, `PATRIOT_SQUADS`, upkeep and `WALL_LIMIT`.
- **Traps** (`src/data/traps.ts`): traps and active defenses by nation and age, `TRAP_ARM_TIME`, `TRAP_REVEAL_RADIUS`, `TRAP_LIMIT`.
- **Sim types** (`src/sim/types.ts`):
  - `Building` gains `w` and `d` (its own footprint size: always read the size from the building, never from `BUILDINGS`), `fort: FortInfo | null` (ring, layout, era, material, build time, paid, tower weapon, height), `concealed` and `hitAt`. A standalone fort outside own cities has `city` -1.
  - `City` gains `capture`, `capturer`, `unrestUntil`, `shieldUntil`, `patriotAge`, `fortLayout`, `fortEra`, `fortStep`, `water`, `waterCut`, `ruined`.
  - `Trap` (type, owner, position, host gate or tower, state `arming` / `armed` / `spent`, charges, timer, `seenBy` bits).
  - `Squad.targetBuilding` and the order `{ kind: 'attackBuilding' }`. `Projectile.building` (the shooting structure, or -1).
  - `PlayerState.upkeep`. Death causes `sling`, `bolt`, `stone`, `fire`, `trap`. `StructureHitCause`.
  - Commands: `attackBuilding`, `fortify`, `upgradeWalls`, `borderWall`, `placeTrap`, `rearmTrap`, `rebuild`.
  - Events: `structureHit`, `buildingRazed`, `structureShot`, `fortifyPlaced`, `wallsUpgraded`, `trapFired`, `trapRevealed`, `captureStart`, `cityCaptured`, `cityDestroyed`, `patriots`, `playerDefeated`, `victory`, `waterCut`, `signal`, `castleRevealed`.
- **Shared code** (`src/sim/structures.ts`): `structureDefaults(type)` and `cityDefaults()` (every module that creates a Building or City spreads these in), `isPiece`, `isStructure` (pieces, forts and Town Halls: what attacks and siege fire can hit), `damageBuilding` (takes integrity, sets `hitAt`, pushes `structureHit`, razes at 0), `razeBuilding` (foundation: frees nav cells, opens a gate, clears queues, pushes `buildingRazed`), `setGate`.
- **Gates on the nav grid:** `NavGrid.setGate(cells, owner)` marks gate cells; `NavGrid.mover` (default -1) is whose squads move now. With `mover` set, a gate cell of another owner is blocked for `findPath`, `cellWalkable`, `lineWalkableXZ`, `nearestWalkableInto` and `passSpeed`. Movement sets `mover` per squad; every other path search for a player's squad sets it first and puts it back to -1 after. Landmarks stay admissible (gates only close cells).
- **World:** `traps` with `getTrap`, `addTrap`, `removeTrap`, `newTrapId`; `outcome` (winner and time); timings `capture` and `forts`. Step order: movement, combat (includes siege and structure fire), economy, capture, forts. Fort commands go to `applyFortCommand`, `rebuild` to `applyCaptureCommand`, `attackBuilding` to `orderAttackBuilding`.
- **Modules:** `src/sim/combat/` (siege: attack orders on structures, engines, structure damage, structures that shoot), `src/sim/capture/` (capture, victory, rebuild, water, standalone fort effects; plus the economy and cities changes), `src/sim/forts/` (Fortify planner, pieces, gates, styles, upgrades, upkeep, border walls, traps, signal chain).

### 23.2 Siege and capture (GDD 7.3, 7.4, 13)

- **What can be attacked:** wall pieces, standalone forts and Town Halls (`isStructure`). Other city buildings are not targets: they change hands with the city (GDD 7.2).
- **Damage:** a hit takes `weapon.structure` x a material factor (wood and earth soak bolts and stones differently from stone and brick; sim/combat keeps the table). From the Gunpowder age, round shot does `OLD_WALL_CANNON_MULT` x damage to pieces of era 1 and 2 materials (GDD 8.1). Soldiers' melee blows only hurt wooden pieces and gates; a ram breaks any gate or wall (walls at half rate). Stones and fire pots splash: every structure within `splash` takes the hit, and soldiers in it may be killed or wounded.
- **Engines:** set up after moving (`setup` seconds), then shoot at the target structure's nearest point (stones arc high; bolts fly flat and can go through 2 men; bombards fire round shot). Bolt throwers also shoot at squads. Rams roll to a gate or wall and batter it (crew under the roof: arrows rarely hurt them). A ladder crew at a wall piece raises its ladder in 15 s; while it stands, that piece's cells are open to the ladder owner's infantry (they climb over) and closed to everyone else; it falls when the crew dies or leaves.
- **Structure fire.** Town Halls and border, river and siege forts shoot `STRUCTURE_FIRE` volleys at the nearest enemy squad in range. New city towers have `fort.weapon = null` until `upgradeWalls` buys a crew. Players can arm towers in the current art era and replace bows with guns from the Gunpowder Age. Mounted engines fire independently. An empty Town Hall fires one arrow every 3 seconds, with more arrows for sheltered citizens. A capital fires three times as many arrows for the first `CAPTURE.rushGuard` seconds.
- **Capture:** the city square is a circle of `CAPTURE.squareRadius` around the Town Hall. While a player's infantry (not cavalry, siege or civil) stand in it and no defending soldiers do, the bar fills at `min(1, soldiers / fullCompany) / time` per second for that player (`captureStart` when it starts). Defenders in the square stop it; with nobody in it, it drains at the same rate. A shielded city cannot be captured.
- **Capital (round 12):** it can be taken only once its Town Hall is at the 10 percent floor (`hallBreached` in `square.ts`; every damage path goes through `damageBuilding` and `holdHall`, and a dam flood breaks the hall at the floor instead of razing it). Then the bar or the hall countdown runs `flipCity` as for any city: `city.capital` becomes false, `cityCaptured` carries `capital: true`, no patriots, and `defeat(world, from, to)` runs. `destroyCapital` is gone; `cityDestroyed` and `ruined` are never produced now (kept so old readers compile). A defeated player's squads stay but take no orders from the AI; their other cities stay until captured. When one player (or team) is left, `victory` fires and `World.outcome` is set.
- **Other cities flip:** buildings change owner, workers lose their jobs, queues and research are dropped, wall pieces and traps are razed to foundations, `unrestUntil` and `shieldUntil` = now + 120 s (gather output x 0.5 during unrest). `cityCaptured`.
- **Patriots (GDD 7.4):** when a player loses a city and their age differs from the city's `patriotAge`, `PATRIOT_SQUADS` squads of their current spear line spawn at their nearest remaining city (`patriots`).
- **Rebuild:** the city panel's Rebuild turns every razed foundation of an own city into a site at half its price (pieces: half of `fort.paid`); citizens rebuild with the full build time.
- **Water access (GDD 8.9):** a city whose Town Hall is within `WATER.reach` of water gets a water point (nearest bank cell). Enemy squads within `holdRadius` of it for `holdTime` seconds with no defenders cut it (`waterCut`): every defending squad in the city gets a fatigue floor that rises `thirst` per second (up to `thirstMax`) until it is retaken.
- **Standalone fort effects:** a border fort pushes territory `borderTerritory` m around it; supply and siege forts supply squads within `supplyRadius` (no attrition; supply forts also heal wounds like wagons); a Japanese siege fort with at least `forestTrees` trees within 20 m is `concealed` while built, and when finished the enemy city's squads within `revealRadius` are left with fatigue of at least `revealFatigue` (`castleRevealed`).

### 23.3 Fortify (GDD 8)

- **Planner:** for a city and a layout: the convex hull of the city's normal buildings grown by `RING_MARGIN` (Tight 6 m, Roomy 28 m), bent to the terrain: stretches over cliffs or deep water are left open as free wall. Corners and every `towerSpacing` m (x 0.7 for Tight; closer on the side facing the nearest enemy city) get towers; gates (`GATES`) go on the sides facing other own cities, the map centre and roads out; walls are cut into segments of at most `MAX_SEGMENT` m between towers. Pieces must stand on walkable ground and must not cut the map apart (the ring keeps its gates). Specials: Teikaku uses a cliff or river edge as the back wall; Renkaku makes 2 or 3 enclosures in a row along a ridge; Cataract follows the hilltop and adds spur walls down to the nearest water; Castle-and-Town puts a keep enclosure into one corner of the ring. A special is offered only when its terrain test passes (`fortifyOffers`).
- **Placing:** `fortify` pays the plan's cost and places every piece as a site Building (`fort` info set, own size, integrity from the style). Solid pieces block their footprint at once; gates do not block their owner. Citizens build towers and gates first (the governor gives piece sites priority in that order). Wall per city is capped by `WALL_LIMIT[level]`; `fortifyPlaced`.
- **Gates:** when a gate is finished, `setGate(world, b, true)`: open to its owner, closed to everyone else. A razed gate is open to all.
- **Tight into Roomy:** fortifying Roomy around a Tight city keeps the old ring as the inner ring and pays only for the new outer ring.
- **Upgrades:** `upgradeWalls` converts every piece of the city to the current era's style for `UPGRADE_SHARE` of a new ring (`wallsUpgraded`). England in era 2 may also take `ENGLAND_STEPS` extra steps (each +`STEP_INTEGRITY` integrity) at the same price share.
- **Upkeep:** every minute each player pays `UPKEEP_PER_100M` wealth per 100 m of wall and `UPKEEP_PER_TOWER` per tower; `PlayerState.upkeep` shows the rate.
- **Border walls:** `borderWall` between 2 own standalone forts within 400 m: a wall line with a gate in the middle, in the current style.
- **Traps (GDD 8.8):** step traps go on walkable ground in own territory; gate and tower traps go on an own gate or tower (`host`). A trap arms in `TRAP_ARM_TIME` s, then fires when an enemy soldier comes within its radius (gate traps: enemies at the gate; tower traps: enemies at the wall foot within the radius of the tower): each soldier in the radius dies with `killChance` or is wounded with `woundChance` (generals, siege crews and heroes are never killed outright). Then `cooldown`; at 0 charges it is `spent` until `rearmTrap` pays `rearmCost` and it arms again. Traps are hidden from enemies until they fire or an enemy scout comes within `TRAP_REVEAL_RADIUS` (`trapRevealed`). Per city at most `TRAP_LIMIT[level]`. A razed host drops its traps.
- **Signal chain:** own watch forts and towers within `STANDALONE.signalLink` of each other form chains; when one sees an enemy squad within `watchSight`, the chain fires `signal` (once per chain per 20 s). Milestone 5 alerts read it.

### 23.4 Render, effects and UI

- **Walls, gates and towers** per nation and era (GDD 8.4 to 8.6): palisades and earth banks, mudbrick with round bastions and a migdol gate, stone curtain walls with crenellations, ishigaki stone bases with white plaster and tile caps, star-fort earthworks with angled bastions, brick polygon forts, concrete and sand berms, Hesco lines. Gatehouses and towers match. Pieces crack and lose chunks with damage; razed pieces fall into rubble (render-only debris) and leave a foundation. Sites rise with scaffolding. The Fortify ghost shows every planned piece see-through. Standalone forts get kit models per nation and era (beacon tower, branch castle, supply depot, tsukejiro, water castle; signal fort, frontier fort, waystation with a well, siege camp, Nile fort; pele tower, border castle, supply depot, siege castle, river castle).
- **Traps:** visible to their owner (and to anyone who has seen them); spike pits open, rocks and logs roll down the slope with physics, hot oil pours from the gate, stones drop from towers, bolts fly from scorpion nests, kegs and fougasses explode.
- **Siege engines:** ballistae and great crossbows with a winched string, traction and counterweight trebuchets with a swinging arm and sling, the Warwolf, bombards, rams with a roof and a swinging log, wheeled ladders that rise against the wall. Stones, bolts, sling stones and fire pots in flight; stones smash into walls with dust and chunks.
- **Units:** all 51 new unit models; chariots; sling, throw and crew clips.
- **Effects and audio:** structure hits (dust, chips, sparks on stone), wall collapse, fire on wooden pieces, hot oil, smoke from towers, trebuchet creak and thud, ram boom, sling whirr, fire pot burst, collapse rumble, capture drums, victory and defeat stings.
- **UI:** the city panel (Town Hall selected) with Fortify (each layout with its ghost, price, help and the reason when greyed), Upgrade walls, Traps (a placement tool), Rebuild, the capture state (bar, unrest, shield, water). A capture bar floats over a contested city. Pieces show integrity when selected. Right click on an enemy structure with squads selected attacks it. Extra units on train buttons. Victory and defeat overlays. Notifications: city captured, city lost, walls breached, trap fired, capital under siege, water cut, patriots.

### 23.5 Budgets

Capture and forts together stay under 0.3 ms per tick with 6 cities, 200 pieces and 60 traps. Walls draw in a few dozen instanced draw calls.

### 23.6 Built details (milestone 4)

- **Siege orders:** a target that is missing, razed, concealed, not a structure or own is refused. Each squad heads for a fixed goal per target (just outside the footprint, or 0.85 x range for engines). Combat path searches share a per-tick node budget (30,000) and remember goals they could not reach for the current nav version, so armies sent at walled targets cost at most one long search per tick. Melee squads at a structure they cannot hurt stand by.
- **Damage table:** `weapon.structure` x a material factor (wood takes 2.5 x from fire pots and 1.5 x from rams; earth and sand soak round shot; stone takes 0.15 from fire pots and 0.25 from bolts). Town Halls and standalone forts count as stone. Arrows, bullets and sling stones never hurt structures (bullets pass over walls at defenders).
- **Splash:** each soldier within `splash` is hit with P x (1 - d / splash)^2 (P 0.7 for stones, 0.3 for fire pots), then killed (`killShare`) or wounded. Stones hit both sides; fire pots only the thrower's enemies. A bolt that hits goes on to one more man within 3 m. Scatter at structures: (1 - accuracy) x (0.05 d + 1).
- **Engines:** stone throwers and trebuchets only shoot structures; bolt throwers and bombards also shoot squads. Rams batter once per swing interval (fewer crew, slower) with `Gun.firedAt` per blow; ram crews stand under the roof along the frame. Ladders rise in 15 s (the crew's 'reload' clip holds the time left; `Gun.deployed` is true only while the ladder stands) and open the piece to every squad of their owner.
- **Tower volleys.** `TOWER_FIRE` gives armed towers 4 arrows per 6 seconds, 3 gunshots per 8 seconds or one cannonball per 20 seconds. Volleys shrink with integrity to a minimum of one shot. Tower cannons use round shot. Defensive arrows and bolts leave a short tapered trail at battle zoom.
- **Repairs:** a structure cannot be repaired within `REPAIR_AFTER_HIT` (90 s) of a siege or soldier hit, or within `REPAIR_AFTER_TORCH` (10 s) of a torch hit; the fire's own burn ticks hold nothing (round 15, `repairHoldLeft` in `src/sim/structures.ts`, kept apart from `hitAt`). So a siege can breach a capital. Hits on sites stay; a site finished damaged keeps its builders as repairers.
- **Capture:** runs at 4 Hz on the combat snapshot circles. Civil units neither capture nor defend. A flip razes wall pieces first, closes gates again for the new owner, removes the old owner's traps (by radius and host), refreshes both players and rebuilds territory and routes. Standalone forts with `city` equal to the city change hands with it. A destroyed capital razes every building of the city.
- **Water:** the water point is the nearest dry walkable height-grid vertex with a wet neighbour within `WATER.reach`. A defender standing there with no enemy retakes it at once. Thirst is a fatigue floor: soldiers cannot rest below it.
- **Teams:** `PlayerInfo.team` (optional); `sim/cities/sides.ts` `hostile()`. Capture, attrition, combat and the UI use it.
- **Fortify planner:** `PlannedPiece.rot` puts local +x along the wall and `forward(rot)` outward. Tight-based rings treat free farm slots as soft (run over when the wall cannot pass; the city's free slots are planned again after). Walls may touch a field edge. Plans are cached per plan signature (the buildings within `PLAN_REACH`, the cities, the farm slots, the era, the terrain epoch and a hash of the nav grid within `PLAN_REACH`). Uncached plans cost about 9 to 40 ms since the fix round, and the menu plans them in slices (section 31). `upgradeWalls` keeps each piece's footprint size. Border walls are straight with a middle gate and no towers. Upkeep counts finished walls and towers, not gates. A gate trap's radius counts from the gate faces (radius + gate depth / 2). Exports beside the stubs: `chainOf`, `rearmOffer`, `borderWallOffer`. The `signal` event's chain is its lowest member id; x and z are where the enemy was seen.
- **The last age:** `LAST_AGE` (5, Enlightenment) caps age research ("Final age reached"). Oil pools are not drawn while the last age is below the Industrial age.
- **Render:** forts use a 15-bone engine rig in render/units/artillery (one model per piece key; rams per crew nation; `GUN_MUZZLE` set from the models). The engine renderer starts a trebuchet swing or ram stroke from the crew's clip so the stone leaves and the log strikes on the sim's tick. Wall pieces are instanced per style with joints; gates are drawn at the planner's gate height and depth; upgrades ripple from the capital. Pieces whose models are not built yet draw nothing until the model is ready (no rubble stand-in; the build budget is 2.5 ms per frame). Chariots: `ChariotRenderer` (per nation car and horse batches), the fighter stands with standing clips; light cavalry rides in light tack. Item groups 5 (fire pot) and 6 (sling stone).
- **Effects and audio:** `SiegeEffects` keeps its own pools (480 debris, 1,600 smoke); wooden pieces and era 1 Town Halls and forts burn under 50 percent integrity (12 at most); capture drums play on their own loop.
- **UI:** the Fortify and Traps menus open above the Town Hall panel; Escape closes drag, placement, city menu, governor, build menu, then selection; razed foundations and own traps can be selected; Border wall buttons on fort cards; the victory and defeat overlay.

---

## 24. Armies, generals, vision and alerts (milestone 5)

GDD sections 7.5, 9.10, 9.11, 10, 11 and 17 are the game rules. This section is how they are built.

### 24.1 Data and contracts

- **Data:** `src/data/armies.ts` (orders with names, help and whether they need a general; doctrines; `GENERAL_LIMIT` by age; the general aura; general skills; army brain timing), `src/data/fieldworks.ts` (Dig In field defenses by age with cover, blocking, anti-cavalry, build time, integrity and cost; `DIG_IN` per age), `src/data/vision.ts` (vision cell size and update period, sight radii of units and buildings, height bonus), `src/data/alerts.ts` (alert kinds with priority and cooldown, the attack glow, the town bell).
- **Units:** a general per nation (`jp_taisho`, `eg_commander`, `en_general`: one mounted officer with a standard, `special: 'general'`, visual `*_general`) trained at a barracks as an extra (`EXTRA_UNITS` with `limitByAge: GENERAL_LIMIT`); an engineer squad per nation (`jp_kanahori`, `eg_engineer`, `en_sapper`: `special: 'engineer'`, weapon family `tool`, visual `*_engineer`) trained at the siege works from the Medieval age. `UnitTypeDef.special` is `'general' | 'engineer' | null`; both keep `role: 'military'` and line `support`.
- **Sim types:** `Army` (id, owner, name, squad ids, general squad id, doctrine, order, label, planned path, retreat threshold, reinforce flag, skill auto-cast flags, start strength), `ArmyOrder` (one variant per order), `Fieldwork` (kind, owner, position, rotation, size, state, progress, integrity), `AttackSpot` (owner, region, x, z, first and last hit). `Squad.army` (army id or -1), `Squad.garrison` (Town Hall id when inside it, or -1), `Squad.speedMult` (1 normally; Forced March raises it). `City.bell` (the town bell is ringing). Commands: `createArmy`, `disbandArmy`, `armyAdd`, `armyRemove`, `armyOrder`, `sendAllArmies`, `armySettings`, `generalSkill`, `digIn`, `disarmTrap`, `ringBell`. Events: `armyCreated`, `armyDisbanded`, `armyOrdered`, `generalDied`, `skillUsed`, `fieldworkDone`, `fieldworkRazed`, `bell`, `alert`, `trapDisarmed`.
- **World:** `armies` (`getArmy`, `addArmy`, `removeArmy`, `newArmyId`), `fieldworks` (`getFieldwork`, `addFieldwork`, `removeFieldwork`, `newFieldworkId`), `attackSpots`, `vision` (a `Vision`: `visible`, `explored`, `squadVisible`, `buildingSeen`, `visibleGrid`, `exploredGrid`, `version`; the contract stub sees everything), `rules` (lobby rules). Step order: movement, combat, economy, capture, forts, armies, generals, fieldworks, vision, alerts, objectives, history. Direct move, stop and attack orders set `Squad.manualAt` for every squad (the army override reads it). Commands route to `applyArmyCommand`, `applyGeneralCommand` and `applyFieldworkCommand`.
- **Economy hooks:** sheltered citizens (`Squad.garrison` >= 0) are not given work by the governor; the generals limit uses `ExtraUnit.limitByAge`.
- **Render and UI entry points** (wired in Game): `FogView` (src/render/fog), `ArmyOverlay` (src/render/armies), `FieldworkRenderer` (src/render/fieldworks); combat calls `coverAt` from sim/fieldworks.
- **Modules:** `src/sim/armies/` (the army brain and every order), `src/sim/generals/` and `src/sim/fieldworks/` (generals' aura, skills and death; Dig In; cover; anti-cavalry works; engineers; the town bell), `src/sim/vision/` (fog of war), `src/sim/alerts/` (attack detection, alert events and glow spots).

### 24.2 Armies (GDD 10.1, 10.3)

- **Making armies:** `createArmy` from own military squads (not civil, not already in another army unless moved), named "1st Army" and so on, up to `ARMY.maxArmies`. `armyAdd` and `armyRemove` move squads. A destroyed squad leaves its army; an army with no squads is disbanded.
- **Orders:** `armyOrder` sets one `ArmyOrder`; `sendAllArmies` gives the same order to every army of the player. Orders that need a general are refused without one ("Needs a general"). The army brain runs every `ARMY.think` seconds per army (spread across armies) and drives its squads with the same internal orders the player uses (move, attack, attack structure, stance, formation). It only knows what its owner can see (vision, GDD 10.5) plus own buildings and the explored map.
- **Stances** chosen for a whole army apply to every member and to future additions, including automatic reinforcements. A subset can take a different stance until the next whole-army stance change. Movement orders, formation changes and automatic role assignments preserve these choices.
- **Override:** a squad the player orders directly is left out of the army order until the army gets a new order (round 8, `sim/armies/manual.ts`); a hand order to every squad sets the army order to 'none' (GDD 10.1).
- **Label and path:** every think the brain writes `Army.label` (short text: "Marching to Red Ford", "Waiting for 6 more units", "Breaking wall", "Capturing 70%", "Holding", "Retreating") and `Army.path` (its planned route, for the dotted line).
- **Gathering:** before a long march the army gathers at its centre (squads within `ARMY.gatherRadius`) and marches as one at the speed of its slowest squad; siege engines and supply wagons in the army travel in the middle.
- **Engaging:** with the doctrine's `engageRatio` (own strength over the visible enemy strength near the target, strength = soldiers x a line weight) the army attacks; below it, it waits for reinforcements (label "Waiting for N more units") or holds. Target rules (GDD 10.3, default on): artillery and siege fire at structures first, spears seek horses, cavalry hunts archers and siege. Shooters keep a usable firing position through formation changes. Skirmish allows ranged squads to back away from melee.
- **The orders:**
  - Attack Region: march to the region centre, fight every enemy squad seen there, then hold.
  - Defend Region: hold the region centre; attack enemies that enter the region; come back after.
  - Conquer City (general): scout it (send the fastest squad ahead when nothing is known), gather out of tower range, breach with siege (engines attack the gate or the weakest wall piece; rams go for gates), kill the defenders, march infantry into the square and hold it until the city is captured (or destroyed for a capital), leave one squad as a garrison, then heal (wait near a supply source until wounded soldiers recover or 60 s).
  - Chain Conquest (general): Conquer City on each city of the list in turn.
  - Capture Objective: march to the point, clear it, hold it (milestone 7 objectives use it).
  - Siege (general): ring the city at about 1.5 x tower range with squads spread around it, hold its water point (sim/capture cuts the water) and the roads out, kill what comes out, and wait.
  - Hold Area: stay inside a circle (default radius `ARMY.holdRadius`); chase enemies only inside it and return after.
  - Defend City: guard the city: station squads at gates (or around the Town Hall without walls) and in the square, attack enemies inside the territory.
  - Dig In: squads hold their place in line and build the age's field defenses in front (24.4), then hold.
  - Front Line (general): squads spread evenly along the drawn polyline, facing out; hold mode holds the line; push mode advances it 20 m at a time when the enemy in front is weaker.
  - Patrol: walk the points in a loop, fight what you meet, then go on.
  - **Raid** targets enemy workers and caravans, then exposed farms and other ordinary buildings spotted in the region. Torch squads move on once the fire can sustain itself. Raiders avoid enemy groups stronger than `ARMY.raidAvoid` times their own strength.
  - Escort: follow a squad (siege, supply, caravan) within `ARMY.escortRange` and fight what threatens it.
  - Retreat: march to the nearest own city out of combat (squads may run).
  - Auto Scout: explore the nearest unexplored ground (vision explored grid), keep `ARMY.scoutAvoid` from enemies; scouts find traps (sim/forts reveal) and ruins (milestone 7).
- **Retreat rule:** when the army has lost `retreatAt` of its strength at the order start (or the doctrine's `fallBackAt` when no rule is set), it falls back (order Retreat, label "Retreating").
- **Reinforce:** new military squads of the owner join the first army with `reinforce` on and walk to it.
- **Doctrines:** Bold, Methodical, Raider (`DOCTRINES`): the engage ratio, the fall-back share, waiting for a breach and running between fights.

### 24.3 Generals (GDD 10.2, 9.10)

- A general is a squad of 1 mounted officer with a standard. At most `GENERAL_LIMIT[age]` alive per player. Putting one in an army makes it the army's general (one per army).
- **Aura:** squads of its army within `GENERAL_AURA.radius` are led: +`skill` (0.05) melee skill and x`accuracy` (1.1) ranged hit chance. When a general dies its army loses the aura and the skills (`generalDied`).
- **Skills** (`GENERAL_SKILLS`): Rally (squads nearby drop to fatigue 0), Inspire (squads nearby count as led and carry no suppression for its duration), Forced March (army `speedMult` 1.2 for its duration, then fatigue). Each has a cooldown and an auto-cast toggle per army (the brain casts it when useful: Rally when a squad near the general has mean fatigue 0.5 or more, Inspire before a charge or under heavy fire, Forced March on long marches). `generalSkill` casts by hand (`skillUsed`).
- Generals, siege crews and heroes are never killed outright by traps (milestone 4 rule).

### 24.4 Field defenses, cover, engineers and the town bell

- **Dig In:** `digIn` (or the army order) makes each squad build `FIELDWORKS_PER_SQUAD` pieces of the age's set (`DIG_IN[age]`) along its front: stakes in front of spears and archers, a shield wall or pavises in front of the line, a palisade or gabions where the squad stands. Soldiers build at 1 worker-second per second each, engineers at 3. Costs are paid per piece. Blocking works go on the nav grid like footprints. Most `FIELDWORK_LIMIT` per player.
- **Cover (GDD 9.11):** a soldier standing in or right behind a field defense (within its footprint grown by 1.5 m, on the side away from the shooter) has `cover` of the incoming ranged hits turned into misses. Walls give cover to soldiers on or behind them (towers and wall pieces: 0.5). The hit chance label includes cover. Shells against a field defense lower its integrity first.
- **Anti-cavalry works:** charging cavalry (and chariots) that run into stakes, abatis, palisades, wire or tank traps are stopped (no impact bonus), and each rider rolls a 25 percent wound chance; the work loses integrity.
- **Engineers:** build field defenses 3 x as fast, repair friendly pieces in the field, and disarm enemy traps they can see (`disarmTrap`: walk there, 8 s, the trap is removed, `trapDisarmed`). Scouts can disarm seen traps too, 3 x slower.
- **Town bell (GDD 7.5):** `ringBell` on an own city: every citizen of the city within `TOWN_BELL.radius` drops its job and runs into the Town Hall (up to `capacity`; `Squad.garrison` set, soldiers hidden, not targetable). Each `citizensPerArrow` (4) garrisoned citizens, rounded up, add one arrow to every Town Hall volley (section 32, city fire). Ringing again releases them (they go back to work through the governor). A razed or captured Town Hall throws them out.

### 24.5 Vision (fog of war)

- **Grids:** per player a visibility count grid and an explored bit grid of `VISION_CELL` cells. Every `VISION_PERIOD` seconds (players staggered) the grid is rebuilt from the player's squads (sight by line or role from `UNIT_SIGHT`, plus a height bonus) and buildings (`BUILDING_SIGHT`). Visible cells become explored. `Vision.visible(player, x, z)`, `explored(player, x, z)`, `squadVisible(player, squad)` (any soldier in a visible cell), `buildingSeen(player, b)` (any footprint corner visible, or it was seen before: buildings stay as last seen), `buildingInSight(player, b)` (visible now), `reveal(player, x, z, radius, seconds)` (temporary sight that also explores: the ruins reward), `revealAll` (debug), and a `version` per player for render.
- **Who uses it:** the army brain and the AI only consider enemies their owner can see (GDD 10.5). Render hides enemy squads, guns, projectiles' shooters and effects in fog, shows buildings as last seen in explored fog, darkens explored ground and blacks out unexplored ground. The minimap shows the same.
- Signal chain alarms and watch forts reveal around them (watch forts see `BUILDING_SIGHT.watch_fort`).

### 24.6 Alerts (GDD 11)

- **Attack detection:** a wound, death or structure hit on something the player owns, caused by an enemy, marks an `AttackSpot` near it (spots merge within `ATTACK_GLOW.radius`). A new or re-woken spot pushes an `alert` event (kind `attack`, region, x, z) at most once per `ALERTS.attack.cooldown` per region; the spot glows while hits keep coming and for `ATTACK_GLOW.hold` seconds after, but never longer than `ATTACK_GLOW.show` (6 s) from the first hit. A spot glows again only after `ATTACK_GLOW.rearm` (30 s) with no hits (round 10b: the glow is a short warning, not a lasting tint).
- **Other alerts:** `cityLost` (a city captured or destroyed), `objectiveLost` (milestone 7), `routeMissing` (from the economy's event), `idle` (military squads idle outside any army for 60 s, at most once a minute), `lowIncome` (total gather rate fell by half in a minute).
- **UI:** the notification stack orders cards by priority, stacks same-type alerts ("3 routes missing"), lets each type be muted, and jumps the camera on click. The attack alert plays a horn (once per cooldown per region); the area glows red on the ground and pulses on the minimap.

### 24.7 Render, effects and UI

- **Fog of war:** terrain, water and trees darken in explored fog and go black in unexplored ground (a vision texture sampled by world position in the materials, smoothed). Enemy squads, guns, carts, chariots, traps and their effects are hidden when not visible to the human; enemy buildings show as last seen.
- **Attack glow:** a soft red pulsing disc on the ground at each active attack spot of the human player.
- **Armies:** a dotted planned path per selected army (or every army in strategic zoom) and a floating label over each army's centre with its name and `label` text.
- **Models:** generals per nation (a mounted commander with a tall standard in player colour), engineers per nation (shovel, pick and fascine bundle; Kanahori miners with lamps), field defenses for every kind (stakes, shield wall, palisade, pavises, gabions, abatis, trench, wire, sandbags, tank traps, deployable cover) with build progress and damage.
- **Effects and audio:** the attack horn, the town bell (one peal when rung, a softer falling all clear when released, no loop; other players' bells toll once when seen), Rally (a banner wave and shout), Inspire (a warm glow pulse), Forced March (dust), digging and hammering for field works, works breaking, disarm clicks.
- **UI:** an armies bar (each army: name, squad count, general mark, label; click selects, double click jumps), Make Army (from the selection), Send All, an order menu per army with target picking (a region on the map or minimap, a city, a circle drag, a line or route drawn on the ground or the strategic map, a squad), doctrine, reinforce toggle, general skill buttons with auto-cast toggles, the Town Hall's Ring Bell button, Dig In and Disarm buttons for selected squads, alert muting in a small settings popover. Hotkeys: Ctrl + A all military squads, comma next idle military squad, Backspace jumps to the last alert, Home cycles own cities, Ctrl + digit also works on armies (an army can be a control group).

### 24.8 Budgets

Armies, generals, fieldworks, vision and alerts together stay under 1 ms per tick with 9 armies per player, 120 field works and 2 players (vision is spread over its period). The fog texture updates only when a player's vision version changes.

### 24.9 Built details (batch)

- **Armies:** defaults are the Methodical doctrine and auto-cast on. Armies think in staggered slots (stride 7 over 20 ticks); a new order thinks next tick. Routes come from `findPathLimited` inside a per-tick budget (16k nodes, 12k per search). Long marches (over 150 m) gather first (45 s at most), then walk in 32 m legs of a march box (foot front and back, engines, guns, the general and carts in the middle, cavalry on the flanks) at the slowest squad's pace. Enemy memory lasts 45 s. Strength = soldiers x line weight x rank (retreating squads x 0.3). Conquer City phases: scout, stage out of reach, breach (engines on the gate or weakest wall, rams on gates, ladders on walls), break covering towers first (Methodical and Raider, 180 s at most), storm, hold the most interior square point, garrison, heal. Supply wagons may join armies (role `supply`) and travel in the middle.
- **Generals and works:** `castSkill(world, squad, skill)` for the army brain. Field works are not Buildings: their own footprints and damage; `isDigging(world, squad)` for render. Cover comes from finished works (footprint + 1.5 m, away from the shooter) and own wall pieces (0.5). Combat uses `hostile()` through a per-tick side table (sim/combat/sides.ts). The town bell shelters role `citizen` only.
- **Vision:** the neutral side and unknown players have no fog (queries answer true, grids null). Grids are dark until the first tick. `version()` bumps only when a cell becomes visible, hidden or newly explored. Sight is discs only (no terrain line of sight). Held objectives add their `sight`; the Lighthouse multiplies sight (`sightMul` from the economy).
- **Alerts:** attribution goes blow or impact context, then the shot of the same cause this tick, then a live enemy projectile within 12 m, then an enemy trap within 25 m, then an anti-cavalry work, then an enemy squad within 40 m; attrition is ignored. The neutral side and defeated players get no alerts. `alert` events carry `count` (idle squads; 1 otherwise). The idle alert fires when a squad newly passes 60 s idle (at most once a minute) and names every idle squad. lowIncome waits 90 s after the start.
- **Render:** fog patches the terrain, water, trees, deposit rocks and territory borders (`applyGroundFog`, `applyBorderFog`; shared uniforms from `groundUniformsFor(scene)`); enemy units cut out at the vision edge; remains of enemies stay as last seen. Army path colours from `armyColor`. TerrainView re-meshes the flood zone after the dam breaks.
- **UI:** Ctrl + A selects military squads only; Home cycles own cities (capital first); comma and Ctrl + comma pick idle military squads; Backspace jumps to the last alert; Enter sends a picked list or route; P is no longer a panel key. A used Escape calls `preventDefault`; the game menu opens only on an unused Escape with an empty selection. Farms place one at a time like every building (Shift keeps placing); Auto Farms places one farm per click on the next best slot (GDD 6.2). The Great Wonder is greyed when Wonder victory is off.

---

## 26. Map objectives, events, maps and optional victories (milestone 7)

GDD sections 5.9, 12, 13.2, 15 and 16 are the game rules. This section is how they are built. Rail stations, trains and oil fields wait for the post-MVP ages.

### 26.1 Data and contracts

- **Data:** `src/data/maps.ts` (the 4 map kinds, map sizes 520, 640 and 800 m, `MAX_PLAYERS` 4, start resource scales, `GameRules` and `DEFAULT_RULES`), `src/data/objectives.ts` (objective kinds with hold radius, hold time and effect radius; bribe prices by age; quests; city-state units; ruin rewards; mercenaries; landmark bonuses by age; gold mine and gold rush; the dam; signal tower sight), `src/data/relics.ts` (6 relics with one bonus each, relics per map size, the 10 minute hold, carry speed, steal time, priest healing), `src/data/wonders.ts` (each nation's wonders of eras 1 to 3 and its Great Wonder, `WONDER_CREW`, `WONDER_COUNTDOWN`), `src/data/events.ts` (raiders and gold rush timing). Players: `PlayerInfo.neutral` (the neutral side), `difficulty`, `team`; `NEUTRAL_COLOR`.
- **Buildings:** type `wonder` (kind `wonder`; `Building.variant` is its WonderDef id; size, cost, build time and integrity come from the WonderDef; one per wonder id per player); map sites `signal_tower`, `landmark`, `dam` (kind `site`; placed by the map, never built by players). Both kinds count as structures (attackable, razable).
- **Map data:** `MapData.kind`, `MapData.sites` (`MapSite`: kind, x, z, rot, nation flavour), `MapData.flood` (`FloodZone`: the dam and the height-grid vertices that flood), deposits of kind `gold` (a mine on gold gathers wealth). `MapOptions.kind` and `MapOptions.players`.
- **Sim types:** `Objective` (kind, position, region, holder, building, city, hold bar, sight, used, timer, unit, reward, quest), `Relic` (type, position, carrier, temple, owner), `MapEvent` (raiders or gold rush, target, position, announce and start times, state), `VictoryCountdown` (relic or wonder, player, end time, building). Commands: `bribe`, `exploreRuin`, `pickRelic`, `houseRelic`, `hireMercenaries`; `build` takes `variant` for wonders. Events: `objectiveCaptured`, `objectiveLost`, `ruinExplored`, `bribed`, `questStarted`, `questDone`, `mercenariesHired`, `relicTaken`, `relicHoused`, `relicDropped`, `eventAnnounced`, `eventStarted`, `eventEnded`, `goldRush`, `damBroken`, `wonderDone`, `countdown`.
- **World:** `objectives` (`getObjective`, `addObjective`, `newObjectiveId`), `relics` (`getRelic`, `addRelic`, `newRelicId`), `mapEvents` (`newEventId`), `countdowns`, `rules`. `stepObjectives` runs after alerts; objective commands go to `applyObjectiveCommand`.
- **The neutral side:** Game always appends a neutral player after the lobby players (`neutral: true`, grey). It owns city-states, neutral forts, the dam and raiders; it has no start, no AI and no economy of its own; it is hostile to everyone; it is never a winner or loser and raises no patriots. sim/objectives drives its garrisons and raiders.
- **Modules:** `src/sim/objectives/` (`setupObjectives` at the start, `stepObjectives`, `applyObjectiveCommand`, `objectiveAt` for picking, `objectiveOffer` for the bribe and hire buttons), plus the economy and cities changes (wonders, gold mines, relic and wonder bonuses, flooded farms, the neutral side) and `src/sim/map/` (the 4 maps). Render: `ObjectiveRenderer` (src/render/objectives) for non-building objectives; wonder and map-site models in the building kit. UI: `ObjectiveHud` and `drawObjectiveMarks` (src/ui/objectives); `Selection.objective`.

### 26.2 Objectives (GDD 12.2)

- **Neutral city-states:** a neutral city (Town Hall and a few buildings, walls by era, a garrison of 3 to 4 squads) placed from a `cityState` site. Capture it like a non-capital city (siege, clear, hold the square), or **bribe** it (`BRIBE_COST` by the briber's age; refused while enemy squads are in its square), or finish its **quest**: now and then raiders march on it; the first player whose army holds its square until the raid ends (`QUEST.defendTime`) wins it. Once yours, its Town Hall trains its unique unit (`CITY_STATE_UNITS`, one per map by the seed) beside the citizen.
- **Neutral forts:** a neutral standalone fort (a border fort with a garrison) on each pass; hold its square to take it: it shoots, gives vision and supply.
- **Signal towers:** a `signal_tower` site on a high point; hold its square for `SIGNAL_SIGHT[age]` vision.
- **Evolving landmark:** a `landmark` site; its holder gets the bonus of their age (`LANDMARK`: big vision, a rest aura, 2 free defender squads once per age, a cannon battery once per age, faster research). The model changes with the holder's age.
- **Ruins:** a scout ordered to explore (`exploreRuin`) stands there `RUIN_EXPLORE_TIME` seconds for a one-time reward (resources, a free squad of the age, a map reveal around the ruins, or a free tech).
- **Relics:** sites hold a relic on the ground at the start. A priest picks one up (`pickRelic`), moves at `RELIC_CARRY_SPEED`, and houses it in an own temple that is not in the capital (`houseRelic`, refused there). A housed relic gives its bonus while held. An enemy priest at a temple for `RELIC_STEAL_TIME` takes one. A carrier that dies drops it. Priests heal wounded soldiers near them (`PRIEST_HEAL`).
- **Main gold mine:** a large `gold` deposit near the centre; a mine on it gathers wealth at `GOLD.wealthMul` x; its holder gets the gold rush event.
- **The dam:** a `dam` site across a river, owned by the neutral side; razing it (siege) floods `MapData.flood`: after `DAM.floodDelay` seconds its vertices sink below the water, nav cells there become shallow or deep water (soldiers caught there are pushed out), farms and buildings there are razed, territory and paths update (`damBroken`).
- **Mercenary camps:** a player with a squad within the camp's radius hires a squad of the age's best shock or cavalry unit for `MERCENARY.cost`, once per camp per cooldown.
- **Supply depots:** squads within the radius are supplied (no attrition) and heal like at supply wagons.
- **Sacred grove:** hold its square for a rest aura (-0.1 fatigue per second) for your squads within the radius.
- An objective that is held is lost when an enemy holds its square with no defenders for its hold time (`objectiveLost` for the old holder: an alert).

### 26.3 Events (GDD 12.3)

- **Barbarian raiders** appear after `RAIDERS.first`, then every `RAIDERS.min` to `max` seconds. The game announces the location 30 to 60 s beforehand (`eventAnnounced`). A neutral wave of age-matched infantry and light cavalry spawns at the map edge nearest one player's outlying city or farms. The leading player is picked `leaderWeight` times as often. Raiders hunt citizens and caravans, torch nearby farms and other ordinary buildings, then leave after `RAIDERS.stay` seconds.
- **Gold rush:** every `GOLD_RUSH.min` to `max` seconds the holder of the main gold mine (whoever has a finished mine on it) gets `GOLD.rushPayout` wealth spread over `rushDuration` seconds, announced 30 to 60 s before.

### 26.4 Optional victories (GDD 13.2)

- **Relic victory** (`rules.relicVictory`): when one player (or team) holds every relic housed in temples outside capitals, a `RELIC_HOLD` countdown starts for everyone (`countdown` on); losing any relic stops it (`countdown` off). When it ends that player wins (`victory`, `World.outcome`).
- **Wonder victory** (`rules.wonderVictory`): a finished Great Wonder (`wonderDone`) starts a `WONDER_COUNTDOWN` countdown; capturing its city or razing it stops it.
- **Wonders** give their bonus while they stand (`WonderDef.bonus`), the Great Wonder only the countdown.

### 26.5 Maps (GDD 16)

- `generateMap(seed, { width, depth, kind, players })` builds one of 4 maps, deterministic from the seed, for 2 to 4 players (starts spread fairly: opposite corners for 2, all 4 corners or 3 well spaced for 3 and 4):
  - **Nile Valley:** one great river splits the map with 3 to 4 fords, a dam upriver with its floodable valley of farmland, signal towers, ruins, relics.
  - **Mountain Passes:** ranges with cliffs cross the map; 2 to 3 passes each held by a neutral fort; signal towers on peaks; the landmark in a high valley.
  - **Golden Basin:** a central basin with the main gold mine, ruins ringed around it, a sacred grove, mercenary camps.
  - **Twin Rivers:** two rivers with many fords, 2 neutral city-states between them, supply depots, relics.
- **Every start** (a rule from the user): a forest at 45 to 65 m from the start centre that is inside the capital's level 1 territory and passes the woodcutter rule (at least `WOOD_TREES` trees within `WOOD_RADIUS`), so a woodcutter camp can be built there from the first minute; plus a stone and a metal deposit, gentle open ground for the Town Hall and farm slots. Some starts sit next to a cliff, river edge or ridge so the Fortify specials can appear.
- Objective sites (`MapData.sites`) and the flood zone are placed by each map; deposits (with the gold deposit on Golden Basin and one contested gold deposit elsewhere) and regions as before.

### 26.6 Render and UI

- **Render:** wonders of every nation (eras 1 to 3 and the Great Wonder) and the map sites (signal tower with its beacon fire, landmark per age, dam) as kit models; objective models (ruins, relic pedestals and carried relics with a glow, the gold mine marker, mercenary camp tents and banners, supply depot crates, the sacred grove's ring of old trees and stones, flood water rising over the valley, hold rings), raider banners. Neutral buildings in grey with neutral banners.
- **UI:** an objective panel when an objective is selected (holder, hold bar, what it gives; Bribe, Hire, Explore buttons with prices and reasons), relic and wonder countdown banners at the top centre for everyone, event announcement cards with a countdown, the wonder build list for citizens (from `wondersFor`), objective marks on the minimap, notifications for every milestone 7 event that matters to the human.

### 26.7 Built details (batch)

- **Maps:** `generateMap` without a kind (and up to 2 players) still builds the classic milestone 1 map; with a kind it builds a version 1 map. Kind maps have start radius 44 (the clear core), no oil, and a contested stone and metal deposit per player. 3 players use 120 degree layouts (Twin Rivers: a triangle, one start in the south). A neutral fort site stands in a niche beside its pass; the dam's local x spans the river with its ends on flattened banks; city-state sites have flat pads of 27 or 32 m. Every map has a main gold mine, placed fairly (TECH 30). Large maps take up to about 0.6 s to prepare landmarks.
- **Objectives:** each city-state gets a different unique unit (shuffled by the seed). During a quest the city-state's Town Hall, walls and garrison are lent to the questing player for the raid (combat is owner based) and go back if the quest fails. Pass forts push neutral territory (crossing an untaken pass costs attrition). Raiders that leave at the map edge are removed without death events. Flooded cells under another obstacle keep their old terrain byte until it goes.
- **UI:** the objective card polls `Selection.objective`; banners sit at top 60 px under the top bar.

---

## 28. Menus, skirmish setup, pause, speed, music and post-match (milestone 9, part 1)

GDD sections 14, 15 and 17 are the game rules. Save and load, the tutorial and final polish come in part 2.

### 28.1 Flow

- **Main menu** (`src/menu/`): title, Skirmish, Tutorial (part 2, greyed), Load Game (part 2, greyed), Settings, Quit; a quiet animated background (a generated map with a slow camera orbit and a few squads drilling). `main.ts` opens the menu; `?battle=1` (the milestone 2 sandbox) and `?skirmish=1` (straight into a default skirmish) stay as dev shortcuts.
- **Skirmish setup** (GDD 15): map (Nile Valley, Mountain Passes, Golden Basin, Twin Rivers, Random), map size (Small, Normal, Large), 1 to 3 AIs, each player's name, nation, colour, team and AI difficulty (Easy, Normal, Hard, Expert; the lobby says Expert gets small bonuses), starting age, last age (up to `LAST_AGE`), starting resources (Low, Normal, High), relic and wonder victory toggles (the capital win is always on), a seed field with a dice button. Start builds `GameOptions` (`rules` and `players`) and starts the game.
- **Game options:** `GameOptions.rules` (`GameRules`) and `GameOptions.players` (`PlayerInfo[]`, the lobby players; Game appends the neutral side). The map is generated from `rules.map`, `MAP_SIDE[rules.size]` and the player count. The human is player 0.
- **In game:** Escape (when nothing else is open) opens the game menu: Resume, Settings, Save and Load (part 2, greyed), Surrender (a confirm, then defeat), Quit to Menu (a confirm). The victory and defeat overlay gets Post-match and Main Menu buttons.
- **Settings** (`src/settings/settings.ts`, one shared object stored in localStorage under `row.settings` with try/catch): master, music and effects volume, mute, alert mutes per kind, edge pan, camera speed, graphics quality (shadow size, unit LOD distances, pixel ratio cap), show FPS. Audio, alerts, camera and the renderer read it.

### 28.2 Time

- **Active pause** (GDD 17). P or Pause freezes the simulation. The player can still select, look around and give orders. The HUD previews waiting training and research orders on copies of the queues and balances, including cancellations, repeat orders, trades and quoted construction costs. The pause banner lists pending placements and Shift orders. The first tick after resume validates and applies the original commands, then discards the preview. Saves keep the waiting commands.
- **Game speed:** 0.5x, 1x, 1.5x, 2x (+ and - keys, top bar buttons). The sim runs more or fewer fixed ticks per frame (`MAX_STEPS_PER_FRAME` grows with speed); render interpolation is unchanged.

### 28.3 Music

`src/audio/music/Music.ts`: synthesised music by art era and situation (calm while building, tension when enemies are near the human's land, battle while the human's squads fight, victory and defeat cues), crossfaded over a few seconds, nation-flavoured scales (Japanese pentatonic, Egyptian modes with a raised second, English modal), quiet under the effects, with its own volume from settings.

### 28.4 Post-match

`src/sim/history.ts` records a `HistorySample` every `HISTORY_PERIOD` seconds into `World.history` (soldiers, gather rate, territory cells, age, cities per player). The post-match screen shows graphs over time for army, economy, territory and age per player, plus totals from `PlayerState.stats`.

### 28.5 Built details (batch)

- Settings live in localStorage under `row.settings`; `updateSettings(patch)` and `onSettingsChange(cb)` notify listeners. Quality sets the shadow map size (`SunLight.setMapSize`), the pixel ratio cap (`GameRenderer.setPixelRatioCap`) and the unit LOD distance scale (`UnitRenderer.setLodScale`). The camera reads edge pan and camera speed itself.
- The sim clock runs up to ceil(5 x speed) ticks per frame. Game scopes its window listeners and settings subscriptions and drops them on dispose.
- History samples military soldiers only, one decided sample after the outcome, then stops.
- Music renders one era's 3 loops (about 0.35 to 0.7 s of CPU, spread at 2.5 ms per frame); calm music starts about 1 s after load; victory and defeat cues use the era the match started in.

---

## 25. AI opponent (milestone 6)

GDD section 14 is the game rules. This section is how the AI is built.

### 25.1 Shape

- **Contract:** `src/data/ai.ts` (`DIFFICULTY`, `PERSONALITY`, `AI_MESSAGE_GAP`); `src/sim/ai/index.ts` (`AiPlayer`, `aiOf`, `stepAi`: World.step calls it after the objectives unless a save is replaying); `src/sim/ai/blackboard.ts` (what the parts share: phase, military share, threat, target, cities to fortify, wanted lines and units); `src/sim/ai/economy/` (`AiEconomy`) and `src/sim/ai/military/` (`AiMilitary`: the Strategist, perception, armies, messages). Event `aiMessage` (owner, text). Expert bonuses are applied by the economy (gathering and age cost) for AI players with difficulty expert only.
- **A player like any other:** each AI slot (PlayerInfo.isHuman false) gets an `AiPlayer` (`src/sim/ai/`). It reads the world through what its player can see (vision, own buildings and squads, the explored map, public events such as victory countdowns) and acts only by issuing `Command`s through `world.issue`, the same ones the UI sends. No direct writes to sim state.
- **Schedule:** the AI thinks every 0.5 s (players staggered across ticks) and spreads expensive planning (placement searches, path checks) over several thinks. Budget: under 0.5 ms per tick per AI on average, no single think over 4 ms.
- **Determinism:** the AI uses its own seeded `Rng` stream (derived from the world seed and the player id), never `Math.random`.
- **Layers:** a Strategist (goals for the next minutes: boom, age up, expand, fortify, attack, defend, wonder, relics), an Economist (build orders, citizens, governor, Auto Farms, markets and caravans, research, ages, wall rings, traps), a Builder (where to place buildings: placement search around cities with `checkPlacement`), and a General (armies: composition, gathering, orders such as Conquer City, Defend City, Raid, Siege, Hold Area, Auto Scout, retreats). The General uses the army orders of section 24, so the AI's armies behave like the player's.

### 25.2 Difficulty (GDD 14)

| | Easy | Normal | Hard | Expert |
|---|---|---|---|---|
| Think interval (s) | 1.5 | 1.0 | 0.6 | 0.5 |
| Commands per minute cap | 30 | 60 | 120 | 180 |
| Reaction delay to attacks (s) | 20 | 10 | 5 | 3 |
| Plan slips (skips a good step) | 25 percent | 10 percent | 3 percent | 0 |
| Attack timing | late, small waves | average | early pressure | relentless |
| Bonus | none | none | none | +20 percent gathering, -10 percent age costs (the lobby says so) |

The numbers live in `DIFFICULTY` (data/ai.ts), with each level's first attack time and first wave size.

### 25.3 Personalities by nation (GDD 5, 14)

- **Japan raids:** early light cavalry and horse archers, Raid orders on caravans and farms, Bold doctrine, fortifies with towers and rock traps, hill castles.
- **Egypt builds wonders and grabs relics:** strong economy and markets, early temples and priests (relics in milestone 7), a wonder when the option is on, Methodical doctrine, mudbrick walls and archers on them, chariot pushes.
- **England trades and walls up:** many cities with markets and caravans, walls and towers early (Tight first, Roomy later), longbows on walls, Methodical doctrine, siege trains with trebuchets.

- **Round 17:** `PLANS` (data/ai.ts) holds one row per nation, all 13: style, doctrine, raid share, wall eagerness, extra cities, and the new `waveSize` and `waveEvery` (scale the wave it waits for and the time between waves) and `lines` (unit lines it loves or shuns, a factor in `composition.ts`). Spoken lines live in `src/data/voices.ts` (`VOICES`, one voice per nation).

### 25.4 Economy play

One think (`src/sim/ai/economy/index.ts`) goes from urgent to optional: bell, next squad, own tech, age, walls, merchants, citizens, buildings, training, research, Market, worker weights. The `Bank` holds the price of the top wants, so lesser spending leaves it alone. `wish` lists what is short.

- **Opening:** citizens on repeat, Auto Farms, a woodcutter (its price is kept until its site stands), mines, a Library, the Classical age. A Barracks goes before all else from 180 s, wall rings too (Normal and up).
- **Workers:** the governor runs on `custom` weights: the phase preset, bent to what `wish` is short of. Easy keeps the preset. Nobody is sent to a site with an enemy squad within 40 m.
- **Plan building:** `planBuilding` (`src/data/ai.ts`) names the building of the line a nation's plan weighs 1.5 or more. It may use the savings for the next age, and other trainers leave its price alone. Siege Works rank higher for Rome, Byzantines and Chinese than for the others.
- **Next squad:** with no squad that fights from 300 s on (Normal and up), the price of the next one is held before ages, citizens and buildings.
- **Citizens:** 40 to 60 percent of the population cap, by phase. The first 12 (24 from the Classical age) ignore savings.
- **Techs:** a nation's own techs come first, the ones that unlock a squad ability ahead of the rest, once a unit uses them or three shared Forge tiers are in. From the Medieval age, with three squads out and no own tech yet, the first one goes before the next age. With five squads in the Classical age, training leaves the price of the Medieval age alone.
- **Walls:** by the military's word or the personality's timing. No new ring, ditch, upgrade or trap while an enemy army is within 150 m of the city or for 30 s after a hit. Builders leave such a site.
- **Local services** (`localService`, `src/data/legacy.ts`) open through `stepTraditions`: Barracks, plan building, Market and University first. The Khmer Temple needs open ground on three sides for its courtyards, and nothing else is built there.
- **Treaties** (`errands.ts`): with two squads out, no threat and 150 wealth beyond the savings, Persia signs one treaty at a time with a Free City its own caravan walks to: guarantee, embassy, development, in that order of worth.
- **Mongol camps** (`camps.ts`): a camp without walls packs up when the pastures in use are under 30 percent grass (the governor alone keeps them near 42, and at half a move costs more than it brings), or when an army twice its own is in sight and none is within 100 m. For grass it waits until no attack is out or in training. At most one move in five minutes, never seasonal.

### 25.5 Military play

- **Army composition:** a per-age, per-nation recipe (spears against cavalry, shock, ranged, cavalry, siege from the Classical age, a general when allowed), adjusted to the enemy units it has seen (more spears against cavalry, more ranged against slow infantry).
- **Attack waves** (`military/waves.ts`, round 17): gather at a rally point; `ready()` weighs the target once: a general (`LEADER_WAIT` 180 s), engines in training (`WAVE_WAIT`), odds of `LAUNCH_ODDS` 1.1 against the defenders it knows, a seen tower counted `TOWER_WORTH` 6 (`ODDS_WAIT` 150 s). A small raid holds no wave back. A wave takes at most `waveMost()` fighters (Normal at least `WAVE_SHARE` 0.6 of the home army) and leaves at most half the foot archers to the guard. Then Conquer City on the weakest reachable city, capitals too (Chain Conquest at Hard and Expert), Siege when the walls are strong and it has nothing to break them, or `sack()` with no general: Attack Area on up to `SACK_MOST` 3 places clear of the hall and walls. From then on the army is committed (`armies/ctx.ts` `committed`): no weighing on the way. `ArmyManager.beaten()` calls it home once: past its doctrine's loss share when it is worth under `PRESS_ODDS` 0.8 of the enemy seen within `BEATEN_R` of its front, past `ROUT_LOST` 0.25 when worth under `ROUT_ODDS` 0.4, or at `REMNANT` 0.85. At most `TOWERS_MET` 4 towers count, its help on the road counts `ON_THE_WAY` 0.5, and with the hall under `HALL_NEAR` 0.5 it stays to finish. (Before, all the town's towers counted and most waves turned round at 26 percent losses, at the hall.) A wave is called back to defend once at most, for the capital only, and only when the threat is worth `RECALL_WORTH` 0.35 of all its soldiers; `resumeWave()` then sends it out again. `reinforce()` sends a general after a wave that has none.
- **Scouts** (`military/scouting.ts`): a ride that ends short of its spot gives the spot up; a scout with no way straight out turns aside from the edge and the water.
- **Defense** (`military/defence.ts`): when an attack alert fires on its land, send the nearest army (Defend City or Attack Region) after the reaction delay. Round 17:
  - `Strategist.updateThreat` stays with the place it answers until it is clear, a threat `THREAT_SWITCH` 1.5 times stronger comes, or a more precious place is hit (`worth`: road, land, city, capital). Two towns under attack made the army walk between them.
  - `breakOut()`: an enemy army that stands by a city for `BREAK_AFTER` 25 s is attacked (Attack Region at its place, `Perception.armies`) once the home army, with a called back wave, is worth `BREAK_ODDS` 1.3 of it; under `BREAK_OFF` 0.85 they go back to the walls.
  - `retake()`: a city that fell while the home army defends it is taken back at once (`RETAKE_ODDS` 1.2, `RETAKE_MAX` 240 s): Conquer City with a general, else Attack Region.
  - Road threats (`ThreatPoint.road`): a caravan or merchant hit within `ROAD_HELP` 200 m of an own city, no own soldiers near. The home army goes at `ROAD_ODDS` 1.3; no wave is called back for it.
  - `Perception.besiegers()` leaves out enemies on their own land, so a neighbour's garrison is no siege. No wave leaves while `foeAtHome()` (30 s).
  - `homeOrder()` does not call the home army out of a fight it can win. City-state guards on loan are not in `Forces`. A raid needs 2 squads or 15 riders.
- **Fairness (GDD 10.5):** the AI sees only what its player sees; Auto Scout and scouts keep its map fresh.

Enemy countdowns (round 17): `Perception.clock` holds the enemy city whose fall stops a wonder or relic countdown (all players are told of it, so no scout is needed), and when the countdown ends. That city is the target before any other it can reach (`CLOCK_WORTH`). While there is time the wave weighs the odds as always. When only the march and `CLOCK_FIGHT` 300 s are left (`lastCall` in `waves.ts`) everybody at home goes, whatever the odds and with no guard. A wave with no leader goes for the wonder itself.

### 25.6 Messages

The AI sends short taunts and warnings as events (`aiMessage`: owner, text) at moments such as its first attack, losing or taking a city, the human's age-up, a wonder or relic countdown, and its defeat. The UI shows them as notification cards in the AI's colour. At most one every 60 s.

### 25.7 Tests

AI against AI on a generated map for 15 sim minutes at each difficulty: no errors, both reach the Medieval age at Normal and above, at least one attack, determinism (same seed, same result), budget.

---

## 29. Tutorial (milestone 9, part 2)

GDD 17: 3 to 4 short guided skirmishes. `src/tutorial/`: `TUTORIALS` (id, name, help), `setupTutorial(world, id)` (scripted extras after the skirmish start: units, buildings, a passive or scripted enemy), and `TutorialHud` (the instruction card: step text, progress, a highlight of the UI element or map spot the step needs, Next and Skip). `GameOptions.tutorial` picks it; the main menu's Tutorial button opens the tutorial list. Each step completes on a condition read from the world, the selection or events.

1. **Command:** move the camera, select squads, move, run, form a line, attack a band of raiders, the stances.
2. **Build:** citizens, Auto Farms, a woodcutter, a mine, training on repeat, the Library and the next age, the governor.
3. **Conquer:** make an army with a general, siege engines, Conquer City on a small walled city, capture it.
4. **Defend:** Fortify, a gate trap, ring the town bell, Defend City against a scripted wave.

---

## 30. Last-round polish

- **Maps:** a main gold mine on every map (GDD 12.2), placed fairly; keep start rules (a buildable forest inside the first territory, start deposits).
- **Forts and capture:** fewer bunched towers on Tight rings (a cap per ring and no towers closer than the style's spacing x 0.5); the capture square counts only ground inside the city's own wall ring when it has one.
- **Field works:** soldiers digging show action `work`; `fieldworkHit` events when works take damage; siege fire can target field works; engineers dig with work clips.
- **Objectives:** priests give up on unreachable relics (a refusal).
- **Render:** pieces whose models are not built yet draw nothing (not rubble); one shared work beat for work clips and work sounds; chimney smoke anchors per building model.
- **UI:** `aiMessage` cards in the AI's colour; hotkeys for every build menu button; no duplicate capture rows when a city-state Town Hall is selected.

---

## 31. Rare resources and the fix round

GDD 6.3 (Locked): as in Rise of Nations, a merchant is placed on a rare resource and earns wealth there. This was missing, so wealth had no steady source after the start (the AI stalled in the Classical age).

- **Data:** `src/data/rares.ts`: 6 kinds (Wild Horses, Spices, Silk, Gems, Wine, Salt), each with a small bonus while held (cavalry trains 10 percent faster, +5 percent food gathering, +10 percent trade income, +10 percent wealth cap, +0.02 melee skill, +5 percent on every cap); `RARE_WEALTH` 36 wealth per minute per merchant (through the wealth cap); `MERCHANTS_PER_RARE` 1; the site must be in the merchant owner's territory; `RARE_RADIUS`. Merchants now cost food and timber (no wealth), so an empty treasury can always restart.
- **Map:** `MapData.rares` (`RareSite`: id = index, kind, x, z). Every map places 1 rare site inside each start's level 1 territory (40 to 58 m from the start, so the whole site stays inside the first territory cells; clear of farm slots and the woodcutter forest), 1 to 2 more per player at 90 to 160 m (reached by growing territory or a second city), and 2 to 4 contested ones; kinds vary per map by the seed; no building and no wall piece may stand on a site. Near sites are off the heart, reached on dry ground within 1.25 x their distance + 10 m, and 25 m nearer their own start. Contested sets are fair: each start's nearest site is on its own dry land for all starts or for none. Sites keep off neutral land (city-states 90 m, pass forts 58 m past the edge). Sites come last, from their own seeded stream, so they never change the rest of the map. `MapGenInfo.rares` lists the start, near and contested sets by id (`ids[k]` is player k's).
- **Sim:** `Job` `{ kind: 'rare'; site }`; command `workRare` (player, merchant squad ids, site; refused when the site is outside the player's territory, taken, or the squads are not merchants). A merchant walks to the site's edge, stands and earns `RARE_WEALTH` per minute; it leaves (idle) when the territory is lost or the site is taken; one merchant per site. A held kind's bonus applies once per kind (more sites of a kind only add wealth). The Economy Governor never moves merchants (manual, GDD 6.3), but an idle merchant standing on a free own site takes it.
- **Render:** `RareRenderer` (src/render/rares): a prop per kind and a merchant's stall while worked; explored sites only.
- **UI:** right click with merchants on a rare site sends them (`workRare`); a rare site card (kind, bonus, held by); minimap marks; a notification when a merchant is idle with a free site in the player's land.
- **AI:** trains merchants and places them on its free sites; grows territory toward rare sites.
- **Fortify planner speed:** `fortifyEstimate(world, city, layout)` gives price, wall length, towers and gates cheaply (no full plan); planning is time-sliced so no single tick or think spends more than a few ms on it; `fortifyOffers` uses estimates until a layout is hovered.
- **Wall builders:** builders of a ring take the nearest unfinished piece next instead of walking across the ring; a ring under construction gets more builders from idle citizens.
- **Small fixes done:** the `attackFieldwork` command (saved and replayed), no repairs within 45 s of a hit (a trebuchet can breach a capital), `GameRules.events` (off in tutorials), field work hits raise attack alerts, the tutorial's Back to Menu, speed keys that a handler used are ignored.

### 31.1 Built details (fix round)

- **Sim tuning** (sim/economy/tuning.ts): `RING_BUILDERS` 8, `RING_SPREAD` 1000, `CHAIN_SHARE` 8, `RARE_TAKE_MARGIN` 3. Rare bonuses refresh once a second (`BONUS_PHASE`). A kind is held only while a merchant stands at work at a site. The rare views are cached once per economy tick. A building placed on a site is refused with "Too close to a rare resource".
- **Sim exports:** `rareBonusOf`, `rareSitesOf`, `rareSiteInfo` (`RareSiteInfo`: site, kind, x, z, land, merchant, holder, worked) and `isCavalry`.
- **Fortify obstacles:** every rare site is a circle obstacle of `RARE_RADIUS` + clearance for the Fortify planner (sim/forts/obstacles.ts), so wall rings bend around a site. Rings near a start site are a little longer (the estimate test allows 12 percent).
- **Fortify planner speed:** `planFortifyStep(world, city, layout, ms)` and `planFortifySteps(world, city, layout, steps)` plan a ring in slices; `readyFortify` says when a plan is ready. `FortifyOffer` has `estimate` and `pending`; a pending offer's problem is `PLANNING` ("Planning the walls") or `PLANNING_SLOW`. While a Fortify menu waits on plans, the forts tick spends up to 1.5 ms on them (an exception to the 23.5 budget). A plan stops at 20,000 steps. An order plans its ring in full in the tick it applies (10 to 40 ms, once per ring): the AI never plans in slices, because slices follow wall time and would break determinism.
- **AI and rare resources:** a Market right after the first woodcutter and mine while free sites wait, built next to the site; merchants up to the free explored sites in its land, sent again when idle; border forts that take explored sites just outside its land (from the Classical age, at most 2); new city scoring counts explored free sites; the next age keeps its wealth and knowledge back while far off; before the Medieval age, repeat training skips units that cost wealth; scouts explore their home land first once the enemy is found; raids weigh seen enemy merchants.
- **AI and Fortify:** decided on `fortifyEstimate` with a 5 percent price margin, at most one estimate and one order per think. A ring the military asks for saves up first: `Defense.save` runs before the build order spends and holds the ring's last estimated price (gatherers are told what is short). A nation special the whole stock cannot pay on an urgent ask is set aside for `PLAN_AGAIN` (90 s), and Tight is tried instead.
- **Checks run:** full suite (1574 passed, 83 skipped: PERF and SOAK gated); SOAK AI tests (both AIs earn rare wealth and reach the Medieval age by 15 minutes); a browser play-test of a skirmish from the menu (8 and 15 minute matches fast-forwarded, save and load mid-match gave back the same tick, resources, squads, buildings and ages), and the Defend tutorial up to its gate trap step; a production build.
- **Known, post-MVP:** load time grows with match length (the record is replayed); tutorials cannot be saved; an AI fortify order can make one tick take 10 to 40 ms; PERF tests need a quiet machine; a defense balance pass (many towers); the Fortify menu shows no price while a plan is pending; `RareRenderer` has no ring for the selected site; objective site placement (`fitSpot`) does not check rare sites; one bundle chunk is 2.6 MB (830 KB gzip).

---

## 21. Change log

| Date | Change |
|---|---|
| 2026-10-23 | First version: stack, architecture, contracts, milestone 1 design. |
| 2026-10-23 | Milestone 1 built. Updated to match the build: local +x is the soldier's left; heightAt follows the mesh triangles; nav costs, landmarks, smoothing and budgets; about-face and detours; PCF shadow wording; units drawn as one instanced mesh per visual with a bone texture; gait table, ground following and LOD bands; Shift + digit saves groups; F and R toggle rule; right-drag facing formula. Dev-only `/__shot` endpoint in `vite.config.ts` saves canvas frames to `.shots/`. |
| 2026-10-23 | Milestone 2 built: combat (section 15). |
| 2026-10-23 | Milestone 3 built: economy, cities and ages (section 22, built details in 22.7). Hotkeys added to section 13. |
| 2026-10-23 | Milestone 4 contracts (section 23). Milestone 8 skipped for now: the last age is Enlightenment (`LAST_AGE` in data/ages.ts). |
| 2026-10-24 | Milestone 4 built: sieges, forts, capture, traps, 51 Ancient to Gunpowder units, chariots, siege engines (section 23, built details in 23.6). |
| 2026-10-24 | Contracts for milestones 5 (section 24), 7 (section 26) and 9 part 1 (section 28), built together in one batch. |
| 2026-10-24 | Batch built: milestones 5 (armies, generals, field works, town bell, fog of war, alerts), 7 (objectives, events, relics, wonders, 4 maps) and 9 part 1 (menus, setup, settings, pause, speed, music, post-match). Built details in 24.9, 26.7 and 28.5. |
| 2026-10-24 | Last round contracts: the AI (section 25), saves by command record (section 17), the tutorial (section 29) and polish (section 30). |
| 2026-10-24 | Last round built (AI, save and load, tutorial, polish). Fix round: rare resources (section 31), Fortify planner speed, wall builders, small fixes. |
| 2026-10-24 | MVP finished: rare sites are Fortify obstacles, the AI saves up for an urgent ring and falls back to Tight, built details in 31.1, 23.6 and 26.7 corrected. |

## 32. Play-test round 1: city healing

- New file `src/sim/economy/cityHeal.ts`. `stepCityHeal` runs right after `stepSupply` and visits each squad once a second (the same `SUPPLY_TICKS` spread).
- A military squad rests when all of these hold: it is not a garrison, its owner is not neutral or defeated, it stands still (not moving, no path, order not `move`, no creep), it is out of combat (not engaged or charging, no target squad or building, no enemy squad within `CITY_HEAL_CLEAR` = 40 m edge to edge, no hit, swing or structure shot for `CITY_HEAL_QUIET` = 10 s), and its anchor is in an own city's core. The core is within `CITY_HEAL_RADIUS` = 50 m of the Town Hall, or inside the city's wall rings (`cityInside`). A city with `waterCut` heals no one.
- `cityCoreAt(world, owner, x, z)` is the shared, pure test for "in an own city" (no water or combat checks).
- Resting: one wounded soldier (the first in array order) loses his wound every `CITY_WOUND_EVERY` = 4 s, with a `healed` event. With no one wounded, one missing soldier joins every `CITY_REFILL_EVERY` = 10 s (`MUSTER_REFILL` = 2 times faster inside a Roomy ring, the muster yard). He costs the unit's price divided by `squadSize`, exact, not rounded. When the owner cannot pay, the refill waits ready and joins as soon as it can (no message).
- `World.addSoldier(sq, x, z, facing)` appends a fresh soldier (new id, slot = living count). Dead soldiers stay in `sq.soldiers`, so the array grows by one per refill. He appears 3 m behind the squad's block (snapped to walkable ground) and walks to his slot; `syncLayout` reassigns slots. A `reinforced` event carries his position.
- Per-squad state is `EconState.cityHeal` (a WeakMap of `CityHealRec`). It is not saved; replay rebuilds it.
- UI: `cityHealState(world, sq)` gives 'none', 'healing' or 'waiting' (a refill lacks resources, `cityHealNeed` names it). The squad card shows `HEAL_ICON` (a green plus in a ring) at the end of its footer while resting: it pulses while healing and is dim while waiting. The fog filter shows `healed` like `wound`, and `reinforced` for friends or where seen.
- Morale is not read. Tests: `tests/sim/cityHeal.test.ts`; the Healing Spring test in `relics.test.ts` now stands 64 m out, beyond the core.

## 32. Play-test round 1: town bell sound

- The town bell no longer loops. `BellWatch`, `townBellLoop` and the bell loop strip are gone (`Mixer.LOOP_STRIPS` = 1, the capture drums only). The drum loop seed is pinned (`DRUM_LOOP_SEED`, `soundSeed(59, 0)`) so new sounds in `SOUND_LIST` do not change it.
- Two new one-shot sounds at the end of `SOUND_LIST` (`src/audio/armySounds.ts`): `bellRing`, a short F4, D4, F4 alarm peal that rings out once (3.8 s), and `bellRelease`, two soft falling strokes (D4 to A3, 0.62 s apart) through a 1.5 kHz low pass (3.4 s). Both are `near` cues with a floor, placed at the city.
- `armyCue('bell')`: own bell on gives `bellRing`, own bell off gives `bellRelease`. Another player's bell on gives one `bellToll` in `world` mode (fog-gated); its release is silent.
- `CampaignAudio` plays no all clear when the bell stopped because the city changed owner, lies in ruins, or its Town Hall was razed.
- Tests: `tests/audio-campaign.test.ts`.

## 32. Play-test round 1: city fire

- A Town Hall shoots slowly when empty and much harder with citizens sheltered inside. `STRUCTURE_FIRE.town_hall` is `{ shots: 1, period: 3 }`. The city level bonus (`TOWN_HALL_SHOTS_PER_LEVEL`) is gone.
- `townHallArrows(world, b, sheltered)` (`src/sim/combat/structureFire.ts`) = `1 + ceil(sheltered / TOWN_BELL.citizensPerArrow)` (4), times `RUSH_GUARD_MULT` (3) for a capital inside the rush guard. So 0 inside gives 1 arrow, 1 to 4 give 2, 20 give 6 (a capital: 3 to 18). `structureShots` still scales it by integrity, minimum 1. `TOWN_BELL.shotsPerTwo` is replaced by `citizensPerArrow`. Each city counts its own hall.
- A Town Hall volley is one burst. `Shooter.left` and `Shooter.size` hold the volley being fired (not saved, rebuilt on replay). Its arrows go `TOWN_HALL_VOLLEY_GAP` (0.1 s, at most 0.6 x period / shots) apart, and the next volley starts one period (jittered once per volley) after this one started. Arrows left when the target is lost go at the next target. Each arrow leaves from its own spot on the roof (3 across, 2 deep, `TOWN_HALL_ROOF_SPREAD` = 3 m apart, turned with the hall, no rng); the hit chance is still from the hall's centre. Towers and forts keep their spread cadence.
- UI: the Town Hall bell row shows the volley: "The Town Hall shoots 1 arrow every 3 s now, 6 with 20 inside" when off, and "Arrows: N every 3 s" while ringing (`bellView(ringing, sheltered, arrows, full, period)`).
- Effects: empty halls everywhere (neutral city-states, AI and captured cities) are weaker than before. The AI bell logic is unchanged.
- Tests: `tests/sim/bell.test.ts` (formula, empty versus full fire, bursts, per city), `tests/sim/siege.test.ts`, `tests/ui/hudBits.test.ts`.

## 32. Play-test round 1: economy

Matches ran too long. Four changes make the economy faster. `SAVE_VERSION` is not bumped here (the lead does it once for the round).

- **Gather pace x2.** `GATHER_RATE` (`src/data/resources.ts`) is doubled: food 0.84, timber 0.8, stone 0.64, metal 0.64, wealth 0.6, knowledge 0.5, oil 0.7. The caps double with it (`CAP_BASE` 240, `CAP_PER_CITY_LEVEL` 80), or full farms would gain nothing. A level-1 capital now caps at 320 per minute. `RARE_WEALTH` (`src/data/rares.ts`) is 72 per merchant per minute. `TRADE_RATE` stays at 0.035: caravans already got faster with always-run.
- **First Town Hall free of wealth.** `PlayerState.citiesFounded` counts Town Halls the player finished outside every city (`foundCity`, not when `quiet`, never the capital, never the neutral side). Captured cities do not count. `firstHallFree(world, player)` (`src/sim/economy/growth.ts`) is true while the count is 0 and no own Town Hall site waits outside a city. `hallCost` drops the parts in `FIRST_HALL_FREE` (`src/data/buildings.ts`, wealth only). `build()` works this out before the site is placed and stores the price in `sitePaid`, so a cancel refunds no wealth. A cancelled or razed free site leaves the hall free. The build menu, the placement ghost (`buildCost` in `src/input/placement.ts`) and the AI (`costOf` in `ai/economy/builds.ts`) all use the same price. The Town Hall tooltip says "Your first new city costs no Wealth." while it holds.
- **Market trading.** `src/data/market.ts`: goods food, timber, stone and metal, in lots of 100. Base price per lot 80, 80, 100, 100 wealth. Buy = base x level x 1.25, sell = base x level x 0.75 (rounded, at least 1). Each lot bought raises that good's level by 0.05, each lot sold lowers it, within 0.3 to 3. `stepMarket` moves every level back toward 1 by 0.0025 per second (0.15 a minute), never past it. Prices are per player (`PlayerState.market`).
  - Command `{ kind: 'marketTrade', player, building, resource, sell, lots }`. The building must be an own `market` (else ignored) and finished (else refused "The Market is not finished"). A bad good or a non-boolean `sell` is ignored. `lots` is clamped to 1 to 10.
  - `tradeLots` (`src/sim/economy/market.ts`) trades lot by lot at the current price. Goods and wealth go straight to the stock: no caps, no `stats.gathered`. Event `marketTraded` (owner, building, resource, sell, lots, wealth) when at least one lot went through, then `refused` "Not enough X" when it stopped short.
  - `hashResources` hashes `citiesFounded` and the four price levels.
  - UI: a "Market" section on an own finished Market's panel, one row per good with Buy and Sell buttons and their prices (shift trades 5 lots). Greyed when one lot cannot be paid. Text in `src/ui/marketText.ts`, styles `.rw-mrow` and `.rw-mbtn`. The GUI pass restyles it later. Coins play for the human's trades (`economyCues.ts`).
  - The AI (`src/sim/ai/economy/market.ts`, `Trading`, tuning `TRADE_*`) builds a Market in its first city when it needs wealth for the Classical age, even without nearby rare sites. It sells one spare lot at a time from the good with the most stock left after savings and planned purchases, at price level 0.7 or higher. Easy checks every 20 s and stops when it can fund the age. Normal and up check every 10 s and continue trading for later needs. Those later sales require over 600 free stock (300 for a capped good). Purchases require a gathering delay over 60 s, price level at most 1.3 and at least 200 free wealth left after paying.
- **Wall timber to a third.** In every era the timber in `costPerMeter`, `towerCost` and `gateCost` (`src/data/forts.ts`) is cut to about a third (for example Japan era 1: 1.3 a meter, 20 a tower, 17 a gate). Stone and metal stay. A built-up Japan Tight ring in era 1 is now about 365 to 401 timber.
- Tests: `tests/sim/market.test.ts`, `tests/sim/firstHall.test.ts`, `tests/sim/aiMarket.test.ts`, `tests/ui/marketText.test.ts`, `tests/input/economyInput.test.ts` (free hall reasons), `tests/sim/economy.test.ts` (second city keeps its wealth).

## 32. Play-test round 1: deposits and box select

**Deposits read from far.** Request: "see resources better on map like mining stuff and ores".

- Looks (`src/render/territory/deposits.ts`, `DEPOSIT_LOOK`): stone is pale grey host rock (`0xe6e3da` and three more) with 4 cut blocks and 6 chips; metal is dark host rock (`0x3f3b39` and three more) with copper vein faces (`0xd9823f`, `0xc0612b`, `0xa8452a`, 30 percent of upward faces) and copper crystals on 60 percent of the rocks; gold is warm rock (`0xb98a3e` and three more) with yellow vein faces (`0xffc61a`, `0xf2b20c`, 35 percent of upward faces), 12 nuggets on the ground and one on every second rock. Glints are 0.24 m and sit on every metal rock (copper tint) and every gold rock.
- Clusters: `clamp(round(radius x 2.4), 12, 24)` rocks spread to 0.95 x radius, size `(0.7 + 2.1 x (1 - r / R) x (0.6 + 0.4 x rnd)) x scale` (stone 1.25, metal 1.05, gold 1). The biggest stone boulder is about 3.5 m wide.
- Ground beds (`'deposit-beds'`, one draw): per stone, metal and gold deposit a 20-segment patch to about the deposit's radius (the mine area) in the kind's bed colour, and a darker 1.4 m rim. Draped 0.06 m over the ground with a polygon offset, ground fog and strategic tint.
- Strategic tint of the rocks and beds is 0.3 at most (was 0.75), so ores keep their colours on the war map.
- Rocks under mines: each rock (with its crystals and nugget), block, chip and nugget is a piece with a vertex range and a centre. Every 0.5 s `TerritoryView` gathers the footprints of the mines (sites and finished) the human may see (`buildingSeenBy`: own, allied, or a hostile one seen and not concealed). When they change, `DepositPieces.hideUnder` rewrites the rocks' and glints' index buffers to drop pieces whose centre lies in a footprint grown by 0.4 m.
- War-map icons (`src/render/territory/depositMarks.ts`): from strategic zoom 0.2 to 0.6 an icon fades in over each explored stone, metal and gold deposit: three stone blocks, three steel ingots or a stack of gold coins on the rare markers' hex plate, 2.8 m over the ground, scale 2.4 to 4.6. The plate takes the colour of the seen mine's owner, else a dark free grey (`FREE`, `0x4a4f57`). Rare materials and `RareBatch` (4 instanced draws at most). Owners are re-read every 0.5 s, explored state when the vision version changes. No allocation per frame.
- Minimap (`src/ui/minimapDeposits.ts`): explored deposits are round dots above the fog and under the buildings. Stone `#dcd8cc`, metal `#3c4046` with a copper pip, gold `#ffc62a` with a shine. Rare sites stay diamonds.
- Hover note (`InputController.updateDepositNote`, text in `src/ui/depositText.ts`): over an explored deposit, with or without a selection, a calm cursor note says for example "Metal deposit: a mine here gathers Metal. Never runs out. No mine yet." The mine part is "Your mine", "Red's mine" or "Green's mine (ally)", from the mine the human may see. The hit chance tip wins over it; it hides during placement, a target tool or a drag. Clicks are unchanged.
- Sim queries (`src/sim/cities/deposits.ts`, read only): `OIL_FIRST_AGE`, `depositShown`, `depositIndexAt` (index in `map.deposits`, radius plus a pad), `mineDepositIndex`, `mineOn` (not razed), `buildingSeenBy`, `seenMineOwner`, `fillSeenMineOwners`.
- The build menu's mine line says "Stone, metal or gold (Wealth). Goes on a deposit."

**Box select takes the army first.** Request: "never select citizens with army, army should take priority, but if you highlight only citizens then its fine, merchants dont count or priests".

- `armyFirst(world, ids)` (`src/input/squadQueries.ts`) filters a box's hits in place: when any hit is an army kind (`isArmyKind`: `role === 'military'`, which covers generals, engineers, siege engines and field guns, or `role === 'supply'`, the squads an army takes), only the army kinds stay. Citizens, merchants, priests, scouts, scholars and caravans drop out. A box of civil units only keeps them all.
- `InputController.boxSelect` wraps `squadsInRect` with it. Shift + box looks only at that box's hits. Click select, double click, control groups and Ctrl + A are unchanged.
- Tests: `tests/input/boxSelect.test.ts`, `tests/render/deposits.test.ts`, `tests/render/buildingsTerritory.test.ts`, `tests/ui/minimapDeposits.test.ts`, `tests/sim/citiesDeposits.test.ts`.

## 32. Play-test round 1: scout Auto Scout

**A single scout has an Auto Scout toggle.** Requests: "add auto scout to scouts!" and "autoscout is a selectable option, dont start automatically". The army Auto Scout order (24.2) is unchanged and still only drives armies; scouts cannot join one.

- Contracts: `Squad.autoScout` (false for every new squad, starting and trained scouts too) and the squad command `{ kind: 'setAutoScout'; squadIds; on }` (no `player` field, like `stop`). On: each listed scout turns it on, its earlier ruin task or disarm job ends (`manualAt`, `dropTask`). Off: the scout halts where it stands, like Stop. On for a list with no scout refuses "Only scouts can auto scout"; other squads in a mixed list are ignored. Hashed in `save/hash.ts`.
- Clear rule: `World.applyCommand` calls `clearAutoScout` for every squad named by a direct order in `AUTO_SCOUT_CLEARS` (`src/sim/scouts/index.ts`): move, attackMove, stop, attack, attackBuilding, attackFieldwork, exploreRuin, disarmTrap, digIn, work, build, workRare, pickRelic, houseRelic, retreat. Stance and formation keep it on.
- Brain (`src/sim/scouts/brain.ts`, tuning in `tuning.ts`, state in a `WeakMap` in `state.ts`): `stepScouts` runs after `stepFieldworks` every tick, also while replaying. It drives the scout with `orderMove` directly (never `world.issue`, no RNG). Each scout thinks once a second, staggered by squad id. In order: run 60 m away from visible enemy soldiers within 45 m or from inside a seen hostile Town Hall, tower or fort's range + 15 m (less 10 m slack); stay on its ruin task; explore known unused ruins within 160 m that are safe (no enemy soldiers within 50 m, outside every shooter's reach, each ruin tried at most once in 120 s); keep riding to its goal while it is unseen and safe (25 s at most, a new goal no sooner than 3 s); else pick a new goal on a 40 m grid.
- Goals: the nearest unexplored walkable cell, scored `d * (1 - 0.3 cos)` toward the scout's facing (follows the fog edge, no ping-pong). Cells inside a shooter's reach, near enemy soldiers, with a straight ride through a shooter's reach, or within 90 m of another own auto scout's goal are left out. A complete path search that ends more than 60 m short, or arriving with the cell still unexplored, gives the cell up. Once all is explored it picks the cell not seen the longest (at least 90 s, ages capped at 600 s, 0.25 s per m of travel). Nothing left: it waits 10 s.
- Budgets: 2 picks and 1 path search per tick for all scouts (a run from danger may go over). 8 scouts on an 800 m map cost about 0.01 ms per tick on average.
- Ruins: `autoExplore(world, sq, objective)` (`sim/objectives`) sets a quiet task (`Task.quiet`); a quiet task gives up on ruins it cannot reach without the "Cannot reach it" refusal. `dropTask(world, squad)` ends a task.
- UI: an Auto Scout button with a spyglass icon (`AUTO_SCOUT_ICON`) in the squad command bar, shown when the selection has an own scout. Panel keys go Dig In, Auto Scout, Disarm, so a scout gets Auto Scout = Z and Disarm = X. Lit when all selected scouts have it on, half lit when some do; a press turns it off when all are on, else on. The card says "Scouting". The ruins card's Explore button prefers a scout that is not auto scouting.
- Tests: `tests/sim/scouts.test.ts`, `tests/saveReplay.test.ts` (Auto Scout on for player 1's scout at tick 100).

## 32. Play-test round 1: attack move

**Attack Move for military squads, and a forgiving right-click attack.** Request: "There also needs to be a attack ground command for controlled military units otherwise you have to click exactly on the npc to attack and its weird." It is named Attack Move (Attack Ground means force fire in many RTS games; force fire is not built).

- Contracts: the squad command `{ kind: 'attackMove'; squadIds; target; facing; frontage }` (no `run`), and an optional `sweep?: Sweep` on every `SquadOrder` variant. `Sweep` (types.ts) holds the goal `x, z, facing, frontage`, a `skip` squad with `skipUntil`, and `fromX, fromZ` (where the current fight began). `worldHash` hashes `sweep !== undefined` per squad.
- How it runs (`src/sim/combat/sweep.ts`): `orderAttackMove` filters military squads, calls `orderMove`, and puts a sweep on each move order that got a path. A move with a sweep scans on the squad's 0.5 s target schedule (`updateTargets`). A find becomes the usual `attack`, `attackBuilding` or field work hold, carrying the same sweep, so chase, charge, ranged approach and siege logic run unchanged (`orderAttack`, `orderAttackBuilding` and `orderAttackFieldwork` take a trailing `sweep`). When the fight ends (`endAttack`, `endSiege` keeps the sweep on the hold, a razed field work), `endSweepFight` scans again or paths back to the goal as a move with the sweep. It never leaves a hold with a sweep behind. Any other order writes a new order object without `sweep`, so the attack move ends by itself (player orders, the army brain, the bell, Retreat, arrival).
- Priority (GDD 10.3): siege engines and field guns take the nearest standing, seen, hostile structure within weapon range first, then squads, then hostile field works. Stone engines skip squads. Rams and ladders only march. Other squads fight squads only.
- Reach: every stance but Hold Fire scans at Aggressive reach (`nearestFoe` in scan.ts, shared with `acquire`): weapon range for ranged squads, 40 m (`MELEE_ACQUIRE`) and attackers within 80 m for melee. Under Hold Fire an attack move is a plain move. Skirmish kiting still runs in fights.
- Dropping a target (`sweepLeft`, checked every 0.5 s): its gap passes reach times `SWEEP_LEASH` (1.25), or the chase took the squad `SWEEP_CHASE` (80 m) from where the fight began (not in contact), or it cannot be reached (`lostVersion` set, path done, not engaged, out of range). The last two put it on `skip` for `SWEEP_SKIP` (15 s). `SWEEP_ARRIVE` (2 m): a fight that ends this close to the goal only turns the squad to the ordered facing.
- Armies: while a sweep lives, `keepHand` refreshes `manualAt` of a squad in an army, so the brain takes it back `ARMY.overrideHold` after the attack move ends. The AI never sends it.
- Module note: `orderAttack` stays in `combat/index.ts` and `sweep.ts` imports it from there. That makes an import cycle (index, targeting, sweep, index). It is safe because the function is only called during the combat step.
- Input: R (`routeKey` action `'attackMove'`, Alt + R swallowed) and an Attack Move button after Stop in the squad command bar (military selections, lit while the tool is out) call `toggleAttackMove` (`src/input/combatOrders.ts`). The tool (`UiState` tool `{ kind: 'attackMove' }`, `ToolMode` point mode) takes a left click on the ground or the minimap. Right click and Escape cancel. A click on an enemy squad or structure attacks it at once instead. Civil units in the selection get a plain move. Without a military squad: the toast "Select military squads first".
- Left clicks on open terrain have 23 px of tolerance. The game remembers the unit under the pointer at press time. Right clicks (`InputController.attackTargetAt`) reach enemies within 28 px of a soldier or 30 px of a strategic badge. A direct hit (14 px, 26 px for badges) wins. A near miss yields to a building that can take the order.
- Markers: `Markers.showAttackMove` flashes red (`0xff4034`) order dots and arrows (`showMoveOrder` sets them back to white). A selected own squad marching on an attack move draws a red dashed line to its goal.
- Tests: `tests/sim/attackMove.test.ts`, `tests/input/hotkeys.test.ts`, `tests/input/combatOrders.test.ts`, `tests/input/pickEnemy.test.ts`, `tests/render/markers.test.ts`.

## 32. Play-test round 1: morale removal

The play test said morale made no sense, so it is gone. Squads never break on their own.

- **State:** `Squad.morale` and `Squad.moraleState` are gone. `Squad.retreating` (false at spawn) takes the old "broken" place in every guard: a retreating squad ignores orders, does not fight, drops siege work and runs. The retreat order owns setting and clearing it. `UnitTypeDef.morale` and `TrapDef.morale` are gone. The `rout` and `rally` events are gone; the `routHorn` and `drum` sounds stay for a retreat horn.
- **Combat:** `src/sim/combat/morale.ts` is replaced by `condition.ts` (`stepFatigue`, `stepSuppression`). Suppression only spoils aim; a Town Hall shelter clears it and Inspire holds it off. No morale hits from deaths, charges, blows from behind, friends, traps or suppression. No double kill chance on fleeing men. `markShotAt` and `SquadCombat.shotAt` stay (city healing reads them).
- **Led squads:** `emboldened(sq, tick, time)` in `generals/buffs.ts` is true in the general's aura or under Inspire. Led squads get `GENERAL_AURA.skill` (+0.05) melee skill and `GENERAL_AURA.accuracy` (x1.1) hit chance (`ShotFactors.led`). A general's death costs only the aura.
- **Skills:** Rally sets every soldier of own squads within 45 m to fatigue 0 (auto-cast when a squad near the general has mean fatigue 0.5 or more). Inspire leads squads nearby for 20 s and clears their suppression.
- **Bonuses now melee skill:** Drill +0.05, Standing Army +0.02, Combined Arms +0.02 (`TECH_SKILL`), Wine +0.02, War Banner +0.05, Great Shrine +0.05. They go onto the boosted unit types (`effectiveType`); `boostAll(world, player)` and `boostSquad(world, sq)` lost their morale arguments.
- **Fatigue instead of morale:** water cut thirst is a fatigue floor that rises `WATER.thirst` (0.02) per second up to `WATER.thirstMax` (0.8). A revealed one-night castle leaves the city's squads within 200 m at fatigue `STANDALONE.revealFatigue` (0.75) at least. The sacred grove and the Hill Temple are rest auras (`restAura`, `AURA_REST` 0.1 fatigue per second).
- **UI:** squad cards have no morale bar; the state reads Ready, Engaged, Charging or Retreating. The strategic badge mark is `'retreating'`. The minimap flashes only destroyed squads.
- **Save hash:** `retreating` and `suppression` replace `morale` and `moraleState`. Outcomes change, so the save version must go up (lead).
- Tests: `combat.test.ts` (a 12 vs 12 melee now ends when one squad is destroyed, 60 to 200 s after the first blow), `combatTables`, `generals`, `bell`, `capture`, `economyForts`, `economy`, `rares`, `wonders`, `traps`, `fieldworks`, `squadStatus`, `armyText`, notify and effects tests.

## 32. Play-test round 1: retreat button

The retreat rule is gone (no `Army.retreatAt`, no `armySettings.retreatAt`, no Retreat rule slider). Retreat is a button. GDD 10.3.

- **Command:** `{ kind: 'retreat', player, squadIds }` (World sends it to `applyArmyCommand`). Own military and supply squads that can retreat (`canRetreat`: alive, not sheltered, not retreating) take part. A whole army in the list gets the army order `retreat`; the other squads leave their armies and run on their own. Refused with "Select military squads" or "No city to fall back to". The army order `armyOrder retreat` (the order menu, Send All, the AI) does the same for every member (`giveOrder` then `retreatArmy`).
- **The run** (`sim/armies/retreat.ts`): each squad gets `Squad.retreating = true` and one group `orderMove` to the square of the own city nearest the group centre (straight line). It drops its fight, job and army record. Every squad runs at its own run speed, siege engines and guns too. `stepRetreats` (before `stepArmies`, every tick) ends the run when the anchor is within `RETREAT.arrive` (15 m) of the end of its path, or it stands still inside that city's territory. No 3 m of progress for `RETREAT.repath` (2 s) after the path ended, or for `RETREAT.stuck` (12 s), plans the run again; after `RETREAT.replans` (3) it gives up and holds (`orderStop`). A city lost on the way sends the squad to the next nearest own city; with none left it holds. At most `RETREAT.searches` (6) plans per tick. The run state sits in a WeakMap beside the squad and rebuilds on replay; the save hash has `retreating`.
- **While retreating:** `World.resolve` drops the squad from every squad command, stance included. The army brain does not command it (`commandable`). It does not fight back (the morale area's guards). A retreating army refuses every order with `RETREATING` ("Retreating: no orders until it reaches the city"), and Retreat again with "Already retreating". Forced March is cast on a retreat longer than 200 m.
- **25% less damage:** `combat/damage.ts spared(world, sq)` rolls `1 - RETREAT.damage` (0.25) for a retreating victim only, so other fights draw the same rng. Melee and arrow, bullet, bolt and structure hits turn a kill or wound into `armor`; fire pots and stones, round shot, canister, a charge's kill, traps and attrition skip the hit.
- **Arrival:** a lone squad holds where its run ended. The army order `retreat` follows its members (label "Retreating to X", path to the square), sends squads that joined on the way after them, and becomes `defendCity` at that city once none is retreating (`none` if the city fell).
- **AI:** the old rule's math moved into the General: `ArmyManager.beaten(slot)` is true when the army lost `DOCTRINES[doctrine].fallBackAt` of `strength0`. Waves, raids and objective parties that are beaten are sent home (`sendHome`, an `armyOrder retreat`). The home army is left alone while it retreats, and defence skips a retreating army.
- **UI:** Retreat stays in the army order grid (red). The squad bar has a red Retreat button with the next free panel letter (never R), greyed by `retreatReason`. A selection that is all retreating locks the command bar; right clicks and hotkeys skip retreating squads and say why in a toast. The army panel label turns amber while retreating.
- **Why the play-test army said "Retreating" for minutes:** the old order marched in 32 m legs at the pace of the slowest squad (guns walked at about 1 m/s), broken squads fled to the start point, the player's override kept squads out of the brain, and the order never ended ("Regrouping at X"). Now 500 m of infantry takes about 172 s (2.9 m/s) and an Ozutsu runs at 1.6 m/s; the order ends in Defend City.
- Tests: `tests/sim/retreat.test.ts` (new), `armies`, `armiesRules`, `armiesCities`, `aiMilitary` (beaten wave), `ui/armyText` (`retreatReason`, a retreating army greys its orders), `saveStore`.
- **Fix: Forced March on a retreat.** `generals.skillProblem` lets a retreating general cast Forced March (only) while his own army's order is `retreat`, so the brain's long-retreat cast fires. Rally and Inspire still say "The general is retreating". Test: `retreat.test.ts`.
- **Fix: gather in the city core.** `runTo` puts several squads in a grid of slots round the square, nearest first, each a narrow deep block (about square files), all walkable and inside `cityCoreAt`. A run ends only inside the core (near its end or stopped); outside it the repath and stuck checks plan again, so a wide line can no longer end the retreat 50 m out and never heal. Test: `retreat.test.ts` (12 squads all heal).
- **Fix: box select and retreating squads.** `input/squadQueries.armyFirst` decides "the box has troops" from troops that are not retreating. With such troops, every army kind stays (retreating too); with only retreating troops beside civil units, the civil units stay. Test: `tests/input/boxSelect.test.ts`.
- **Fix: save hash.** `save/hash.ts` adds the attack move goal and skip timer (`Sweep` fields), the city rest record (`t`, `at`, `city`, `need`) and the Town Hall volley (`Shooter.left`, `size`). It reads them with `peekCityHeal` and `peekShooter`, which make no state; missing state hashes as fresh. Test: `tests/sim/hashState.test.ts`.

## 32. Play-test round 1: always run

The walk and run toggle is gone. Every unit moves at its run speed: soldiers, guns and siege engines, citizens, merchants, priests, carts and caravans. GDD 9.3.

- **Removed:** `MoveMode`, `Squad.moveMode`, the `setMoveMode` command (World still accepts it from old records as a no-op and does not record it), `run` on `move`, `attack`, `attackBuilding` and `attackFieldwork`, `DoctrineDef.run`, `MarchOpts.run`, the `run` arguments of `moveTo`, `attackSquad`, `attackStructure` and `fight`, the Walk/Run button and the per-card gait pill, the R hotkey binding (attack move took R), Alt with a right click, and the orange run markers (one move colour, one attack wave).
- **Speed** (`units/movement.ts`): the anchor moves at `runSpeed * speedMult` (the charge burst and fatigue scale stay). It turns at 120 degrees per second, guns at 90. Free soldiers of a squad in melee (not charging) move at `walkSpeed`, so melees keep their 60 to 120 s length. The sim gait is 'run' above 65% of run speed.
- **Fatigue** (`combat/condition.ts stepFatigue`): travel counts as marching (0.004 per second up to 0.25). Only a charge tires at the running rate. A retreat counts as travel.
- `march.ts slowest()` and the escort lead use `runSpeed`; `economy/work.ts` plans trips with it.
- **Tutorial:** the Command lesson lost its "Run" step; the move text says the squads run there.
- Tests: `movement` (new legacy `setMoveMode` record test), `saveReplay`, `tutorialSteps`, `tutorialHud`, `hotkeys`, markers and fog render tests, timing fixes in `economy`, `aiMilitary` and `armiesCities`.

## 32. Play-test round 1: building ground and farm rows

- **Overlap checks** (`cities/placement.ts`): the free farm slot reservation now keeps `BUILD_CLEARANCE` (1 m), the same gap a farm needs from other buildings, so a free slot stays buildable. Forced map site buildings (signal tower, landmark on a steep peak) go to the nearest spot clear of other buildings (`objectives/sites.ts clearSpot`). Player builds, Auto Farms, the AI, city-states, start kits and rebuilds already ran through `checkPlacement` or kept their own footprint.
- **Farm rows** (`cities/fieldLayout.ts`, pure): fields lie on a 7 m lattice aligned to the Town Hall, centres at most 60 m out, at least 13 or 17 m from the Town Hall (field edge), never in the 16 m lane in front of the door. A strict greedy pass picks fields in straight rows of 2 to 4 touching fields with lanes of at least 7 m between rows; a loose pass (only when short) just avoids overlap. Score: distance + 10 x side gap from the preferred side / pi + 4 x rise - 14 for extending a row. `layoutSeed(map.seed, hall x, z)` picks the preferred side (back, back corners, left, right), the row length, the inner ring and the lattice phase. Pick order is unlock order (`FARMS_PER_LEVEL` unchanged). Slots that carry a farm are kept and come first. `planFarmSlots` and `predictFields` (map maker, rare sites) share `layoutFields`, so they still agree.
- **Fortify:** Renkaku's ring runs over free farm slots (`RegionOpts.overSlots`, also in the estimate) so rows along the ridge do not cut its box short; the slots are planned again after Fortify as before.
- **Render** (`render/buildings/placement.ts`): `footprintRange` finds the exact low and high ground under a footprint (corners, grid vertices inside, edge crossings with the grid lines and triangle diagonals). Solid buildings stand at `plinthLevel` = the highest ground (capped so the foundation still reaches 0.3 m under the lowest). `FOUNDATION` is now -8 (14 degrees over a 20 m wonder's diagonal). `pad()` draws a 0.15 m top slab and a foundation in `tone(col, 0.72)` below it. Farm fields use `fieldTilt`: a least squares plane (8 x 8 samples), tilt capped at 0.5, lifted 3 cm over the highest ground point. Fields, their crops, the paddy water, sites, ruins and strategic blocks are drawn sheared to that plane (`ModelBatch.addTilted`, `StrategicBlocks.add` dz). The ghost, chimney smoke, signal fire and relic glow use `standLevel`. A broken dam re-places every building. `groundLevel` stays for wall pieces, rare stalls and objective rings.
- **Not changed:** wall towers and gates still use `groundLevel`; fires and the pick box use the centre height; tilted fields keep flat lighting; farm workers may sit a few cm off a tilted field.
- Tests: `farmLayout` (new), `buildingsGround` (new), `cities` (row layout, 1 m reservation, kept slots first), `forts` (gate cells in the blocking check), `effects-campaign` (signal fire on the hilltop).

## 32. Play-test round 1: shift queue

**Shift queues moves, attacks and builds.** Request: "make sure to add shift to queue movement or builds".

- Contracts: `QueuedOrder` (types.ts) is `{ kind: 'move'; x; z; facing; files; frontage; sweep?: true }`, `{ kind: 'attack'; target }` or `{ kind: 'attackBuilding'; target }`. `Squad.queue: QueuedOrder[]` and `Squad.jobQueue: number[]` (building ids), both start empty. The commands `move`, `attackMove`, `attack`, `attackBuilding`, `build` and `work` take an optional `queue?: true`. Absent means the old behaviour, so old records replay. `worldHash` hashes both queues.
- Orders (`src/sim/units/queue.ts`): World routes a command with `queue` to `queueMove` (also attack moves, with `sweep`), `queueAttack` or `queueAttackBuilding`. A squad that is idle (plain hold, no path, no field work target, empty queue) starts the order now. A civil unit with a job drops it and moves now. Any other squad adds the entry to the end of its queue, at most `QUEUE_MAX` (8). A queued move is planned once, when the command applies: `planQueuedMove` is `planGroupMove` from where each squad's chain ends (`queueEnd`: the last queued point, else the end of the running order, else the anchor; `planGroupMove` takes an optional `from` map). Input uses the same function for the order markers and the Shift drag preview.
- Running (`stepOrderQueues`, right after `stepMovement`): a squad whose order is done starts its next entry through `moveSquadTo` (the per-slot part of `orderMove`, now exported from orders.ts), `orderAttack` or `orderAttackBuilding` with the new `keepQueue` flag. An entry that cannot start (no path, a dead or razed target) is dropped and the next one is tried. Each start sets `manualAt`, and a squad in an army gets `manualAt` refreshed while its queue waits, so the brain keeps off. A move with a queue waiting skips the turn to its ordered facing at the end. Retreating squads drop their queue.
- Clearing: `orderMove`, `orderStop`, `orderAttack` and `orderAttackBuilding` clear the queue (attack move fights pass their sweep and keep it), so the army brain, the bell, digging in, disarming, Retreat and every plain player order end a queue. World also clears both queues for every plain squad order but stance and formation. `assignJob` clears the order queue.
- Builds (`economy/commands.ts`, `economy/work.ts`): a `build` or `work` with `queue` for a citizen that is building (or has jobs queued) adds the building to `jobQueue` (no duplicates, at most 8). The site is placed and paid at once. Otherwise the job starts now and the job queue is cleared. `nextQueuedJob` takes the next queued building that still exists, is the unit's own, and has work and room: builder for a site or a repair, else gatherer. `builderDone` and `endJob` (a cancelled, razed or captured site) try it first, so a queued job wins over staying on as a gatherer. A unit with no job drops its job queue (`stepSquads`).
- Input: `InputController` tracks Shift from pointer and key events. Right click and right drag pass it to `issueClickMove`, `issueDragMove`, `issueAttack`, `issueAttackBuilding`, `issueApproach` and `issueWork`. Rally points, map objectives, rare sites and field works ignore Shift. The Attack Move tool with Shift queues and stays out for the next point. The minimap right click queues with Shift. Placement with Shift keeps placing and queues the site (`buildCommand` in PlacementMode.ts; farms never queue, as their builders split per field). The BuildMenu hint reads "Shift keeps placing and queues the next site. Q and E turn it."
- Markers (`Markers.updateQueues`): for each selected own squad with a queue, a dashed line from the end of its running order through each queued point, with a dot at each (layers `marker-queue-line` and `marker-queue-dot`). Attack moves and attacks are red. Civil units chain their job building through their queued job buildings.
- Not built: no queue for Dig In, field works, objectives, rare sites or army orders; no queue list in the panels.
- Tests: `tests/sim/orderQueue.test.ts`, `tests/sim/economyQueue.test.ts`, `tests/input/queueMarkers.test.ts`, `tests/saveReplay.test.ts` (Shift moves and a Shift build in the script).

## 32. Play-test round 1: compact HUD

**Icon-first panels that stay in the bottom strip.** Requests: "The GUI is TOO huge for every unit and each command, make it easier and more icony", "General GUI needs improvement", and a screenshot of 11 selected squads where the cards covered most of the screen and the army panel ran over the top bar.

- **Icons** (`src/ui/commandIcons.ts`): 16 by 16 inline SVG in currentColor for every army order (`ORDER_ICONS`, Front Line split into Hold and Push by `orderIconKey`), stances, doctrines, general skills, research tracks, the squad commands (Stop, Build, Formation tight and loose), Reinforce, Leave Army, Disband, Age Up, the charging state, and civil jobs (`JOB_ICONS`).
- **Square commands.** Use square icon buttons throughout the HUD and menus. Put the name, cost and status beside or below the frame. Keep the caption clickable and use a tooltip for longer descriptions. Use `panelKit.iconButton` for compact actions, `captionedButton` for labeled commands and `menuAction` for menu actions. The hidden name (`rw-sr`) supports the tutorial and assistive technology. Keep hotkeys in the upper right and leave room for lower-right count or function badges. Check the enabled, disabled, selected and confirmation states at gameplay scale.
- **Fast tooltip** (`HudTip.ts`, `tipText.ts`): it takes over every `title` under the HUD root. On hover the title moves to `data-tip` (no slow native tooltip) and comes back when the pointer leaves, so panel code keeps writing plain titles. It shows after 120 ms (at once when moving from tip to tip): the name with the key cap, the help lines, and the greyed reason in red or a warning in yellow (`tipParts`: the name ends at the first ": " before 40 characters; with off or warn the last line is the reason). The Hud refreshes it at 10 Hz.
- **Squad panel** (`SelectionPanel.ts`): a head line (one squad: its name; more: "N squads, M soldiers"), then a tile per squad (own first, military first, alike types together). A tile has the badge, the soldiers alive, a health bar coloured by `healthTone` with the wounded as a lighter striped end, rank chevrons, a state icon (`tileState`: retreating, charging, engaged; a civil unit's job, an idle one gets a yellow edge), the green heal icon while healing in a city, and `tileTip` as its tooltip. `fitTiles` sets whole columns that fit beside the commands (at most 10; two rows share the tiles evenly); past two rows the grid scrolls; past `MAX_TILES` (48) a "+N" tile. Commands: Build (B), Stop (H), Attack Move (R), Formation (F, the icon shows the spacing), Dig In, Auto Scout, Disarm and Retreat on the free panel letters, then the stance row (V key cap, four joined stances, Hold Fire G).
- **Army panel and skills**: they share `.rw-dock-row` in place of the squad panel. The army panel is one row: name, general star, "squads · soldiers" and label; the order menu as two rows of icons (`ORDER_ROWS`: move and hold, then attack; a star marks orders that need a general; Retreat is red); doctrine as three joined icons; Reinforce (lit when on), Leave Army and Disband. Skills are icons with a dark cooldown shade, the seconds left, and an "A" pill for auto-cast.
- **Armies bar.** The Armies button at the far left of the bottom bar (Backquote) switches the bottom dock between the current selection and the roster with army orders and general skills. Both views show unit abilities for the selected squads. Click to use one, or press 0 or Shift + 0 for the first two. Click the A badge or right-click an ability to toggle automatic use for all matching squads, including new recruits. Escape returns to the previous panel if no new selection was made. Opening Armies cancels placement. The roster groups live portraits by army and shows available reserves. Make Army and Join appear for the appropriate squad selections.
- **Building panel** (`BuildingPanel.ts`, root class `rw-bldpanel`, styles scoped under it so the objective, rare and trap cards keep theirs): a 156 px info column, then sections of 34 px icon tiles (`rw-ptile`, each keeps its old class: `rw-tbtn`, `rw-rbtn`, `rw-agebtn`, `rw-upbtn`, `rw-farmbtn`, `rw-bellbtn`, `rw-defbtn`) with hidden names, key badges and count badges (farms used of open slots, people sheltered while the bell rings, traps placed, foundations to rebuild, border wall distance, research level). Costs, times, effects, the bell's arrows and the wall state are in the tooltips. The rally hint is a title on the head and the Train section. Cancel on a site is a small red tile. The Market is a small grid: a column per good with Buy and Sell prices. Queue items are 26 px. Hotkey letters are unchanged.
- **Layout**: the corner notes are 240 px wide, newest on top, and stop above the minimap, so they never cover the dock. The top bar is tighter, hides the governor label under 1240 px and moves to the left under 1100 px, so it never runs under the time controls. The objective banners keep their place under the top bar; the dock stays well below them.
- Not changed: the build menu, the defense menus and the minimap.
- Tests: `tests/ui/compactHud.test.ts` (order menu names and stars, tiles, "+N", Build and stance rows, tile tooltip, health tone, doctrine and Reinforce), `tests/ui/tipText.test.ts`, `tests/ui/compactBuilding.test.ts`.

## 33. Play-test round 2: trade roads

**Caravans wear visible trade roads between cities, like Rise of Nations.** Request: "Caravans should build trade paths between cities so its visual like rise of nations."

- Data (`src/data/roads.ts`, `ROAD`): full road after `fullTrips` 6 completed trips; a removed route's road fades over `fadeS` 120 s; width 2 m (trail) to 4 m (full); middle opacity 0.4 to 0.95; ruts from wear 0.5; lift 0.06 m; draped segments at most 2.5 m; dirt 0x9c8462, ruts 0x6e5a40; strategic zoom widens 2.4 times and lifts 1.2 m; minimap line light brown, 1.3 px at full wear.
- Sim (`src/sim/economy/roads.ts`): `RouteState.road` and `EconState.roads` hold a `TradeRoad` per route: `points` (the path the caravan last walked in full, Market end first), `trips`, `started`, `removed`, `fade` and a `version` bumped when the points or the wear step change. Wear is `min(1, trips / 6)`. `rebuildRoutes` makes the road with the route (points = the cached path); `followLeg` calls `roadSetOff` (the first caravan shows the trail); each paid arrival calls `roadTrip` with `rs.path` (the path that leg followed). The cached path is reused both ways (reversed going home). When `followLeg` plans the path again (the nav grid version changed), the road stays on the old line until that new path has been walked end to end, then the road and all its wear move to it (no blending). A route that loses its caravan keeps its road. A removed route (city lost, Market gone) marks its road `removed` and `stepRoads` fades it out; a road no caravan ever started goes at once. Read-only queries: `tradeRoads(world)`, `routeRoad(world, routeId)`, `roadWear`, `roadShown`. No new commands, trade income unchanged, no allocation per tick (comparisons only at arrivals).
- Render (`src/render/territory/roads.ts`, owned by TerritoryView): one ribbon mesh per shown road, 11 columns across (soft alpha falloff at the sides, two rut columns darkened with wear, soft 3 m ends), draped with `surfaceAt` (bridge decks included), mitered at path corners. Lambert material with vertex rgba colours, transparent, no depth write, polygon offset (-2, -4), receives shadows, patched with the ground fog of war (`applyGroundFog`, like the deposit beds: dimmed in explored fog, black in unexplored ground). The geometry is rebuilt only when the road's `version` changes; a fading road only changes its material opacity. A shader attribute (`aSide`) widens and lifts the ribbons with strategic zoom so they read as thin lines.
- Minimap (`src/ui/minimapRoads.ts`): thin light brown lines above the fog and under the buildings, only for segments whose ends the human player has explored; thinner and fainter for a fresh trail, fading with a removed road.
- Not built: the road speed bonus (GDD 13.3). It would change every squad's anchor speed in `movement.ts` (shared hot path, timing tests), so it is left for later. Same-owner roads that overlap simply overlap (alpha near 1 in the middle, so they read as one road).
- Tests: `tests/sim/tradeRoads.test.ts` (trail on set-off, one wear step per trip, path reused and reversed, re-planned path adopted only after it is walked, wear cap and versions, fade on route removal), `tests/render/tradeRoads.test.ts` (draped ribbon, widths, alpha, ruts, RoadView rebuilds and fade, minimap explored segments).

## 33. Play-test round 2: broken Town Hall capture

**Take a city by breaking its Town Hall, no general needed.** Request: "You should be able to capture a city without a general as long as you damage the capital enough to 1/10th the hp and it cant be repaired for a few min and capture countdown of 30 seconds starts until you own it."

- Data (`CAPTURE` in `src/data/forts.ts`): `hallBreakShare` 0.1, `hallRepairLock` 180 s, `hallCountdown` 30 s, `hallReach` 60 m, `hallLeaveGrace` 10 s.
- Break (`src/sim/capture/hall.ts`, `holdHall`): `damageBuilding` takes an optional last argument `by` (the hit's owner, -1 when unknown; `hitStructure` passes its owner). When a finished Town Hall of a standing city drops to `hallBreakShare` of its integrity or lower, it is broken (`hallBroken`: city, owner, by). From then on no damage takes it below that floor, from any source going through `damageBuilding`, so it never razes from damage. Sites and halls of no city are left alone. The state lives in `CityCap` (capture state WeakMap): `hallAt`, `hallOwner`, `hallHitBy`, `hallBy`, `hallLeft`, `hallAway`, `hallPaused`, `near`. hall.ts imports only the capture state, so structures.ts uses it with no import cycle.
- Repair lock: `hallRepairLock(world, b)` is the seconds left of the 180 s from the break. While it runs, the economy does not repair the hall (`doWork`), the governor does not send builders, a worker already on it leaves (`builderDone`), Shift queued jobs skip it, and a `work` order on it is refused with "Town Hall is broken: no repair for 2:40" (`repairLockReason`). When the lock is over and the hall is repaired above the floor, it is whole again and any countdown is cancelled.
- Countdown (`src/sim/capture/countdown.ts`, `stepHall`, run in the 4 Hz capture pass right after the capture bar): it starts for the owner of the breaking hit, else the enemy with the most military soldiers within `hallReach` of the hall (`hallCountdown` on, with `endsAt`). Any military counts (infantry, cavalry, archers, siege and gun crews; routed squads, the neutral side and defeated players do not). It runs while the capturer has any soldier within reach; it pauses while defenders (owner and allies, the capture bar's tally) stand in the square and the capturer has nobody in it (the same square test as the bar, walls included); after `hallLeaveGrace` seconds in a row with nobody within reach it is cancelled (`hallCountdown` off), and the hall stays broken, so the next pass may start a fresh one for whoever is near. One capturer at a time. A shielded city starts none (its hall still holds at the floor). At 0 an ordinary city flips with `flipCity` and so does a capital (round 12; its owner is out).
- Both ways: the infantry capture bar is unchanged. `stepBar` runs first and `stepHall` is skipped for a city that fell; `flipCity` clears the hall state (`clearHall`), and a change of hands by any other path clears it on the next pass, so a city falls once.
- Alerts and cards: `hallBroken` and `hallCountdown` on push the owner's 'attack' alert (the horn, and the AI's threat through its attack alerts). Cards: owner "Town Hall of X is broken: 30 s to save it" (attack kind), capturer "Town Hall of X is broken: hold it 30 s to take it" ("destroy" for a capital); a cancel tells the owner "X is safe: the countdown stopped" and the capturer "Lost the hold on X".
- UI: the floating capture bar shows the countdown instead of the bar while it runs ("X falls in 23 s" with a draining bar in the capturer's colour, "X contested", "X: 23 s, waiting"). The Town Hall panel's bar does the same ("Falls in 23 s, B", "Contested, B", "Waiting, B"), and the owner sees "Broken: no repair for 2:40". `captureProblem` for an unbreached capital reads "Break the Town Hall to 10 percent, or breach it and hold the square"; the hint under an enemy city mentions breaking the Town Hall.
- Armies: Conquer City in the assault phase goes to the capture phase when its owner's countdown runs on the city; in the capture phase it no longer backs out for towers then, holds by the hall and fights defenders in the square, labelled "Taking X in 23 s". The AI does not call a wave back while its own countdown runs on the wave's target (`escalate`); it already defends a broken hall through attack spots and the attack alert.
- Not built: no countdown sound of its own (the attack horn plays through the alert).
- Tests: `tests/sim/hallCapture.test.ts` (break at 10 percent and floor, repair lock and repair after it, cavalry-only flip, capital destroyed, pause while contested, cancel after the grace and restart, one fall with the infantry bar, shielded city), `tests/ui/hallCapture.test.ts` (labels, lock clock, cards); `tests/sim/capture.test.ts` and `tests/ui/cityText.test.ts` take the new texts.

## 33. Play-test round 2: the general's rally

**The general rallies the army, then points the sword; he never charges.** Request: "I want the general to not charge into battle based on a attack doctorine, or siege or whatever, they should ride around and raise morale of troops (visually) then stop in front of army, point sword and army advances and does the different things."

- Data (`RALLY` in `src/data/armies.ts`): `clear` 60 m (no rally, or it stops, with a seen enemy this close), lane `ahead` 8 m in front of the foremost squads, `pointAhead` 12 m, ride about `ride` 8 s at up to `maxSpeed` 1.6 times run speed, `rideMax` 8 s, `toPointMax` 2.5 s, `point` 2 s with the army cheer at `pointCheer` 0.6 s, `pass` 5 m, `cheer` 1.4 s per soldier, `stagger` 0.5 s, `formWait` 4 s. `GENERAL_FOLLOW.behind` 20 m.
- Sim (`src/sim/armies/rally.ts`): order handlers (Conquer City breach, Siege ring, Front Line first push, Attack Region first fight, Capture Objective last approach, raid) call `rallyBefore(c, tx, tz)` before their first attack; true means hold this think. Flow per order (`Brain.rallySerial` against `Brain.serial`, so once per order): form (squads stop, wait at most `formWait`), ride (flank point, the lane in front of the army, a wheel), point (general faces the target, `SoldierAction` 'point'; the army cheers and Inspire is cast when its auto-cast is on and it is ready), done. Each squad cheers ('cheer', staggered per soldier) as the general passes. `stepRallies` runs every tick from `brain.ts`. A seen enemy within `clear` or an attack on any squad of the army ends it at once (the general goes `BACK` 15 m behind the centre). No general, or fewer than 2 squads: no rally. Army label "Rallying the troops", then "Forward!".
- No charge: in every doctrine the general keeps behind the fighting squads (`keepRider`), including a Bold storm on a defended city.
- Hand orders (`src/sim/generals/follow.ts`): a group with a general ordered to attack a squad, a structure or a field work, or to attack move, sends the others; the general follows `GENERAL_FOLLOW.behind` behind the group's centre on the side away from its targets. A general ordered to attack alone is refused. The follow ends when the group is done, the general gets a new order, or it dies, retreats or shelters.
- Render: `src/render/units/anim/clipsRally.ts` (cheer: weapon raised and shaken; point: sword arm out to the front), picked in `CombatLayer.ts` with no fighting stance before or after; the horse canters (`horseState.ts`, `horsePose.ts`).
- Tests: `tests/sim/generalRally.test.ts` (ride past every squad, cheers, point, advance; cancel by enemies, once per order; no general skips it; stays behind in a Bold storm; hand-ordered attack and attack move follow from behind; alone refused).

## 33. Play-test round 2: torches and burning buildings

**Soldiers burn any enemy building with torches.** Request: "Armies should be able to attack and destroy buildings and even fort walls places at 0hp should be a quick attack, when attacking they throw little torches at it, and it lights on fire and burns slowly hp down, but each torch does a little damage."

- Soldiers throw **torches** (`TORCH` in `src/data/weapons.ts`) from within 8 m at a standoff of 3 m. They wait 0.2 to 2.5 s for the first throw and 3 to 5 s between throws. The clip lasts 0.9 s with release at 0.35 s, an arc of 0.8 rad and scatter of 0.8 m. A torch does 3 integrity times the material's `direct` share and adds 0.1 fire.
- **Burn damage** scales with fire level every 0.5 s. At full fire, wood loses 2 percent of maximum integrity per second, mudbrick 0.6, earth 0.4, stone and brick 0.35, hesco 0.3, sand 0.2 and concrete 0.15. Sites burn 4 times as fast as wood and take 4 times the torch damage. Gates burn at least 35 percent of the wood rate.
- Fire at or above `TORCH.sustained` keeps burning on farms and other ordinary buildings, including their construction sites (`canSustainFire`). Weaker fires and fires on defenses, Town Halls and wonders die down at `TORCH.decay`. Builders douse fires at `TORCH.douse` even during a repair hold. Farmers pause work on a burning field after `TORCH.farmDelay` without fresh ignition and douse it at `TORCH.farmDouse`.
- Sim (`src/sim/combat/torches.ts`, stepped from `siege.ts`): every player building is a target (`isTarget`); foot, cavalry and archers throw, never rams, ladders, engines, guns, fire pot throwers or civil units. Ranged infantry shoot defenders by the building first. A 'torchThrown' event carries each flight for render; the sim keeps only the landing. All damage goes through `damageBuilding` with the thrower's owner, so the broken Town Hall floor holds. State is a WeakMap per world (not saved; saves replay commands). Deterministic (`world.rng`).
- `TorchFlights.ts` draws the spinning torch, `clipsTorch.ts` animates the throw and `torchSounds.ts` supplies the whoosh and crackle. `fireSurface.ts` samples the visible model for roof, wall and field anchors. `Fires.ts` uses those positions for flames, smoke and embers. As an ordinary building loses integrity in a fire, the shell burns through and `FireFrame.ts` topples exposed timbers on the simulation clock. Repairs restore the damaged frame. Multiplayer guests receive visible fire levels with the siege snapshot.
- Armies (`burnAt` in `src/sim/armies/orders/city.ts`): Conquer City with no engines, or a Bold doctrine (`!waitForBreach`), sends its melee and spear squads to torch the gate, or the wall piece when there is no gate ("Burning the wall"). At a capital whose Town Hall is not yet breached it sends melee, spear, archer and cavalry squads to torch the hall ("Burning the hall") instead of waiting with "Needs siege to breach the hall".
- Old rules changed in `tests/sim/siege.test.ts`: infantry now burn stone (slowly) and wood with torches, no melee blows on buildings; archers with no defenders left go in and throw torches; generals are left out of the every-unit fight test (they never attack alone).
- Tests: `tests/sim/torches.test.ts`, `tests/effects-torches.test.ts`, `tests/render/torchAnim.test.ts`.

## 33. Play-test round 2: castle fire and Leave Army

- Castle fire (`STRUCTURE_FIRE` and `TOWER_FIRE` in `src/data/forts.ts`): towers 5 shots per 6 s (was 3), border and river forts 8 per 7 s (was 5), siege forts 5 per 8 s (was 3), wall arrow towers 5 per 6 s (was 3), gun towers 3 per 8 s (was 2), cannon towers reload in 12 s (was 16). Tower, fort and Town Hall arrows hit 55 percent with kill share 55 percent (was 45 and 45).
- Leave Army: a labelled "Leave army" button in the squad bar (`SelectionPanel.ts`) next to the icon in the army panel. Only the selected squads leave; the rest of the army stays together.

## 33. Play-test round 3: Man the walls

**Archers on the wall tops.** Request: "How can i defend a city with army, and they dont mount walls with archers... Yes, build Man the walls: archers on the wall tops of a city with Defend City, with height range and cover."

- `WALL_MEN` in `src/data/armies.ts` sets a 2 s climb from a point 1.5 m inside the wall, reached within 6 m. Men stand 1.1 m apart, 0.5 m clear of each end, with extra rows 0.9 m inward. The walk grants 3% more range per meter of wall height (up to 10%) and 10% more HP while posted. Climbing or leaving preserves the fraction of health remaining. The ladder pad is 1.5 m and threat reach is 150 m.
- Sim (`src/sim/combat/wallMen.ts`): WeakMap state per world and squad; phases walk, climb, stand; men laid along the piece's long axis at the wall top, spilling onto neighbouring pieces of the same ring; coming down is instant (placed at the inside foot). Queries: `offGround`, `onWall`, `wallLift`, `wallRangeMult`, `wallAim`, `wallApart`, `wallRefusal`; `startManning`, `orderManWall`, `stepWallMen` (start of `stepCombat`). Squads up or climbing are skipped by `units/movement.ts`. Razing the piece drops its men inside the ring with order hold (fall wounds and deaths use the cause 'stone').
- Shots aim at the raised walk. Posted soldiers stand above ground cover and the wall imposes no extra accuracy penalty on incoming arrows, bullets or bolts. A bolt can reach an exposed soldier on the supporting piece, while intervening structures still block it. In `siege.ts`, ranged troops attacking a building answer direct attackers, then shoot visible wall defenders in range before resuming their building order. Ground enemies outside the ring cannot duel or charge posted soldiers. Ladder climbers and enemies inside the ring can.
- Defend City (`src/sim/armies/orders/walls.ts`, called from `orderDefendCity`): `sendToWalls` posts ranged foot squads on wall pieces nearest a seen enemy, else the piece farthest from those already manned; `keepWallMen` keeps posted squads out of the gate and square stations. Label "Manning the walls of X". Allied walls count. The AI's defence uses Defend City, so it mans walls too.
- Command `{ kind: 'manWall'; squadIds; building }` (`World.ts`). Right click on an own or allied finished wall piece with ranged foot selected sends it (`input/combatOrders.ts`, `InputController.ts`); refusals for melee, enemy pieces, towers and sites ("Only archers, crossbows and gunners man walls", "not finished"). Gates are left out so moves still pass through them.
- Render: `UnitRenderer.ts` adds `wallLift(sq, alpha)` to soldier y (once per squad per frame). UI: squad state "On the wall" (`ui/squadStatus.ts`).
- Climbing down is instant. Selection rings and health bars stay at their usual height.
- `tests/sim/manWalls.test.ts` covers posting, orders, range, temporary HP, exposure and falling. `tests/sim/wallMenFight.test.ts` covers shooting defenders off intact walls, sieges, ladder combat and ground melee. `tests/sim/armiesCities.test.ts` checks the label.

## 33. Play-test round 3: castle ditch and moat

**Dig a ditch round the walls; flood it into a moat near water.** Request: "dig trenches around a castle in castle age... Then a castle ditch or moat you can dig."

- Data (`DITCH` in `src/data/forts.ts`): 6 m clear from the walls, 4 m wide, 2 m deep, pieces up to 10 m, causeways 8 m, Wealth 0.5 per m, 1.5 worker-seconds per m, fill 30 points per m (moat times 3), foot speed 0.35 in a ditch, extra foot path cost 12 m per ditch cell, at most half bad ground, fill rate 2 per soldier per second from 4.5 m; moat from age 3, Stone 100, 30 s, water within 40 m.
- Sim (`src/sim/forts/ditch.ts`): `planDitch` takes the nav cells 6 to 10 m from the nearest wall piece outside the enclosed ground, leaves a causeway at each gate, drops undiggable ground (water, cliff, map edge, buildings) and pieces mostly on it. Building type 'ditch' (kind 'earthwork') with fort info (own ring id, material earth, height 0), so builders, cancel refunds and Rebuild work as for wall pieces. Commands `digDitch` and `floodMoat`; offers `ditchOffer`, `moatOffer`; refusals "Needs walls first", "The city has a ditch", "No room for a ditch here", "The ground here cannot be dug", "Not enough Wealth".
- Nav (`NavGrid.ts`, `src/sim/nav/heavy.ts`): ditch cells, a `heavy` flag set next to `nav.mover` (horses, chariots, carts and caravans, anything with a crewed piece) and a foot path penalty; A* checks them without allocation. A finished moat piece is an ordinary obstacle. Movement re-plans a heavy squad's leg round by a causeway when a path planned as foot crosses a ditch.
- Filling (`src/sim/combat/fill.ts`): `isStructure` leaves ditches out (engines never shoot them), attack orders on a ditch skip cavalry and engines, foot fill instead of throwing torches, torches never burn a ditch, fire pot throwers are not sent. A filled piece is razed and open; Rebuild digs it out.
- Render (`src/render/forts/ditches.ts`): one merged mesh for all ditches, draped on the ground (the terrain is not cut): a low grassed spoil bank outside, a flat inner lip, dark sides and a near-black floor; sites shallow, filled pieces loose earth, moats with water. Rebuilt only on a look change; ground fog of war. Minimap thin dark lines, blue when flooded.
- UI: "Dig ditch" and "Flood moat" tiles beside Fortify (hidden when not offered; hotkeys after Rebuild's); a selected piece shows length, width and a filled hint; notes for ditch planned, moat full, ditch filled.
- AI (`ai/economy/defense.ts`): from the Medieval age, once a city's walls are all built, it digs a ditch, then floods it when it can.
- Tests: `tests/sim/ditch.test.ts` (10: planning and causeways, digDitch, refusals, foot slow crossing, heavy paths and a ram by a causeway, cavalry never in it, filling, moat rules and blocking, AI), `tests/render/ditches.test.ts` (3); `tests/render/buildingsRenderer.test.ts` leaves 'ditch' out of its fixture.

## 34. Play-test round 4 (2026-10-24)

- **Distance sound** (`src/audio/spatial.ts` `hearRange`, `reachGain`; `GameAudio.add`): world sounds with no floor are full level up to 55 percent of the hear range, fade smoothly, and are silent at it. Range = 150 + 1.3 x camera height, clamped to 160 to 340 m. Building done, unit trained, own trade coins, general skills, hero war cry, ruins, relic taken, bribes and gold rush are placed sounds with no floor. Alarms (attack horn, own bell, own general's death, raiders, dam break, signal horn, own relic housed, capture drums) keep a floor and carry anywhere. Age-up, research done, refusals, market, announcements and victory stay flat UI sounds. Tests: `tests/audio-reach.test.ts`.
- **Idle citizen button** (`src/ui/IdleButton.ts`, `civilQueries.idleCount`): above the minimap's left edge, count badge, dimmed at 0, recount every 0.25 s. Click calls `InputController.nextIdle()` (same cycle as the "." key, centres the camera). Sheltered citizens are not idle. Tests: `tests/ui/idleButton.test.ts`.
- **Army formation** (`src/sim/units/formation.ts` `planFormation`, new `src/sim/units/group.ts`): a group move of 2 or more military squads uses one path; each squad's spot is the path point plus its box offset. Melee and spears front, archers, then siege, guns, general and civil; cavalry on the wings 3 m back; rows of max(4, ceil(sqrt(2 x line))) squads. Form-up wait up to 8 s, slowest-squad pace, slow turns, catch-up runs, short local detours with a per-tick search limit. A squad leaves the group on a new order, attack-move contact, melee, retreat or the bell. `planLine` is the old row layout (civil units, single squads). Army march box (`armies/layout.ts`) uses the same shape with siege and the general inside; leg squads (`armies/march.ts`) pace to arrive together. Tests: `tests/sim/groupMarch.test.ts`.
- **Balance** (`data/weapons.ts`, `data/units.ts`, `data/forts.ts`, `combat/*`): bow, sling and fire pot ranges about -15 percent, bow accuracy 0.46 and kill share 0.41; siege ranges -15 percent and kill share vs men 0.7 to 0.8 (structure damage unchanged); run speed engine 1.75, ram 1.9, artillery 2.15, warwolf 1.1, archers 3.3. tower_bow 70 m, 0.45, 0.45; volleys 4/6/4; Town Hall 1 arrow per 5 citizens; wall men aim 1.0, range bonus max 20 percent. Cavalry skill heavy 0.75, light and chariot 0.6 (unique +0.1); MOUNTED_SIZE 1.25 (was 1.6); charge kill lance 0.5, other mounted 0.3; riders +0.15 land chance vs foot except spears and pikes, which get +0.15 vs riders. Tests: `tests/sim/balanceRound4.test.ts`.
- **No kiting** (`combat/ranged.ts`, `targeting.ts`): a ranged squad does not shoot while it backs off, while in melee, or while walking away from its target; Skirmish backs off at most once every 60 s (SKIRMISH_COOLDOWN) and never with melee within 10 m (SKIRMISH_CLOSE). Retreat never fires.
- **Research queue** (`sim/economy/research.ts`, `commands.ts`): `b.research` is the active item, `b.researchQueue` the waiting ones, 5 in all (`RESEARCH_QUEUE_MAX`), paid on queue, time computed at start. A queued level or age at the same building satisfies prerequisites. `cancelResearch.index` refunds in full and cascades to dependents. Razing or capture drops the queue. `TechDef.at` ('library' or 'temple') and `requires`; the Temple has `research: true`. Effect numbers in `UPGRADE_FX` (`tuning.ts`). The AI uses only idle buildings, so it never queues. Tests: `tests/sim/researchQueue.test.ts`, `tests/ui/researchPanel.test.ts`.
- **Heroes and elite squads** (`data/heroes.ts`, `sim/heroes/index.ts`, `buffs.ts`, `ui/HeroBar.ts`, `ui/heroText.ts`, `ai/military/heroes.ts`, visuals `render/units/visuals/r4Heroes.ts`, `r4Elites.ts`): `heroAbility` command and `heroAbility`/`heroFell` events. Aura: own squads within 25 m shrug off 10 percent of hits, the hero 50 percent; the best shrug chance applies, one roll per hit. War cry: 15 s, 30 m, 90 s cooldown, no speed on top of Forced March. One hero alive or queued per player, 120 s wait after he falls. Shinobi stealth: hidden until an enemy squad or building is within 18 m, or for 6 s after a fight; not auto-targeted while hidden. Tests: `tests/sim/heroes.test.ts`, `tests/ui/heroText.test.ts`, `tests/render/r4Visuals.test.ts`.
- **Ditch look** (`render/forts/ditches.ts`): one merged mesh. A city's pieces are chained round the ring (broken at gaps over 0.6 x causeway width), each wall's pieces snapped to one line and smoothed into a round-cornered centre line resampled every 1 m. One strip with a 12-column cross-section (soft alpha edges, outer spoil bank, flat inner lip, leaned side normals, dark floor), round sloped caps at causeways, moat water on the same line, looks blended over about 2 m. The sim footprint is unchanged. Tests: `tests/render/ditches.test.ts` (5).

## 35. Play-test round 5 (2026-10-24)

- **Fort placement** (`sim/cities/placement.ts`, `territory.ts`, `economy/governor.ts`): standalone forts need no footprint corner or centre on enemy ground (the neutral side's land counts as enemy). City buildings on fort-only ground (owner set, city -1) are refused "Too far from your cities". A border fort never takes cells a city holds; an outside fort (city -1) never takes cells from its own city's forts. The governor builds and repairs own forts off enemy ground, not siege forts. Siege fort: any ground, 60 to 160 m from an enemy hall.
- **Merchants** (`economy/rares.ts` `rareGroundOk`): orders, idle pick-up and staying all use "not enemy ground"; refusal "In enemy territory". Income and caps unchanged. The AI still uses own sites only.
- **Siege Camp** (`data/camps.ts`, `sim/camps/*`, `render/buildings/kit/camp.ts`, `render/camps/CampView.ts`, `ai/military/camp.ts`): a Building of type `siege_camp`, kind 'camp', city -1, `minAge: 99` (never in a menu), not built by citizens, not blocking. General skill `siegeCamp` through the `generalSkill` command; `campStruck` event. Rest radius 30 m, heal 0.75 x city rate (`cityHealCamp`), fatigue -0.04/s, no attrition (`campAt`). Packs at 60 m or on death. Integrity 400, burns as wood. AI waves on Conquer, Chain Conquest or Siege pitch within 220 m of the target and at least 110 m from known towers and halls. Hotkeys J, K, L, N for the 4 skills. Sound: a knock, not a horn.
- **Castle upgrades** (`data/castle.ts`, `sim/forts/upgrades.ts`, `upgradeState.ts`, `ui/castleText.ts`, `render/forts/MountMarkers.ts`, `kit/mounts.ts`): `upgradePiece` command, timed; `pieceUpgraded` event. Wall to gate re-tracks the seal as gate cells (`retypePiece`). Refusals: wall under 5.5 m, a gate within 20 m, a bend over 20 degrees, no open ground 2.5 m off both faces, ditch in front, men on the wall, enemies within 40 m, fire, site. Mounted engines fire from 1 m above the top, engines first, on top of the tower's own arrows. Hoardings and iron bands multiply integrity and survive Upgrade walls. Upgrades are lost on razing. State lives in a WeakMap (replay rebuilds it; `save/hash.ts` does not hash it). AI buys bolt throwers on up to 2 towers per walled city from the Classical age.
- **Guard animals** (`data/guards.ts`, `sim/guards/index.ts`, `render/units/beast/*`, `render/units/visuals/r5.ts`, `ui/guardText.ts`, `audio/beastSounds.ts`): mount kind 'beast', melee 'bite' and 'claw'. Leash 60 m from the hall, out to 10 m past the farthest wall, max 100 m; orders clamped, attacks outside refused. Chase gives up 8 m past the leash. No pop, no armies, no capture or burning. City lost: the pack dies. Beasts count as heavy for ditches (causeways only). The pen is a prop, not a building.
- **Trees** (`sim/economy/trees.ts`, `work.ts`, `NavGrid.setTerrainSpeed`, `render/world/forest.ts`): per-tree state, 8 m bucket grid, stumps and saplings visited once a second; timings hashed from map seed, tree index and regrowth count. Wood 60 to 100, sapling after 180 to 300 s, full after 120 to 180 s more. Camp reach 28 m, then 48 m; 2 cutters per tree. Stumps open the cell to forest-floor speed, saplings close it. Topple 1.6 s, lie 2.5 s, stump.
- **Mines** (`sim/cities/deposits.ts` `mineSpotBeside`): a mine stands beside its deposit (not on the rocks, edge within 12 m) and works the nearest deposit within 17 m; miners stand round the rocks. Pick head re-aimed in `visuals/civilGear.ts` and the pick clip.
- **Sound**: `buildingDone` of kinds 'piece' and 'earthwork' is silent (`SILENT_DONE` in `GameAudio.ts`). `trainHorn` is now a soft two-note wooden tap, gain 0.095, minGap 5 s.
- **Music** (`audio/music/tracks.ts`, `Music.ts`): mp3s in `public/music` (kings-resolve, crossroads-of-ages, tension-se-monte). `Music(world, viewer, mode, tracks)`; the menu uses mode 'menu'. Tracks load after the AudioContext unlocks and play into the master gain (no reverb) at 0.55, cross faded (tau 1.2 s); the battle track restarts from the top after 20 s of silence, the calm track resumes. Synthesised loops are not rendered while tracks are wanted, and come back if a track fails to load. Victory and defeat cues stay synthesised.
- **Idle button**: `right: var(--rw-gap)`, flush with the screen's right edge above the minimap.

## 36. Play-test round 6 (2026-10-24)

- **Gather upgrades** (`data/techs.ts` `GATHER_UPGRADES`, `isGatherSite`; `economy/tuning.ts` `GATHER_LINE` 0.2; `fx.ts`, `state.ts`, `work.ts`): farm, woodcutter and mine have `research: true` and use the round 4 queue (`TechDef.at`). Each step adds 0.2 to that building type's gather rate for the player. Gather caps unchanged. AI (`learn.ts`, `view.gatherSites`) buys the next step at a free worked building, the line with the most workers first. Hoe: blade at the far end of the handle in `visuals/civilGear.ts`, new raise pose in `clipsWork.ts`. Tests: `gatherUpgrades`, `gatherUpgradePanel`, `hoeSwing`.
- **Houses** (`data/buildings.ts` `house`, `HOUSE_POP` 5, `HOUSES_PER_LEVEL` [0, 4, 5, 6, 8, 10]; `sim/cities/houses.ts`; `render/buildings/kit/house.ts`): sites count toward the limit, razed foundations do not; houses never count toward city level; `refreshPlayer` adds house population and `stepBuildings` refreshes when the finished count changes. Hotkey Shift + Backquote. AI builds one at a time with 8 or less free population. Refusal "Population cap reached. Build houses". Tests: `houses`.
- **Scholars** (`data/scholars.ts` `SCHOLAR`; `economy/scholarState.ts`, `scholars.ts`; `structureFire.stepShelterFire`; `render/units/anim/clipsTalk.ts`): wander at 0.47 x run speed between the University, city buildings and the square (within 0.8 of the city radius), read 4 to 9 s, talk 6 to 12 s in groups up to 3. Trouble: enemy military within 35 m of the scholar or 50 m of the University, the bell, or a wound; out again after 6 s of calm. Knowledge per scholar unchanged, earned while alive in the city and not fleeing or inside. Panel shows "(N inside)" and a population-full note on every training building. New scholar randomness uses the world RNG. Tests: `scholars`, `scholarTalk`, `scholarPanel`.
- **Men on walls** (`data/wallWalk.ts`, `PieceModel.walk`): men stand on the walk of their wall type (`wallLift` is the walk height); foot planting no longer pins them to the ground. Range bonus still uses the full wall height; the hit height bonus uses both shooters' heights (wall man x1.15, ground shooter aiming up x0.9); half of hits still miss on the battlements. Towers and bolt throwers aim at the walk. Climb blends from the ground; rings sit on the walk; enemies crossing a laddered piece are drawn on top; a man killed up there falls inward. Japan era 1 palisade gets a plank fighting step 1.4 m below the stake tops; Japan era 2 stone wall a stone shelf 1.9 m below the top. Tests: `wallWalk`, `wallMenFight`.

## 37. Graphics round (2026-10-27)

Request: "Improve the map and environment graphics please so its nicer and overall graphics, dont touch unit models, and make sure that the trader/caravan builds paths as it goes like in rise of nations."

- **Trade roads laid as the caravan goes** (`sim/economy/roads.ts`, `economy/trade.ts`, `render/territory/roads.ts`, `ui/minimapRoads.ts`, `data/roads.ts`). `TradeRoad` gains `laidA` and `laidB`: meters of the line laid from the Market end and from the far end. `stepCaravan` calls `roadLay(road, rs.path, leg === 1, lead x, z)` each tick on a paying leg: the caravan's lead is projected on the line (at most 6 m off it, searching 8 segments past the laid head) and the laid length only grows. The first completed trip (or the two ends meeting) lays the whole line (`roadLaid`). Before the first trip a path planned again moves the road to the new line (`roadSetOff`). `lineArcs` caches cumulative lengths per points array in a WeakMap (state stays plain; replays rebuild it). The ribbon has an `aArc` attribute (meters along the road); each road material has a `uLaid` uniform (laidA, laidB, length) and the fragment shader shows only the laid lengths with a soft 4 m head, so there is no rebuild while laying. The minimap draws a segment only when its middle is laid (`roadLaidAt`).
- **Roads were never visible**: the ribbon's triangles were wound clockwise seen from above, so the up-facing side was culled. The index order is now counter-clockwise (normals point up; a test checks it). The fresh trail is also easier to see: 2.6 m wide (was 2), middle opacity 0.72 (was 0.4); full road 4.4 m, 0.97; dirt 0xb39a72, ruts 0x7a6246.
- **Terrain surface** (`render/world/terrainGeometry.ts`, `terrainMaterial.ts`): each triangle corner has its own colour and a smooth normal from the height grid (steep faces keep up to 75% of their flat normal, so cliffs stay faceted); no flat colour or random brightness per face. A byte attribute `terrGround` per vertex carries soft dirt, sand and forest weights (40% own, 60% neighbours) and a baked shade (hollows darker, ridges lighter). The fragment shader paints world-space detail with four noise lookups: grass mottle, dry flecks and a fine grain that fades with distance; dirt, sand and forest floor cut against noise for organic edges; a sand bank and a damp band at the water line; rock with strata on steep slopes. The strategic look uses the same noisy edges; contour lines fade past the map edge. Positions are unchanged (they still match `heightAt`). The apron and flat frame are replaced by an outer ground grid that starts at the map edge heights and eases over 90 m into a gently rolling plain; `TerrainBuilder.baseY` is now that plain's level. `rewrite()` keeps 6 fixed slots per cell and also repaints the neighbour ring. `makeTerrainMaterial(tint, map)`. One draw call, about 240k vertices.
- **Water** (`render/world/water.ts`): turquoise shore to teal to deep blue-green; depth (negative under dry ground) and ground slope per vertex give the distance to the shoreline for a soft foam lip and foam lines moving in to the shore (fords stay clear); faint ripple streaks and sun glints in deep water that fade with camera distance and the strategic tint; alpha fades at the waterline; sky sheen at grazing angles. Still one mesh, same z-fight gaps, flood rebuild and fog.
- **Light and sky** (`render/Renderer.ts`, `world/sky.ts`): sun 0xffd9a8 at 3.0, 38 degrees up; hemisphere 1.0; exposure 1.02; sky in three bands with cheap clouds and a sun glow (`SkyColors`); no post-processing.
- **Horizon** (`render/world/horizon.ts`, built by TerrainView from `baseY`): one ring of low-poly hills (210 to 520 m past the edge, up to 24 m) and mountains (480 to 950 m, faded by about 1950 m) outside the map, its inner rows 4 m under the outer plain (about 9.1k triangles, one draw call), jittered vertices, rock and snow on high slopes, strategic tint, ground fog and its own distance haze. Mostly seen in the menu backdrop and at map corners.
- **Ground cover** (`render/world/groundCover.ts`, `terrain.cover`): two grass tuft shapes, flower clusters, bushes and pebbles, seeded from the map; denser in lush patches and forest edges, none in water, on cliffs, steep slopes, deposits, rare or objective sites, trunks or rocks. 5 draw calls, no shadows; only cover within 125 m of the look point is drawn (recopied after 12 m of camera travel or a mask change); wind sway, rim fade, shrinks with zoom, nothing past camera distance 145 m. A mask (checked every 0.5 s) hides cover under building footprints, nav-blocked cells and the laid part of trade roads. Tests: `tests/render/groundCover.test.ts`.
- **Rocks and trees** (`render/world/rocks.ts`, `trees.ts`, `palette.ts`): each map rock is a cluster (a main stone 12% larger and up to 3 small ones) from 6 shapes, two mossy. Two new pines (spruce, squat fir) and three broadleaf (wide oak, poplar, birch with pale bark); size 0.85 to 1.2 and patch-noise leaf tones. Felling and regrowth API unchanged.
- Dev: `.claude/devHelpers.js` (in the page: `await import('/.claude/devHelpers.js')`) gives `advance`, `shot` and `roadSetup` for play-tests in the hidden browser pane; `.claude/launch.json` "dev-nohmr" (port 5176, `.claude/vite.nohmr.config.ts`) is a dev server without hot reload, for testing while files change.

## 38. Play-test round 8 (2026-10-28)

Full builder notes (numbers, files, tests, how to watch each feature from `window.game`) are in `docs/feedback8-notes.md`, one section per builder. Summary:

- **Sound** (`audio/samples.ts`): `public/sfx/manifest.json` maps a `SoundId` to sample files; a listed id plays a random file through the same spatial and mixer path, else the synth sound. New ids: `swordArmor`, `shieldBash`, `fleshHit`, `arrowFlesh`, `arrowShield`, `arrowGround` (synth fallback) and `warCry`, `yell`, `deathCry`, `groan`, `volley`, `gunVolley`, `buildPlace` (silent until a file exists). Approval page: `docs/sound-picks.html`, list `docs/SOUND_PICKS.md`.
- **Icons**: `docs/ICON_PROMPTS.md` (467 icons, 30 sheets). `ui/iconFiles.ts` finds `src/assets/icons/<category>/<id>.webp` (or a fresh `.png`) at build time (`import.meta.glob`); `iconOr(category, id, svg)` returns an `<img class="rw-picon">` or the SVG. Resources use it today.
- **Hand orders** (`sim/armies/manual.ts`, hook in `World.ts`): a direct command to every squad of an army sets its order to 'none'; to some squads, marks them out of the army order until the next army order. Replaces `ARMY.overrideHold`.
- **Hotkeys**: key caps on every command button; army orders on letters plus a Shift layer; table in the notes ("orders-hotkeys").
- **Maps**: Mountain Passes pathing (`NavGrid.nearSideInto`, walkable region centres in `map/regions.ts`, a pass in every arm, passes 34 to 40 m); new kinds `openPlains`, `rollingHills`, `lakelands` (`map/kinds/open.ts` shared). Test: `tests/sim/mountainNav.test.ts`.
- **Combat**: ranges by Rise of Nations ratios (table in the notes); shield block by size and arc against arrows, shield wall, bullets 0.85 and bolts 0.5 of the block ignored; musket over-penetration (up to 2 more men); round shot `impact` per man ploughed and a short roll after the last bounce. Test: `tests/sim/combatRound8.test.ts`.
- **Cannon effects** (`render/effects/Chunks.ts`, `Craters.ts`, `GroundDecals.ts`, `HeavyEffects.ts`, `Scars.ts`): visible ball and ground blob, gun smoke and dust ring, craters and gouges (120 cap), physics chunks (300 cap), wall scars and parapet falls at 70 and 40 percent, rubble. 5 draw calls. Round shot deaths no longer add a second puff and sound (they have their own impacts).
- **Conquer and Siege** (`sim/armies/orders/assault.ts`): engines march apart and catch up at the stage; phases stage, form, breach (archers on free pavises), storm, take; fights a sally in the open first. Test: `tests/sim/armiesAssault.test.ts`.
- **Defend City** (`sim/armies/orders/defend.ts`): posts round the edge, inner ring and square; walking beats; riders loop; wall men shift; sally decision by strength with a gate reserve and fall back. Test: `tests/sim/defendCity.test.ts`.
- **Movement**: on a paced leg (army march, patrol walk) soldiers' catch-up speed follows the pace (`units/movement.ts`), so patrols no longer jog.
- **Merchants**: up to 4 per rare site from any side, output grows and is split; half pay in enemy land.
- **Training grid** (`ui/trainGrid.ts`, `BuildingPanel.ts`, `.rw-bldpanel .bp-*` CSS): square tiles with age pips, key letter, queue count, repeat and lock marks; bronze units, teal research, gold rim for unique; 8 per row (`--bp-cols`); compact queue strips. Test: `tests/ui/trainGrid.test.ts`.
- **Landscape** (`render/world/palette.ts` `BIOMES`, `terrainMaterial.ts`, `trees.ts`, `forest.ts`, `groundCover.ts`, `Renderer.ts`): no fine grain, soft patches, dry grass and fallen leaves masks, cover fades 70 to 120 m; clustered-canopy trees (about 250 triangles), conifers, dead trees, contact shadows; layered cliff stone; sun 33 degrees. Test: `tests/render/landscape.test.ts`.
- **Rome** (`data/rome.ts`, `sim/combat/testudo.ts`, `sim/generals/cover.ts`, `render/units/visuals/rome*.ts`, `civilRome.ts`, `anim/clipsTestudo.ts`, `render/buildings/kit/rome.ts`): `NationId 'rome'`; squads get `testudo` while their army general's aura covers them and they are not running, charging or retreating; spacing 0.85 by 1.05 m, half pace; arrow block 0.99 front, 0.85 flank, 0.4 rear; nation missile resistance 0.2; Roman generals stand 10 m behind the heavy foot; `UnitTypeDef.launchHeight` (Onager 3.41 m). Test: `tests/sim/rome.test.ts`.
- `SAVE_VERSION` 3: old saves are command replays and would not replay the same under the new rules.

## 39. Icon wiring (2026-10-29)

The 512 PNGs in `src/assets/icons/<category>/<id>.png` (ChatGPT run, `art/icon-continuation-20261028/README.md`) now drive the UI. `src/ui/iconFiles.ts` has four helpers: `iconFile` (URL or null), `iconOr` (painted `<img class="rw-picon">`), `monoOr` (MONO folders `badges`, `roles`, `markers`, `states`: a `.rw-micon` span whose CSS mask fills `currentColor`) and `iconImage` (an image for canvas, null until loaded). Every call keeps the old SVG as the fallback, so a missing file never breaks the UI. Most constants are wrapped where they are defined (`ORDER_ICONS`, `STANCE_ICONS`, `BUILDING_ICONS`, `CLOCK_ICON` and the rest), so every user picks up the PNG. Canvas users (`src/ui/minimapIcons.ts`, `src/ui/badge.ts`) tint the white silhouette with `source-in` into a cached offscreen canvas and draw the old shape until the image loads. Notice cards carry an icon slot (`noteCore.ts`). The post-match summary records how the match was won (`victoryKind` in `outcomeText.ts`, `MatchSummary.how`). Per-builder details: `docs/icons-notes.md`.

## 40. Play-test round 10 and 10b (2026-10-29)

Full builder notes (numbers, files, tests) are in `docs/feedback10-notes.md`, one section per builder; design source for 10b is `docs/IDEAS_round10.md`. Summary:

- **Farms** (`sim/cities/farms.ts` `clearFieldsUnder`, `farmSiteAt`, `claimFarmSlot`; `placement.ts`): free farm slots no longer block; only the covered slots move. `checkPlacementOffFields` keeps AI and scripted layouts tidy.
- **Age-up** (`sim/economy/research.ts`): hosted by any finished Town Hall. **Town Hall look** (`render/buildings/kit/townHall.ts`): by city level 1 to 5 and the later age of each era; one draw call per look in use.
- **Bell shelters** (`sim/fieldworks/bell.ts`, `shelter.ts`): Town Hall 20 + 5 per level, forts 20, Watch Fort 10, nearest place with room counting reservations.
- **Watch Fort upgrades and burning** (`data/castle.ts` `WATCH_FIRE`, `BURN`; `sim/combat/burning.ts`; `render/effects/BurningMen.ts`): Arrow Slits, Fire Arrows, burning men.
- **Townsfolk** (`sim/economy/townsfolk.ts`, `render/units/Townsfolk.ts`): families per House on their own `Rng` (seeded from the map), not `world.rng`.
- **Armies** (`sim/units/motion.ts` `sprintOrder`, `sim/armies/march.ts` `stray`, `commands.ts` `armyAdd`/`armyRemove`, `input/ToolMode.ts` `armyPick`): catch-up sprint, Add/Remove, priests join.
- **Generals** (`data/units.ts` `leadsArmies`, `sim/armies/orders/common.ts` `fightBack`): heroes lead; general order group hidden without a general (`ui/ArmyPanel.ts`, `SkillBar.ts`; `HeroBar.ts` deleted); self-defence on Conquer and Siege marches.
- **Combat** (`sim/combat/melee.ts`, `movement.ts` seek and flank, `combat/pin.ts`): 3 attackers per man (10 on a lone enemy since round 15, `SWARM_ATTACKERS`), seek within 8 m, flank at 100 degrees, retreat pin. **City heal** (`sim/economy/cityHeal.ts`): out of combat 5 s, refill men walk from the Town Hall or barracks, Temple or Supply Fort within 30 m x3. **Priests** (`data/relics.ts` `PRIEST_HEAL`).
- **Foliage and terrain** (`render/world/trees.ts`, `foliage.ts`, `terrainDetail.ts`): leaf cards with crown normals, wind, canvas atlas or PNGs in `src/assets/foliage/`.
- **10b balance** (`data/weapons.ts`, `data/techs.ts`, `data/rome.ts`): gun price and range, siege `buildings` value (stone thrower 250, trebuchet 400), research tracks on ages 1, 2, 4, 5, testudo front 0.97 flank 0.75, spear penalty against foot. **Supply** (`sim/economy/attrition.ts`): no deaths; out-of-supply penalty after 20 s.
- **Forge** (`data/techs.ts` site 'forge', `sim/combat/gear.ts`, `render/buildings/kit/forge.ts`): shared tiers; `TechDef.nation` for nation rows.
- **Abilities** (`data/abilities.ts`, `sim/abilities/`, `ui/AbilityBar.ts`, `anim/clipsAbility.ts`): one data row plus one hook file per ability; auto-cast in the sim.
- **Nations** (`data/nationTechs.ts`, `sim/nations/`): 6 uniques per nation. **Signature buildings** (`data/signatures.ts`, `sim/signature/`, `render/buildings/kit/signatures*.ts`, `render/effects/SignatureEffects.ts`).
- **Attack glow** (`data/alerts.ts` `ATTACK_GLOW.show` 6 s, `rearm` 30 s; `render/armies/attackGlows.ts`): a short warning per spot.
- **General guard** (`data/armies.ts` `GENERAL_TOUGHNESS` 4, `GENERAL_SCREEN_RADIUS` 25; `sim/combat/screen.ts`; counter in `damage.ts` `killSoldier`/`woundSoldier`): every target picker skips a screened general; an attack order on him is redirected to his nearest guard; the army brain scores an unguarded general 45 m nearer. No rng, so replays match.
- **Render target guard** (`render/Renderer.ts` `releaseTarget`): before each frame, if a render target (the sun shadow map) is still bound from a frame that stopped part way, the screen is bound again. Without it every later draw reads and writes the shadow map and is dropped (GL "feedback loop").
- **Performance** (`render/units/anim/clipBaker.ts` worker, `sim/combat/scan.ts`, `sim/nav/regions.ts`, army order node budget `ORDER_NODES`, fort `blockBatch`): no first-squad hitches; worst tick 112 to 29 ms in the late-game scene (`tests/sim/lateGame.ts`, `PERF=1`).
- `SAVE_VERSION` 4.

## 41. Play-test round 12 (2026-10-29)

Builder notes with every number and file: `docs/feedback12-notes.md`.

- Line upgrades (22.2): the `upgradeLine` command (optional `building`) queues a research item at the building that trains the line; `applyLineUpgrade` runs when it finishes, with the target unit saved in the item. Times `LINE_UPGRADE_TIME` in `src/sim/economy/tuning.ts` (30, 40, 50, 60 s by the new unit's age), scaled by research speed.
- Allied trade: `src/sim/economy/trade.ts`; with the first Commerce tech each Market gets routes to the 2 nearest allied cities (end within 100 m of the Town Hall door); idle caravans take allied routes first. Routes rebuild from game state; no new saved field.
- Army catch-up: `src/sim/armies/catchup.ts`; on attack orders squads more than 40 m from the army body are never halted by `fightBack`, `haltMarch` or the rally, and idle ones sprint to 20 m short of the body. `drive.ts` records which squads the brain ordered this think.
- Ranged: walk to 0.78 of range, stop at 0.86, walk in again past 0.96 after 4 s standing (`targeting.ts`, `SquadCombat.rangedStandAt`, not saved); skirmish backs off only from a melee squad that targets it and is free, never for guns, 18 m zone, 14 m step, 8 s hold; guns avoid targets already in melee with own troops (`engage.ts`); `volleyCadence()` spreads rank volleys at most 5 s apart; musket reload 8 to 10 s, matchlock 8.5 to 10.5 s (`weapons.ts`).
- General aura ring: `src/render/armies/generalAuraRing.ts`, panel line from `src/ui/generalAura.ts`, skill hover ring from `SkillBar.ts`.
- Cannon: ball and effects grow with camera distance (`RoundShot.ts` `viewScale`), smoke trail, bigger skip and landing effects, ragdolls for shot deaths up to 300 m; ball speed 120 m/s (field gun) and 110 (bombard); structure damage 250 and 500; `gunShot` target order: tower shooting at the gun, ordered target, the piece other guns hit; splash on men within 4 m of a structure hit; canister inside 34 m in a siege.
- Building fire: `FlameLayer.ts` (instanced noise flames, at most 14 per building, 12 buildings), char and ember glow through the per-building clip value.
- `SAVE_VERSION` 5.

## 42. Play-test round 13 (2026-10-29)

Builder notes with every number and file: `docs/feedback13-notes.md`. Rules: `docs/feedback13-rules.md`.

- Squad HP pool (GDD 9.1): `src/sim/combat/health.ts`. The pool is `alive x hpPerMan - Squad.hurt`; `Squad.hurt` is the damage on the one hurt man (hashed in `src/save/hash.ts`). `damage.ts` applies hits and kills one man per chunk, with an `impact` then a `death` event carrying his soldier id. HP per man and the counter table: `src/data/counters.ts`. `Soldier.wounds` is kept only for the hash and is always 0. Healing never goes past alive x hpPerMan (`healSquad`, `healWound`).
- Hits: one roll per shot or blow (`rollHit` in `tables.ts`, `HIT` in `ranged.ts`); no streak smoothing, kill share or deflect layers. Round shot rolls at the gun, splashes 50 percent to enemy squads within 3 m, never friends. Murder holes, traps, bill hooks, splinters and wall falls are pool damage; charges keep kill rolls.
- Engage (`src/sim/armies/engage.ts`, `orders/common.ts`, `combat/targeting.ts`, `ranged.ts`): one range measure (`shotRange`, `inReach`); ranks fire with half their men loaded; `fillRanks` keeps rank membership; blocked ranks step aside up to 8 m; guns step back once behind own melee (20 / 30 m hysteresis); `keepsShot` stops the brain cancelling a live ranged attack; `THREAT_MEMORY` and `HIT_RECENT` 12 s; focus fire (cap 3 per target, weak and dangerous targets first); melee spread across the target's front, cavalry ride to flank or rear points; pike and shot layout (guns in the front row).
- Pathing: `src/sim/units/avoid.ts` (squad block avoidance on a 16 m hash, arrival spread), path reuse within 8 m and an unreachable-goal cache per region in `drive.ts`, `NavGrid.cellAt`, `connected`, `nearestConnected`.
- Conquer City (`orders/assault.ts`, `cityinfo.ts`, `siege.ts`, `siegeShots.ts`): stand-off out of tower and wall-men reach, towers covering the breach first, one breach piece beside the gate, structure hits as a percent roll, siege `structure` damage about 2.5x, repair blocked 90 s after a siege hit, ladders rise in 10 s and stay up, ditch fill, column storm, AI Siege order storms. Measurements and open items in the notes (round 13b and 13c sections).
- Borders (GDD 7.1, 7.6): `src/sim/cities/borders.ts` sums `borderBonus` from buildings, techs and ages; `territory.ts` gives a contested cell to the larger radius minus distance (ties keep the owner, 40 m core); founding rule `foundingInReach` in `placement.ts` (`FOUND_REACH` 60, `CITY_MIN_SPACING` 120 in `data/buildings.ts`); the founding zone ring in `TerritoryView.ts` while placing a Town Hall.
- Health bars: `src/render/HealthBars.ts` (one instanced mesh), shown for selected squads only (`healthBarShown` in `src/ui/healthBar.ts`), squad card bar in `SelectionPanel.ts`.
- Gun setup after a move (`setup` in `src/data/weapons.ts`): cannon 12 s, bombard 15 s (was 25 and 30).
- `SAVE_VERSION` 6.

## 43. Play-test round 14 (2026-10-30)

Builder notes with every number and file: `docs/feedback14-notes.md`.

- **Surround** (`src/sim/combat/surround.ts`, called from `siege.ts`; `torches.ts`, `units/movement.ts`): a torch-throwing squad within 16 m of a building gets a spot per man in rings round the footprint (first ring 2 m out, 1.6 m between rings, 1.3 m per man, blocked ground skipped), shared by every squad on that building and kept once given. A man whose straight line crosses the building walks round along his ring. Walls, gates and towers keep the old block. A move order clears the spots. Test: `tests/sim/surround.test.ts`.
- **Scholars** (`src/data/scholars.ts` `perBuilding` 7, `units.ts` scholar `pop: 0`, `economy/scholarState.ts` `scholarsOfBuilding`, `economy/training.ts`): a scholar belongs to the building he studies at, else the one that trained him; queued ones count. `trainProblem` refuses at 7. 0-pop units never wait at the cap and are left out of the population count. AI: repeat at every University. Test: `tests/sim/scholars.test.ts`.
- **Desert** (`MapKind 'desert'`, `src/sim/map/kinds/desert.ts`; `render/world/palette.ts` `DESERT` biome with its own ground, map, rock, cover and horizon colours, `outerSand`): sand, gravel flats and wadis as Dirt, sandstone mesas, oasis ponds with green within about 24 m of water, palms, dry groves, boulder-ringed deposits. `terrainGeometry.ts` lays sand, not grass, under Dirt and Sand on a sandy biome. Test: `tests/sim/mapsDesert.test.ts`.
- **Bushes** (`src/render/world/bushes.ts`, `groundCover.ts`): a leafy core, 6 clumps of three crossed leaf cards and 3 top cards, using the tree leaf texture, wind and shading; 90 triangles a bush, one more shadow draw call. Test: `tests/render/bushes.test.ts`.
- **Sounds** (`public/sfx/manifest.json`, files made by `.claude/sfx-build.sh` from the picks in `docs/SOUND_PICKS.md`): new sample-only id `battleBed`, played on loop strip 1 (`Mixer.LOOP_STRIPS` 2) by `GameAudio.watchBed`: blows within 130 m of the listener, smoothed (rise 1.5 s, fall 4 s), fade it in from 10 blows a second to full (level 0.34) at 45, silent above 320 m. Test: `tests/audio-manifest-files.test.ts` checks every listed file exists.
- `SAVE_VERSION` 7.

## 44. Play-test round 15 (2026-10-30)

Builder and review notes with every number and file: `docs/feedback15-notes.md`.

- **Icons as WebP** (`src/assets/icons/**/*.webp`, source PNGs in `art/icons-png`, converter `.claude/icons-webp.py`): 586 icons, 11.8 MB of PNG to 5.2 MB. Painted icons lossy q90 with exact alpha; MONO and fine-detail icons lossless. `iconFiles.ts` globs `.webp` and `.png` (WebP wins, `iconKeyMap`). A dev-only plugin in `vite.config.ts` swaps the eager glob for plain URLs in the dev server and tests, so the first page load makes 0 icon module requests (was 586). `vite build` keeps the normal hashed assets.
- **Queue cards** (`src/ui/BuildingPanel.ts`, `styles.css`): the item in progress is a card with a 44 px icon, its name, time left (research time divided by the research bonus, `researchSecondsLeft`) and a thick bar; waiting items are 34 px; a red x on hover, a click cancels. The queue strip reserves the card width so the panel does not jump on the first click.
- **War cry** (`src/audio/armyCues.ts` `WarCryPacer`): one cry per attack (charge starts under `WAR_CRY_GROUP` 1.5 s apart are one attack), `WAR_CRY_CHANCE` 0.25, `WAR_CRY_COOLDOWN` 45 s, shared by all squads and sides.
- **Worker sounds** (`public/sfx/build|wood|farm|mine`, `.claude/sfx-build15.sh`, `src/audio/economyCues.ts` `workSound`): 16 CC0 recordings for `hammer`, `chop`, and new ids `plow` (farmers, on the hoe beat) and `pick` (miners). Sources in `docs/SOUND_PICKS.md`.
- **Repair under fire** (`src/sim/structures.ts`, `economy/work.ts`, `TORCH.douse` 0.1, `render/effects/burning.ts`): repair hold as in Repairs above; builders stay on a burning building at full integrity until the fire is out; low-integrity flames are off once repaired since the last hit. Test: `tests/sim/repairFire.test.ts` (with a save and replay mid-fire).
- **Swarm** (`src/sim/combat/melee.ts`, `constants.ts`, `abilities/hooks.ts`, GDD 9.6): up to 10 attackers on an enemy with 3 or fewer of his side within 10 m (not generals, heroes, or a remnant inside its own line); Stand Ground and Set Spears men step out up to 6 m to him, and a man who stepped out walks back to his slot before he sets spears again (`homeAt`, `SPEARS_HOME` 0.3 m, `SPEARS_HOME_MAX` 8 s). Test: `tests/sim/combatSwarm.test.ts`.
- `SAVE_VERSION` 8.

## 45. Play-test round 16 (2026-11-09 to 2026-11-12)

Builder notes with every number and file: `docs/feedback16-notes.md`.

- **Hammer** (`src/render/units/visuals/civilGear.ts` `malletHead()`, used by `mallet()`): the mallet head runs along the carry frame's sideways `s`, not its forward `f`, so it lies in the swing plane at the blow (was across it, head line x share 0.98). Citizens, engineers (`m5Engineers.ts`) and Roman crews (`romeCrews.ts`) share it. Test: `tests/render/hammerSwing.test.ts`.
- **Kirikomi** (`src/data/abilities.ts`, `japan.ts` `KIRIKOMI`, `src/sim/abilities/effects/kirikomi.ts`, `abilities/hooks.ts` `kirikomiOn`, `armCuts`, `kirikomiSkill`, `kirikomiBlow`, `duelPull`, `chargeTaken`; hooks in `combat/melee.ts`, `combat/charge.ts`; `raised` clip in `render/units/anim/clipsAbility.ts`): Japan's sword squads (not the Iga Shinobi), cooldown 60 s, lasts 20 s, needs an enemy squad within 35 m. Loose order (about 2.2 m), charge armed again at +1.5 m/s, men seek free foes (fought foes scored 4 m away), +0.05 melee skill, first blow 1.3x. Costs: shields count as none, spear and pike blows (brace over 0.5) 1.5x, a man onto braced spears dies at 0.35 x brace, a cavalry charge kills 1.5x, +0.25 fatigue at the end. AI auto-casts on foot without braced spears. Mean win against equal-cost shielded swordsmen 50% to 63%. The icon is a copy of Charge! (a painted one is still wanted). Test: `tests/sim/kirikomi.test.ts`.
- **Fortify** (`src/sim/forts/index.ts` `warmFortify`, `plan.ts` `PULL_IN`, `layouts.ts` `fitGround`, `ring.ts` `gateLeadsOut`, `flood.ts` `lineSides`, `line.ts` `sealCells`, `state.ts` `fits`; `src/ui/DefenseMenu.ts`): while an own Town Hall is selected each refresh (about 10 Hz) warms its plans for 4 ms, so the menu opens with every price (click 0.06 to 0.4 ms, was 3 to 70 ms of cold work and prices 1 to 5 s late). Price shown is the price paid; a plan changed under the click gives a toast and no payment. Rings rest on a cliff, deep water or the map rim (runs of 4 or more ring points, a tower at the joint); when no ring fits Tight retries at 0.6 of its margin, Roomy at 0.7 and 0.45, Castle-and-Town at 0.7; gates only where they lead out; plain `WHY_*` reasons replace "No room for walls here". Hand sites: rings found 20 of 36 (was 18), pieces past an edge 15 (was 76); generated maps: dead gates 0 (was 8). Cache only, not saved. Tests: `tests/sim/fortsMenu.test.ts`, `tests/sim/fortsTight.test.ts`.
- **Tight cities** (`src/sim/cities/site.ts`, `placement.ts`, `farms.ts`, `footprint.ts`, `snap.ts`; `src/input/PlacementMode.ts`; `economy/construction.ts` `cutTreesUnder`; `ai/economy/spots.ts`, `builds.ts`): gap between solid buildings `TIGHT_CLEARANCE` 0.5 m with a lane check (`sealProblem`: "Leaves no way in", "Would block the way", "Would shut in a building"); solid buildings terrace on up to 26 degrees (32 locally, 5 m rise); full grown trees in a footprint are cut (saplings still refuse); farms get a loose second pass; the Town Hall uses the same rules. `snapPlacement` moves a refused ghost to a valid spot within 6 m (quarter turn, rings 1.5 to 6 m, at most every 0.1 s). AI: quarter-turned spots, woodcutter camps 10 m apart (`CAMP_SPREAD`), a hall may dip into far-off savings (`HOLD_WAIT`). Ledge +34%, plateau +52%, forest glade +170% buildings. Test: `tests/sim/tightCities.test.ts`.
- **Maps** (`src/sim/map/kinds/cities.ts` `planCities`, `shapeCities`; `gen.ts`, `kit.ts`, `pipeline.ts`, `scatter.ts`, `shape.ts`, `rares.ts`, all 8 kinds; `info.ts` `MapGenInfo.cities`): up to 2 city sites per player 122 to 144 m from the start, 124 m apart, eased flat, no trees or objectives within 40 m nor rocks within 62 m, the same count for every player; a home wood and one past each site (not in the Desert or small 3 and 4 player maps). Clumps and rocks keep 118 m off starts, clumps under 4 trees dropped, start pond shores 34 m (was 18), rares 24 m off sites. Crossings: Nile fords 30 to 36 m (16 to 22), island fords 30 m, Twin Rivers 30 and 36 m, stream fords 28 to 32 m, ramps 38 m, basin entrances 38 m kept clear. Start room spread 1 to 5% (was 2 to 8%), rocks within 130 m about 3 (was about 11). Every seed makes a different map. Tests: `tests/sim/mapRoom.ts`, `tests/sim/mapsRoom.test.ts` (`MAP_AUDIT=1` for all 432 maps).
- **Siege order** (`src/sim/armies/orders/assault.ts`, siege passes 1 to 3 and guard): no wait for late engines (`STAGE_WAIT` gone); the foot form up for at most `STAGE_FORM` 10 s; with no tower seen the engines probe an open end of the ring. Rams go at once under their roof (held only by round shot over the approach, `heavyOver`), ladders with at most `LADDER_TOWERS` 1 tower over them. Engines break the tower over the approach, then the wall piece under the wall men who reach the square (`menPiece`, "Clearing the walls"), then the rest. Storm (`towersReady`): each tower at its suppressed rate, no tower cap (`STORM_TOWERS`, `APPROACH_WEIGHT` gone), 60 s of tower and wall-men fire may cost `STORM_LOSS` 0.8 of the storm's HP with engines, `STORM_BARE` 0.45 without; wall men count for `MEN_WAIT` 600 s, an unseen ring part for `RING_LOOK` 240 s, `STALL_WAIT` 120 s stays. `stormVolley` ("Suppressing the towers"): with a way in open and 2 or more bow or gun squads, they volley the towers for at most 45 s when suppression to 0.6 would let the storm go. `meleeNear(c, sq, r, o)` skips men inside the ring for an engine outside it (the tutorial rams rocked at the wall for ever); the Breach step reads "at the walls" (`src/tutorial/steps/conquer.ts`). Cannons on stone take the town in 374 to 469 s (pass 1: 637 to 678), trebuchets on stone 525 to 552 s, losses 4 to 38% for the engine armies. Labels name the phase and progress ("Breaking towers (N left)", "Capturing N%"). Tests: `tests/sim/scenarioSiege16.test.ts` (`SIEGE16_CASES`, `SIEGE16_SEEDS`, `SIEGE16_THREAT`), `armiesAssault`, `conquerSiege`, `scenarioConquer`, `tests/tutorialSteps.test.ts`.
- **Mantlets and tower suppression** (`src/sim/combat/siegeCover.ts`, `structureFire.ts`, `structureHits.ts` `TOWER_ENGINE`, `ranged.ts`, `projectiles.ts` `arrive()`): Conquer City gives foot, archer and ladder squads outside the ring mantlets facing the city (renewed each think, last 3 s): share of front hits made misses arrow and sling 0.85, bullet 0.8, bolt 0.5, stone, round shot and fire pot 0.3. An arrow or sling stone on a tower adds 0.03 suppression, a ball 0.06, at most 1; it loses 1/11 of what is left each second (`TOWER_SUPPRESS_FADE` 11 s, was a flat 0.1 a second); at full a tower shoots 30% slower and aims worse (`TOWER_SLOW`, `TOWER_AIM`); walls are not suppressed. `arrive()` now calls `hitStructure` for a shot that lands on a building (before, no arrow or ball ever struck a tower): one bow squad holds a tower at 0.27 to 0.37, three at 0.96. Engines do 4x damage to towers (trebuchet and cannon raze a stone tower in 1 shot). Archers volley the tower over the way in (`volleyAt`) from a line in reach of at most `LINE_TOWERS` 1 tower. Suppression is hashed (`src/save/hash.ts` `hashBuildings`); mantlets are not. Test: `tests/sim/siegeCover.test.ts`.
- **Foot at the walls** (`assault.ts` `footWork`, `workSafe`, `battery`; `src/sim/combat/torches.ts` `SAP`, `SAP_STEP`; `siegeCover.ts` `helpEngine`, `stepBattery` from `siege.ts`; `artillery.ts`): melee and spear squads sap the breach piece, gate or towers, at most `SAPPERS` 4 squads a piece, integrity a second per man wood 0.3, earth, mudbrick and sand 0.2, stone 0.1, brick 0.08, hesco 0.05, concrete 0.02. With engines they work a piece only while its fire (20% through the mantlets) costs at most 10% of the foot's HP a minute, else they serve the engines: up to 4 squads an engine, and with 4 men within 14 m it sets up in half its time and loads in 0.75. Spare squads walk a picket's beat, one spear squad guards the engines, foot work stops at 30% lost (`WORK_LOSS`), and a dry ditch is filled under any number of towers. No foot, ram or ladder works within 40 m of an enemy squad outside the walls (`pieceDanger`). Longest foot idle before the storm 11 to 58 s for gun, trebuchet and ram armies (pass 2: 27 to 473 s).
- **No engines** (`assault.ts` `ladderWall`; `src/sim/combat/ladders.ts` `IMPROVISED_SHIFT`; `siegeCover.ts` `makingLadders`): 26 s "Making ladders" (`MAKE_LADDERS`), then on stone, brick, hesco or concrete one squad raises an improvised ladder (no carriage, stands while the squad keeps within 6 m) at the nearest wide wall piece with the fewest towers over it while the rest sap the towers; on wood, earth, mudbrick or sand they sap. An army with no tower breaker (or one that lost its last) holds out of reach at 40% lost (`HOLD_LOSS`, from `Army.strength0`): "Too weak to storm: needs siege engines".
- **Threats to a siege** (`assault.ts` `fieldThreat`, `coverDps`, `FIELD_FIGHT`, `FIELD_LOSS`, `rememberWallMen`; `armies/caution.ts` `settle`): a field enemy within 110 m of the engines or 60 m of a squad is never attacked while under cover (tower or wall-men fire for 30 s over 12% of the foot's HP; unseen ring: within 46 m of a seen piece). Out of cover, a small force (under 15% of the strength and 3 squads) meets a detachment of twice its strength; a real force gets a battle line 22 m before the engines, out of the walls' reach, that goes in at 45 m or 8 s after forming ("Forming a line near X", "Standing to: enemy outside X"). Engines keep shooting; one with enemy melee within 20 m rolls 30 m behind the line, no new stand within 55 m of an enemy squad; riders watch 30 m behind the engines. Wall men are remembered until their place is seen empty. At siege orders the break-off weighs only enemy squads on the ground. Towns taken of 15 runs: against a sally 13 (was 11), a relief force 15 (was 9). The garrison that sallies again and again (Defend City, 3 of 15) and the guns lost outside the stone gate are not solved.
- **Open towns** (`assault.ts` `openField`, `OPEN_*`; rewritten in round 17): a town seen with a hall, no wall piece and a field force more than `OPEN_TOWN` 30 m from its centre. The army forms one battle line where it stands (`OPEN_WAIT` 10 s at most) once they are within `OPEN_MUSTER` 85 m, goes in at whoever it sees (`OPEN_LEASH` 15 m: never farther from the town than it stands), and after `OPEN_FIGHT` 25 s without a melee the rest is the storm's. The old weighing, remembered foes, `gunLine` and the trend rule (`fieldPhase`, `TREND_*`) are gone.
- **Less crowding** (`src/sim/combat/share.ts`, hooked in `scan.ts`; `armies/engage.ts`; `combat/targeting.ts`; `units/avoid.ts`; `combat/spots.ts`; `units/movement.ts`): squads on one target pay `SHARE_STEP` 10 each up to `SHARE_FULL` 30 (army hand squads `SHARE` 14), a target behind the enemy front `SCREENED` 25 (x2 for cavalry), `frontFirst`. A joiner walks to a lap point `LAP_GAP` 1.5 m beside friends; archer blocks spread `RANGED_ROOM` 1 m (`spaceOut`). Engaged blocks are obstacles; the creep stops past `CREEP_OVERLAP` 0.5 m. Each man in a melee gets his own place (`beginPlaces`, `claimPlace`, `placeFor`, `PLACE_FREE` 0.8 m, `FLANK_ANGLE` 100 deg). Melee separation `SEP_FIGHT` 0.9 m, gain 3 (was 0.7, 1.6). Men under 0.7 m from a friend 23 to 37% before the round, 3 to 14% now; most melee squads on one enemy 2 or 3 (was 4). Test: `tests/sim/scenarioBattleline.test.ts` (`SCENARIO_OUT`).
- **Battle line** (`src/sim/armies/deploy.ts` `lineBattle`, `deployBusy`, `formLine`, `lineFormed`, `advanceLine`, `releaseLine`, `reformLine`, `endLine`, `deployLine`; `orders/field.ts` `meetInLine` and `orders/common.ts` `holdFight` call it; `layout.ts` `lineSlots(..., frontMax)`; `engage.ts`; `combat/reform.ts`): an army with 3 or more hand squads forms a line against an enemy army within `DEPLOY_R` 100 m (not under 40 m; enemy riders count within `RIDERS_ON_TOP` 35 m of the body): melee and spears in front, bows 13 m behind, engines, carts and the general 26 m, riders on the wings, spare foot in a reserve row; holds until 80% are within 4 m of their slots or 10 s, advances with slots 10 m ahead, goes in at 45 m, then dresses the line ("Re-forming the line", 3 s calm, 12 s at most). Front takes one foot squad per enemy hand block plus `FRONT_EXTRA` 2; reserves stand ground `RESERVE_BACK` 13 m behind, step in at a gap or a friend down to `RESERVE_WEAK` 1/3; a worn squad rests `REAR_BACK` 34 m back once a fresh squad holds its enemy; `LINE_KEEP` 60 m keeps free foot off targets past the enemy blocks. Re-form closes files only after losses, never for Stand Ground or braced blocks, and turns idle squads to an enemy within 40 m (`REFORM_TURN` 30 deg). Tests: `tests/sim/battleLineApi.test.ts`, `tests/sim/reform.test.ts`, `scenarioBattleline`.
- **Cavalry** (`src/sim/armies/cavalry.ts`): riders never open on enemy foot; they keep station `STATION_OUT` 10 m outside the end of their foot until the lines meet (`LINES_MEET` 25 m or a melee), then pick shooters, engines or an exposed general, riding `RIDE_WIDE` 28 m past the enemy line's end (was 15); enemy riders are a mark within `RIDERS_NEAR` 45 m; never a fresh spear block from its front. After `PULL_AFTER` 6 s in a melee they pull out `OUT_DIST` 25 m, bending away from hand blocks within `OUT_CLEAR` 30 m, riding on at once when caught again or a spear block within `SPEARS_ON` 14 m turns on them; within `ENGINES_NEAR` 40 m of an own engine they stay as its guard; a gun line is charged at once. 8v8 first contacts on a flank, the rear or shooters: 2 of 2 (was 0 of 2); share of the fight in a melee 27 to 32% (was 44 to 71%).
- **Stance buttons** (`Squad.stanceWish` in `src/sim/types.ts`, set by the `setStance` command, saved via replay, hashed in `src/save/hash.ts`; `src/sim/armies/drive.ts` `setStance(sq, stance, hard)`; `orders/common.ts` `stanceFor`; `src/input/combatOrders.ts` `shownStance`, used by `InputController` and `SelectionPanel`): an army's brain no longer overwrites the player's stance each think. `setStance` keeps the wish unless the task is hard; Hold Fire is always kept. `stanceFor` is hard only off the march ('retreat', 'square', 'hold'). Buttons, the V cycle and the Hold Fire toggle show the wish, else the stance. Reserves, rests, riders' rides and the fall-back use hard stances; a squad wished Aggressive is never held in reserve. Test: `tests/sim/stanceWish.test.ts`.
- **Siege look** (`src/render/fieldworks/siegeGear.ts`, `SiegeGearRenderer.ts`, `src/render/effects/siegeWork.ts` `SapCrew`, `sapStrike`, `SAP_STEP_MAX` 2.8; `UnitRenderer.ts` `siege()`, `SoldierAnim` `wallX`, `wallZ`; `ArmyEffects.ts` `pelted`, `armyRecipes.ts`; `audio/campaignAudio.ts` `SIEGE_STROKE_SOUND`; `Markers.ts`): mantlets about 1 per 3 men, at most 8 a squad, 1.0 m before the front, board 1.6 m wide, in three looks by age (wicker, plank on props, plank on wheels), player colour, rise 0.7 s, fall 1.8 s, fogged and hidden at strategic zoom, one instanced draw per look. Sappers step in to the wall (at most 2.8 m) and strike on the 'chop' beat with chips, dust and `clink` or `chop`; ladder makers hammer while `makingLadders` holds; up to 3 improvised ladders swing up in 2.4 s and fall in 1.4 s; suppressed towers show up to 12 stuck arrows (suppression x 12, 9 tower forms) and dust puffs. Render and audio only. Tests: `tests/render/siegeGear.test.ts`, `tests/render/siegeGearSheets.test.ts` (`SIEGE_SHEETS`).
- **Guns** (`src/data/weapons.ts`, `counters.ts` `RANGED_COUNTER`, `units.ts`, `src/sim/combat/tables.ts` `falloff`, `ranged.ts`; small Edits in `charge.ts`, `projectiles.ts`, `abilities/effects/holdVolley.ts`): musket accuracy 0.88 (was 0.56) and matchlock 0.83 (was 0.52) with new `falloff` 0.72 (hit 80% at 10 m, 39% at 33 m, 25% at 39 m), damage 110 (was 140 and 130), pierce 0.9; `tower_gun` 130. Counters: gun on foot 1, on archer 1.18 (archer on gun 0.95), on horse 0.7. Teppo and tufekci wear light armour. `muzzleClear` (only a friend within 1.5 m of the first `LOF_NEAR` 6 m stops a ball, others cost `PAST_FRIENDS` 0.7), stragglers join the rank firing, a closing volley at foot within `CLOSE_VOLLEY` 15 m (every loaded man in `CLOSE_AIM` 0.9 s, once per `CLOSE_AGAIN` 6 s) stops the charge on `CLOSE_STOP` 0.25 of the chargers hit (`volleyStops`), gun squads volley towers (`structureVolley`), AI Hold Volley only against horse. Guns against bows at equal cost win 58% (was 100%); armoured elite and heavy horse matchups moved to the brief. Tests: `tests/sim/scenarioGuns.test.ts`, `tests/sim/gunsRound16b.test.ts`.
- **Army brain** (`src/sim/armies/caution.ts`, `strength.ts` `sideValue`, `towerValue`, `brain.ts`, `march.ts`, `orders/field.ts` `meetThreat`, `towerBlock`, `standOffGoal`, `ai/military/armies.ts` `beaten`; `armyFellBack` event in `types.ts`, card in `src/ui/notifyWar.ts`): on Attack Area, Conquer City, Chain Conquest, Siege and Capture Objective the army weighs the enemy within 60 m every second and breaks off (under 0.5 of him with 35% lost, under 0.35 with 20%, under 0.6 of all he has with under 15% lost and the enemy at it, or the general unguarded with odds under 0.8) to a rally point, shooters, engines and general first ("Falling back: enemy too strong"); it goes in again at 1.1x. Attack Area does not close under 0.75 (`holdBack`: shoot from range or wait 90 m off), needs 2.5x against towers (engines break them from outside, else "Area is covered by towers"). The whole army turns on a force worth 30% within 80 m; a rear guard walks before the engines; `gatherBefore`, `roomToForm` (all within 70 m) and `reins` (no squad 40 m ahead before the foot meet, no chase past 60 m) keep it together. Walled town: 0% lost (was wiped 6 of 6); twice its strength: 12 to 14% lost (was wiped); general dead in even fights 0 of 12 (was 5). Tests: `tests/sim/scenarioArmyBrain.test.ts`, `tests/sim/scenarioArmyFire.test.ts`, `tests/sim/armySense.test.ts`.
- **Weighing guns, tower-shy attack-move** (builder weigh; `src/sim/armies/strength.ts` `GUN_CLOSE` 3.5 and `Weighed.stand` filled by `caution.ts`, the weigher's own gun squads get no bonus in `weighPlace`; `orders/field.ts` checks the odds when a too-strong enemy is first seen inside the circle; guard's double count in `assault.ts openField` removed; new `src/sim/combat/towerShy.ts` with hooks in `sweep.ts` and `targeting.ts`, event `attackMoveShort` and its card in `src/ui/notifyWar.ts`): a hand attack-move goal under seen towers moves 14 m outside their reach unless the squads have 2.5 times the value there; no chase under towers on the way. 4 sword squads against 4 standing gun squads: weighed 0.52, never close (was 2.53, 88 to 98 percent lost). Tests: `tests/sim/scenarioWeigh.test.ts`, `attackMoveTowers.test.ts`, `armySense.test.ts`.
- **Engines and sallies** (builder engines; `src/sim/armies/orders/assault.ts`): engines count ground bows outside the gate and keep out of their range, walk out to a safe distance before going round the ring, drop a stand in wall-bow reach; up to 2 free squads guard a gun within 30 m of an enemy; before the storm nobody chases into or under the walls; the general stays out of fire; ground squads outside the walls are cleared first; the army remembers the garrison that went back in and waits longer for the towers. Threat runs (taken of 15, engines lost): sally 14, 1; outside 12, 0; defend 5, 5 (was 13, 5; 9, 5; 3, 15). Tests: `tests/sim/scenarioSiege16.test.ts` (outside and defend cases).
- **Round 16c, bolder armies** (lead): `caution.ts` `COMMIT` 0.6 (was 0.75), `BREAK_NOW` 0.55 (0.6), `GENERAL_ODDS` 0.5 (0.8), trend rule made a catastrophe rule (`TREND_OWN` 0.6, `TREND_HALF` 0.7); new `armyAggressive(c)` (half or more squads with `stanceWish` 'aggressive'): no `holdBack`, break-off only at `ROUTED` with `LOST`, `field.ts towerBlock` goes in at 1x. `assault.ts openField`: no stand or shoot modes (go unless `holdBack`), `OPEN_SURE` 0.6, `OPEN_WAIT` 20 s, after a fight mode 'go' with `goIn`; gun line rush `OPEN_RUSH` 1.5, `OPEN_RUSH_LATE` 1, `OPEN_GUNLINE_MAX` 30 s. `cavalry.ts LINES_MEET` 35. `scenarioConquerField` (equal armies): taken 2 of 3 (was 0 of 3, fell back after standing to), bigger army 3 of 3. Tests: `armySense.test.ts` (Aggressive goes in), `scenarioConquerField.test.ts`, `battleLineApi.test.ts` (a rider may still be riding back).
- `SAVE_VERSION` 9.

## 46. Play-test round 17 (2026-12-21)

- **Commitment** (`src/sim/armies/ctx.ts` `committed()`): one test every order asks. Conquer, chain conquest, siege and a pushing front line commit for everyone; Attack Region and Capture Objective commit for a human's army only. A committed army meets what blocks its way and goes on; it does not turn round for a squad behind it.
- **Letting go** (`armies/chase.ts`): one rule for all orders about an enemy that cannot be caught. Runtime only. One who shoots at the army from afar is answered: archers in range shoot back (archers of a standing army step up 20 m), else one rider squad runs him down. A city shot at with no riders keeps 81 of 81 men (69 and 63 before the round). An army of foot only that holds a spot against archers who keep backing off still dies: chasing them made it run back and forth.
- **Frozen lines** (`armies/deploy.ts` `stepLine`): the walking battle line aimed its front at a point counted from the army's centre. With many archers, carts, riders or spare foot behind it, that point was where the front already stood, and the army stopped 45 m from the enemy for good: 7 of 60 random attacks, now 0. A line whose foot gets no 1 m on in `STUCK` 4 s now gets its slots `DEPLOY_MOVE` 6 m ahead of the foot. Giving every line that step made weak armies walk into strong ones (`scenarioArmyBrain.test.ts` case c: 40 percent lost before they broke off, now 5 to 9). Test: `armyPlaces.test.ts`.
- **Places** (`armies/places.ts`): a standing army deals its places once; a newcomer takes an empty one. All are dealt again only when the point or facing changes or a third stand empty.
- **Siege** (`orders/assault.ts`, `orders/assaultParty.ts`, `rally.ts`): own waiting place for each squad, two squads abreast through the breach, two rams at one gate, another side after 60 s with no progress, walls behind water skipped. 80 walled sieges, before and after: towns taken 59 and 62, turn-backs a squad 0.82 and 0.48, metres walked back 25 and 12; squads that serve a gun walk back to it. Test: `conquestPush.test.ts`.
- **Scouts** (`ai/military/scouting.ts` `SCARES`, `DASH`; `scouts/brain.ts` `braveTo`, `tooDeep`, `scouts/tuning.ts` `DEEP`): a scout that ran three times with no new ground seen rides past soldiers and Free Cities for 30 s. The player's Auto Scout does so too when no safe way is left, but never on a road inside a tower's range. The computer finds the enemy capital on 24 of 24 test maps (10 of 16 before); Auto Scout got stuck on 5 of 16 maps, now on none. Test: `scoutPassage.test.ts`.
- **Lost squads** (`units/movement.ts` `there`): `freeGoal` can pick the very spot a squad stands on. Its heading was then 0 / 0, and with a friend close by the squad got NaN places and was gone (a second click on a spot a friend stands on did it). Test: `squadAvoid.test.ts`.
- **War moves** (`src/data/horizonWar.ts`, `sim/abilities/effects/*`, `sim/abilities/warMove.ts`, `rideOut.ts`, `sim/nations/warState.ts`, `warEdges.ts`, `warPassives.ts`): GDD 5.8c. The computer casts them in `ai/military/signature.ts`.
- **War cries** (`src/data/heroes.ts`, `src/sim/heroes/cries.ts`): GDD 5.8d. A cry with nobody to help is refused and keeps its cooldown. A guest's view (`multiplayer/replica.ts` `inSight()`) drops places in the fog from an enemy's cry.
- **The Last Bell** (`src/data/lastBell.ts`, `src/sim/capture/lastBell.ts`, `bellState.ts`, `ai/military/lastBell.ts`, `src/ui/LastBellButton.ts`, `render/effects/BellEffects.ts`): GDD 7.3. New hashed state `bellUsed`. `tests/sim/loadOrder.test.ts` guards the import order that broke while it was built.
- **Thirteen Starts** (`src/data/starts.ts`, `src/sim/starts.ts`, `sim/nations/workElephant.ts`, `src/ui/startCard.ts`): GDD 15. A step of its own in `src/game/match.ts` after the common start. New state: `Squad.hauls`, `City.migration.start`, legacy counters `byFirstShop`, `khHaul`, `inFull`, `secondStart`.
- **Thieves' camps** (`src/sim/objectives/thieves.ts`, `ai/military/thieves.ts`, `src/ui/objectives/ThievesCard.ts`): GDD 12.2. Same distance for every player on 96 of 128 test maps; the rest get no camps.
- **HUD** (`src/ui/QueueCard.ts`, `queueCard.css`): the training queue floats at its building; the bottom dock is as wide as its content. Measurements: `docs/HUD_REVIEW.md`.
- **Computer play**: section 25.4 and 25.5. Lines the computer says are per nation (`src/data/voices.ts`).
- `SAVE_VERSION` 12.

## 47. Life pass, round 18 (2026-12-26)

- **The number where it is earned**: event `delivered` (`src/sim/types.ts`) with the goods, the amount and the place; drawn by `src/ui/GainPops.ts`, hidden on the war map, sent only to the owner (`render/effects/fog.ts`, `multiplayer/replica.ts`). It is a sign only: the goods are paid by the code that sends it.
- **People who walk for show** (render only, no sim cost): `render/buildings/strolls.ts` holds the walk along a list of points at a sim time, so every client draws the same. Users: `Pilgrims.ts` (temple causeways and stairs, ways from the houses), `Errands.ts` (customers, trapper, porters, apothecary), `wingFolk.ts` (elders, healer), `units/idleChat.ts` with `anim/clipsRest.ts` (idle citizens talk, stretch, look round).
- **Live yards** (render only): `ElephantYard.ts` (Elephant Yard and Royal Elephant Stables, the same herd moved by `ROYAL_HERD`) and `Stud.ts` (Mongol stud, from `moHorses` and `moBreed`) replace animals that stood still in the static mesh. `Pilgrims.carriers` brings the rice: `harvest` counts the granaries' extra food in `Building.legacy.rice`, and `stepWestern` shows whole units of it every 20 s without paying again. `Errands.ts` has the Persian guest, neighbour, gardener and weaver. Enemies see the elephants without the drill, and the stud without its waiting horses: their copy has no queue and no stock.
- **Things that walk in the sim**: the Khmer elephant (`sim/nations/workElephant.ts`, state `Squad.haul`, its city `Squad.home`, `City.elephantFor`; logs and sheaves `render/units/mount/elephantHaul.ts`; a replacement is the Town Hall project `kh_elephant` in `data/districts.ts`), Inca llamas (`sim/nations/western.ts` `llamas`), merchants from elsewhere (`sim/nations/visitors.ts`, `easternTrade.ts`, ways in `ways.ts`), thieves at ease and leaving (`sim/objectives/campLife.ts`), the prize cart.
- **`Squad.guest`**: a merchant from elsewhere under this player's protection. He gives no sight (`sim/vision`), takes no orders (`World.resolve`), cannot be selected, shows only in the player's sight, and Free Cities and raiders leave him alone (`combat/scan.ts`). `delivery` alone (the elephant, the prize cart, a llama, the Great Tent of the Last Bell) means an own cart: it sees, and enemies attack it.
- **Pack drivers** (`render/units/cart/cartRig.ts` `packOf`): the caravans of the Inca (llama), Mexica and Haudenosaunee (bearer) have no cart, and the driver walks.
- **Trapline** (`src/data/districts.ts` `trapline()`): the governor and the computer do not send woodcutters to a fur lodge.
- **Start places** (`sim/economy/skirmish.ts` `START_SPOTS`, `placeCitizen`); no bush within `START_CLEAR` 24 m of a start (`render/world/groundCover.ts`).
- **Breaking off** (`sim/combat/index.ts` `releaseCombat(world, squads, dash)`, `partingBlows`, `orderAttackNow`; `state.ts` `dashT`, `goFor`): a hand order in a melee works at once. A squad 5 m away in 1.2 to 1.7 s (2.2 to 3.2 before); the first blow at a new target after 3.4 to 5.7 s (22 s or never before). With the dash on an army's own moves sieges got worse, so only hand orders, retreats and rides out have it.
- **After a kill** (`melee.ts` `freed`, `FOLLOW_MAX`): median time to the next blow 0.9 to 1.4 s (1.05 to 1.65 before). A shorter weapon keeps its reach delay: without it gunners won 8 of 16 against pikes at 120 m (2 before, 4 now).
- **Signs of a fight**: event `abilityUsed` (hand casts only), flashes and dust for wounds and kills, a clash along the whole front of a charge, 3 frozen frames for chargers near the contact. Tests: `tests/sim/snappyCombat.test.ts`, `tests/render/hitRead.test.ts`.
- **Citizens sent far** (`sim/economy/work.ts` `handHeld`): the governor leaves a citizen or caravan alone for the whole walk the player ordered and 20 s after it. It counted from the order before, so 117 of 211 long walks were called back half way; now 0 of 221.
- **Group moves** (`sim/units/group.ts`): the leader starts ahead of the squads (`leadStart`), so nobody walks back to form up, and a squad past a wall goes on alone. Late squads 51 of 1,076 before, 0 of 1,017 now; detours 157 and 22. Squads that face away from the march turn about at once (`turnAbout`), as a squad alone does: the first step of a group comes after 0.45 s (median; 0.55 before the round), and 49 of 1,017 squads take over 1.5 s (100 without it).
- **One place, one squad** (`sim/units/avoid.ts`): waiting guns, engines and ladder crews make room for each other like blocks of foot (`gunWaits`, `mayPart`, `GUN_SAME`): one rolls to a free spot. A piece with a target never moves for it. Archers who stand on each other to shoot step apart. In a crowd the search goes on twice as far out (`FAR_RING`). Two squads in one place: 320 s in 27 computer matches (344 before the round, 618 in its first version).
- **Computer armies** (`sim/armies/`): wagons and generals keep one place (`drive.ts` `letBe`), the rear guard walks at the engines' pace, a march waits for 2.5 s of quiet after a fight, a squad called back from towers holds 5 s, a line forms where the foot stands (`deploy.ts` `linePoint`). In 27 matches: bursts of orders 172 and 58, armies going to and fro 115 and 75, wagons turning back 75 and 49. Two squads in one place got worse: 344 and 618 s. All of it is runtime state.
- New hashed counters in `Building.legacy`: `out`, `load`, `nextLlama`, `byPatient`, `guests`, `rice`. `SAVE_VERSION` 13.
