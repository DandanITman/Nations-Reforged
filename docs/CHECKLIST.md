# Build Checklist

Tick items as they finish. Add new ones as they turn up.

## Setup

- [x] GDD written (`docs/GDD.md`)
- [x] Technical doc written (`docs/TECH.md`)
- [x] Vite, TypeScript and three.js project set up
- [x] Shared contracts, stubs and game wiring compile

## Milestone 1: map, camera, squads in formation

### Sim
- [x] Seeded map generation: hills, ridges with cliffs, river with 3 fords (bridges parked), forests, rocks, 2 start areas
- [x] Heightfield queries (`heightAt`, `normalAt`, `terrainAt`)
- [x] Nav grid built from terrain, slopes, trees, rocks and bridges
- [x] A* with octile heuristic, terrain costs, no corner cutting
- [x] Path smoothing and nearest-walkable fallback
- [x] Formation layout (tight and loose) and group move planning with facing and frontage
- [x] Squad anchor follows path, wheels with a turn rate, stops and faces the order
- [x] Soldiers steer to slots with separation, never enter blocked cells
- [x] Commands: move, stop, set formation, set walk or run
- [x] Unit tests for map, nav, formation and movement

### World render
- [x] Renderer: tone mapping, sun with shadows following the camera, hemisphere light, fog, sky
- [x] Flat-shaded low poly terrain with per-face colours
- [x] Animated low poly water
- [x] Instanced pines, broadleaf trees and rocks
- [x] Bridges (renderer kept; maps place none for now)
- [x] Strategic tint and nav debug overlay

### Units render
- [x] Rigid-part soldier rig and instanced renderer with player colours
- [x] 9 Medieval visuals (3 per nation), easy to tell apart by silhouette
- [x] Idle, walk and run clips, stride-driven legs (no foot sliding), smooth blends
- [x] Weapon carry poses per weapon kind
- [x] Fade out in strategic zoom, animation level of detail

### Camera and input
- [x] RTS camera: pan (keys, edge, drag), rotate, smooth zoom, terrain-aware height, map bounds
- [x] Strategic zoom value
- [x] Ground picking on the heightfield
- [x] Click, box, shift, double-click and Ctrl+A selection
- [x] Right-click move and right-drag facing and frontage, Alt to run
- [x] Control groups, Stop (H), formation (F), walk or run (R), Space and Home jumps
- [x] Selection rings, move markers and drag preview

### UI
- [x] Top bar with resource placeholders and clock
- [x] Bottom selection panel with squad cards and order buttons
- [x] Minimap: terrain, dots, view outline, click to jump, right click to move
- [x] Strategic zoom squad icons
- [x] Debug readout (FPS, sim ms)

### Integration
- [x] Type-check clean, tests pass, build works
- [x] Play-tested in the browser: select, move, formations, zoom, minimap
- [ ] Performance checked against TECH section 16 on a real GPU (CPU side checked: unit sync 1.7 ms and sim tick 0.4 ms average at 1,280 soldiers; the browser pane only has a software renderer)
- [x] Cross-module review findings fixed (9 confirmed of 20, all fixed: HUD-to-map press takeover, Alt browser shortcuts, minimap edge pan, Tab focus, Shift+numpad groups, pixel ratio changes, context menu, doc fixes)

### Found during milestone 1 (for later)
- [ ] Per-tick budget for move orders (a select-all order of 70 squads costs about 30 ms in one tick)
- [ ] Cheaper far-distance soldier mesh (a full army on screen is about 1 million triangles per pass)
- [ ] Ankle bone for feet on slopes (toe-only contact on steep ground)
- [ ] Move soldier velocities into `Soldier` for exact save and load

## Milestone 2: combat

- [x] Weapons data, combat fields on units, events and projectiles contracts
- [x] Targets by stance, melee duels, swing hit table, wounds and kills
- [x] Ranged fire: bows, volleys, Japan's rotating volley, line of fire, streak smoothing, arrows in arcs
- [x] Charges with bracing and impact, knockdowns
- [x] Artillery: limber and setup, round shot that skips and ploughs, canister
- [x] Morale, suppression, rout and rally, fatigue, veterancy ranks, named squads
- [x] 9 new units: Medieval heavy cavalry, Gunpowder infantry and cannons for each nation
- [x] Horses with 4 gaits, riders, falling horses
- [x] Combat clips, hit-stop, Verlet ragdolls, corpses
- [x] Guns with recoil and limbering
- [x] Effects: arrows, smoke, flashes, dust, splinters, camera shake
- [x] Synthesised sound effects, M to mute
- [x] Attack orders, stances (G, V), target lines, combat cards, hit chance tooltip
- [x] Play-tested: a full battle in the browser with no errors
- [ ] Combat feel checked on a real GPU by the user

## Milestone 3: economy, cities and ages

- [x] Data: resources, ages, buildings, techs, rosters, civil units
- [x] Contracts: player states, cities, buildings, routes, jobs, economy commands and events
- [x] Gathering, caps, Economy Governor, workers at their spots
- [x] Construction, repair, footprints on the nav grid with path repair
- [x] Training with queues, repeat, rally points; population cap
- [x] Research, ages, line upgrades
- [x] Cities: founding, levels, territory, Auto Farms slots, regions, deposits
- [x] Trade routes and caravans, routeMissing notices; attrition and supply wagons
- [x] Building models per nation and era, sites, age-up wave, territory borders, deposits
- [x] 21 civil unit models with tools and work clips, carts, scouts on light horses
- [x] Economy effects and sounds
- [x] Top bar, governor panel, build menu and placement, building panel, notifications, idle hotkeys
- [x] Play-tested in the browser: farms, woodcutter, library, repeat training, age-up, Town Hall panel; no errors
- [ ] HUD layout and building looks checked by the user on a real screen and GPU

