# Nations Reforged Game Design Document

This is the single source for **game decisions**: what the game is, how it plays, and why.
How we build it (engine, code, data formats, performance) goes in the separate technical doc.

**Status tags used in this doc**

- **Locked:** decided. Change only on purpose, and note the change in the Change log.
- **Proposed:** a good default that nobody has signed off yet.
- **Open:** a decision we still owe. Listed again in section 20.
- **Future:** not in version 1. Parked in section 21.

---

## Contents

1. Vision and pillars
2. Version 1 scope
3. Look and feel
4. Ages and eras
5. Nations
6. Economy
7. Cities, territory and capture
8. Fortifications
9. Combat
10. Armies and orders
11. Alerts and notifications
12. Map objectives and events
13. Victory and match flow
14. AI opponents
15. Skirmish setup
16. Maps for version 1
17. Single-player comfort
18. Fun factors
19. Rejected ideas
20. Open questions
21. Future ideas
22. Research notes and sources
23. Change log

---

## 1. Vision and pillars

**Pitch:** a 3D real-time strategy game in the spirit of Rise of Nations. You grow a nation from the Ancient age to the Information age, take cities, build castles, and break the enemy capital. The busywork is automated. The big decisions stay yours.

**Pillars**

1. **Command, not clicks.** You decide where to attack, what to build and when to age up. Automation handles the chores. Every auto system has a manual override.
2. **Real history, game feel.** Castles, reload times and move speeds follow real history. Charges and impacts are a bit larger than life.
3. **Battles you can read.** Chance-based combat, but you always see why you won or lost: cover, armour, flanks.
4. **Every age looks and plays different.** Spears to samurai to muskets to bunkers.
5. **Sieges are the main event.** Walls, traps, hot oil, breaches and captures are the heart of the game.

---

## 2. Version 1 scope

**Locked**

- Single player only. Skirmish against AI.
- AI difficulty levels: Easy, Normal, Hard, Expert.
- 3 nations: **Japan**, **Egypt**, **England**.
- 4 maps (section 16).
- 8 ages.
- Land and rivers only. No navy and no air in version 1.

**Not in version 1:** multiplayer, navy, a campaign, weather.

---

## 3. Look and feel

**Locked**

- **Low poly models** for now. Flat shading, clear shapes, a strong colour per nation. Better models can come later without gameplay changes.
- **Animations must be crisp.** This is where the polish goes:
  - Strong key poses: wind-up, hit, follow-through.
  - Hit-stop: a heavy hit freezes both soldiers for 2 to 4 frames.
  - Feet stay planted on slopes.
  - Smooth blends between walk, run and charge.
  - Secondary motion on banners, capes and horse tails.
  - Ragdoll on death, blended from the death pose.
  - Build and rebuild animations with scaffolding. Nothing appears instantly.
- **GUI is simple for the prototype.** Flat panels and clear icons. Every feature works and looks clean and normal. No fancy UI art yet.
- **GUI is compact and icon-first (Locked, 2026-10-24).** Orders, stances and squad commands are small icon buttons with a tooltip (name, hotkey, what it does). Many selected squads show as small tiles, not big cards. Panels never cover the top bar or each other, and banners never sit on top of controls.
- **Buildings sit on the ground (Locked, 2026-10-24).** A building stands on a foundation that meets the terrain on a slope, so nothing floats or sinks. No building overlaps another building or a farm.
- **Resources are easy to see (Locked, 2026-10-24).** Stone, metal and gold deposits stand out from the terrain from the normal camera height and show on the minimap.
- **No weather.**
- **Strategic zoom:** scroll out and units become icons on a war map.

### Unit look (Locked)

- Simple low poly soldiers made of a few solid parts. Cool and easy to read, not detailed. We can improve them later.
- Every unit is easy to spot by its **silhouette**: headgear, weapon, shield and mount. Example: a kabuto helmet with crest, a nemes headdress, a tricorn hat.
- Each age changes the silhouette clearly (longer pikes, new helmets, guns instead of bows).
- **Player colour** shows on banners, sashes and shield faces, so two players of the same nation still look different.
- Nation base colours: Japan red and black, Egypt gold and lapis blue, England red and navy.

---

## 4. Ages and eras

**Locked:** 8 ages, as in Rise of Nations.

**For now (Locked):** the game ends at the **Enlightenment** age. Industrial, Modern and Information come after the MVP (section 21). Enlightenment has no units of its own yet: lines keep their Gunpowder units.

| # | Age | Art era |
|---|---|---|
| 1 | Ancient | Era 1 |
| 2 | Classical | Era 1 |
| 3 | Medieval | Era 2 |
| 4 | Gunpowder | Era 2 |
| 5 | Enlightenment | Era 3 |
| 6 | Industrial | Era 3 |
| 7 | Modern | Era 4 |
| 8 | Information | Era 4 |

**Proposed:** each nation gets 4 art eras of buildings. Ages inside an era change props and details, not whole building sets. This halves the art work.

**Age-up moment (Locked):** a wave sweeps out from your capital. Buildings morph with scaffolding, squads swap to new models.

**Where you age up (round 10):** at any finished Town Hall (was the Library), one age-up at a time.

**Town Hall grows (round 10):** the Town Hall model shows the city level: level 1 a bare hall, 2 outbuildings, 3 a tower or taller keep, 4 a walled front yard with a gate, 5 corner towers with flags. The later age of each era adds gold tips, a nation-colour band and two ornaments at the way in. It changes with a puff of dust and a short scaffold.

**Global unit upgrades (Locked):** one upgrade per unit line, for the whole nation. Age-up can auto-upgrade old units for a small fee.

---

## 5. Nations