### Found during milestone 3 (for later)
- [x] Ancient and Classical military units (no military can be trained before the Medieval age) (moved into milestone 4)
- [x] Each start needs a forest within 60 m (nearest trees are about 75 m away today) (milestone 7 maps)
- [x] One shared work beat for unit work clips and work sounds (now they drift apart)
- [x] Chimney smoke anchors per type, nation and era from the building kit
- [ ] Buildings sit on unflattened ground; steep spots look half buried
- [ ] Soldiers can stand up to 1 m inside a footprint edge (render could inset walls)
- [ ] Building models build on first use (about 5 ms stall per new type)

## Milestone 4: sieges, forts and capture (plus Ancient to Gunpowder units)

- [x] Contracts: units and weapons data, wall pieces and forts, traps, sim types, commands, events, structures.ts, gates on the nav grid, World wiring, stubs (TECH 23)
- [x] Siege: attack orders on structures, engines, structure damage, structures that shoot, rush guard
- [x] Capture: city square and bar, flips, unrest and shield, capital destroyed, patriots, defeat and victory, rebuild, water access, standalone fort effects
- [x] Forts: Fortify planner and specials, pieces, gates, upgrades, upkeep, border walls, traps, signal chain
- [x] Render: walls, gates and towers per nation and era, damage and rubble, fort ghost, standalone forts, traps
- [x] Render: siege engines and their animations
- [x] Render: 51 new unit models, chariots, sling, throw and crew clips
- [x] Effects and audio for sieges, traps and capture
- [x] UI: city panel (Fortify, Upgrade walls, Traps, Rebuild, capture state), capture bar, attack structures, extras, victory and defeat, notifications
- [x] The economy refuses an age-up past LAST_AGE (Enlightenment) and the UI hides it; oil stays hidden
- [x] Play-tested in the browser: fortify an English capital (38 pieces), siege it with stone throwers, a bombard and rams, capture and destroy a capital, victory overlay; new units and engines drawn; no errors
- [ ] Siege balance checked by the user (a Tight ring had 13 towers on 146 m and shredded a 10-squad army; rams die to tower fire before reaching a gate)

### Found during milestone 4 (for later)
- [ ] Specials (Teikaku, Renkaku, Cataract) almost never qualify around generated capitals: the milestone 7 maps should put cliffs, ridges and rivers near some starts
- [x] Tight rings place many towers (hull corners): consider fewer corner towers or a tower cap per ring
- [x] Pieces show rubble for a moment while their models build (render build budget)
- [x] Combat should use hostile() for teams (milestone 5)
- [ ] Upgraded towers keep their old footprint size (TOWER_SIZE of the new era is not applied)
- [x] Build menu has 16 buttons and 13 letter keys: Supply, Siege and River Fort have no hotkey
- [ ] First clip set bake of pike, axe and partisan units takes 50 to 180 ms (a one-time hitch)
- [ ] Bullets pass over walls at defenders (structures do not stop bullets)

## Batch: milestones 5, 7 and 9 part 1

### Milestone 5: armies, generals, fog of war, alerts
- [x] Contracts: data (armies, fieldworks, vision, alerts), generals and engineers, sim types, World wiring, stubs (TECH 24)
- [x] Armies: making armies, the army brain, every order, labels, paths, retreat, reinforce, doctrines, override
- [x] Generals (aura, skills, death shock), field defenses and cover, engineers, the town bell, teams in combat
- [x] Vision (fog of war) and alerts
- [x] Render: fog, building and unit filtering, attack glow, army paths
- [x] Render: generals, engineers and field defense models
- [x] UI: armies bar and orders, general skills, bell, dig in, alerts settings, hotkeys
- [x] Effects and audio for armies, generals, bells and alerts

### Milestone 7: objectives, events, maps
- [x] Contracts: data (maps, objectives, relics, wonders, events), neutral side, wonder and site buildings, map data, sim types, World wiring, stubs (TECH 26)
- [x] The 4 maps for 2 to 4 players, with a buildable forest at every start and terrain for Fortify specials
- [x] Objectives, events, relics, wonders, relic and wonder victories
- [x] Render: wonders, map sites, objective models, flood water
- [x] UI: objective panel, countdowns, event cards, wonder list, minimap marks

### From the user (after the batch)
- [x] Auto Farms places one farm per click on the next best slot (sim autoFarms, Town Hall button text, tests)

### Milestone 9 part 1: menus and shell
- [x] Contracts: GameOptions with rules and players, settings, menu and music stubs, history (TECH 28)
- [x] Main menu, skirmish setup, settings, in-game menu, surrender
- [x] Active pause and game speed
- [x] Music
- [x] Post-match screen with history graphs
- [x] Play-tested in the browser: menu, skirmish setup, Nile Valley (2 players) and Twin Rivers (4 players, 2 city-states) from the menu, fog of war, a buildable forest at both starts, an army with a general marching with its path and label, pause and 2x speed; no errors. Not yet: music by ear, the post-match screen, Mountain Passes and Golden Basin in the browser

### Found during the batch (for the last round)
- [x] Main gold mine on every map (GDD 12.2); only Golden Basin has gold now, so the gold rush has no mine elsewhere
- [x] Capture square can reach outside a Tight ring (infantry fill the bar from outside the walls)
- [x] Towers bunch where walls bend around fields (Tight rings get many towers). A defense balance pass is still open (post-MVP)
- [x] Engineers dig with work clips at field works (UnitRenderer reads isDigging)
- [x] A 'work' SoldierAction and a 'fieldworkHit' event (render and audio for works)
- [ ] (post-MVP) City-states: a nation of their own on the contract (today wall and building styles come from the city-state site through render only)
- [ ] (post-MVP) Enemy units cut out at the fog edge (no fade); fade needs per-instance alpha
- [ ] (post-MVP) Twin Rivers with 3 players is a triangle (one start behind both rivers)
- [x] Siege engines cannot target field works directly
- [x] Priests ordered to unreachable relics never give up

## Last round: AI, save and load, tutorial, polish

- [x] Contracts: data/ai.ts, sim/ai (AiPlayer, blackboard, economy and military stubs), World recorder and replaying, Expert bonuses, aiMessage and fieldworkHit events, the 'work' action, save and tutorial stubs, Game wiring (TECH 17, 25, 29, 30)
- [x] AI economy (build orders, growth, research, ages, cities, walls, traps, bell, wonders, relics)
- [x] AI military (Strategist, perception, armies, waves, defense, raids, messages) at 4 difficulties and 3 personalities
- [x] Save and load (record, replay, slots, autosave, menus)
- [x] Tutorial (4 guided skirmishes)
- [x] Polish: maps, forts and capture, field works, objectives, render, UI (TECH 30)
- [x] AI against AI soak: no errors, both reach the Medieval age at Normal, attacks happen, determinism
- [x] Play-tested: a match against the AI from the menu (8 and 15 minutes, fast-forwarded in the page), save and load mid-match (same tick, resources, squads, buildings and ages), the Defend tutorial to its gate trap step. Not checked by eye: a full match played by hand to the end, on a real GPU

## Fix round: rare resources and speed

- [x] Rare resources: data, map sites, sim (workRare, bonuses), render, UI (site card, minimap, right click), AI (TECH 31)
- [x] Merchants cost food and timber (no wealth)
- [x] Fortify estimate and time-sliced planner; wall builders take the nearest piece
- [x] No repairs within 45 s of a hit; GameRules.events; attackFieldwork; field work hit alerts; tutorial Back to Menu; speed keys
- [x] Rare sites are Fortify obstacles (no wall piece on a site)
- [x] AI saves up for a ring the military asks for, and falls back to Tight when a nation special is too dear
- [x] Full suite, SOAK AI tests, browser play-test, production build
- [x] Docs: TECH 31.1, 23.6 and 26.7 corrections, change log

### Post-MVP (known)
- [ ] Late ages (milestone 8), rail and trains
- [ ] Load time grows with match length (the record is replayed)
- [ ] Tutorials cannot be saved
- [ ] An AI fortify order can make one tick take 10 to 40 ms
- [ ] PERF tests need a quiet machine to pass
- [ ] Defense balance pass (towers)
- [ ] Fortify menu shows no price while a plan is pending
- [ ] RareRenderer: a ring for the selected site
- [ ] Objective site placement (fitSpot) should check rare sites
- [ ] Code-split the 2.6 MB bundle


## Play-test feedback round 1 (2026-10-24)

- [x] Gathering twice as fast (shorter matches)
- [x] Retreat button: squads run to the nearest city, take 25% less damage, ignore orders until they arrive; the loss-threshold retreat rule is gone
- [x] Always run: the walk and run toggle is gone, every unit moves at run speed
- [x] Compact, icon-first army panel, squad cards and command bar
- [x] Buildings never overlap and never clip into or float over the ground
- [x] Farm layouts with farms side by side, not only the corner pattern
- [x] Town bell: one ring sound on, one release sound off, no loop
- [x] General GUI pass (building panel, armies bar, top bar)
- [x] First Town Hall you found costs no wealth
- [x] Market: buy and sell resources
- [x] Box select: army takes priority over citizens, merchants and priests
- [x] Wall timber costs greatly reduced
- [x] Morale removed from the game
- [x] Attack ground (attack-move) for military squads, and a forgiving right-click attack
- [x] Auto Scout button on scouts (off until the player presses it)
- [x] Shift queues moves (waypoints) and builds (keep placing, queue citizen jobs)
- [x] Military squads heal while they stand still in their own city, out of combat
- [x] Resource deposits (stone, metal, gold, mines) easy to see on the map and minimap
- [x] City arrow fire: slow when empty, stronger and more arrows with each sheltered citizen
- [x] Type-check, full suite (1710 pass), browser play-test (music off in the pane), docs (GDD change log, TECH), backup (.backups/feedback1)

## Play-test feedback round 2 (2026-10-24)

- [x] Trade roads: caravans wear dirt roads between cities (faint trail, full road after 6 trips, fade 2 min when a route goes), drawn on the terrain and minimap (TECH 33, trade roads)
- [x] Broken Town Hall capture: a Town Hall at 10 percent holds there, no repair for 3 min, and a 30 s countdown takes the city (or destroys a capital) for any enemy military within 60 m, paused by defenders in the square, cancelled after 10 s away (TECH 33, broken Town Hall capture)
- [x] The general's rally: rides the front, squads cheer, points the sword, army advances; generals never charge, follow hand-ordered attacks from behind (TECH 33, the general's rally)
- [x] Torches: any enemy building can be attacked, torches do a little damage and set it burning by material; sites and fresh pieces fall in seconds (TECH 33, torches)
- [x] Castle fire: towers, forts and Town Halls shoot more and hit harder (TECH 33, castle fire)
- [x] Leave army: labelled button in the squad bar (TECH 33, Leave Army)
- [x] Armies with no siege burn the gate or wall, and burn a capital's Town Hall (TECH 33, torches)
- [x] Type-check, full suite (1767 pass), browser play-test (rally, hall burn, building burn; no console errors), docs, backup (.backups/feedback2)