**Skirmish** offers Japan, Egypt, England and Rome plus nine [Empires Beyond the Horizon nations](FACTION_CONCEPTS.md#empires-beyond-the-horizon). The original nations have their own trap and fort paths (section 8). The expansion shares art, AI plans and signature mechanics, with its own rosters and bonuses.

Watch out: Egypt and Japan in the Modern ages need a clear look of their own, or they will look like England in other colours. Design these early.

### 5.1 Japan

- **Identity:** hill castles, kill-box gates, discipline.
- **Perks:** rotating volley fire for gunners. Tunnel networks in the Modern ages.
- **AI personality:** raids and harasses.
- **Priest:** Shinto-style monk.

### 5.2 Egypt

- **Identity:** thick mud and sand walls, river power, archers and chariots.
- **Perks:** mudbrick walls build fast and soak up shots. **Water Breach:** Modern-age engineers cut through earth and sand walls fast.
- **AI personality:** builds wonders, grabs relics.
- **Priest:** Egyptian priest.

### 5.3 England

- **Identity:** the strongest castles, layered walls, the longbow.
- **Perks:** more castle upgrade steps in the Medieval age. Longbow range bonus.
- **AI personality:** trades and walls up.
- **Priest:** English priest.

### 5.3a Rome (round 8)

- **Identity:** the legion. Shield walls that shrug off arrows, marching camps and long walls.
- **Perks:** Roman heavy foot form the testudo (legion march: front rank shields forward, outer files shields to the flanks, inner ranks shields overhead) by themselves in battle, but only while their army's general is near (inside his aura, 35 m) or his Inspire holds. Round 9: the name phalanx is kept for a Greek nation. Under missile fire the testudo also holds on a plain march (until no missile has come for 6 s). The testudo blocks 0.99 of arrows from the front, 0.85 from the flank, 0.4 from the rear, braces against charges into the front, and moves at half pace. If the general dies or moves away, the block opens at once. All Roman foot turn 20 percent of the arrows and sling stones that pass their shields, with or without a general. Bullets and cannon still hurt them.
- **Weakness:** one cavalry type in the whole game, Equites: light horse with fewer and weaker riders than any other nation's cavalry. No heavy cavalry, no horse archers.
- **AI personality:** Legion. Methodical, walls up, raids little, pushes with heavy foot and siege. Trains its general early and waits for him before it marches.
- **Generals:** a Roman general in battle stands close behind his heavy foot (about 10 m behind their centre, within about 25 m of every block), and a Roman battle line stands its blocks close together, so one general covers the whole line.
- **Priest:** Pontifex.

### 5.4 How unit lines work (Locked)

- Every nation has the same **unit lines** (jobs). A line upgrades as you age up, like Rise of Nations. The name and the model change with the age.
- **Line upgrades are research (round 12, 2026-10-29):** the upgrade is bought at the building that trains the line and takes time like other research: 30 s for Classical units, 40 s Medieval, 50 s Gunpowder, 60 s later. It sits in that building's research queue and can be cancelled for a full refund. The squads swap when it finishes. A new age upgrades nothing on its own.
- Names marked **\*** are **unique** to that nation: their own look and a small stat edge.
- An empty cell means the line has no unit in that age. For example, there is no siege before the Classical age.
- Stats and costs come in a later balance pass.

| Line | Job |
|---|---|
| Spear | Anti-cavalry melee. Holds the line. |
| Shock | Heavy melee. Breaks infantry. |
| Archers | Ranged foot, before guns |
| Gunpowder | Ranged foot with guns, from the Gunpowder age |
| Light cavalry | Raids, scouting, chasing routed squads. Light vehicles later. |
| Heavy cavalry | The charge. Tanks later. |
| Siege | Breaks walls and gates |
| Artillery | Field guns, from the Gunpowder age |
| Support weapons | Machine guns, anti-tank, missiles |

### 5.5 Japan roster

| Line | Ancient | Classical | Medieval | Gunpowder | Enlightenment | Industrial | Modern | Information |
|---|---|---|---|---|---|---|---|---|
| Spear | Hoko Spearmen | Sakimori Guard | Yari Ashigaru | Nagae Pikemen | | | | |
| Shock | Bronze Swordsmen | Tachi Warriors | Sōhei (warrior monks)\* | Samurai\* | Hatamoto Guard\* | Shinsengumi Blades\* | | |
| Archers | Yumi Hunters | Yumi Archers | Bushi Archers | | | | | |
| Gunpowder | | | | Teppō Ashigaru\* (rotating volley) | Teppō Musketeers | Meiji Riflemen | Imperial Infantry | Defense Infantry |
| Light cavalry | | Kofun Riders | Bushi Horse Archers\* | Kiba Raiders | Bakufu Light Horse | Imperial Cavalry | Armored Car | Recon Vehicle |
| Heavy cavalry | | | Mounted Samurai | Akazonae Cavalry\* (red armour) | Bannermen Cavalry | Imperial Dragoons | Chi-Ha Tank | Hayate Tank |
| Siege | | Ōyumi (great crossbow) | Ishihajiki (stone thrower) | Ōzutsu Bombard | | | | |
| Artillery | | | | Kunikuzushi Cannon\* | Edo Field Gun | Meiji Field Gun | Howitzer Battery | Rocket Battery |
| Support weapons | | | | | | Gatling Crew | Jūki MG Team, Anti-tank Team | Missile Team |

Japan has no horses in the Ancient age. They arrive in the Classical age, as in real history.

### 5.6 Egypt roster

| Line | Ancient | Classical | Medieval | Gunpowder | Enlightenment | Industrial | Modern | Information |
|---|---|---|---|---|---|---|---|---|
| Spear | Menfat Spearmen | Tower-Shield Spearmen | Fatimid Spear Guard | Azab Pikemen | | | | |
| Shock | Khopesh Warriors\* | Medjay\* | Fatimid Guard | Mamluk Foot Guard | Nizam Grenadiers | | | |
| Archers | Nubian Bowmen | Composite Archers | Fatimid Archers | Naffatun\* (fire-pot throwers) | | | | |
| Gunpowder | | | | Tüfekçi Musketeers | Nizam Musketeers | Remington Riflemen | Desert Infantry | Mechanized Infantry |
| Light cavalry | | War Chariots\* | Bedouin Raiders | Bedouin Lancers | Camel Riders\* | Camel Corps\* | Armored Car | Desert Strike Vehicle |
| Heavy cavalry | | Heavy Chariots\* | Mamluk Horse Archers\* | Burji Mamluks\* | Nizam Lancers | Khedival Dragoons | Desert Tank | Ramses Tank |
| Siege | | Siege Ladder Crew (wheeled ladders) | Manjaniq (trebuchet) | Midfa Bombard | | | | |
| Artillery | | | | Mamluk Culverin | Nizam Field Gun | Khedival Battery | Howitzer Battery | Rocket Battery |
| Support weapons | | | | | | Gatling Crew | MG Team, Tank-Hunter Team\* | Missile Team |

Egypt has no cavalry in the Ancient age. Horses and chariots arrive in the Classical age.

### 5.7 England roster

| Line | Ancient | Classical | Medieval | Gunpowder | Enlightenment | Industrial | Modern | Information |
|---|---|---|---|---|---|---|---|---|
| Spear | Briton Spearmen | Fyrd Spearmen | Billmen\* | Pikemen | | | | |
| Shock | Briton Warband | Huscarls | Men-at-Arms | Yeomen of the Guard\* | Grenadier Guards | | | |
| Archers | Briton Slingers\* | Saxon Archers | Longbowmen\* | Tudor Longbowmen\* | | | | |
| Gunpowder | | | | Musketeers | Redcoats, Green Jackets\* (rifle skirmishers) | Line Riflemen | Tommies | Mechanized Infantry |
| Light cavalry | Briton Chariots\* | Saxon Riders | Hobelars | Border Reivers\* (raiders) | Light Dragoons | Hussars | Armored Car | Recon Vehicle |
| Heavy cavalry | | | Knights | Ironsides\* | Heavy Dragoons | Lancers | Landship\* | Lionheart Tank |
| Siege | | Ballista Crew | Trebuchet, Warwolf\* (giant trebuchet, one at a time) | Bombard | | | | |
| Artillery | | | | Saker Cannon | Nine-Pounder Battery | Armstrong Gun | Twenty-Five Pounder | Rocket Battery |
| Support weapons | | | | | | Maxim Team | Vickers MG Team, Anti-tank Team | Missile Team |

England keeps longbows into the Gunpowder age, as in real Tudor history.

### 5.7a Rome roster (round 8)

| Line | Ancient | Classical | Medieval | Gunpowder | Enlightenment |
|---|---|---|---|---|---|
| Spear | Hastati | Triarii\* | Skoutatoi | Menavlatoi\* (heavy pike) | |
| Shock | Principes | Legionaries\* | Palatini | Varangian Guard\* (axe) | |
| Archers | Velites (javelins) | Sagittarii | Toxotai | | |
| Gunpowder | | | | Byzantine Handgunners | |
| Light cavalry | | Equites (the only cavalry, no upgrade) | | | |
| Heavy cavalry | | | | | |
| Siege | | Scorpio | Onager | Byzantine Bombard | |
| Artillery | | | | Byzantine Culverin | |

Every Roman foot unit carries a large shield (the scutum, later the oval shield), except the missile troops. Support: Legatus (general), Fabri\* (engineers, with shields), Battering Ram, Molossian Hounds (kennel). Elite squad: Praetorian Guard. Hero: Julius Caesar ("Veni, Vidi, Vici": a short burst of speed and spared deaths for the men near him).

### 5.8 Support units (all nations)

| Unit | Japan | Egypt | England | Job |
|---|---|---|---|---|
| Citizen | Hyakushō | Fellah | Villager | Gathers, builds, repairs |
| Scout | Scout, then Shinobi\* (Medieval on) | Desert Guide | Outrider | Explores, finds ruins, spots traps |
| Priest | Kannushi (shrine priest) | Priest of Amun, then Temple Keeper (Medieval on) | Druid\*, then Priest (Classical on) | Carries artifacts, heals |
| General | Taishō | Commander | General | Leads an army, unlocks smart orders |
| Engineer | Kanahori Sappers\* (miners) | Engineers, Water Breach\* in Modern | Sappers | Disarms traps, digs in |
| Supply | Konidaba (baggage train) | Supply Caravan | Supply Wagon | Supply, healing, stops attrition. A truck from the Industrial age. |
| Ram | Battering Ram | Battering Ram | Battering Ram | Breaks gates. Classical to Gunpowder. |
| Merchant | Merchant | Merchant | Merchant | Holds rare resources |
| Trade | Caravan, then Train | Caravan, then Train | Caravan, then Train | Trade lines between cities |
| Hero (Medieval, Stable) | Minamoto no Yoshitsune | Saladin | Richard the Lionheart | One alive at a time. Aura: near squads shrug off 10% of hits. War cry (15 s, 90 s cooldown) speeds and toughens near squads. Retrain 120 s after he falls. |

**Elite squads (round 4):** Japan **Iga Shinobi** (Barracks, Medieval to Enlightenment; fast, hidden until close), Egypt **Kushite Archers** (Barracks, Classical to Gunpowder), England **Knights Templar** (Stable, Medieval to Gunpowder; tough heavy cavalry).

### 5.8a Nation identity, uniques and signature buildings (round 10b)

Design detail and numbers: `docs/IDEAS_round10.md` and `docs/feedback10-notes.md`. Each nation has a clear strength:

- **England: defensive structures.** Murder Holes, Longbow Palings, Network of Castles, Bill Hooks, Warwolf Siege Train, Hollow Square. Signature building: **Royal Keep** (shoots like a fort, 30 shelter, +25 percent integrity and 2x repair for the city's defences; power **Beacon Fires**: every 180 s, towers and forts shoot 1.5x as fast for 30 s).
- **Rome: powerful infantry.** Viae, Pila, Castra Aestiva, Cohort Drill, Marian Reforms (+2 men per foot squad, half the out-of-supply penalty), Theodosian Walls. Signature: **Castra Praetoria** (infantry trains 30 percent faster, more skill; power **Legion Muster**: every 240 s, 200 food and 200 wealth, 2 rank 2 squads march out).
- **Japan: fast.** Hayagake (foot run and charge +8 percent), Bushido, Metsubushi, Yabusame, Umadome Fences, Nagashino Volley. Signature: **Hayauma Relay Station** (+10 percent speed on own land and roads; power **Swift Relay**: every 180 s, armies march 20 percent faster for 25 s with scout vision).
  - **Kirikomi (round 16, free with the nation, no tech):** Japan's sword squads (Bronze Swordsmen, Tachi Warriors, Sohei, Samurai and later; not the Iga Shinobi) carry no shield, so they do not hold a shield wall. On the button, with an enemy within 35 m, they break ranks (about 2.2 m between men), run in with the sword raised (charge burst +1.5 m/s) and fight man against man for 20 s: +0.05 melee skill and a first blow of 1.3 times damage. The cost: shields count as none, spears and pikes hit them 1.5 times as hard, braced spears can kill or floor the men who run onto them, cavalry charges kill 1.5 times as many, and every man is tired (+0.25 fatigue) when it ends. Cooldown 60 s. The AI casts it only at foot without spears.
- **Egypt: resourcefulness and chariots.** Nile Granaries, Chariot Runners, Ta-Seti Bowmen (Arrow Storm), Furusiyya, Naft Fire, Desert Heat. Signature: **Royal Stables** (chariots train faster and cost 15 percent less, caps +5 percent; power **Nile Inundation**: every 300 s, farms near water make double food for 60 s and each city gets a gift by level).
- Signature buildings come in the Medieval age, one per player.

### 5.8b The Forge and unit abilities (round 10b)

- **Forge:** a city building from the Classical age (9 x 8 m, 150 timber, 50 stone, one per city). Shared upgrade tiers for melee weapons, foot armour, ranged, cavalry and gunners, and a second row of the nation's own Forge upgrades. Two smiths work it (free figures, not citizens). Ballistics moved here; Husbandry moved to the Stable.
- **Abilities:** squad buttons beside the stances, with cooldowns and an auto-cast toggle (off for you, on for the AI): Set Spears, Charge!, Plant Stakes, Hold Volley, Scatter, Wheel Away, Incendiary Shot, plus the nation abilities above.
  - **Round 16:** Kirikomi joins the list (Japan, 5.8a). Hold Volley is best against cavalry: guns now fire a closing volley at charging foot on their own (9.7).
- **Balance (round 10b):** gun squads cost 120 and reach 39 m; stone throwers do 250 to buildings, trebuchets 400 (walls unchanged); research tracks sit on ages 1, 2, 4 and 5; testudo blocks 0.97 of arrows from the front and 0.75 from the flank; spears on foot lose 0.2 hit chance against foot soldiers; Naffatun are an extra Egypt unit and the archer line stays on bows; horse archers stay trainable after their line upgrade.

### 5.8c War moves of the nine expansion nations (round 17)

Each expansion nation has one move nobody else has. The first time you use one, a card says what it does. The first time one is used on you, a card says what stops it. The computer uses them too. Numbers: `src/data/horizonWar.ts`.

| Nation | Move | Who | What it does | What stops it |
|---|---|---|---|---|
| Mongols | Feigned Retreat | Riders | They run 40 m, then turn. Whoever chased is out of order for 8 s and the charge kills more | Do not chase; spears that stand still |
| Mexica | Death Whistle | Shock foot | Enemies within 25 m shoot and fight worse for 8 s, and the squad charges faster | Spread out; shoot them first |
| Khmer | Stampede | Elephants and lancers | They run straight through a line and tread men down; enemy horses near them shy | Set spears, stakes; hit them while tired |
| Byzantines | Greek Fire | Spears | A 12 m jet that burns men, engines, gates and wooden works | Stay farther off; fight in water |
| Haudenosaunee | Ambush (always on) | Foot | Foot who stand still among trees are hidden, and the first strike hits much harder | Scout the woods, go round, cut the trees |
| Chinese | Rocket Swarm | Archers, crossbows | Rocket arrows over a wide patch: poor aim, heavy suppression, sets wood alight | Loose order; riders |
| Persians | Undying (always on) | Shock foot | Out of a fight, new men fill the ranks for a little food; the Immortals fastest | Finish the squad in one fight |
| Kievan Rus | Walking Walls | Archers, gunners | Big wooden shields stop more than half the arrows and bullets from the front; slow | Flank, charge, cannon |
| Inca | Rolling Stones, and hill feet (always on) | Spears, archers; foot | Boulders roll down on men below. Foot do not slow on slopes and fight better from above | Fight them on flat ground |

### 5.8d War cries of the nine expansion heroes (round 17)

Each of the nine newer heroes has a war cry of their own. The first four (Yoshitsune, Saladin, Lionheart, Caesar) keep theirs. A cry that would reach nobody is refused and stays ready. Numbers: `src/data/heroes.ts`.

| Hero | What the cry does | What stops it |
|---|---|---|
| Pachacuti (Inca) | For 15 s flat ground counts as high ground for his foot within 18 m, and Rolling Stones need no slope | Stay out of reach until it ends |
| Itzcoatl (Mexica) | For 15 s each enemy squad that falls within 35 m pays one prestige | Pull weak squads back |
| Börte (Mongols) | Riders within 40 m are rested and can use Feigned Retreat again now | Do not chase the second time either |
| Jigonhsasee (Haudenosaunee) | For 6 s nobody within 30 m strikes, friend or enemy | Shoot from outside the circle, or wait |
| Jayavarman (Khmer) | Squads within 16 m get a quarter of their health back at once | Finish hurt squads before he comes |
| Theodora (Byzantines) | For 15 s squads within 25 m take half damage and cannot retreat | Step back and wait |
| Olga (Kievan Rus) | Burning birds set the three nearest enemy buildings within 70 m on fire | Builders and farmers put the fire out |
| Wu Zetian (Chinese) | The squad in training at her nearest Barracks is ready now | Burn the Barracks |
| Cyrus (Persians) | One enemy squad within 30 m with four men or fewer, at half strength or less, joins him | Pull beaten squads out |

### 5.9 Wonders (Proposed)

Each nation has one wonder per art era, plus one **Great Wonder** that counts for Wonder victory (section 13.2). The Great Wonder can be built from the Medieval age. Bonus numbers come in the balance pass.

| Nation | Era 1 | Era 2 | Era 3 | Era 4 | Great Wonder |
|---|---|---|---|---|---|
| Japan | Great Shrine (melee skill) | Great Buddha Hall (research) | Dejima Trade Post (trade wealth) | Bullet Train Terminal (rail speed) | White Heron Castle |
| Egypt | Lighthouse of Alexandria (vision) | Karnak Temple (priests, artifacts) | Suez Canal (trade) | Aswan High Dam (food) | Great Pyramid |
| England | Stonehenge (cheaper age-ups) | Tower of London (city defense) | Crystal Palace (research) | Bletchley Park (shows enemy army orders) | Palace of Westminster |

---

## 6. Economy

### 6.1 Resources

**Locked:** Food, Timber, Stone, Metal, Wealth, Knowledge, Oil (from the Industrial age).

- **Stone** is quarried. It pays for stone walls, towers, castles and other stone buildings. Wood walls cost Timber.

### 6.2 Citizens and jobs (Locked)

- **Economy Governor:** set a focus (Boom, Military, Balanced, or custom sliders). Gatherers switch jobs to match the target percentages as space allows. Idle citizens build and repair first. Direct work orders take priority.
- **Auto Farms:** a button in the Town Hall menu. Each click places **one** farm on the next best slot of the city's tidy layout, so the player decides how many farms to build.
- **Farms anywhere (round 10):** a building may go on a planned farm slot that has no farm yet; only that slot moves to the next free ground in the city. In build mode a farm snaps to a slot when you hold it over one, and otherwise goes where you put it in your territory (it takes over the city's nearest free slot, so the city level still caps the farm count). The AI keeps its tidy rows.
- **Farm layout (Locked, 2026-10-24):** the tidy layout puts farms side by side in rows as well as at the corners, and it changes from city to city with the ground.
- **Gather rates (Locked, 2026-10-24):** doubled, and the gather caps doubled with them (240 a minute base, +80 per city level), so matches are shorter.
- Mines and farms are part of the city district. They rebuild from a queue when raided.

### 6.3 Rare resources (Locked)

Works like Rise of Nations: you click a merchant and place it on the resource.

- **Kinds (Proposed):** Wild Horses (cavalry trains 10 percent faster), Spices (+5 percent food), Silk (+10 percent trade income), Gems (+10 percent wealth cap), Wine (soldiers fight a little better in melee), Salt (+5 percent on every gather cap). Each kind's bonus counts once while you work at least one.
- A merchant earns 72 wealth a minute (doubled 2026-10-24) on a rare resource. Up to 4 merchants of any side can share one site (round 8): the site makes more with each merchant and the pay is split, so 72 for one, 45 each for two, 36 for three, 31.5 for four. In enemy territory a merchant earns half. This is the steady wealth source of the early game.
- Every start has one rare resource in its first territory; more lie further out and in the middle of the map.

**Trees and mines (round 5):** woodcutters cut real trees near their camp (60 to 100 timber each). An empty tree falls and leaves a stump, which grows back fast: a sapling after 30 to 50 seconds, a full tree 40 to 70 seconds later, on any ground a tree stood on (only a building or a unit on the stump holds it back). The map never runs out of trees. Mines are built beside a deposit (edge within 12 m, not on the rocks), and miners work at the rocks. Merchants can work any rare site (round 8: shared, half pay in enemy territory).

**Gather upgrades (round 6):** bought at the Woodcutter Camp, Mine or Farm, each step +20 percent gather rate for all buildings of that kind (stacks with Wheelbarrow and Shaft Mining). Woodcutting: Iron Axes (age 2), Crosscut Saws (3), Sawmill (4). Mining: Iron Picks (2), Ore Carts (3), Blasting Powder (4). Farming: Ox Plough (2), Crop Rotation (3), Seed Drill (4).

**Houses (round 6):** small (5 x 4 m), 40 timber, 20 s. Each finished House adds +5 to the population cap, up to 4, 4, 5, 6, 8 or 10 houses per city by city level 0 to 5. Houses do not raise the city level.

**Families (round 10):** each House has a family: 1 adult and 1 to 2 kids. Adults visit the town square and market and stop to chat. Children take occasional trips near home and the square or follow a parent. They are not units (no population, no orders). An enemy within 35 m, the bell, or a death nearby sends them into their house (else another house, then the Town Hall); they come out after 10 s of calm. Enemies can kill them; a dead one comes back after 90 s if the house stands.

**Scholars (round 6):** up to 7 per University. (Round 14: they take no population; a University stops training at 7 of its own, queued ones included, and trains again when one dies.) (Round 10: they see fast enemies sooner, the larger of 35 m and the enemy's speed x 10 s, one warns the rest, and they go in at any side of the University.) They walk round their city, read and talk in small groups, and gather knowledge while alive in the city. When enemies come near, the bell rings or they are hurt, they run to the University and shelter; while they are inside it shoots arrows (1 every 4 s, plus 1 per 3 scholars, 50 m).

### 6.4 Trade (Locked)

- Caravans make trade lines between your cities by themselves.
- **Allied trade (round 12, 2026-10-29):** after Trade Routes (first Commerce research) each Market also gets routes to the 2 nearest allied cities, and idle or new caravans take an allied route first, spread over the allied cities. Pay is the same as own routes. A hand order takes a caravan off its route for 20 s.
- New cities join the network.
- **Route alert:** a corner notification says when a route has no caravan and which region it is in. Click it to jump there.
- **Market (Locked, 2026-10-24):** buy and sell Food, Timber, Stone and Metal for Wealth, like Rise of Nations. Buying does not change the price. Each sell lowers that price for a while, and it drifts back over time (round 10, was: each buy raised it). This is how you get Wealth early without trade.
  - Lots of 100. Base buy prices: Food 80, Timber 80, Stone 100, Metal 100 Wealth. Selling pays 25 percent less than buying. Each lot moves the price 5 percent; prices drift 15 percent of the way back each minute. Each player has their own prices. Shift trades 5 lots.
  - The AI trades too, from Normal difficulty up, at most one lot every 10 seconds.
- **Trade roads (Locked, 2026-10-24; updated 2026-10-27):** like Rise of Nations, each trade route shows a dirt road along the caravan's path. The first caravan lays it as it goes: the trail grows behind the cart from the Market (or from the far end, if it sets off from there). Then it wears in with every trip, to a full road after about 6 trips. Caravans walk the same road every trip. A road whose route is gone fades out over about 2 minutes. Roads show on the minimap.
- **Rail:** after the Railways research, build crews lay track along the old caravan routes. Trains replace caravans, earn more wealth and can carry squads between your stations. The enemy can sabotage track. Repair is one click.

### 6.5 Research (Locked)

- Research is **manual**, with a queue of up to 5 items per Library or Temple, paid when queued (full refund on cancel). A queued level opens the next level of its track.
- Library tracks as in Rise of Nations: Military, Civic, Commerce, Science.
- **Library upgrades** (one-off): Wheelbarrow, Masonry, Husbandry, Herbal Medicine, Shaft Mining, Architecture, Ballistics, Guilds, Conscription, Hoardings, Sanitation.
- **Temple upgrades:** Fervor, Illumination, Benediction, Theocracy, Reliquary (priest speed, healing, heal reach, training, relic income).
- **Gather caps:** caps rise as a city levels up. Commerce research gives an extra boost on top.

### 6.6 Production (Locked)

- **Right-click a military building** to auto-queue (repeat) units.
- **Right-click the university** to auto-create scholars.
- Rally new units to an army.

### 6.7 City focus (Proposed)

Production, Trade, Research, Fortress. Each one changes what the city builds on its own.

---

### 6.8 Work you can see (Locked, round 18)

Everything that earns or helps must show who does it, where, and how much. The user's words: a thing that only stands there makes no sense.

- **The number:** "+30" with the icon of the goods rises where they are handed in. Only the owner sees it, and it hides on the war map.
- **The Khmer work elephant** pulls a log out of a real tree, lifts it on its tusks, carries it and lays it on a pile. It needs no order. No mark hangs over its head: the log on its tusks says it. Send it to a camp or a wood and it stays there. Send it to a farm and it carries sheaves of grain to the Town Hall, 30 food a trip. Every Khmer city comes with one, also a captured one. When it is lost, that city's Town Hall raises another (100 food, 50 timber, 30 s), one per city. It goes home when enemies are near its way.
- **The Khmer Temple Mountain:** its causeways are open, and pilgrims in white walk between the courtyards, the houses and the sanctuary, in capitals too. They stay away in danger, and so does their wealth.
- **Khmer Elephant Yard and Royal Elephant Stables:** a mahout leads the war elephant round the ground, the other eats and a keeper feeds it. The war elephant rears and stamps while Elephant Guard trains. In the Yard, Raise elephants adds a calf.
- **Khmer rice granaries:** carriers fetch rice from the nearest worked farm, and the extra food of the granaries shows as "+N" at their door. It is the same 15 percent as before, paid once.
- **Mongol stud farm:** the pen shows the horses in stock (up to three). A herder trots a young one on a long rope while the stud breeds. A new horse walks out of the tent, a sold one walks in.
- **Persians:** a gardener waters the Paradise Garden and people sit by its water, a weaver works at the carpet loom and takes a carpet to the inn as a caravan comes in, and guests of the inn look at the mint and the horse market.
- **Inca:** Redistribute gives a quarter of the store at once and llamas bring the rest to the hall. Share reserves and a one-city Llama exchange walk too, and an enemy can catch the llama.
- **No wheels** for the caravans of the Inca (a llama and its driver), the Mexica and the Haudenosaunee (a bearer with a pack).
- **Mexica:** New Fire burns on the pyramid for 30 seconds.
- **Haudenosaunee:** two elders talk in the Elders' circle, and a healer works in the Medicine wing.
- **Byzantines, Kievan Rus and Chinese:** customers walk to the shops and the Gate Fair, the trapper goes round his traps, porters bring goods to the hall, and the apothecary walks out to the wounded.
- **Merchants from elsewhere** come out of a Free City's gate, a wood or the map edge, and go back there. They do not scout for you, take no orders from you, and you see them only where you have sight.
- **The Trapper's Lodge** lives on standing trees, so the Governor sends nobody there to cut them.

## 7. Cities, territory and capture

### 7.1 Territory (Locked)

- Cities push borders.
- **Border growth (round 13, Rise of Nations style):** a city's border radius is its level radius (70 to 110 m) plus: Temple +20 m, University +10 m, a finished Wonder +30 m (for the city it stands in), +5 m for each age past the first (all cities), Theocracy +15 m (all cities), Civic 2 and Civic 4 +10 m each. Border forts still claim 50 m of unclaimed land.
- **Contested land (round 13):** where two cities' borders overlap, a cell goes to the city with the larger radius minus distance; a tie keeps the current owner. So a Temple can push an enemy border back. Nothing is destroyed when land changes hands.
- **Out of supply (round 10b, replaces attrition):** a military squad in enemy or unowned land with no supply for 20 s fights worse until supplied again: melee skill -0.06, hit chance -15 percent, fatigue 30 percent faster. Nobody dies of it. Military 3 halves the penalty. The squad tile shows "Out of supply".
- Supply comes from cities, forts, depots and supply wagons. Wagons assigned to an army follow it.
- UI shows supply range in green and out-of-supply land in red (overlay not built yet).

### 7.2 A city is one target (Locked)

You capture the city as a whole, not each building. Defense structures (walls, towers, gates) can be razed. The owner rebuilds them with one click. Rebuilds take build time and show an animation.

**Burning (Locked, 2026-10-24)**

Foot soldiers and riders throw torches at enemy buildings, including walls, towers, gates, forts and the Town Hall. Each torch does a little damage and feeds the fire. Small fires die out on their own. Once the fire takes hold, a farm, house or other ordinary building can burn to the ground after the attackers leave. Wood burns faster than stone and brick. A construction site can fall in seconds.

Send citizens to repair a damaged building. They put out the fire even while repairs have to wait. Farmers already in the field pause their harvest to fight the fire once the attack lets up. If a building burns down, its owner can rebuild on the foundation.

### 7.3 Capture flow (Locked)

1. **Breach.** Siege brings down walls, gates or towers. These have an integrity bar.
2. **Clear.** Kill or rout the defending squads.
3. **Hold the centre.** Infantry stand in the city square and a capture bar fills. Defenders in the square stop it.
4. **Captured.** The city flips. Razed parts stay as foundations. The new owner can rebuild them with one click.

**Break the Town Hall (Locked, 2026-10-24).** A second way in, with no general needed:

1. Bring the city's Town Hall down to **10 percent** of its integrity (siege or torches). It is now **broken**. Damage can't take it lower.
2. The owner can't repair a broken Town Hall for **3 minutes**.
3. A **30 second countdown** starts for the attacker. It runs while the attacker has any soldier within 60 m of the Town Hall. It pauses while defenders stand in the square and no attacker does. If the attacker has nobody near for 10 seconds, it is cancelled.
4. At 0 the city is yours. A capital is captured the same way (section 13, round 12; it was destroyed before).

**The Last Bell (round 17).** While the countdown runs at your **capital**, one big button lights up (F2). It works **once a match**. Each nation has its own last stand, the computer uses it too, and the attacker gets a card. Aim: it saves the capital about one time in four. Numbers: `src/data/lastBell.ts`.

| Nation | The bell |
|---|---|
| Japan | Seven master swordsmen step out of the hall |
| Egypt | Mud round the hall for 30 s: enemies wade at half speed and the countdown slows |
| England | Every citizen in town takes a longbow for one minute |
| Rome | The countdown goes back up to 60 s |
| Inca | Stones roll down from the hall on all sides, three times |
| Mexica | Farmers come as Eagle Warriors, in any age, even after a Final Levy |
| Mongols | The town is lost, and the Great Tent is on its wagon. Get it 150 m away within 120 s and you fight on |
| Haudenosaunee | All foot near the hall vanish, then strike from hiding |
| Khmer | Four riderless elephants run out through everybody, friends too |
| Byzantines | Greek Fire burns round the hall for 20 s |
| Kievan Rus | Each other town sends a militia squad at a run |
| Chinese | The gates open, a man plays music, and the countdown stops for 25 s |
| Persians | Every shock squad is back to full strength, and at least two stand at the hall |

The **capital** is different: see section 13.

### 7.4 Anti ping-pong (Locked)

- A newly captured city gets about 2 minutes of **unrest** (low output) and a **capture shield** (it can't be retaken during that time).
- **Comeback help stays mild.** Patriot defenders spawn when you lose a city, but only once per city per age.

### 7.5 Town bell (Locked)

Manual. You ring it yourself. The game warns you about attacks (section 11).

- **Shelters (round 10):** citizens run to the nearest place that still has room, counting men already running there: the Town Hall (20 + 5 per city level), a Watch Fort (10) or another fort (20) within 110 m of the Town Hall. Every 5 sheltered citizens add one arrow to that building's volley, so a Watch Fort with men inside shoots even without upgrades.
- **Sound (Locked, 2026-10-24):** one bell sound when you ring it and one all-clear sound when you release it. No looping bell.
- **City fire (Locked, 2026-10-24):** a city shoots arrows at enemies nearby. Empty, it shoots 1 arrow every 3 seconds. Every 5 sheltered citizens add one arrow to each volley, so a full shelter of 20 shoots 5 (round 4, was every 4). A capital shoots 3 times as many in the first 8 minutes. Arrows fly as a quick burst from across the roof.

### 7.6 New cities (Locked)

The first Town Hall you found after your capital costs no Wealth (its Timber and Stone stay). Later ones cost Wealth as normal. Captured cities don't count.

**Where (round 13):** a new Town Hall must stand inside your own land (city or border fort land) or at most 60 m past its edge, and at least 120 m from any other city (was 140 m, with no distance limit). Grow your borders or build a border fort to reach farther spots.

**Tight places (round 16):** buildings may stand 0.5 m apart as long as a walking lane stays open (the game refuses with "Leaves no way in", "Would block the way" or "Would shut in a building"). Slopes up to 26 degrees are terraced, not refused. Grown trees under a footprint are cut when the building is placed. A refused ghost snaps to a valid spot within 6 m, turned a quarter if needed. Farms try a looser second layout for odd shapes. Founding a Town Hall follows the same rules, and so does the AI.

---

## 8. Fortifications

### 8.1 Rules (Locked)

- **Not every city has walls.** A new city starts open.
- Walls cost resources (Timber for wood, Stone for stone) and take build time. Timber prices for walls, towers and gates were cut to a third on 2026-10-24. On 2026-10-29 all wall, tower and gate costs were halved again (round 10).
- Each city has a **Fortification Level**. You upgrade it step by step: palisade, stone, towers, gatehouse, moat. Your age decides which steps you can take.
- Walls and towers cost a small **upkeep** in wealth per minute.
- **Old walls get weak.** From the Gunpowder age, tall stone walls take extra cannon damage. You must convert them to the new style.
- **Wall limit:** based on city size, so you can't wall the whole map.
- Damaged parts repair after the fight. Razed parts rebuild with one click.
- **Castle fire.** City towers start unarmed. Choose **Fortify → Upgrade walls** to equip them. Bows fire 4 arrows every 6 seconds through Medieval. The Gunpowder Age unlocks a separate purchase of guns that fire 3 shots every 8 seconds. Enlightenment batteries fire every 20 seconds, with guns on nearby towers. Soldiers posted on walls and mounted engines fire independently. The Chinese Great Wall includes its own beacon crews.
- **Watch Fort upgrades (round 10):** Arrow Slits (Ancient, 60 timber + 30 stone, 20 s): it shoots 2 tower arrows every 6 s. Fire Arrows (Medieval, needs Arrow Slits, 60 timber + 30 metal, 25 s): its arrows burn. A man hit and not killed catches fire 20 percent of the time: he burns 5 s with a 30 percent chance of a wound each second (about half die) and may light a squad mate next to him (8 percent a second). Water puts him out.
- **Man the walls (Locked, 2026-10-24):** archers, crossbows and gunners can stand on their city's wall pieces (not towers or gates). An army with Defend City sends its ranged squads up, to the side where enemies are seen first, and keeps its melee at the gates and square. You can also right-click your own wall with ranged squads selected. Climbing up takes 2 seconds. Up there they shoot 4 percent farther per meter of wall height (at most 20 percent farther, round 4), and half the arrows and bullets that would hit them miss (crenellations). Enemies on the ground can't reach them in melee; only enemies who come over by ladder, or are already inside the walls, can. Any new order brings them down. If the piece under them is razed they fall: about 1 in 5 is wounded and 1 in 20 dies.
- **Castle ditch and moat (Locked, 2026-10-24):** a city with walls can **Dig ditch** (Town Hall panel, any age, Wealth 0.5 per meter). Builders dig a 4 m wide, 2 m deep trench 6 to 10 m outside the walls, with an 8 m causeway left in front of each gate. Foot soldiers can cross it at 35 percent speed and prefer the causeways. Cavalry, chariots, carts, rams, ladders, siege engines and guns can't cross: they must use a causeway. Arrows fly over it. Enemy foot can fill a piece (it can't be burned), and a filled piece is open to everyone until the owner rebuilds it. From the Medieval age, a ditch within 40 m of river or lake water can be **flooded into a moat** (Stone 100, 30 seconds). A moat stops foot soldiers too, and takes 3 times as long to fill. The AI digs a ditch round its finished walls from the Medieval age and floods it when it can.

### 8.2 The Fortify menu (Locked)

Select a city and open **Fortify**. You get:

- **Tight:** a close ring around the buildings.
- **Roomy:** a wider ring with space to grow.
- **Special:** 0, 1 or more nation-specific layouts. **Not every nation has one, and some have more than one.** A special only lights up when the terrain fits.

Each choice shows a ghost preview with the full cost before you confirm. Workers build gates and towers first, then wall pieces.

**Round 16:** every price is on screen in the same frame as the click: the plans are made in the background while the Town Hall is selected. The price shown is the price paid; if the city changed in between, the menu shows the new price and charges nothing. Rings stop at a cliff, deep water or the map edge and are pulled in where a full ring finds no room. A gate goes only where it joins the city to open ground. An option with no room says why ("Needs a ridge", "No open ground for a gate").

### 8.3 Tight vs Roomy (Locked)

| | Tight | Roomy |
|---|---|---|
| Cost | About 60% of Roomy | Full price |
| Build time | Fast | Slow |
| Towers | More per metre. Dense crossfire. | Spread out. Thinner defense per metre. |
| Space inside | None. New buildings go outside. | Room for 4 to 6 more buildings |
| Muster yard | No | Yes. Squads reinforce faster inside. |
| Against cannons | Bad. Packed buildings, one shell hits more. | Better. Damage spreads out. |
| Against raids | Very good | Good |
| Gates | 1 to 2 | 3 to 4 |
| Layers | 1 ring | Can add an inner keep ring |

**Expand Tight into Roomy (Locked):** pay the difference. The old wall stays and becomes the **inner ring**, the way real towns grew outward.

### 8.4 Japan forts

Based on the 3 Japanese castle layouts (nawabari): **rinkaku** (rings around a central keep), **renkaku** (enclosures side by side in a line) and **teikaku** (the keep backs onto a cliff or river and enclosures step out in front).

| Era | Tight | Roomy |
|---|---|---|
| 1 Ancient, Classical | Hilltop stockade | Yayoi moated village: double ditch and palisade |
| 2 Medieval, Gunpowder | Mountain castle (yamajiro): earth terraces, trench cuts on ridges, wood towers. Gunpowder: stone bases (ishigaki), a keep (tenshu), box gates (masugata), stone-drop slots (ishi-otoshi), gun loopholes. | **Rinkaku rings:** keep in the centre with 2 rings. Defends every side. Needs a lot of land. |
| 3 Enlightenment, Industrial | Small star fort (Goryōkaku style) | **Sōgamae:** outer earth wall around the whole castle town, plus coastal gun batteries |
| 4 Modern, Information | Tunnel strongpoint: a hill dug through with firing holes | Tunnel network: bunkers around the town, linked underground |

**Specials (2)**

- **Teikaku Ladder** (Era 2 on). Needs a cliff or river edge. The edge is a free wall, so it costs less wall.
- **Renkaku Line** (Era 2 on). Needs a ridge. Enclosures in a row along it. Long and deep, weak on the flanks.

**Wall walks (Locked, 2026-10-24):** the Ancient palisade has a plank fighting step 1.4 m below the stake tops, and the Classical stone wall a stone shelf 1.9 m below the top, so men on the wall stand on them and show over the top.

### 8.5 Egypt forts

Based on 2 real kinds. **Plains forts** like Buhen were rectangles with a moat and glacis (an earth slope in front of the wall). **Cataract forts** like Uronarti and Shalfak followed the rock shape (often a triangle) and sent **spur walls** (long single walls) out along ridges and down to the river to guard the water stairs.

| Era | Tight | Roomy |
|---|---|---|
| 1 Ancient, Classical | Square mudbrick fort with corner towers | **Buhen plan:** inner citadel, outer wall, moat, glacis, drawbridge, double row of arrow slits, plus a migdol gate tower |
| 2 Medieval, Gunpowder | Hill citadel (Saladin style). Gunpowder: square keep with gun towers (Qaitbay style). | Town wall with great stone gates (Cairo style) |
| 3 Enlightenment, Industrial | Nile river battery fort | Ring of earth-covered forts |
| 4 Modern, Information | Sand berm strongpoint | Sand rampart ring with dug-in artillery |

**Specials (1)**

- **Cataract Fort** (Era 1 on). Needs a hill near a river. Follows the hilltop shape, with spur walls to the river and ridges. Protects water access (section 8.9).

### 8.6 England forts

| Era | Tight | Roomy |
|---|---|---|
| 1 Ancient, Classical | Ringwork: one round bank and ditch. Classical: square Roman fort. | Hillfort with several rings of ramparts (Maiden Castle). Classical: Roman town walls. |
| 2 Medieval, Gunpowder | Motte-and-bailey (earth mound with a tower, plus a fenced yard), then a stone keep. Gunpowder: clover-leaf Device Fort (Deal Castle). | Concentric castle with town walls. Gunpowder: bastioned town walls (Berwick). |
| 3 Enlightenment, Industrial | Martello tower cluster, or one polygon fort | **Ring of detached forts** around the city (Palmerston forts around Plymouth and Portsmouth) |
| 4 Modern, Information | Hedgehog: pillboxes in a tight circle | Stop-line ring with anti-tank blocks |

**Specials (2)**

- **Square Fort** (all eras). From the Town Hall's Fortify menu, pay 40 timber and 20 stone for a compact square around the city center. Citizens build four corner towers, gates and walls. The first completed tower fills the moat at no extra cost, even inland. Select either gate or its drawbridge to raise or lower the crossing. Each takes two seconds and only admits traffic when fully lowered. A destroyed bridge stays closed until Town Hall Rebuild finishes.
  - Select **Town Hall > Build** or press **B** with the hall selected. The city places markets, universities, libraries, temples and forges inside the walls. It places barracks, stables, siege workshops, houses and farms beyond the moat. Citizens build the chosen sites. Existing buildings stay put.
- **Castle-and-Town** (Era 2). The castle is built into one corner of the town wall (Conwy style).

England's Medieval perk: 3 upgrade steps inside the age (motte, stone keep, concentric walls).

### 8.7 Standalone forts (Locked)

Built anywhere that is not enemy territory (own, allied or open ground), separate from city walls. The siege fort may stand on any ground 60 to 160 m from an enemy Town Hall.

| Fort | Japan | Egypt | England | Job |
|---|---|---|---|---|
| Watch fort | Beacon tower | Signal fort | Pele tower | Vision. Linked forts share vision and alarms. |
| Border fort | Branch castle | Frontier fort | Border castle | Pushes territory, holds a garrison |
| Supply fort | Supply depot | Road waystation with a well | Supply depot | Heals squads, stops attrition on a road |
| Siege fort | Tsukejiro (siege castle) | Siege camp with a ring wall | Siege castle | Built near an enemy city. Supply and a safe base for a siege. |
| River fort | Water castle | Nile fort | River castle | Guards a ford |
| Border wall | Earth dike | Desert wall (like the 5 km wall between Semna and Uronarti) | Long stone wall (Hadrian's Wall style) | A wall line between 2 of your forts. Slows enemies and blocks raids. |

### 8.7.1 Castle upgrades (Locked, round 5)

Buttons on a finished wall, gate or tower piece:

- **Wall to gate** (20 s, 60% of the gate price) and **gate to wall** (never the last gate).
- **Mounted engine** on a tower or shooting fort, one per piece: bolt thrower from the Classical age (Oyumi Platform, Scorpion, Springald; 102 m, one bolt every 16 s, through 2 men, shoots siege engines first) or stone thrower from the Medieval age (128 m, 2 m splash, one stone every 26 s).
- **Stone hoardings** (+30% integrity) and **iron-bound gate** (+40% integrity, burns at half rate), Medieval age.
- **Guard animals** (Town Hall, Classical age, walled city, 150 food and 100 wealth once): England War Mastiffs, Egypt War Lions, Japan Matagi Hounds. 6 dogs or 3 lions, one returns every 30 s for free. They stay within 60 to 100 m of the hall, attack enemy foot first, take no population and never leave the city.

### 8.8 Traps and active defenses (Locked)

- Defenders use active tools: cannons, hot oil, rock drops, murder holes (holes above a gate), traps.
- Traps have an **instant-kill chance**, not a sure kill. They have a few charges, stay hidden until they fire, and cost resources and time to re-arm.
- Engineers and scouts can find and disarm traps.
- Generals, siege and heroes are immune to instant kills.
- Rock traps use physics: boulders roll down slopes.

| Age | Shared | Japan | Egypt | England |
|---|---|---|---|---|
| Ancient | Spike pits | Bamboo stake pits | Sand pits | Rolling logs |
| Classical | Caltrops, fire pots | Rock drop from towers | Collapsing tunnel | Fire pots on walls |
| Medieval | Hot oil at gates, murder holes | Ishi-otoshi stone drops | Scorpion bolt nests | Hot oil, drawbridge drop |
| Gunpowder | Grapeshot cannon | Hand-cannon loopholes | Powder kegs in the sand | Fougasse (buried powder charge) |
| Enlightenment | Chevaux-de-frise (spiked log barriers) | Musket crossfire towers | Desert redoubts | Star fort crossfire |
| Industrial | Barbed wire, tripwire mines | Trench nests | Rail gun battery | Machine gun crossfire |
| Modern | Minefields, anti-tank ditches | Bunker caves | Dug-in dunes | Pillbox lines |
| Information | Drone mines, EMP pulse | | | |

### 8.9 Fort mechanics from history (Locked)

1. **One-night castle (Japan).** A Japanese siege fort built inside a forest stays hidden. When you reveal it (the trees are cut), enemy troops within 200 m are worn out (heavy fatigue). Based on Hideyoshi's Ishigakiyama castle at Odawara, 1590.
2. **Water access (Egypt, and all cities).** If attackers cut a city off from its water, the garrison tires over time and the city can't heal its troops. Sieges get a natural end.
3. **Signal chain.** Linked watch forts pass an alarm down the line. One tower spots the enemy and the whole chain lights up.
4. **Terrain-smart Fortify.** Next to a cliff, river or ridge, the matching special lights up and uses the edge as a free wall.
5. **Old wall becomes the inner ring** when you expand Tight into Roomy.

---

## 9. Combat

### 9.1 Squads and chance (Locked)

- Units fight in **squads**: one squad holds several soldier models.
- **Squad HP (round 13, replaces the per-soldier dice):** each squad has one HP pool, Rise of Nations style. Each man is one chunk of the pool; when the pool drops past a chunk, one man dies, so the squad shrinks one model at a time. A health bar shows over a squad only while it is selected, and on its card (user, round 13: no bars over a battle).
- Each shot or swing makes one **hit roll** (percent chance). A hit deals damage: weapon damage times the counter table (spears beat cavalry, cavalry beat archers and guns, archers beat light foot, guns beat armour, siege beats big blocks and buildings) times armour, and shields cut arrows from the front. There are no separate wound, deflect or kill rolls.
- Generals keep 4 times the toughness as extra HP. Healing refills the pool of the men still standing; reinforcements bring new men at full HP.
- Squads **reinforce** inside your territory or near a supply wagon. New soldiers walk in from the nearest city.
- **Healing in cities (Locked, 2026-10-24; round 10 rule below):** a military squad that stands still in one of your cities and is not fighting heals. In a city means inside the city limits (its territory circle, at least 50 m round the Town Hall) or inside its walls (round 9: was only 50 m round the Town Hall). Not fighting means no target, no enemy within 40 m and no hits for 10 seconds. One wounded soldier heals every 4 seconds. Then one missing soldier joins every 10 seconds (5 inside a Roomy ring) for his share of the unit price. A city with its water cut heals nobody.
  - **Round 10:** a squad anywhere inside its city limits heals and gets its dead men replaced once it has not fought for 5 s (hit, struck, in a melee or charging). Moving, posts, walls and nearby enemies no longer stop it, so Defend City squads heal. New men walk out of the Town Hall or the nearest barracks to the squad. An own Temple or Supply Fort within 30 m makes it 3 times faster; they are not needed.
- **Streak smoothing:** the dice bend a little so a squad can't miss 15 times in a row.
- Buildings, walls and gates use an **integrity bar**, because siege needs to show progress.

### 9.2 Time is real, distance is scaled (Locked)

Reload times and move speeds use real values. Map distance shrinks by one shared factor (about 0.4) so battles fit on screen. All ratios stay true.

**Ranges (round 8):** set by Rise of Nations ratios (foot bow range about 0.9 of line of sight; slings 0.6 of a bow, horse bows 0.8; guns and towers about equal to a bow; siege 1.5 to 1.8 times a tower). Foot bows 34 to 44 m (longbow longest), horse bow 33 m, sling 27 m, muskets 36 to 38 m, towers 48 m, bolt thrower 64 m, stone thrower 72 m, trebuchet 77 m, warwolf 84 m, bombard 82 m, cannon 86 m (canister inside 34 m). A charging foot squad crosses bow range in about 14 s, so each archer gets about 2 shots.

### 9.3 Move speeds (Locked)

**Always run (Locked, 2026-10-24):** every unit, citizens included, always moves at its run speed. There is no walk or run toggle. The Walk column is only the speed of tired or wounded soldiers.

| Unit | Walk | Run | Charge |
|---|---|---|---|
| Infantry | 1.4 m/s | 3 m/s | 4 m/s, with a burst to about 5 m/s in the last 20 m |
| Cavalry | 1.8 m/s | 4 m/s trot, 6 m/s canter | 10 to 12 m/s gallop |
| Chariots | 2 m/s | 6 m/s | About 9 m/s |
| Field guns | Slow. Must unlimber (set up) before firing: 12 s for a cannon, 15 s for a bombard (round 13, was 25 and 30). | | |

### 9.4 Fire rates (Locked)

| Weapon | Rate | Notes |
|---|---|---|
| War bow (yumi, composite, longbow) | 6 to 10 aimed shots a minute | Bursts possible, then fatigue slows them |
| Crossbow | About 2 a minute | |
| Matchlock (tanegashima) | About 6 a minute (round 12, was 4) | Rank volleys spread evenly, at most 5 s apart; reload 8.5 to 10.5 s, accuracy 0.59, kill share 0.78 (round 12). Each ball leaves a lingering smoke bank. |
| Flintlock (Brown Bess style) | About 3 a minute | Volleys at short range. Early muskets fire like the matchlock: about 6 a minute in rank volleys, reload 8 to 10 s, accuracy 0.64, kill share 0.78 (round 12, was 4 a minute, 0.8, 0.9). |
| Field cannon | About 2 round shot or 3 canister a minute. Heavy guns about 1. | |
| Early bombard | 1 shot per 1 to 2 minutes | Siege only |
| Breech-loading rifle | 10 to 12 a minute | Industrial |
| Bolt-action rifle | About 15 aimed a minute | Modern |
| Machine gun | Bursts | Main job is suppression |

**Guns (round 16):** matchlocks and early muskets keep their reload (about 6 shots a minute; about 5.2 a man in a fight, was 4.6) and their 39 m reach. They are now deadly up close: a musket hits 80 percent at 10 m, 65 percent at 20 m and 25 percent at 39 m (was 53, 47 and 30); damage 110 a hit (was 140 and 130); balls go through more armour (pierce 0.9). Guns fire past friends in their line (only a friend within 6 m of the muzzle stops a ball), and a loaded man who missed his rank's volley fires with the next. **Closing volley:** foot that charges to within 15 m takes a volley from every loaded man, and enough hits stop the charge (not against horse). Counter table: guns do 1.0 to foot (was 1.2), 1.18 to archers (was 1.5), 0.7 to horse (was 1.5); archers do 0.95 to guns (was 0.8). All four gun squads wear light armour for 120. Result at equal cost: guns beat bows in the open 58 percent of the time, beat charging foot more often than before, and lose to cavalry unless spears stand in front.

### 9.5 The charge (Locked)

1. The squad lowers weapons, shouts and speeds up. The last 20 m are a bit cartoony: a lean-forward pose, dust, a speed burst.
2. **Impact uses physics.** Mass times speed decides the result. Cavalry into light infantry knocks men flat (ragdoll, then they get up). Cavalry into **braced spears** stops dead: horses rear and riders fall.
3. Then the fight settles into a slow, real melee.

### 9.6 Melee (Locked)

- Soldiers pair off into duels. Each swing takes 1.5 to 3 s.
- Each swing rolls to hit (round 13); a hit takes HP from the enemy squad's pool (9.1). Duels stay for the look: the man who dies is the one in the duel when a chunk breaks. Equal-cost melee fights last about 30 to 45 s.
- Fights end when one side is dead or you order a retreat (10.3). There is no morale and no rout.
- **Gang-up (round 10):** up to 3 men can fight one enemy (10 men on a lone enemy, see Swarm below). Men prefer an enemy who is already fighting or wounded. Free men of a squad in contact walk to the nearest enemy within 8 m who has room, and extra attackers step round to his flank (not against riders). A 12 v 12 light infantry fight now lasts about 30 to 90 s, and 2 squads against 1 end it in about 25 s.
- **Swarm (round 15):** an enemy whose side has 3 men or fewer within 10 m of his squad (a lone man, a remnant on its own; not a general or a hero, not a remnant inside its own battle line) can be fought by up to 10 men at once, so a big force kills him in a few seconds. Men of a Stand Ground or Set Spears squad step out up to 6 m to such an enemy, then go back to their slots (set spearmen set their spears again once home). The squad itself does not move.
- **Fatigue:** long fights make soldiers slower. Fresh squads joining a tired fight have a big edge.
- **Battle line (round 16):** an army, or a hand-picked group of 3 or more squads, meets an enemy force in a line: melee and spears in front, shooters behind, cavalry on the wings, engines and the general behind. Squads spread over the enemy's front (each pays for every friend already on a target), stay off friends' backs, and each man needs a free place before he steps into a melee (0.9 m from his neighbours). **Reserves:** spare foot waits in a row 13 m behind the front and steps in where a gap opens or a friend is down to a third of its men; the worn squad steps back and rests 34 m behind. **Cavalry** waits on the wing until the lines meet, rides round the end of the enemy line, hits shooters, engines and an exposed general first, pulls out after 6 s and charges again; never a fresh spear block from the front. **Re-form:** after a fight a squad closes its files and faces the nearest threat, and the army dresses its line before it moves on. A squad you set to Aggressive is never held in reserve.

- **Orders in a melee (round 18):** a squad in a fight obeys at once. Move, stop and retreat: the men turn and run, and each enemy they fought gets one parting blow. A new target: the squad lets go of the men it fights and goes for the new squad only, until a third of its men are there. Moves an army makes by itself stay slow. A man whose foe falls looks for the next one at once.
- **What a hit looks like (round 18):** wounds and kills flash and raise dust, and a charge clashes along its whole front. Every ability cast by hand gives a burst and a sound at the click. Charge! sprints from 16 m, a Stampede runs flat out from the start.

### 9.7 Arrows and bullets (Locked)

| Result | You see | Effect |
|---|---|---|
| Miss | Arrow sticks in the ground | Nothing |
| Shield | Arrow sticks in the shield | Nothing. Against arrows a large shield blocks 80 percent from the front and 30 percent from the flank, a small shield 40 percent from the front only; a standing, formed squad with large shields (a shield wall) blocks 94 percent from the front and 45 percent from the flank (round 8). Bullets mostly go through shields. |
| Armour | A spark and a bounce | Nothing |
| Hit | A flinch or a stagger | Takes HP from the squad pool (9.1). Shields and armour lower the damage instead of rolling it away (round 13). |
| Kill | Ragdoll | When the pool drops past a man's chunk, that man dies and leaves the squad |

Armour and shields change the odds. Heavy Medieval armour shrugs off most arrows at long range.

**Volleys (round 8):** muskets are deadly: a ball that misses or kills can hit up to 2 more men behind, and two rank volleys of 12 balls kill about 5 unshielded men.

### 9.8 Cannons and explosives (Locked)

- **Round shot (round 13):** one hit roll by range against the squad it aims at. A hit damages that squad and splashes half damage to other enemy squads nearby (no friendly fire). The ball still flies, bounces and ploughs on screen, and the men who die are the ones in its path.
- **Canister** (a can of small balls, like a shotgun blast) at close range is a cone: every enemy squad in it takes damage that falls with distance.
- **Shells** (Industrial on) explode. They kill the middle of a squad and throw the rest.

### 9.9 Formations (Locked)

- **Tight:** strong in melee and against cavalry. Cannons hurt a lot.
- **Loose:** less cannon and arrow damage. Weak against a charge.
- Japan gets a **rotating volley** formation for gunners.
- **Army formation (round 4):** a group move of 2 or more military squads marches as one block, AoE 4 style: melee and spears in front, archers behind, siege and support at the back, cavalry on the wings. It moves at the slowest squad's pace and faces the move direction; a right-drag sets the front. The block breaks when squads engage.

### 9.10 Morale (Removed 2026-10-24)

There is no morale. Squads do not rout. Bonuses that used to give morale give other effects now: techs, Wine, the War Banner and the Great Shrine give melee skill; the general's aura gives melee skill and aim; Rally removes fatigue; water cuts, the castle reveal and rest auras work through fatigue.

### 9.11 Cover (Locked)

- Cover icons on the ground: green is heavy, yellow is light, red is exposed.
- Modern squads in sandbags, bunkers or tunnels **hide**. Most hits become misses or armour results.
- Shells against a bunker lower its integrity first. When it breaks, the squad inside is exposed.
- Hit chance shows as labels (Low, Medium, High), not percentages.

### 9.12 Physics (Locked)

- Ragdolls on death and knockback.
- Arrows fly in real arcs and stick in shields, ground and bodies.
- Cannonballs bounce and roll.
- Walls break into chunks. Rubble becomes cover and slows movement.
- Gates splinter. Siege ladders can be pushed off the wall.
- Rock traps roll boulders down slopes.
- Hot oil pours and splashes an area.
- Trees fall when shells hit them.
- Explosions push bodies and debris.

---

## 10. Armies and orders

### 10.1 Controls (Locked)

- **Send all armies** with one command.
- **Make a new army** from a selection.
- **Attack move (Locked, 2026-10-24):** press R or the button, then pick a spot on the ground. Military squads march there and fight every enemy they meet on the way. A right click within about 28 pixels of an enemy also attacks it; you don't have to hit it exactly.
- **Shift queues (Locked, 2026-10-24):** Shift + right click adds a waypoint after the current move. Shift while placing a building keeps placing, and Shift + right click gives citizens a next job.
- **Leave army (Locked, 2026-10-24):** select one or more squads of an army and press **Leave army** in the squad bar. Only those squads leave; the rest of the army stays together.
- **Add and Remove (round 10):** right of Retreat. Remove (Z) takes the selected squads out; with the whole army selected you then click the squad to remove. Add (Shift + N) adds the selected free squads to the selected army, or lets you click or box squads to add. Priests can join an army: they stay back with the general and retreat with it.
- **Catch-up (round 10):** a squad far from its place in a marching army sprints (1.35 x run speed) to it and does not slow the army. Only squads in formation set the pace.
- **Box select (Locked, 2026-10-24):** if the box holds any military squad, only military squads are picked. Citizens, merchants, priests, scouts, scholars and caravans are picked only when the box holds no military.
- Tell any army to **attack** or **defend a region**.
- Every army shows a label of what it is doing ("Breaking wall", "Waiting for 6 more units", "Capturing 70%") and a dotted planned path.
- You can override any unit at any time. A hand order (move, attack, stop, attack move, man the walls) ends the army order for the squads you commanded: if you command the whole army its order becomes Idle; if you command some squads, only they stop following it. Give a new army order to take them back (round 8).
- **Stances stick (round 16):** the stance you pick for squads of an army stays, and the buttons show what you picked. Before, the army set its own stance again a second later. Only a retreat, a square and a wait out of reach at a siege use their own stance for as long as they last; Hold Fire is always kept. An Aggressive army engages what it sees and chases farther (90 m after a won fight, 60 m otherwise); Stand Ground does not chase.

### 10.2 Generals (Locked)

- Smart orders (Conquer, Siege, Front Line) need a **general** in the army. Basic stances work without one.
- **Heroes lead too (round 10):** a hero (Caesar, Yoshitsune, Saladin, Lionheart) in an army counts as its general: general orders, the 4 general skills, the aura (Rome's testudo) and the AI. He still fights in person when you order him by hand.
- **Panel (round 10):** the army panel shows the 12 orders every army has. The 5 general orders sit in their own gold-edged group that shows only when the army has a general. The general's skills and the hero's war cry are one small grid.
- **Fight back on the march (round 10):** on Conquer City and Siege, a squad that is hit or has an enemy within 12 m stops and fights it (up to 35 m from the route); the rest wait, and siege engines walk on with an escort. Then the march goes on.
- The number of generals is limited by age or research. **Round 11:** generals train at the Barracks from age 2 (Classical): 1 in ages 2 and 3, then 2, 3 and 4 as before. None in age 1.
- **Attack Area (round 11, key U):** pick a point on the ground; a red circle (30 m, plus 1 m per squad over 2, up to 40 m) marks it. The army marches there, fights back if hit on the way, then attacks every enemy squad, citizen and building inside the circle and holds once it is clear. It replaces Attack Region. Plain squads (not in an army) get it too, on the same key.
- Doctrines: **Bold** (pushes hard), **Methodical** (slow and safe), **Raider** (fast, avoids big fights).
- **The rally (Locked, 2026-10-24):** before an army with a general makes its first attack of an order, the general rides along the front of the army. Each squad cheers as the general passes. Then the general stops in front of the army, faces the enemy and points the sword, the army cheers, Inspire fires if it is ready and on auto-cast, and the army advances. It takes about 10 seconds. Enemies close by cancel it, and it runs once per order.
- **Generals don't charge (Locked, 2026-10-24):** whatever the doctrine or order, the general stays behind the fighting squads and only fights an enemy that reaches it. A general in a group you order by hand follows about 20 m behind.
- **Guarded generals (round 10b):** a general takes 4 hits for every 1 that counts (4x toughness; the other hits only make him flinch). While one of his own fighting squads has a living man within 25 m, no enemy can target him: an attack order on him goes to his nearest guard, with the note "Kill his guard first", and he does not fight in melee. When his guard is dead or gone, enemies target him normally and armies go for him first. Heroes are not tough or guarded: they fight in person.
- Generals have portraits and a few voice lines.
- General skills have auto-cast toggles.

**Siege Camp (round 5):** a general's skill. Standing still, out of combat, with no enemy within 40 m, he pitches a camp in 15 s for 100 food and 50 timber (cooldown 60 s). Own squads within 30 m heal at 75% of the city rate, shed fatigue faster and take no attrition. One camp per general. It packs up if he goes 60 m away or dies, or on Strike Camp. Enemies can burn it (400 integrity, wood).

### 10.3 Orders (Locked)

1. **Conquer City:** scout, gather, break defenses with siege, kill defenders, capture, leave a garrison, heal. With no siege engines (or a Bold general) the foot burn the gate, or the wall where there is no gate, and at a capital the army burns the Town Hall with torches (2026-10-24).
   **Round 8, in steps:** (1) march fast to a staging point out of wall range (engines march on their own and catch up there); (2) form up: melee in front, archers behind, cavalry on the wings, engines beside the line; (3) breach: every engine hits one wall piece or the gate facing the army; rams go for the gate, ladders for a wall; meanwhile the archers move up, set up free pavises and shoot the men on the walls, and the melee wait out of range; (4) storm: when the way in opens the general rallies the charging troops, the melee charge through, archers keep shooting and follow after 25 s or once the melee are inside, cavalry hold both sides of the breach against sorties; (5) take the city as before. If defenders sally onto the field, the army fights them in the open first and the engines pull back.
   **Round 13, sieges that work:** (1) bombard: every engine and gun hits one wall piece next to the gate and rams take the gate; one cannon breaks a stone piece in about a minute, a ram a gate in about 20 s; engines roll a hit chance (about 85 percent) and stay on their piece; builders can't repair a piece hit by siege in the last 90 s; (2) cover: archers and gunmen stand at about 65 percent of their range from the wall men, plant pavises and shoot them; wall men get +10 percent range and 30 percent cover (was about +20 and 50); (3) brace: spears and shield foot form a braced line in front of the archers and engines, so a sally runs into spears; engines only pull back if enemy melee gets within about 15 m of them; (4) charge: at the first breach the melee storm through the gap in a column, spears first, with no tower wait, and men on walls don't count against the strength check; (5) ladders stay up until the storm ends; engineers fill a dry ditch at the breach first.
   **Round 16, a siege that runs itself:** (1) the foot work for the engines: up to 4 squads stand by each engine that shoots walls; with 4 men free beside it the engine sets up in half its time and loads in three quarters (battery work). The foot work at a wall piece only where the walls' fire, through the mantlets, costs at most 10 percent of their HP a minute; foot with nothing to do walk a picket's beat out of reach. (2) The engines break, in order: towers over the approach, then the wall under wall archers who reach the square, then the other towers. (3) With a way in open and the towers just too strong, 2 or more shooter squads volley the towers ("Suppressing the towers"); a suppressed tower shoots slower and worse, and the level follows the weight of fire. (4) No engine that breaks towers: the storm goes only when 60 s of the towers' and wall men's fire would cost at most 45 percent of its HP (80 percent with engines). Else it saps the towers from outside, raises a ladder (stone, brick and concrete walls: 45 s to make, one squad raises it at the wide wall piece with the fewest towers) or holds at 40 percent lost ("Too weak to storm: needs siege engines"). (5) Attacks on the besieging army: it never goes at an enemy under the cover of towers or wall archers (cover counts when 30 s of that fire would cost more than 12 percent of its foot's HP). A small force out of cover (under 15 percent of the army and under 3 squads) is met by a detachment of twice its strength; a real force is met by a battle line formed 22 m before the engines, out of the walls' reach, which goes in at 45 m or 8 s after it formed. Engines keep shooting; one with enemy melee within 20 m rolls 30 m behind the line. No wall work within 40 m of an enemy squad outside the walls and no engine stand within 55 m of one. Riders watch the rear 30 m behind the engines. (6) **An open town** (its hall seen, no wall seen) with a field force by it (2 squads or more, or 20 percent of the army, more than 30 m from the centre) is a field battle first: the army halts 100 m from them, forms the line and gathers (45 s at most), then weighs the fight, a gun squad that stands counted at its real worth. **Round 16c:** it advances in line and goes in together at 45 m unless the enemy is too strong to close with (the hold-back rule below); a fair fight is taken, with no standing to, and after a fight it goes on at the defenders who are left, with no new line. Against a gun line the riders charge the shooters and the foot go in with 1.5 men to each of theirs (1 to 1 after 30 s). It breaks off only by the general break-off rules below (a catastrophe rule: its hand-to-hand squads lose 60 percent while the enemy loses under a fifth).
   **Round 17, conquest commits:** an army sent to take a city (Conquer City, Chain Conquest, Siege) goes through with it, a computer's army too. It marches, breaks in, storms and takes the square. It does not stop on the way to weigh the odds again, does not fall back to dress a new line, and does not run after enemies it can't catch: after 50 m or 40 s without a blow it lets them go and marches on. At an open town it forms one line where it stands, goes in together, and then on into the square. The odds are weighed once, before it leaves, by whoever sends it: you, or the computer's general. A computer's army that is beaten goes home once: 85 percent lost, or past its general's loss share with the enemy near it a match for what is left, or a quarter lost and being routed.
2. **Chain Conquest:** the same, then on to the next city on your list.
3. **Capture Objective.**
4. **Siege:** one squad cuts the water while the rest break in and storm like Conquer City, with engines or without, capitals too (round 17; before, an army with no engines stood in a ring and waited).
5. **Hold Area:** stay inside a circle and come back after a chase.
6. **Defend City:** ranged squads man the walls (8.1). The other foot spread out on posts around the city, facing out: one inside each gate, the rest in the widest gaps (inside the walls, or just past the last building of an open city). Archers left over stand behind the posts. Horse, siege and the general wait in the square. Guards left in peace for 10 to 45 seconds dig in on their own, free and finished at once: line infantry an entrenchment, spears an entrenchment with stakes ahead, archers and gunners pavises with stakes ahead. They dig again a few minutes later if the works are gone. A building placed over own works clears them away. Guards leave 30 of the 120 field work limit for Dig In.
   **Round 8, patrol and sally:** in peace the foot spread over posts round the walls or the built edge, an inner ring and the square; each squad walks a short beat of 2 or 3 points at a walk, pausing and facing out; riders ride a loop; wall archers shift to a nearby wall piece every 40 to 90 s. When enemies come near the patrol stops and squads take their fight posts, gates first. Against an army camped or staged outside, the defenders weigh their melee and riders plus wall archer and tower support against each enemy group near the walls (siege engines and lone groups first). If strong enough they form outside the gate and charge, one squad stays at the gate and the archers stay on the walls; they fall back when losing, past archer cover or after 90 s, then rest 30 s. Too weak: they hold the walls. The AI sends its home army to Defend City when an army camps outside one of its cities.
7. **Dig In:** build age-based field defenses (section 10.4).
8. **Front Line:** draw a line on the strategic map, assign armies, then hold or push.
9. **Patrol Border.**
10. **Raid** sends troops after workers and caravans. They torch exposed farms and other ordinary buildings spotted in the region, moving to the next target as soon as the fire takes hold. They avoid stronger armies.
11. **Escort.**
12. **Retreat (Locked, 2026-10-24):** a button, not a rule. The squads run to your nearest city and take 25 percent less damage on the way. You can't give them orders until they arrive, and they don't fight back. An army that arrives gets Defend City; a lone squad holds. With no city left, Retreat is refused. The old loss-threshold retreat rule is gone. The AI still falls back by its own loss rule. **Round 16:** an army now breaks off a lost fight on its own (see "Armies with sense" below); Retreat stays the player's button. **Caught (round 10):** a melee squad that reaches a retreating squad may pin it: 30 percent for riders, 15 percent on foot, one roll per 8 s. A pinned squad stops and fights for 3.5 s, then runs on, and can't be caught again for 20 s.
13. **Reinforce:** new units join this army.
14. **Auto Scout:** explores, finds ruins, avoids fights. A single scout also has an Auto Scout button (2026-10-24). It is off until you press it. It explores the nearest unexplored ground, runs from enemies, explores safe ruins nearby, and when the map is known it rechecks the ground seen longest ago. Any other order turns it off. When a Free City or its guards block the only way, it rides past them, but never inside the range of a tower (round 17).

**Armies with sense (Locked, round 16; narrowed in round 17):** on Capture Objective, and on a computer's Attack Area, an army does not walk to its death. Orders to take a city, your own Attack Area and a pushing Front Line commit instead (10.3, round 17).
- **It weighs the fight** every second: each squad's weight times what its class does to the enemy's mix, shooters worth more with foot before them, towers by their volleys, a general a quarter, a field gun 40 percent.
- **It breaks off** a lost fight: under 0.5 of the enemy with 35 percent lost, under 0.35 with 20 percent lost, a fight it should never have taken (under 0.55 with under 15 percent lost), or the general in danger with the odds under 0.5. Shooters, engines and the general go first, the foot covers them, riders last; all sprint to the last safe place on the way. "Fell back: enemy too strong" and a card. It goes in again at 1.1 times the enemy it remembers, or on a new order. An even fight is fought out. Bold and raider generals take worse odds.
- **It holds back** before it closes with an enemy more than 1.67 times its value (round 16c; was 1.33): it shoots from range when not outshot, else waits 90 m off.
- **Aggressive (round 16c):** an army whose squads are half or more on the player's Aggressive stance never holds back, goes under towers at even odds, and breaks off only when routed (under 0.35 of the enemy with 35 percent lost).
- **Riders** start their ride round the wing when the foot are 35 m from the enemy (was 25 m).
- **It respects towers:** it goes under seen towers only at 2.5 times their side's value. Engines that shoot break the towers from out of reach; without them it holds a line outside their reach ("Area is covered by towers: use Conquer City or bring siege engines").
- **On the march** the whole army turns on a force worth 30 percent of it within 80 m, or on anything that hits it or reaches an engine, in a battle line when there is room. A foot squad guards the engines at the back of the column. A strung-out army halts and gathers before an enemy 46 to 150 m off.
- **No lone heroes:** a squad is called back when it runs 40 m ahead of the foot, and nobody chases more than 60 m from the army after a fight (90 m Aggressive, 30 m Stand Ground).
- **Guns in the weighing:** gun squads that stand are weighed at their real worth (a closing volley stops foot that charge them), so an army does not charge standing gunners on bad odds.
- **A hand attack-move** respects towers the same way.

**Stances:** Aggressive, Defensive, Stand Ground, Hold Fire, Skirmish (keep away from melee).
**Target rules (default on):** artillery hits buildings first, anti-cavalry seeks horses.

### 10.4 Dig In by age (Locked)

| Age | Field defenses |
|---|---|
| Ancient | Sharp stakes |
| Classical | Shield wall and stakes |
| Medieval | Palisade and pavises (big standing shields) |
| Gunpowder | Gabions (baskets filled with earth) |
| Enlightenment | Abatis (felled trees, branches out) |
| Industrial | Shallow trenches and barbed wire |
| Modern | Sandbags, tank traps, some mines |
| Information | Deployable cover, drone mines, jammers |

### 10.5 Fairness (Locked)

Auto orders play like a good average player: safe, not perfect. They see only what you see. Careful hand control should still win a small fight.

---

## 11. Alerts and notifications

**Locked**

- **Under attack:** a short red glow on that map area (about 6 s, then it fades even if the fight goes on; it glows again only after 30 s of quiet), a corner notification and a sound.
- **Route missing:** "Route needs a caravan" with the region name.
- Click any notification to jump the camera there.
- **Priority order:** attack, city lost, objective lost, route missing, idle units, low income.
- Same-type alerts stack ("3 routes missing").
- The attack sound has a cooldown of about 20 seconds per region.
- Each type can be muted in settings.

---

## 12. Map objectives and events

### 12.1 Regions (Locked)

Every map has **named regions**. They drive orders (attack or defend a region), alerts, objective names and AI planning.

### 12.2 Objectives (Locked)

- **Neutral city-states:** siege one or bribe it. Once yours, it trains a unique unit. Some give **quests** ("Raiders hit this town, defend it for 3 minutes") that win them over without a fight.
- **Forts:** neutral forts hold mountain passes. Take one to control the route.
- **Choke points:** fords across rivers, mountain passes and gaps between forests. No bridges for now (section 21).
- **Signal towers:** high points that give vision. Beacon fire, then telegraph, then radar.
- **Evolving landmark:** one site that changes with each age, giving the holder an age-matched bonus.

| Age | Landmark | Bonus |
|---|---|---|
| Ancient | Stone circle | Big vision |
| Classical | Hill temple | Rest aura (troops nearby recover from fatigue) |
| Medieval | Castle | Free defenders |
| Gunpowder | Star fort | A cannon battery |
| Enlightenment | Observatory | Faster research |
| Industrial | Rail junction | Fast travel |
| Modern | Command bunker | Artillery strike call-ins |
| Information | Satellite uplink | Map-wide vision pulse |

- **Ruins:** a scout explores them for a one-time reward.
- **Artifacts:** like Age of Mythology. Priests carry them to your temple. Each gives one clear bonus. Enemy priests can steal them back. Artifacts can't be kept in your starting city (the capital). Priests also heal nearby squads (one wound per 5 s for each man within 12 m out of battle, one per 30 s while his squad fights; round 10, was 10 s and no healing in battle). A priest in an army heals that army first, within 20 m of its centre. An idle priest walks on its own to the nearest wounded friendly soldier within 45 m, but not to a squad in a melee or with an enemy within 12 m (round 9).
- **Main gold mine:** the big gold site on each map.
- **The dam:** destroy it and a valley floods. Paths change.
- **Rail stations:** your stations form a fast travel network.
- **Mercenary camps:** pay wealth for strong units now.
- **Thieves' camps (round 17):** in three of four matches each player finds one small camp 104 to 122 m from the hall, the same kind for all: clubs, bows or riders. One spear squad and one archer squad win. The winner picks one prize within 2 minutes: the cart (150 resources, more for Mongols, Mexica and Japan), the thieves as a squad, or a look at the nearest enemy town and 75 wealth out of its caravans. Trading nations can pay them off with 80 food. They never raid, and they leave at minute 10. **Round 18:** they sit round their fire and one walks his rounds, and at an alarm they run to their ranks. When they leave they walk to a wood or the map edge. The cart rolls to your Town Hall and pays there, so guard it: an enemy on the way can destroy it. Thieves who join you march to your town. Peace, or raids or events turned off, turns them off too.
- **Oil fields:** appear in the Industrial age.
- **Supply depots:** neutral caches that heal and resupply.
- **Sacred grove:** rest aura (troops nearby recover from fatigue).

### 12.3 Events (Locked)

Only 2 kinds:

- **Barbarian raiders:** a wave that hits a player.
- **Gold rush:** now and then, the holder of the main gold mine gets a big payout for a short time.

Every event is announced 30 to 60 seconds before it starts.

---

## 13. Victory and match flow

### 13.1 How you win (Locked)

**You win a skirmish by capturing the enemy capital** (round 12, 2026-10-29; it was destroyed before).

- Every city is **captured** (section 7.3), the capital too. When you take the capital it becomes your city (with unrest and a capture shield), and that nation is out. Its other cities and squads stay on the map.
- With several enemies, you win when every enemy capital is captured.
- Allied AI capitals count for your team.
- The capital can't be taken by infantry in the square alone: an attack (siege, cannon, torches) burns its Town Hall down to **10 percent** and never lower. Then hold the square or outlast the 30 second countdown (section 7.3). The Town Hall stays standing at 10 percent for the new owner to repair. A dam flood also stops at 10 percent.

### 13.2 Optional win types (Locked)

Both are lobby options, off by default. The capital win is always on.

**Relic victory**

- Hold **every artifact** on the map in your temples for a set time to win.
- Artifacts **can't be kept in your starting city** (the capital). You must house them in a temple in another city, and that city becomes a target.
- When one player holds them all, every player sees a countdown. If any artifact is lost, the countdown stops and starts over the next time they're all held.
- Hold time: 10 minutes.

**Wonder victory**

- Your nation's Great Wonder (section 5.9) can be built in any of your cities.
- It takes a long time to build: 10 minutes with a full work crew.
- Once it's finished, every player sees a countdown: 15 minutes. Keep the wonder standing and the city in your hands until the end to win.
- If the city is captured or the wonder is razed, the countdown stops.

### 13.3 Match length (Proposed)

Target 30 to 50 minutes against one AI. Faster than Rise of Nations, not a sprint.

How we get there:

- Faster start: more citizens, a scout, a basic tower at the capital.
- The first 2 age-ups are cheap and quick. Later ages cost more.
- Age-up gives a burst (free units or resources).
- Higher base gather rates (doubled on 2026-10-24).
- Roads give a speed bonus. Rail later.
- Water access gives sieges a natural end.
- **Stability (Proposed):** losing cities and objectives lowers your nation's stability: lower output. It is pressure, not a win condition.

### 13.4 Rush protection (Locked)

- No siege units before the Classical age.
- The capital has strong defenses in the first minutes.

---

## 14. AI opponents

**Locked**

- **Difficulty:** Easy, Normal, Hard, Expert. Lower levels play slower and make mistakes. Only Expert gets small bonuses. Round 11: Easy and Normal gather slower, pay more to age up, keep a smaller home army and attack in small early waves (Easy hits about 10 to 11 min with about 12 soldiers, Normal about 10 min with about 28). The lobby says so.
- **Personalities by nation:** Japan raids, Egypt builds wonders and grabs relics, England trades and walls up, Rome marches heavy foot and engines. Round 17 gives each expansion nation its own plan (before, each copied one of those four) and its own words in the messages:

| Nation | Plan | How it plays against you |
|---|---|---|
| Mongols | Horde | Everyone rides: raids all the time, quick waves, no walls |
| Mexica | Captive Taker | Small, frequent wars by shock troops |
| Haudenosaunee | Ambusher | Bow bands that strike often, open villages |
| Inca | Mountain Lord | Walls and many cities, then one big spear and sling host |
| Khmer | Elephant King | Rice and temples, then elephants |
| Byzantines | Fortress | Walls first, then armoured riders and fire |
| Kievan Rus | Frontier Prince | Many towns, axes and shields |
| Chinese | Dynasty | Slow and huge: walls, wonders, crossbows, guns and engines in mass |
| Persians | King of Kings | A great mixed host out of many rich cities |

- **How it attacks (round 17):** it waits for a general (only a led army takes a city), for engines in training and for odds of 1.1 to 1 against the defenders it knows, each for a short time only. Then it commits. A wave with no general, and Easy's first wave, goes out to sack: it burns up to 3 places outside the walls and comes home. A wave called home to defend goes back to its attack when the land is quiet, if it kept 70 percent of its men.
  Once out, it pushes: it goes home when it is clearly beaten, not at the first losses, and it finishes a Town Hall that is half down. It is called back at most once, when its own capital is in real danger. A small raid on its land does not stop an attack.
- **How it defends (round 17):** an enemy army that camps by its town is attacked once the defenders are clearly the stronger (1.3 to 1). A town that falls is taken back at once if its army can. Robbers on a trade road near its towns are chased off. It starts no attack while an enemy army stands at home, and it finishes one defence before it runs to the next town.
- **How it finds you and what it goes for (round 17):** its scout runs from soldiers, but after three runs it rides past them, so a Free City on the only road no longer hides your town. It drops other plans for an enemy wonder or relic countdown. As Persia it signs treaties with Free Cities. As the Mongols it moves its camp for grass or away from a stronger army, and builds no early walls.
- The AI uses the same systems and orders you do.
- **AI messages:** short taunts and warnings.
- **AI allies:** you can team with an AI and give it simple orders ("Attack there", "Defend here").

---

## 15. Skirmish setup

**Locked:** map, map size, number of AIs, teams, difficulty per AI, starting age, last age, starting resources, nation per player.

Skirmish and multiplayer hosts can also set two independent rules.

- **Peace time** starts off. Choose 5, 10, 15, 20, 30, 45 or 60 game minutes to let everyone scout, build and train before combat and military capture begin. The clock shows the time left and gives a one-minute warning.
- **Neutral raiders** start enabled. Switch them off to remove neutral raiding parties and city-state raid quests. Neutral garrisons, gold rushes and rival armies remain. When peace is enabled, the usual raid schedule starts after the treaty expires.

**Thirteen Starts (round 17).** Every nation begins a skirmish with something of its own, worth about 150 resources over the first ten minutes. A card says what you have and what to do with it, and the nation picker shows it. A gift that finds no room is swapped for goods. Numbers: `src/data/starts.ts`.

| Nation | Starts with |
|---|---|
| Japan | Two scouts |
| Egypt | Two finished farms |
| England | A finished palisade with a gate |
| Rome | One squad of Hastati |
| Inca | A Qullqa with 300 food in it, 150 less food in hand |
| Mexica | One prestige: the first warrior society is free |
| Mongols | The Great Tent on its wagon: 60 s to choose where it stops, 90 m at most |
| Haudenosaunee | A thick wood next to the hall |
| Khmer | A work elephant that hauls logs by itself: 30 timber a trip to the nearest Woodcutter Camp, or to the hall (30 food a trip from a farm it is sent to). Every later city gets one too. 50 less timber |
| Byzantines | An insula whose first shop is free |
| Kievan Rus | A Trapper's Lodge that earns wealth from the first minute |
| Chinese | Nine citizens, 100 less food |
| Persians | An embassy in the nearest Free City and 50 wealth |

**Round 18, how a start looks:** the first citizens stand before the hall in loose groups of three, two and one, inside a ring if there is one. They talk, look round and stretch until you give them work. Soldiers stand in front of them, facing out. No bush grows within 24 m of the hall. The Persians see the city with their embassy on the map, with their own tent and banner by its hall.

---

## 16. Maps for version 1

**Proposed**

| Map | Hook |
|---|---|
| Nile Valley | The river splits the map. Fords, the dam, floodable farmland. |
| Mountain Passes | Forts hold the passes. Signal towers on the peaks. |
| Golden Basin | The main gold mine at the centre. Ruins all around. |
| Twin Rivers | 2 neutral city-states, many fords, rail lines matter. |
| Open Plains | Wide rolling grassland, groves and ponds, no river. No hard chokepoints (round 8). |
| Rolling Hills | Gentle hills with many ways round, forest patches, streams with a wide ford about every 50 m (round 8). |
| Lakelands | 3 to 9 lakes with at least 70 m of land between them, lake-shore city-states, no river (round 8). |
| Desert | Sand dunes, sandstone mesas and dry wadis; each player has a palm oasis by the start and one more, shared oases between neighbours; scarce wood; stone and metal in boulder rings; gold in the centre (round 14). |

Mountain Passes (round 8): every mountain arm has a pass; passes 34 to 40 m wide, ramps into the high valley 32 m.

**Round 16, every map:** each player gets up to 2 planned sites for a second and third city, 122 to 144 m from the start, inside founding reach, with a dry way from the start, flat ground and no scattered trees, rocks or objective sites; they keep off passes and fords, which stay fort spots. Scattered forest clumps and rocks stay 118 m away from every start. A planned wood stands behind every start and past each city site (not in the Desert, not on small maps with 3 or 4 players). Fords are 30 m wide or more (was 16), Mountain Passes ramps 32 to 35 m, Golden Basin entrances 37 to 41 m and clear. Building room differs by 1 to 5 percent between starts.

---

## 17. Single-player comfort

**Locked**

- **Active pause:** pause and give orders.
- **Game speed:** 0.5x to 2x.
- **Save and load** mid-match.
- **Tutorial:** 3 to 4 short guided skirmishes.
- **Post-match screen** with graphs for army, economy and territory.
- **Hotkeys:** select all army, select idle, jump to last alert, cycle cities.

---

## 18. Fun factors

**Locked**

- Age-up wave across your empire.
- **Veteran squads with names** ("3rd Ashigaru, 14 kills, Elite"). Veterans hit more often.
- Generals with portraits and voice lines.
- Siege set pieces: gates burst, hot oil pours, walls collapse, traps fire.
- City-state quests.
- Wonders you can see from far away.
- **Skirmish challenges:** "Win without walls", "Capture 3 forts by 15 minutes".
- **Music** that changes with the fight. A theme per nation per era.
- **Photo mode** and a free camera.
- **AI vs AI watch mode.**
- **Commander abilities:** one per age, long cooldown. Examples: supply drop, forced march for all armies, recon sweep.

---

## 19. Rejected ideas

Recorded so we don't bring them back by accident.

| Idea | Why not |
|---|---|
| Weather | Not wanted |
| Auto research queue | Research stays manual |
| Auto town bell | Bell stays manual. Alerts warn you instead. |
| Auto merchants on rare resources | The Rise of Nations way (click and place) is fine |
| Dynamic events other than raiders and gold rush (plague, comet, storms, river freeze) | Not wanted |
| Multiplayer in version 1 | Single player first |
| Wonder sites (wonders locked to map spots) | Wonders can be built in any of your cities |
| Morale, routs and morale bonuses (removed 2026-10-24) | Made no sense to the player. Squads fight until they die or retreat. |
| Walk and run toggle (removed 2026-10-24) | Units felt too slow. Everyone runs. |
| Loss-threshold retreat rule (removed 2026-10-24) | Armies got stuck "Retreating". Retreat is a button now. |

---

## 20. Open questions

| # | Question | Proposed answer |
|---|---|---|
| 1 | Unit stats and costs | Balance pass, during the build |
| 2 | Building names per nation and era | To do |
| 3 | General name pools per nation | To do |
| 4 | Wonder bonus numbers | Balance pass |

---

## 21. Future ideas

**Future features**

- Multiplayer.
- Navy and air units, as a late-stage feature. Air strike call-ins and anti-air (such as Egypt's SAM umbrella) come with them.
- A conquest world map: a chain of skirmishes where generals and veterans carry over.
- Random map generator.
- **Post-MVP:** the late ages (Industrial, Modern, Information) with their units, rail stations and trains, vehicles, field defenses, traps, wall styles and oil. Enlightenment units (Hatamoto Guard, Redcoats, Nizam infantry, dragoons, camel riders, Enlightenment field guns) come with them.
- Bridges (parked until they are better thought out): crossings that can be blown up and rebuilt. The code for bridge decks still exists but maps place none.

**Future nations and their forts** (from general history, not yet researched in depth)

| Culture | Fort idea |
|---|---|
| Rome | Marching camp: the army digs a square camp each night ("Make camp" order) |
| Vikings | Trelleborg ring forts: perfect circles in 4 quarters |
| China | Walled city with a wengcheng (a walled pocket in front of the gate) |
| Korea | Mountain wall forts wrapped around valleys |
| Māori | Pā: terraced hill forts. Later gunfighter pā with trenches and bunkers. |
| Hussites | Wagenburg: a mobile fort of chained war wagons |
| Boers | Laager: a wagon circle |
| Inca | Zigzag terrace walls (Sacsayhuamán) |
| Russia | Timber ostrog fort, later the stone kremlin |
| Ottomans | Palanka: a fast timber-and-earth fort |
| France | Vauban star forts |
| Great Zimbabwe | Dry-stone walled enclosures |

A mobile nation (Hussites, Boers) could have walls that move with the army.

---

## 22. Research notes and sources

**Not yet checked against a source:** English siege castles from the Anarchy (1135 to 1153), Odawara's outer town wall (sōgamae), Egypt's Ways of Horus waystations, Qaitbay citadel, Cairo's Fatimid gates, the Egyptian SAM umbrella, and the future-nation list. These come from general history. The longbow rate is weakly sourced (historians give 6 to 12 a minute).

**Japan**

- [Tenshu (Wikipedia)](https://en.wikipedia.org/wiki/Tenshu)
- [Kuruwa (Wikipedia)](https://en.wikipedia.org/wiki/Kuruwa)
- [Nawabari (JAANUS)](https://projects.mcah.columbia.edu/jaanus/node/2144)
- [Japanese castles (Nippon.com)](https://nippon.com/en/japan-data/h01790)
- [Japanese castle types (TheCollector)](https://www.thecollector.com/introduction-japanese-castles/)
- [Ishi-otoshi (Samurai History & Culture)](https://samuraihistoryculture.substack.com/p/ishi-otoshi)
- [Ishigakiyama Ichiya Castle (Wikipedia)](https://en.wikipedia.org/wiki/Ishigakiyama_Ichiya_Castle)
- [Siege of Odawara 1590 (Wikipedia)](https://en.wikipedia.org/wiki/Siege_of_Odawara_(1590))
- [Tai-no-shiro (JAANUS)](https://projects.mcah.columbia.edu/jaanus/node/857)
- [Goryōkaku (Wikipedia)](https://en.wikipedia.org/wiki/Gory%C5%8Dkaku)
- [Shinagawa Daiba Forts (japancastle.jp)](https://www.japancastle.jp/2017/07/Shinagawa-Daiba-Forts.html)
- [Tanegashima (Wikipedia)](https://en.wikipedia.org/wiki/Tanegashima_(gun))
- [Matchlock guns and samurai (TheCollector)](https://www.thecollector.com/matchlock-guns-samurai-warfare/)
- [Planning for the Battle of Iwo Jima (Wikipedia)](https://en.wikipedia.org/wiki/Planning_for_the_Battle_of_Iwo_Jima)

**Egypt**

- [Buhen (Wikipedia)](https://en.wikipedia.org/wiki/Buhen)
- [Fortified cities in ancient Egypt (Brewminate)](https://brewminate.com/fortified-cities-in-ancient-egypt/)
- [Shalfak (Wikipedia)](https://www.wikipedia.org/wiki/Shalfak)
- [Uronarti Regional Archaeological Project (Antiquity)](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/E26AB262D6EF7132C7B41C17F71FEB79/S0003598X19001832a.pdf/the-uronarti-regional-archaeological-project-second-cataract-fortresses-and-the-western-desert-of-sudan.pdf)
- [Uronarti fortress plan (Brown University)](https://sites.brown.edu/urap/?p=65)
- [Medinet Habu migdol (MIT Dome)](https://dome.mit.edu/handle/1721.3/118130)
- [Medinet Habu (Museo Egizio)](https://archiviofotografico.museoegizio.it/en/archive/theban-region/medinet-habu/funerary-temple-of-ramesses-iii/)
- [Bar Lev Line (Wikipedia)](https://en.wikipedia.org/wiki/Bar_Lev_Line)
- [Baki Zaki Youssef (Ahram Online)](https://english.ahram.org.eg/News/303275.aspx)

**England**

- [Castles through time (English Heritage)](https://www.english-heritage.org.uk/castles/castles-through-time/)
- [List of Device Forts (Wikipedia)](https://en.wikipedia.org/wiki/List_of_Device_Forts)
- [Palmerston Forts (Wikipedia)](https://en.wikipedia.org/wiki/Palmerston_Forts)
- [List of Palmerston Forts around Plymouth (Wikipedia)](https://en.wikipedia.org/wiki/List_of_Palmerston_Forts_around_Plymouth)
- [Palmerston's Follies (napoleon.org)](https://www.napoleon.org/en/history-of-the-two-empires/articles/palmerstons-follies-a-reply-to-the-french-threat)

**Weapons and rates**

- [Longbow rate myths (Tastes of History)](https://www.tastesofhistory.co.uk/amp/dispelling-some-myths-archers-shooting-twelve-arrows-a-minute)
- [Brown Bess (History of War)](https://www.historyofwar.org/articles/weapons_brown_bess.html)
- [Small arms glossary (American Battlefield Trust)](https://battlefields.org/learn/articles/glossary-small-arms-across-three-wars)
- [Napoleonic artillery (History of War)](https://www.historyofwar.org/articles/weapons_artillery_napoleonic.html)
- [French artillery (warhistory.org)](https://warhistory.org/article/french-artillery-napoleonic-wars-iii)
- [Canon de 8 Gribeauval (Wikipedia)](https://en.wikipedia.org/wiki/Canon_de_8_Gribeauval)

---

## 23. Change log

| Date | Change |
|---|---|
| 2026-10-23 | First version. All decisions from the design talks so far. Victory set to destroying the enemy capital. Fortify menu: Tight, Roomy and 0 or more nation specials (Japan 2, Egypt 1, England 1). |
| 2026-10-23 | Answered open questions. Stone added as a resource. No navy or air in version 1, so the Modern landmark is now a Command bunker and Egypt's SAM umbrella moved to Future. Hit chance shows as labels. Relic and Wonder victories added as lobby options (relics can't be kept in the capital). Wonder sites removed: wonders build in any city. Gather caps rise with city level, boosted by Commerce research. |
| 2026-10-23 | Full unit rosters for Japan, Egypt and England across 8 ages (sections 5.4 to 5.7). Support units and wonders added (5.8, 5.9). Unit look rules added to section 3. Relic hold time locked at 10 minutes. Great Wonder locked at 10 minutes to build and a 15 minute countdown. |
| 2026-10-23 | Bridges removed for now (moved to Future). Rivers are crossed at fords, which act as choke points with mountain passes and forest gaps. Engineers no longer build bridges. |
| 2026-10-23 | The game ends at the Enlightenment age for now. Industrial, Modern and Information ages, their units and vehicles, and the Enlightenment units moved to Future. Oil is not used until then. |
| 2026-10-23 | Late ages (milestone 8), rail stations and trains are post-MVP. |
| 2026-10-24 | Auto Farms places one farm per click on the next best slot (not every free slot at once). |
| 2026-10-24 | Rare resources detailed (6.3): 6 kinds with small bonuses, 36 wealth a minute per merchant, one in every start territory. Merchants cost food and timber (no wealth). |
| 2026-10-24 | Play-test round 1: gather rates doubled; Retreat is a button (run to the nearest city, 25 percent less damage, no orders until arrival) and the retreat rule is gone; every unit always runs; morale removed; compact icon GUI; buildings on foundations and no overlaps; farms side by side; one bell sound on and one off; first founded Town Hall costs no Wealth; Market buy and sell; box select prefers military; wall Timber costs cut; attack move and forgiving right-click attack; Auto Scout on scouts; healing in cities; easy-to-see deposits; city fire grows with sheltered citizens. Numbers are in the sections above; old morale bonuses now give melee skill, aim or fatigue effects (9.10). |
| 2026-10-24 | Play-test round 2: the general's rally before an attack and generals never charge (10.2); break a Town Hall to 10 percent for a 30 second capture countdown with no general (7.3, 13.1); any enemy building can be burned with torches (7.2); towers and forts hit harder (8.1); trade roads worn by caravans (6.4); a Leave army button in the squad bar (10.1). |
| 2026-10-24 | Play-test round 3: Man the walls (archers on wall tops with Defend City or a right-click, more range and aim, half of ranged hits miss) (8.1, 10.3); Dig ditch and Flood moat round a walled city (8.1). |
| 2026-10-24 | Play-test round 4: world sounds fade with distance and are silent across the map; idle citizen button above the minimap; army formation moves (9.9); archers and siege lose about 15 percent range and some damage, siege moves about 35 percent faster, cavalry stronger, city and tower arrows weaker, no ranged kiting (step back and shoot); Library and Temple queue and upgrades (6.5); a hero and an elite squad per nation (5.8); smooth ditch look. |
| 2026-10-24 | Play-test round 5: standalone forts and merchants anywhere but enemy territory (8.7, 6.3); castle upgrades: wall to gate, tower bolt and stone throwers, hoardings, iron-bound gates, guard animals per nation (8.7.1); the general's Siege Camp (10.2); trees fall and regrow, mines beside deposits (6); no sound for finished wall pieces, a soft trained sound; recorded music: The King's Resolve (menu), The Crossroads of Ages (in game), Tension se monte (battle); idle citizen button on the right edge. |
| 2026-10-24 | Play-test round 6: gather upgrades at the Woodcutter Camp, Mine and Farm (3 steps each); Houses (+5 population); scholars wander, talk, shelter, and their University shoots back; men on walls stand on the wall walk (Japan palisade gets a plank fighting step, Japan stone wall a stone shelf) and can be hit by archers, towers and ladder men; the hoe is held blade down. |
| 2026-10-24 | Play-test round 7: trees grow back in about 1 to 2 minutes on any ground (6); Defend City spreads the foot on posts round the city and they dig in on their own, free and at once (10.3); a building clears own field works under it. |
| 2026-10-27 | Graphics round: the first caravan lays its trade road behind it as it goes, like Rise of Nations (6.4); trade roads were invisible before (fixed); nicer terrain, water, sky, light and ground cover. |
| 2026-10-28 | Play-test round 8: ranges set by Rise of Nations ratios (foot bows 34 to 44 m, towers 48 m, siege 64 to 86 m) (9.2); large shields block most arrows from the front, a standing shield wall more (9.7); musket balls and round shot go through several men; merchants can share a rare site (up to 4, output split; enemy land pays half) (6.3); Defend City patrols and sallies out against besiegers while archers stay on the walls (10.3); Conquer City marches fast and runs in steps: stage, breach, archers behind pavises, storm, take (10.3); a hand order ends the army order (10.1); hotkey caps on every command; 3 open maps and wider mountain passes (16); cannon craters, wall chunks and holes; free sound picks offered for approval; ChatGPT icon list (docs/ICON_PROMPTS.md). |
| 2026-10-28 | Round 8, part 2: Rome is the fourth nation (5.3a, 5.7a): a phalanx with locked shields when the army's general is near, strong against arrows, weak to guns and cannon; one weak cavalry unit (Equites). Compact training tiles in the building panel (AOE4 style). Softer ground, autumn trees and layered cliffs. Painted icon files replace inline icons when present. |
| 2026-10-28 | Play-test round 9: squads heal anywhere inside the city limits (9.1); idle priests walk to wounded friends within 45 m and heal a wound in 10 s (was 25 s); attack move fights the nearest enemy, switches to a nearer one and stops chasing after 50 m (an attack-move click on an enemy squad no longer locks on it); gunpowder infantry fire rank volleys, reload in about 14 s, hit harder and leave a smoke bank with a volley crack (9.4); Rome's phalanx is now the testudo (legion march): a square block with a shield roof that keeps formed on a march under missile fire. The name phalanx is kept for a Greek nation. |
| 2026-10-29 | Play-test round 10: buildings may go on free farm slots and farms go anywhere by hand (6.2); age up at the Town Hall, and the Town Hall grows with city level and age (3); bell shelters in the Town Hall (+5 per city level), forts (20) and Watch Forts (10) by nearest room (7.5); Watch Fort Arrow Slits and Fire Arrows, burning men (8.1); families and kids in Houses, scholars hide reliably (6.2); squads sprint to catch their army, Add and Remove army buttons, priests join armies (10.1); heroes lead armies, general orders in their own group, squads fight back on Conquer and Siege marches (10.2); gang-up melee (9.6); city healing and refill when out of combat for 5 s, healing buildings 3x (9.1); priests heal in battle slowly and 2x faster out of it; retreats can be caught (10.3); Town Hall builds in 120 s; walls cost half; Market buys keep the price; leaf-card trees and painted ground. |
| 2026-10-29 | Round 10b: nation identities (England defences, Rome infantry, Japan speed, Egypt resources and chariots), 6 uniques and a signature building with a power per nation (5.8a); the Forge and squad abilities (5.8b); out-of-supply penalty replaces attrition deaths (7.1); balance pass (5.8b); the attack glow is a short warning, not a lasting red tint (11); generals have 4x toughness and cannot be targeted while their guard stands within 25 m (10.2). |
| 2026-10-29 | Play-test round 11: skirmish map preview with start spots; farmers work the crop rows, not the hut; explored ruins crumble to dust and vanish; bodies rot to bones (2.5 min) and fade (2 min more); generals from age 2; Delete button and key (press twice) for own buildings (5 s collapse, no ruin) and squads; Attack Area replaces Attack Region; Easy and Normal AI weaker with small early waves; Roman title screen with a legion marching round a walled city; new logo, centred main menu. |
| 2026-10-29 | Play-test round 12: capitals are captured, not destroyed: an attack burns the capital Town Hall to 10 percent and then takes the city (7.3, 13.1); line upgrades are timed research at the training building (5.4); caravans trade with allies after Trade Routes (6.4); squads of an army that are away from it sprint to the fight on an attack order; archers and gunmen walk into range, stop and keep shooting (no back-off from melee their own troops hold), guns fire about 6 a minute (9.4); the general's aura ring and an in-range count in the army panel; visible cannon balls with smoke trails, bigger impacts, men thrown; 3 cannons break a gate in about a minute; new building fire look. |
| 2026-10-29 | Play-test round 13: squad HP pools and one hit roll per shot or swing replace the per-soldier wound and kill dice, with a counter table and health bars (9.1, 9.6, 9.7); round shot hits a squad by chance and splashes enemies only (9.8); Conquer City bombards one piece, covers with archers on pavises, braces spears against sallies, storms at the first breach and keeps ladders up; siege damage about 2.5x; the AI Siege order storms too (10.3); new cities must be inside or within 60 m of your land, 120 m apart; Temples, Universities, Wonders, ages and Theocracy push borders and the stronger border takes contested land (7.1, 7.6). |
| 2026-10-30 | Play-test round 14: men attacking a building surround it in rings on all sides (7.2); scholars take no population and a University keeps at most 7 (6.2); the Desert map: dunes, mesas, wadis and oases, scarce wood (16); leafy bushes; recorded battle sounds and a battle bed under big melees. |
| 2026-11-12 | Play-test round 16 (16b): Kirikomi for Japan's sword squads (5.8a); Fortify prices at once and rings that fit tight ground (8.2); cities and forts in tight places (7.6); better maps (16); guns deadlier up close with a closing volley (9.4, 9.7); field battles in a battle line with cavalry wings and reserves, no crowd (9.6); stances stick (10.1); a siege that runs itself: battery work, suppression, ladders, no storm without engines on bad odds, attacks on the besieging army met in line, open towns fought as a field battle first (10.3); armies with sense: weigh, break off, hold back, respect towers, react on the march, gather, no lone heroes (10.3); the villager mallet lands flat. |
| 2026-11-12 | Round 16c (the user: armies kept forming a line and falling back): Conquer City takes a fair fight, no standing to, no new line after a fight; armies hold back only from an enemy 1.67 times stronger; Aggressive armies always commit; riders ride out earlier (10.3). |
| 2026-12-21 | Play-test round 17: attacks commit and push and no longer freeze in front of the enemy, archers and riders answer enemies who shoot from afar, squads in a siege turn back about half as often, lost squads fixed (10.3, 14); the computer finds the enemy capital past Free Cities, goes for a wonder or relic countdown, signs treaties, moves the Mongol camp, builds Barracks before walls (14); Auto Scout gets through where a Free City blocks the way; a war move for each of the nine expansion nations (5.8c); a war cry for each of the nine expansion heroes (5.8d); the Last Bell (7.3); thieves' camps (12.2); Thirteen Starts (15); one-piece nation panel, a bottom dock that fits its content, the training queue at the building; three passes on odd models. Ideas for later: `docs/GAMEPLAY_IDEAS.md`, `docs/PLAYSTYLES.md`, `docs/HUD_REVIEW.md`. |
| 2026-12-26 | Life pass, round 18 (the user: a work elephant that stands still makes no sense): work you can see (6.8), first of all the Khmer elephant that hauls logs and the pilgrims of the Temple Mountain; how a start looks (15); thieves at their fire and a prize cart to guard (12.2); orders in a melee work at once, and hits, charges and abilities show (9.6); citizens sent far arrive, groups march without walking back and turn about at once, and guns, engines and archers no longer stand on top of each other. |
| 2026-12-27 | The user: no glowing wood mark over the Khmer elephant; every Khmer city comes with an elephant, you can build one, and a click on a farm makes it gather grain (6.8, 15) |