## Play-test feedback round 3 (2026-10-24)

- [x] Man the walls: ranged squads on wall tops with Defend City or a right-click, more range and aim, half of ranged hits miss, fall when the piece is razed (TECH 33, Man the walls)
- [x] Castle ditch and moat: Dig ditch round the walls with causeways, slows foot, blocks cavalry and engines, fill to open; Flood moat near water from the Medieval age; AI digs one (TECH 33, castle ditch and moat)
- [x] Ditch look: lower outer bank, flat inner lip, darker cut (first version read as raised logs)
- [x] Type-check, full suite (1791 pass), browser play-test (archers on a palisade with Defend City, a dug ditch; no console errors), docs, backup (.backups/feedback3)
- [ ] Moat seen in the browser (needs a city near water in the Medieval age)
- [x] Towers and artillery aim at men on a wall at ground height; selection rings and health bars are not raised (round 6)

## Play-test feedback round 4 (2026-10-24)

- [x] Distance-based sound for world events (train, build, research); silent across the map
- [x] Idle citizen button at bottom right: count, click cycles through idle citizens
- [x] Army formation moves: melee front, ranged behind, cavalry on the flanks, one pace; breaks on contact
- [x] Balance: archers and siege less range and damage, siege moves faster, cavalry stronger
- [x] City, tower and wall arrow fire weaker
- [x] No ranged kite loop (step back, shoot, step back); no fire while retreating
- [x] Library research queue, more library upgrades, Temple upgrades
- [x] A hero and an elite squad per nation
- [x] Smooth ditch and moat look
- [x] Type-check, full suite (1861 pass), browser play-test (army formation march, idle button cycling, Library queue 3/5, hero war cry with cooldown; no console errors), docs (GDD change log, TECH 34), backup (.backups/feedback4)
- [ ] Hero war cry shares the general's rally sound (no own sound yet)
- [ ] Shinobi name clash: GDD 5.8 also plans a Shinobi scout

## Play-test feedback round 5 (2026-10-24)

- [x] Standalone forts and towers anywhere not in enemy territory
- [x] Merchants to any rare site not in enemy territory
- [x] General's Siege Camp: heal, rest, no attrition
- [x] Castle upgrades: wall to gate and back, bolt and stone throwers on towers, hoardings, iron-bound gate
- [x] Guard animals: mastiffs, lions, hounds
- [x] No sound for finished wall pieces; soft trained sound
- [x] Idle citizen button on the right edge
- [x] Woodcutters fell real trees that grow back
- [x] Miners: pickaxe fixed, work at the rocks, mine beside the deposit
- [x] Recorded music: menu, in game, battle
- [x] Type-check, full suite (1929 pass), browser check (music tracks load and switch to battle, idle button position; no console errors), docs (GDD change log, TECH 35), backup (.backups/feedback5)
- [ ] Not seen in the browser: ballista on a tower, felled trees, miners at the rocks (unit tests only)
- [ ] Old saves with a mine on a deposit refuse on replay
- [ ] Minimap draws stumps as trees; guard pen is a prop a building can overlap
- [ ] Castle upgrade state is not in the save hash

## Play-test feedback round 6 (2026-10-24)

- [x] Woodcutting, mining and farming upgrades by age, bought at the building
- [x] Hoe held blade down
- [x] Houses: small, +5 population, limit by city level
- [x] Scholars: 7 per University, wander and talk, shelter at the University, which shoots back; population-full note on training panels
- [x] Men on walls stand on the wall walk; archers, towers and ladder men can fight them
- [x] Type-check, full suite (1968 pass), browser check (houses and +5 cap each, men on walls by builder), docs (GDD change log, TECH 36), backup (.backups/feedback6)
- [ ] Melee squads outside still pick wall men as targets and gather under the wall
- [ ] Scholar talk clip not seen on the real models in the browser

## Play-test feedback round 7 (2026-10-24)

- [x] Trees grow back fast (sapling 30 to 50 s, full 40 to 70 s later) on any ground they stood on
- [x] Defend City: foot spread on posts around the city, facing out (gates first, then the widest gaps)
- [x] Guards dig in on their own: entrenchments, stakes, pavises; free, built at once; a building clears them
- [x] Type-check, full suite (1969 pass), browser check (6 squads on 4 sides at 24 m, 24 works laid free; 40 felled trees all back in 125 s; no console errors), docs (GDD 10.3, 6, change log), backup (.backups/feedback7)
- [ ] Guards' works in a big city not seen in the browser (only the start city)

## Graphics round (2026-10-27)

- [x] Trade roads: the first caravan lays the road behind it as it goes (from either end), the shader shows only the laid part, the minimap too
- [x] Trade roads were never visible (ribbon faced down and was back-face culled): fixed; fresh trail wider and more solid
- [x] Terrain surface: smooth shading, organic dirt and sand edges, rock slopes, softer map edge
- [x] Water, sky, light, horizon
- [x] Ground cover (grass, flowers, bushes, pebbles), rocks, tree variety
- [x] Type-check, full suite (1972 pass), browser check (trail grows behind the caravan, full road, near, river, strategic views), docs (GDD 6.4 and change log, TECH 37), backup (.backups/graphics1)
- [ ] Frame time on a real GPU not measured (the pane uses a software renderer)
- [ ] The river ends in a bank at the map edge (outer ground rises just above the water)

## Play-test feedback round 8 (2026-10-28)

- [x] Free sound picks for approval (docs/sound-picks.html), sample loader (public/sfx/manifest.json), war cry, death cry, groan, arrow impact hooks
- [x] ChatGPT icon list and prompts (docs/ICON_PROMPTS.md)
- [x] Defend City: spread out and patrol
- [x] Conquer City march speed
- [x] Mountain Passes pathfinding
- [x] 3 open maps (Open Plains, Rolling Hills, Lakelands)
- [x] Ranges by Rise of Nations ratios, shields block arrows, gun and cannon penetration
- [x] Cannon: visible ball, craters, wall and building chunks with physics
- [x] Merchants share taken rare sites; other needless placement refusals relaxed
- [x] Manual commands end standing orders
- [x] Hotkey caps on every command button
- [x] Siege phases: breach, archers behind pavises, charge; defenders sally, archers stay on the walls
- [x] Compact training tiles (AOE4 style) in the building panel only
- [x] Softer ground, AOE4-style autumn trees, layered cliffs
- [x] Rome: full roster, testudo near the general, arrow resistance, one weak cavalry (Equites), models and buildings
- [x] Painted icon loader (src/assets/icons/<category>/<id>.png)
- [x] Type-check, full suite, browser play-test (cannon on a wall, Conquer City to the end, patrol, Open Plains, Mountain Passes crossing, Roman testudo, training tiles), docs (GDD, TECH 38), backup (.backups/feedback8)
- [ ] Sound files: waiting for the user to pick in docs/sound-picks.html
- [x] ChatGPT icons: 512 files in, wired 2026-10-29 (see "Icon wiring")
- [ ] Frame time of the new trees and effects on a real GPU
- [ ] Breaking an unwalled capital Town Hall with 2 stone throwers took about 400 s (slow)
- [ ] Javelins fly as arrows (no javelin projectile look)
- [ ] AI Rome often marches without its only general in age 2, so fewer testudoes

## Play-test round 9 (2026-10-28)

- [x] City healing reaches the whole city limits (territory circle), not only 50 m round the Town Hall
- [x] Priests walk on their own to wounded friends within 45 m; heal time 10 s per wound
- [x] Attack move: nearest enemy, re-picks nearer ones, 50 m leash, no lock-on from the click
- [x] Gunpowder: rank volleys, 12 to 16 s reload, stronger hits, smoke bank, volley sound; gun towers keep the old musket (tower_gun)
- [x] Rome: phalanx renamed testudo (legion march), square block with a shield roof, holds on a march under fire
- [x] Type-check, full suite, browser check (musket smoke bank, legionary testudo)
- [ ] 2 gun squads still lose to 3 bow squads of the same total price (builder note)
- [ ] Volley sound and smoke look not checked on a real GPU or with sound on


## Icon wiring (2026-10-29)

- [x] ChatGPT icons (512 PNGs, art/icon-continuation-20261028) wired into the UI: army orders, stances, formations, doctrines, skills, war cries, squad states (MONO masks), HUD, time controls, menus, nation crests, governor, ages, victory types, objectives, landmarks, relics, rares, minimap markers (tinted canvas), notice cards and alerts, buildings by nation, wonders, age-up tile, unit line badges and role tokens (tinted canvas)
- [x] Helpers in src/ui/iconFiles.ts: iconOr (painted), monoOr (white silhouette tinted by CSS), iconImage (canvas); old SVG stays as fallback
- [x] Painted icons grey out on disabled and locked buttons
- [x] Type-check, full suite (2222 tests), production build, browser check (main menu, skirmish setup, top bar, Town Hall panel, citizen selection, build menu with wonders), backup (.backups/icons); builder notes in docs/icons-notes.md
- [ ] Minimap army marker is now a flag with the number beside it (was a diamond with the number inside): look-and-feel check
- [ ] Dig In button shows the age's field works in a small strip in its corner (there are no per-work buttons): look-and-feel check
- [ ] Not checked by eye: notice card icons, relic strip, objective cards, strategic zoom badges, post-match screen

## Play-test round 10 (2026-10-29)

- [x] Buildings can go on planned farm slots; the farm plan moves round them; farms placed anywhere by hand (builder farms)
- [x] Age-up moved from the Library to the Town Hall (builder townhall)
- [x] Town Hall model grows with city level and changes with age (builder townhall)
- [x] Bell: citizens shelter in the nearest place with room: Town Hall (+5 per city level), forts 20, watch towers 10; sheltered men add arrows (builder shelter)
- [x] Watch tower upgrades: Arrow Slits, then Fire Arrows that can set troops on fire (builder towerfire)
- [x] Families and kids from Houses walk the town and hide in houses; scholars hide in the University (builder families)
- [x] Joining squads sprint to the army and do not slow it; Add / Remove army buttons; priests join armies (builder army)
- [x] Gang-up melee instead of mosh pits; RTS combat research; heal in own city when out of combat, healing buildings speed it up, priests heal slowly in battle and 2x out of it; retreat pin (builder combat)
- [x] Caesar is a full general; general commands hidden without a general; siege and conquer squads fight back when attacked (builder generals)
- [x] AOE4-style trees with leaf cards, better terrain texture, leaf texture prompts (builder foliage)
- [x] Town Hall builds in 120 s (was 240)
- [x] Wall, tower and gate costs halved (WALL_COST_SCALE in src/data/forts.ts)
- [x] Market: buying keeps the price; selling lowers it for a while
- [x] Performance: clip baking worker, faster target scan, nav regions for unreachable goals, army order budget, fort batch (worst tick 112 to 29 ms)
- [x] 10b: balance pass, supply penalty instead of attrition, Forge with shared tiers, 7 shared abilities, 6 uniques per nation, 4 signature buildings
- [x] Type-check, full suite (2540 pass), browser check (Town Hall level 5, families, age-up tile, Forge and Relay Station models, gang-up fight), SAVE_VERSION 4, docs (GDD, TECH 40), backup (.backups/feedback10)
- [x] Attack glow (red tint) is a 6 s warning; again after 30 s quiet (src/data/alerts.ts ATTACK_GLOW)
- [x] Generals x4 toughness, screened by their guards within 25 m, "Guarded" status (builder generalguard, 9 tests)
- [x] WebGL "feedback loop" warnings: the shadow map stayed bound after a frame stopped mid shadow pass; Renderer.ts `releaseTarget` binds the screen again each frame (test releaseTarget)
- [ ] Ability hotkeys: only 0 and Shift + 0 free (user to decide)
- [ ] Not seen on screen: burning men, smoke, fences, Hollow Square, pila throw, signature powers, Forge smiths, AbilityBar
- [ ] Balance numbers of 10b not play-tested in real matches

## Play-test round 11 (2026-10-29)

- [x] Skirmish map preview: terrain, deposits, sites, numbered start spots, built in a worker (builder mappreview)
- [x] Farmers work along the crop rows, never in the hut (builder farmer; browser check, Japan paddy)
- [x] Explored ruins crumble, fade and vanish from map, minimap and picking (builder decay; browser check)
- [x] Bodies rot dark over 150 s, become bone piles for 120 s, then fade; horses too (builder decay; browser check)
- [x] Generals from age 2: the data said age 3 (CAVALRY base), so the tile showed Medieval (builder attackarea)
- [x] Delete button and Delete key, press twice, warning note; buildings collapse over 5 s, no ruin; squads fall (builder delete; browser check)
- [x] Attack Area (U): ground circle, attack everything inside, hold when clear; AI and old saves converted (builder attackarea)
- [x] Easy and Normal AI weaker, first waves small and at about 10 min (builder aieasy)
- [x] Roman title screen: walled level 5 city, Caesar, Legatus and the legion march a loop (builder titlescreen; browser check)
- [x] New logo (war banner, web copy src/assets/branding/nations-reforged-logo-web.webp), main menu centred
- [x] Type-check, full suite, browser check, backup (.backups/feedback11)
- [x] Attack Area for plain squads too (user: "Yes, squads too"): hidden group, not an army; circle icon (browser check: aim circle, ring, march)
- [ ] Squads sent at a building behind walls may stall; squad groups have no status line or order sound
- [ ] Ruin dust shows a faint square edge in the software renderer (check on a real GPU)
- [ ] AI difficulty not play-tested in a real match

## Play-test round 12 (2026-10-29)

- [x] Line upgrades are timed research at the training building (30 to 60 s by age), queue, cancel with refund, AI too (builder lineresearch)
- [x] Caravans trade with allies on their own after Trade Routes (builder caravan)
- [x] Army squads left at home or behind sprint to the army on attack orders; a march fight no longer halts them (builder armyjoin)
- [x] Archers and gunmen walk into range, stop and keep shooting; no back-off from melee their own troops hold; guns reload 8 to 10 s, about 6 shots a minute (builder ranged)
- [x] General aura ring on the ground and "Aura 35 m: n/m in range" in the army panel; skill radius ring on hover (builder generalrange; browser check)
- [x] Cannon balls visible at battle zoom with smoke trails, bigger impacts, men thrown; 3 guns break a gate in about a minute; better gun target choice at a city (builder cannon; browser check of ball and trail)
- [x] Building fire: noise flames, ember bed, dark smoke column, sparks, char and smoulder (builder fire, 2 passes; browser check)
- [x] Capitals are captured, not destroyed: attacks burn the Town Hall to 10 percent, then the city flips and the owner is out (workflow capital, 3 reviewers, 5 fixes)
- [x] SAVE_VERSION 5, GDD (5.4, 6.4, 7.3, 9.4, 13.1, change log), TECH 41, full suite (2686 pass), backup (.backups/feedback12); screenshots in docs/shots-round12
- [ ] Not seen on screen: cannon impact earth and thrown men, ranged squads standing and firing in a real fight, capital capture end to end, caravans on an allied route
- [ ] Fire: a few small flame tongues on the roof still look a little like cones in the software renderer (check on a real GPU)
- [x] Allied trade pays the same as own trade (user decided 2026-10-29)
- [ ] Equal-price gun vs bow balance after the gun changes not tested in real matches; AI wave balance not re-measured
- [x] Codex icons wired and checked: 74 new (38 techs, 13 abilities, Forge and 4 nation Forges, 4 signature buildings and powers, Arrow Slits, Fire Arrows, Nagashino, Bamboo Fences, Out of Supply, Delete, Add to army, army panel heads) plus 51 restyled (art/icon-new-content-20261029, icon-refinement, icon-style-followup); all load in the game, coverage test passes

## Play-test round 13 (2026-10-29)

- [x] Squad HP pool and one hit roll per shot or blow; counter table; generals 4x HP; healing capped to the living men (builder combat)
- [x] Gunmen fire volley after volley and stop walking back and forth: one range measure, line of fire step-aside, stable ranks, brain keeps live attacks (builders engage, scenario field: 6 to 12 volleys a minute, 0 to 1 reversals, 16 of 16 test fights won)
- [x] Focus fire, melee spread across the front, cavalry flank and rear points (builder engage)
- [x] Squads avoid each other as blocks; path reuse and unreachable-goal cache (builder pathing)
- [x] Conquer City: stand-off, towers first, one breach piece, 2.5x siege damage, hit roll on structures, no repair under fire, ladders stay up, ditch fill, column storm; AI Siege storms too (builders conquer, siegetune)
- [x] Borders: founding inside or within 60 m of own land, 120 m spacing; Temple, University, Wonder, ages, Theocracy push borders; stronger border takes contested land; AI follows (builder borders; browser check of the founding ring)
- [x] Squad health bars in the 3D view, strategic badges and squad cards (builder healthui; browser check)
- [x] Dead wound code removed; trap, murder hole and bill hook kills go through the pool (builder cleanup)
- [x] GDD 7.1, 7.6, 9.1, 9.6, 9.7, 9.8, 10.3 and change log; TECH 42; SAVE_VERSION 6
- [x] Round 13c: engines walk round the ring to safe stands, storm when the way in is open (timers gone, 120 s stall cap), rams and ladders commit, brace and archer lines off the gun lanes, ground shooters count as threats. Seeds 21 to 26: stone ring 6 of 6 (504 to 586 s), double army 6 of 6, AI capital 6 of 6, early mudbrick ring 6 of 6 (was 0) (builder siege2)
- [x] Full suite 2764 pass, 0 fail; tsc clean; perf tests pass; backup .backups/feedback13
- [x] Gun setup after a move: cannon 12 s (was 25), bombard 15 s (was 30) (user picked). Seeds 21 to 26, all taken: stone ring 470 to 550 s (was 504 to 586), double army 424 to 485 s, AI capital 277 to 664 s, early mudbrick 754 to 894 s (no gun, unchanged)
- [x] Health bars show only over selected squads (user)
- [ ] Fast rider lap round the ring to spot towers not built; in one seed the ladder never goes up
- [ ] Not seen on screen: Conquer City end to end, cannon splash, canister, ram roof
- [ ] Balance: spears vs cavalry about 1.5 to 3 : 1 (target 2 : 1), yari vs yari long (47 to 65 s)
- [ ] Border forts can still go anywhere on open ground, so a fort far out lets a city follow (user to decide)

## Play-test round 14 (2026-10-30)

- [x] Men attacking a building take spots in rings round all four sides; squads share the rings; walls, gates and towers keep the old block (builder surround; browser check: 8 squads ring the enemy Town Hall)
- [x] Scholars take no population; a building stops at 7 scholars (SCHOLAR.perBuilding), hand and repeat training refused with "Only 7 scholars per University"; AI keeps 7 at each University (builder scholars)
- [x] Desert map: dunes, sandstone mesas, dry wadis, palm oases, scarce wood, gold in the centre, desert region names (builder desert; lead fix: sand, not grass, under gravel and sand patches; browser check)
- [x] Leafy bushes built like the trees: leaf cards, same texture, sway and shading, they cast shadows (builder bushes; browser check)
- [x] Recorded sounds for swords, armour, shields, flesh, bow, arrows, volley (5 whooshes split and layered), musket, cannon, wall hit, charge cry (3.2 s), kill yells, gallop; new battle bed loop under big melees (10 to 45 blows a second near the camera)
- [x] SAVE_VERSION 7; full suite 2791 pass, 0 fail; tsc clean; backup .backups/feedback14
- [ ] No in-game credits screen: CC-BY credits for LiamG_SFX and pfranzen live in public/sfx/CREDITS.txt and docs/SOUND_PICKS.md only
- [ ] England AI finds a city site but never places the Town Hall (seen on Desert and Open Plains seed 44)
- [ ] Old bug: tree branches and flower stems take the leaf and flower colour (instanceColor replace runs before three.js expands color_vertex)
- [ ] Not heard by the user yet: the new sounds in a real fight

## Play-test round 15 (2026-10-30)

- [x] Icons are WebP: 586 files, 11.8 MB to 5.2 MB; PNG sources in art/icons-png; .claude/icons-webp.py converts new ones (builder icons)
- [x] First dev load no longer makes 586 icon module requests (dev-only plugin in vite.config.ts)
- [x] Production queue: big card for the item in progress (icon, name, time left, bar), bigger waiting icons, x to cancel; research time left counts the research bonus (builder icons, review)
- [x] War cry at most once per attack, 1 in 4 attacks, 45 s cooldown (builder warcry)
- [x] Recorded hammer, axe, spade (farms, new) and pickaxe (mines, new) sounds, 16 CC0 files (builder sounds)
- [x] Repair puts out the fire and restores integrity while it burns; douse 0.1 per builder per second (builder repair)
- [x] A big army kills a lone enemy in a few seconds: up to 10 attackers on a lone man or small remnant; Stand Ground and Set Spears men step out and walk back (builder swarm, review fix)
- [x] Adversarial review (45 agents): 9 confirmed findings fixed; SAVE_VERSION 8; full suite 2821 pass, 0 fail; tsc clean; vite build passes
- [ ] Building panel still widens with later queue columns and the first research on a building that also trains (layout choice: pin left or reserve width)
- [ ] Not heard by the user yet: the new work sounds

## Play-test round 16 (2026-11-09)

- [x] Field battles hold lines and spread out, no crowd (builder battleline)
- [x] Conquer City: less waiting, engines and men break walls, hands-off siege (builder siege)
- [x] Japan sword squads: charge-in duel ability (builder samurai)
- [x] Better maps (builder maps)
- [x] Building a city in a tight place (builder citybuild)
- [x] Fortify menu shows prices at once; rings fit tight ground (builder fortify)
- [x] Villager hammer faces the right way: mallet head turned a quarter turn so a flat face lands (lead; pose sheet and browser check)
- [x] Stance buttons stick on an army: the player's chosen stance wins over the brain's (lead, round 16b)
- [x] Armies attack with sense: gather, react on the march, respect towers, break off (builder armybrain, round 16b)
- [x] Battle line in every fight, cavalry wings, re-form, reserves (builder battleline2, round 16b)
- [x] Siege: attacks on the besieging army, trebuchet and idle-gap leftovers (builder siege3, round 16b)
- [x] Gunpowder gun squads worth their price (builder guns, round 16b)
- [x] Mantlet, sapping, ladder-making and suppression models and sounds (builder siegelook, round 16b)
- [x] Conquer City on an open town with a defending army: line at 100 m, weigh, stand to, break off on the trend (builder guard, round 16b)
- [x] Gun squads weighed at their worth; hand attack-move respects towers (builder weigh, round 16b)
- [x] Engines not lost to sallies; Defend City sally loop answered (builder engines, round 16b)
- [x] Type-check, full suite, browser check, GDD, TECH, SAVE_VERSION, backup (.backups/feedback16)

## Play-test round 17 (2026-12-21)

- [x] Nation panel at the top left is one piece with the bar; HUD review with 12 ideas (`docs/HUD_REVIEW.md`)
- [x] Attacks commit and push: no stop on the way, no turning back inside a town, one recall at most, for the capital only
- [x] Computer armies: waves lead by a general, weigh a city before they leave, small raids no longer hold a wave back
- [x] Computer armies go for an enemy wonder or relic countdown
- [x] Siege code: squads turn back 0.48 times each, from 0.82 (some go back to load the guns); two rams at one gate; ladders and mantlets on time
- [x] Scouts, the computer's and the player's Auto Scout, no longer ride back and forth in front of a Free City
- [x] Lost squads (NaN places) and jumping wall men fixed
- [x] Workers, scouts, guards, merchants: fewer orders, no far jobs, no long chases, builders keep away from a storm
- [x] A war move for each of the nine expansion nations (GDD 5.8c)
- [x] A war cry for each of the nine expansion heroes (GDD 5.8d)
- [x] The Last Bell (GDD 7.3)
- [x] Thieves' camps (GDD 12.2)
- [x] Bottom dock fits its content; training queue at the building
- [x] Weird models: three passes over buildings, forts, rares, objectives, mounts and effects
- [x] Ideas for the user: `docs/GAMEPLAY_IDEAS.md`, `docs/PLAYSTYLES.md` and a private page with Yes, Maybe, No
- [x] Thirteen Starts (GDD 15)
- [x] Computer Khmer base, nation techs, Free City treaties, Mongol camp moves
- [x] Attacking armies no longer freeze in front of the enemy (7 of 60 random attacks before, 0 now)
- [x] Field armies under fire: archers step up and shoot back, or a rider squad goes. Open: foot only against archers who keep backing off
- [x] Egyptian guns round an inlet fire at 145 s again
- [x] All 13 nations in full 30-minute computer matches on the final code (9 matches, 2 with a winner); Rome and China in the real game, no errors
- [x] Full tests (3,900), build, GDD, TECH, SAVE_VERSION 12, commit
- [ ] Open: two hard computers rarely finish a match inside 30 minutes (1 of 8)

## Life pass, round 18 (2026-12-26)

- [x] Khmer work elephant hauls logs from real trees to a camp or the hall, with a mark over its head and "+30" at the pile
- [x] Khmer temple: open causeways, stairs on four sides, pilgrims in white, in capitals too
- [x] "+N" where goods are handed in
- [x] First minute of all 13 nations: people in loose groups that talk and stretch, Hastati in front, no bush by the hall, start cards corrected
- [x] Inca llamas carry the shared food; Inca, Mexica and Haudenosaunee caravans on foot; New Fire burns; people in the Elders' circle and the Medicine wing
- [x] Customers, porters, trapper and apothecary for the Byzantines, Kievan Rus and Chinese; envoy's tent for the Persians
- [x] Visiting merchants come from a gate, a wood or the map edge, and inn guests are no longer shot by the player's own hall
- [x] Thieves sit round their fire, walk away when they leave; the prize cart rolls to the hall
- [x] Citizens sent far arrive; groups do not walk back to form up; the computer's wagons, generals and lines go to and fro less
- [x] Orders in a melee work at once; next foe at once after a kill; flashes, dust and a clash along the whole front; a sign for every ability at the click
- [x] Full tests (3,982), build, 8 computer matches with all 13 nations on old and new code, 7 matches and the Last Bell in the real game, frame time as before, SAVE_VERSION 13
- [x] Two squads in one place in computer armies: 320 s in 27 matches (344 before the round); a group's first step after 0.45 s (0.55 before)
- [x] Live animals and people at the Elephant Yard, the Royal Elephant Stables, the Mongol horse stud, the Persian garden and loom, and the rice granaries
- [ ] Open: nobody has listened to the new ability sounds; no online match with two real browsers

## Empires Beyond the Horizon follow-up

- [x] Classify the Supply Wagon as a military support unit in unit lists and filters. Keep its healing and resupply functions.
