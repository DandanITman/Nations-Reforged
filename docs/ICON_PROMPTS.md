# Icon list and image prompts for Nations Reforged

Every icon the game needs, and ready-to-paste prompts to make them with ChatGPT image generation.
Made in play-test round 8 (2026-10-28) from the UI code (`src/ui`, `src/menu`, `src/game/TimeControls.ts`) and the data files in `src/data`. No game code was changed.

**467 icons** on **30 sheets** of up to 16: 411 painted tiles and 56 MONO silhouettes (flat white, the game tints them).

## Totals

| Category | Icons |
|---|---|
| Economy | 13 |
| Units | 107 |
| Buildings | 29 |
| Wonders and victory | 16 |
| Research | 53 |
| Empire | 8 |
| Orders | 35 |
| Commands | 28 |
| Defense | 45 |
| Map | 22 |
| Alerts and notices | 29 |
| System (HUD and menus) | 26 |
| MONO (tinted by the game) | 56 |
| **Total** | **467** |

By folder (the folder is also the category the file goes in):

| Folder | Icons | Ids come from |
|---|---|---|
| `resources/` | 7 | data/resources.ts |
| `rares/` | 6 | data/rares.ts |
| `commands/` | 28 | UI buttons |
| `units/` | 107 | data/units.ts (UNIT_TYPES) |
| `buildings/` | 26 | data/buildings.ts |
| `guards/` | 3 | data/guards.ts (GUARDS) |
| `wonders/` | 12 | data/wonders.ts |
| `victory/` | 4 | skirmish options, objectives |
| `techs/` | 41 | data/techs.ts |
| `tracks/` | 4 | data/techs.ts (TechTrack) |
| `ages/` | 8 | data/ages.ts |
| `nations/` | 3 | data/nations.ts |
| `governor/` | 5 | sim/types.ts (GovernorFocus) |
| `orders/` | 17 | data/armies.ts (ARMY_ORDERS) + frontLinePush |
| `stances/` | 5 | sim/types.ts (Stance) |
| `formations/` | 2 | ui/commandIcons.ts |
| `doctrines/` | 3 | data/armies.ts (DOCTRINES) |
| `skills/` | 5 | data/armies.ts (GENERAL_SKILLS) + Strike Camp |
| `traps/` | 22 | data/traps.ts |
| `fieldworks/` | 11 | data/fieldworks.ts |
| `castle/` | 6 | data/castle.ts (PIECE_UPGRADES) |
| `layouts/` | 6 | data/forts.ts (FortLayout) |
| `objectives/` | 11 | data/objectives.ts |
| `landmarks/` | 5 | data/objectives.ts (LANDMARK) |
| `relics/` | 6 | data/relics.ts |
| `menu/` | 10 | menu/*.ts |
| `hud/` | 16 | TopBar, TimeControls, panels |
| `cries/` | 3 | data/heroes.ts (HERO_ABILITIES) |
| `alerts/` | 6 | data/alerts.ts |
| `notes/` | 23 | ui/notify*.ts (SimEvent kinds) |
| `badges/` | 19 | ui/badge.ts (BadgeGlyph) |
| `roles/` | 8 | ui/badge.ts (UnitRole) |
| `markers/` | 12 | ui/Minimap.ts and mark files |
| `states/` | 17 | ui/icons.ts, SelectionPanel |

What the game shows today for these icons:

| Today | Icons | Meaning |
|---|---|---|
| SVG | 117 | Has its own small inline SVG. The new PNG replaces it. |
| Shared | 97 | Borrows another icon (for example every trap shows the same spike pit). |
| Glyph | 147 | A generic canvas glyph per unit line or role, so many units look the same. |
| Placeholder | 18 | Marked as a placeholder in the code (a triangle, a chevron). |
| None | 88 | No icon: text only, or nothing at all. |

Biggest gaps found:

- **Units.** None of the 107 unit types has its own picture. Train tiles and selection tiles show one glyph per line (`src/ui/badge.ts`), so Yari Ashigaru, Billmen and every other spear unit look the same. Generals and engineers fall back to a plain diamond.
- **Wonders.** All 12 wonders show the same placeholder triangle (`BUILDING_ICONS.wonder`). The map sites `signal_tower`, `landmark` and `dam` are placeholders too.
- **Traps.** All 22 traps share one spike pit icon (`TRAP_ICON`). All 6 fort layouts share the wall icon.
- **Research.** 39 of the 41 techs borrow a building or track icon (only Ballistics and Reliquary have their own) (`TECH_ICONS` in `src/ui/commandIcons.ts`). The 4 Military techs all show crossed swords.
- **No icon at all:** field works, relics, rare goods (one shared diamond), ages, nation crests, governor foci, victory types, alerts and every notice card, menu buttons, market buy and sell, the three hero war cries (one shared icon).

## Style guide

### Recommended look: painted bronze tile

One look for every painted icon, so 467 icons made over many chats still read as one set.

- **Shape:** a square tile with softly rounded corners. A thin aged-bronze rim, slightly embossed. Inside the rim, a dark field in the category colour (table below) with a soft lighter glow behind the subject.
- **Painting:** hand-painted digital art, like a painted miniature or the icons of a classic historical strategy game. Visible soft brush texture, warm and slightly muted colours. Not flat vector, not cartoon, not anime, not photo, not a 3D render, not pixel art.
- **Subject:** one subject, centred, about 70 percent of the tile. A strong silhouette that still reads at 32 px. Show what tells units apart, big: headgear, weapon, shield, mount (GDD 3, "Unit look"). People and buildings in 3/4 view. No scenery, at most a hint of ground.
- **Light:** soft light from the top left, soft shadow to the bottom right, a thin dark outline round the subject.
- **Nation colours** (GDD 3): Japan red and black lacquer with cream, Egypt gold and lapis blue with white linen, England red and navy with off-white.
- **Never:** text, letters, numbers, labels, watermarks, a frame round the whole sheet, grid lines.

Two other looks, if you prefer one. All prompts below use the recommended look, so swap the master prompt's "Look" lines if you pick one of these:

- **Engraved medallion:** two-tone copper-engraving line art on a round parchment medallion, like an old map legend. Easiest to keep the same across chats, less colour.
- **Heraldic enamel:** bold flat enamel colours inside gold outlines on a shield-shaped plaque, like heraldry. Very readable, more stylised.

### Field colour per category

The rim is aged bronze everywhere. The field inside the rim tells the category:

| Field | Colour | Hex | Used for |
|---|---|---|---|
| Economy | deep olive green | #3E4A2A | Resources, rare goods, civil units (citizens, scouts, supply, merchants, caravans, scholars, priests), market and farm buttons, governor foci |
| Military | oxblood red | #5A2420 | Military units, generals, engineers, heroes, elite squads, guard animals |
| Buildings | warm umber brown | #4E3B28 | Buildings, forts, map sites, kennels |
| Defense | cold slate grey | #3A3F45 | Traps, field works, castle upgrades, fort layouts, Fortify, Traps, ditch, moat and wall buttons |
| Orders | steel blue | #253A52 | Army orders, stances, formations, doctrines, general skills, hero war cries, squad commands |
| Research | deep indigo violet | #352B55 | Techs, track badges, age-up, line upgrade, ages |
| Map and wonders | deep teal | #1F4A48 | Map objectives, landmark stages, relics, wonders, victory types |
| Alerts | ember red-orange | #6E2E12 | The six alerts (attack, city lost, objective lost, route missing, idle, low income) |
| Notices | dark ochre | #5C4A1E | Notice cards (research done, city captured, gold rush and the rest) |
| System | charcoal | #26282C | HUD and menu buttons |
| Nation | the nation's own primary colour | per nation | Nation crests only |

**Gilded rim** instead of bronze marks the special things: unique units (the * names of GDD 5.5 to 5.7), elite squads, heroes, wonders, relics and nation crests. The three Great Wonders also get a small laurel wreath at the bottom of the rim. The tables mark these with *.

**MONO icons** are the exception. They are flat pure white silhouettes with no tile, no rim and no shading. The game tints them: unit line badges sit on a player-colour shield over squads, role tokens on civil units, map markers on the minimap, and squad tile states are 12 px marks in the text colour. They must read at 12 px, so keep them very bold and simple.

### Sizes and export

- ChatGPT makes one **1024 x 1024** sheet per batch: an exact **4 x 4 grid of 256 x 256 cells**, one icon per cell, transparent background.
- Cut each sheet into 16 files of **256 x 256 PNG, 32-bit with alpha (sRGB)**. Keep them at 256: the game downscales (64 px for 32 css px buttons on a 2x screen, down to 24 px).
- Painted tiles fill about 232 px of the 256 cell (a 12 px clear margin). MONO silhouettes fill about 200 px.
- No detail finer than about 8 px at 256: it becomes less than 1 px in game.
- One way to cut a sheet (ImageMagick): `magick sheet_05.png -crop 4x4@ +repage +adjoin cell_%02d.png`. Cells come out 00 to 15 in reading order, which is the order of the rows in each table. Rename them to the file names in the table.

### File names

- Path: `src/assets/icons/<folder>/<id>.png`. The tables show `<folder>/<id>.png`.
- The game ships WebP (play-test round 15). Drop the new PNG in `src/assets/icons/<folder>/` or in `art/icons-png/<folder>/`, then run `python .claude/icons-webp.py`. A PNG dropped in `src/assets/icons/` shows at once only for a new icon id. For a repaint of an icon that already has a WebP, the old WebP still shows until you run the script. It moves the PNG to `art/icons-png/<folder>/<id>.png` (the source art, not bundled), writes `src/assets/icons/<folder>/<id>.webp` at 128 by 128 (lossy quality 90; lossless for MONO icons and fine detail) and prints the sizes.
- `<id>` is the id exactly as the code spells it, case kept (`jp_yari_ashigaru`, `attackRegion`, `military_1`). Vite serves `public/` as is and a deployed server is case sensitive, so do not change case.
- Ids marked `UI:` in the tables do not exist in the data files: they name a button or a mark. Use them as given.
- Keep the raw sheets out of `public/` (it is copied into the build): save them as `art/icon-sheets/sheet_NN.png`.

### How to run a session in ChatGPT

1. Open a new chat. Paste the master prompt below. Wait for "Ready".
2. Paste one sheet prompt at a time. Check the sheet: 16 cells, nothing touching the cell edges, no text, transparent background. If one cell is wrong, ask for that cell again ("Redo cell 7 only, same sheet, same style").
3. When sheet 01 looks right, keep it. In every later chat, upload sheet 01 first with "Match the style of this sheet exactly", then paste the master prompt. This keeps the set the same across chats.
4. ChatGPT sometimes adds a white or checker background. Say "the background must be truly transparent (alpha), not white and not a checker pattern".
5. Do units in order (sheets 02 to 08) in the same chat if you can: the soldiers then share one painting hand.

## Master prompt

Paste this once at the start of each chat.

```text
You are making game icons for Nations Reforged, a historical real-time strategy game with three nations (Japan, Egypt and England) from the Ancient age to the Gunpowder age: cities, castles, armies, generals, heroes, siege engines, rare goods and wonders. I will ask for many icon sheets in this chat. Every icon on every sheet must follow these rules exactly, so all icons look like one set.

SHEET FORMAT
- One square 1024x1024 image with a truly transparent background (PNG alpha, not white, not a checker pattern).
- An exact 4x4 grid of equal 256x256 cells. One icon centred in each cell, in reading order: left to right, then top to bottom. Each icon stays inside its own cell with a clear margin; nothing touches or crosses a cell edge.
- If I list fewer than 16 icons, leave the remaining cells empty and transparent.
- No text anywhere: no letters, numbers, labels, captions, watermarks or signatures. No grid lines, no frame around the sheet.

PAINTED TILES (every sheet unless I say MONO)
- Look: hand-painted digital icon, like a painted miniature or the icons of a classic historical strategy game. Soft visible brush texture, warm and slightly muted colours. Not flat vector, not cartoon, not anime, not photo, not 3D render, not pixel art.
- Shape: a square tile with softly rounded corners filling about 90 percent of the cell. A thin aged-bronze rim, slightly embossed with a faint bevel. When I write [gilded], the rim is bright gold instead. Inside the rim: a dark field in the colour I give, with a soft lighter glow behind the subject.
- Subject: one subject per tile, centred, about 70 percent of the tile, with a strong clear silhouette that still reads when the icon is shrunk to 32 pixels. Show the telling parts big: headgear, weapon, shield, mount. People and buildings in 3/4 view. No background scenery, at most a hint of ground.
- Light: soft light from the top left, soft shadow to the bottom right, a thin dark outline around the subject.
- Nation colours when a nation is named: Japan red and black lacquer with cream; Egypt gold and lapis blue with white linen; England red and navy with off-white.
- Historical and grounded: real arms, armour and buildings of the age named. No fantasy, no magic glow except where I ask for a soft light.

MONO SHEETS (only when the sheet says MONO)
- No tile, no rim, no field. Each icon is one flat pure white (#FFFFFF) silhouette on the transparent background: no shading, no outline, no gradient, no colour.
- Very bold and simple, readable at 12 pixels, filling about 80 percent of the cell.

Reply "Ready" and wait for the first sheet.
```

## Sheets

Each sheet has a prompt to paste and a table. The table rows are in cell order. "Today" says what the game shows now.

### Sheet 01: Economy: resources, rare goods, trade (16 icons)

```text
Sheet 01 of 30. Follow the rules from my first message exactly.
Field colour: deep olive green (#3E4A2A) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
1. a golden wheat sheaf tied with twine
2. three stacked cut logs showing pale end grain
3. three dressed grey stone blocks stacked as a small pyramid
4. two dark iron ingots with a bright steel edge
5. a small stack of gold coins with one coin standing in front
6. an open old book with a blue ribbon and soft light from its pages
7. a glossy black oil drop over a small wooden barrel
8. the head and flying mane of a wild brown horse
9. a cloth sack spilling red and orange spice powder and cinnamon sticks
10. a rolled bolt of shining crimson silk with a loose fold
11. three cut gems: a red ruby, a green emerald and a blue sapphire
12. a clay wine amphora with a bunch of purple grapes
13. a small heap of white salt crystals in a wooden scoop
14. a coin purse with a green arrow pointing into it
15. a coin purse with gold coins pouring out of it
16. a merchant pack and walking staff with a forward arrow
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `resources/food.png` | `food` | Top bar, costs, governor, market (icons.ts RESOURCES) | SVG | Wheat sheaf |
| 2 | `resources/timber.png` | `timber` | Top bar, costs, governor, market | SVG | Cut logs |
| 3 | `resources/stone.png` | `stone` | Top bar, costs, governor, market | SVG | Stone blocks |
| 4 | `resources/metal.png` | `metal` | Top bar, costs, governor, market | SVG | Iron ingots |
| 5 | `resources/wealth.png` | `wealth` | Top bar, costs, governor | SVG | Gold coins |
| 6 | `resources/knowledge.png` | `knowledge` | Top bar, costs, governor | SVG | Open book |
| 7 | `resources/oil.png` | `oil` | Top bar (Industrial age and later) | SVG | Oil drop |
| 8 | `rares/horses.png` | `horses` | Rare site card, minimap (one shared diamond today) | Shared (RARE_ICON) | Wild horses |
| 9 | `rares/spices.png` | `spices` | Rare site card, minimap | Shared (RARE_ICON) | Spices |
| 10 | `rares/silk.png` | `silk` | Rare site card, minimap | Shared (RARE_ICON) | Silk bolt |
| 11 | `rares/gems.png` | `gems` | Rare site card, minimap | Shared (RARE_ICON) | Gems |
| 12 | `rares/wine.png` | `wine` | Rare site card, minimap | Shared (RARE_ICON) | Wine |
| 13 | `rares/salt.png` | `salt` | Rare site card, minimap | Shared (RARE_ICON) | Salt |
| 14 | `commands/buy.png` | `UI: buy` | Market buy buttons (BuildingPanel, text price only) | None | Buy |
| 15 | `commands/sell.png` | `UI: sell` | Market sell buttons (BuildingPanel, text price only) | None | Sell |
| 16 | `commands/sendMerchant.png` | `UI: sendMerchant` | Rare card "Send a merchant" button | Shared (RARE_ICON) | Send merchant |

### Sheet 02: Units 1: spear line and gunpowder infantry (15 icons)

```text
Sheet 02 of 30. Follow the rules from my first message exactly.
Field colour: oxblood red (#5A2420) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Row 1 Japan, row 2 Egypt, row 3 England, row 4 gunpowder infantry. Knees-up figure, 3/4 view, weapon held clearly.
1. Japan, Ancient age: a Yayoi spearman, hair tied in loops at the ears, plain hemp tunic, bronze-headed hoko spear, no armour
2. Japan, Classical age: a frontier guard in iron lamellar armour and a round iron helmet, straight spear and small wooden shield
3. Japan, Medieval age: an ashigaru foot soldier, conical jingasa hat, red-lacquered cuirass, long yari spear, small sashimono flag on his back
4. Japan, Gunpowder age: an ashigaru with a very long nagae-yari pike held upright, black jingasa hat, red okegawa cuirass
5. Egypt, Ancient age: an Old Kingdom spearman, white linen kilt, bare chest, tall round-topped cowhide shield, bronze spear
6. Egypt, Classical age: a spearman behind a tall rectangular tower shield painted gold and lapis blue, striped headcloth, spear over the shield
7. Egypt, Medieval age: a Fatimid spearman, turban wound round a helmet, mail shirt, large round shield, long spear
8. Egypt, Gunpowder age: an azab infantryman with a tall red felt cap, long pike held upright, quilted coat
9. England, Ancient age: a Celtic Briton with blue woad marks, checked trousers, small oval shield, ash spear
10. England, Classical age: an Anglo-Saxon fyrd spearman, leather cap, wool tunic, painted round shield, spear
11. England, Medieval age: a billman with a long English bill (hooked polearm), kettle hat, padded jack with a red cross [gilded]
12. England, Gunpowder age: a pikeman in a steel morion helmet and breastplate, long pike held upright, navy coat
13. Japan, Gunpowder age: an ashigaru aiming a tanegashima matchlock, black jingasa hat, glowing match cord, red cuirass [gilded]
14. Egypt, Gunpowder age: a tufekci musketeer with a tall white felt cap and a long musket, blue coat with gold sash
15. England, Gunpowder age: a musketeer with a wide-brimmed hat, matchlock musket on his shoulder, bandolier of powder flasks, red coat
Cells 16 to 16: leave empty and transparent.
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `units/jp_hoko_spear.png` | `jp_hoko_spear` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Japan spearman, Ancient |
| 2 | `units/jp_sakimori_guard.png` | `jp_sakimori_guard` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Japan spear guard, Classical |
| 3 | `units/jp_yari_ashigaru.png` | `jp_yari_ashigaru` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Yari Ashigaru |
| 4 | `units/jp_nagae_pike.png` | `jp_nagae_pike` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Nagae Pikemen |
| 5 | `units/eg_menfat_spear.png` | `eg_menfat_spear` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Menfat Spearmen |
| 6 | `units/eg_tower_shield.png` | `eg_tower_shield` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Tower-Shield Spearmen |
| 7 | `units/eg_fatimid_spear.png` | `eg_fatimid_spear` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Fatimid Spear Guard |
| 8 | `units/eg_azab_pike.png` | `eg_azab_pike` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Azab Pikemen |
| 9 | `units/en_briton_spear.png` | `en_briton_spear` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Briton Spearmen |
| 10 | `units/en_fyrd_spear.png` | `en_fyrd_spear` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Fyrd Spearmen |
| 11 | `units/en_billman.png` | `en_billman` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Billmen * |
| 12 | `units/en_pikeman.png` | `en_pikeman` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Pikemen |
| 13 | `units/jp_teppo_ashigaru.png` | `jp_teppo_ashigaru` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Teppo Ashigaru * |
| 14 | `units/eg_tufekci.png` | `eg_tufekci` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Tufekci Musketeers |
| 15 | `units/en_musketeer.png` | `en_musketeer` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Musketeers |

### Sheet 03: Units 2: shock line and field artillery (16 icons)

```text
Sheet 03 of 30. Follow the rules from my first message exactly.
Field colour: oxblood red (#5A2420) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Japan first, then Egypt, then England, then the three field guns.
1. Japan, Ancient age: a Yayoi warrior with a bronze straight sword and small wooden shield, hair in ear loops, hemp clothes
2. Japan, Classical age: a Kofun-era warrior in iron lamellar armour and a peaked iron helmet, straight tachi sword
3. Japan, Medieval age: a warrior monk, white cloth hood covering all but the eyes, dark robes over armour, naginata glaive [gilded]
4. Japan, Gunpowder age: a samurai in full red and black lacquered armour, kabuto helmet with a large gold crest, katana raised [gilded]
5. Japan, elite squad: an Iga shinobi crouching, dark indigo clothes, face wrapped, short straight sword held low [gilded]
6. Egypt, Ancient age: a warrior with a bronze khopesh sickle-sword, gold and blue striped headcloth, linen kilt, small shield [gilded]
7. Egypt, Classical age: a Medjay desert warrior, leather harness, small hide shield, bronze battle axe raised [gilded]
8. Egypt, Medieval age: a Fatimid guardsman in mail and lamellar, turban over a pointed helmet, curved scimitar, large round shield
9. Egypt, Gunpowder age: a Mamluk foot guard in heavy mail and plates, tall turbaned helmet, scimitar, small round shield
10. England, Ancient age: a Celtic warrior with limed spiky hair, gold torc, long iron sword, small shield, blue woad
11. England, Classical age: a huscarl in mail and a nasal helmet swinging a two-handed Dane axe
12. England, Medieval age: a man-at-arms in plate armour and a visored bascinet, sword and heater shield in red and navy
13. England, Gunpowder age: a Yeoman of the Guard in a red Tudor tunic with gold trim, flat Tudor bonnet, partisan polearm [gilded]
14. Japan, Gunpowder age: a breech-loading Kunikuzushi swivel cannon on a black wooden carriage, small crewman with a rammer [gilded]
15. Egypt, Gunpowder age: a long bronze culverin on a two-wheeled carriage, gold and blue fittings, crewman with a rammer
16. England, Gunpowder age: a bronze saker cannon on a red two-wheeled carriage, crewman with a rammer
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `units/jp_bronze_sword.png` | `jp_bronze_sword` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Bronze Swordsmen |
| 2 | `units/jp_tachi_warrior.png` | `jp_tachi_warrior` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Tachi Warriors |
| 3 | `units/jp_sohei.png` | `jp_sohei` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Sohei * |
| 4 | `units/jp_samurai.png` | `jp_samurai` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Samurai * |
| 5 | `units/jp_iga_shinobi.png` | `jp_iga_shinobi` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Iga Shinobi (elite) * |
| 6 | `units/eg_khopesh.png` | `eg_khopesh` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Khopesh Warriors * |
| 7 | `units/eg_medjay.png` | `eg_medjay` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Medjay * |
| 8 | `units/eg_fatimid_guard.png` | `eg_fatimid_guard` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Fatimid Guard |
| 9 | `units/eg_mamluk_foot.png` | `eg_mamluk_foot` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Mamluk Foot Guard |
| 10 | `units/en_briton_warband.png` | `en_briton_warband` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Briton Warband |
| 11 | `units/en_huscarl.png` | `en_huscarl` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Huscarls |
| 12 | `units/en_man_at_arms.png` | `en_man_at_arms` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Men-at-Arms |
| 13 | `units/en_yeoman_guard.png` | `en_yeoman_guard` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Yeomen of the Guard * |
| 14 | `units/jp_kunikuzushi.png` | `jp_kunikuzushi` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Kunikuzushi Cannon * |
| 15 | `units/eg_culverin.png` | `eg_culverin` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Mamluk Culverin |
| 16 | `units/en_saker.png` | `en_saker` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Saker Cannon |

### Sheet 04: Units 3: archer line and engineers (15 icons)

```text
Sheet 04 of 30. Follow the rules from my first message exactly.
Field colour: oxblood red (#5A2420) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
1. Japan, Ancient age: a hunter with a simple wooden bow, fur vest, bare head, quiver of reed arrows
2. Japan, Classical age: an archer with a tall asymmetric yumi bow, iron lamellar vest, quiver at the hip
3. Japan, Medieval age: a bushi archer in red and black o-yoroi armour and kabuto, drawing a very tall yumi bow
4. Egypt, Ancient age: a Nubian bowman with a simple bow, feather in a headband, leopard-skin sash
5. Egypt, Classical age: an archer drawing a recurved composite bow, linen corselet, gold and blue striped headcloth
6. Egypt, elite squad: a Kushite archer with arrows tucked into his headband, great bow, gold armlets [gilded]
7. Egypt, Medieval age: a Fatimid archer with a composite bow, turban, quilted blue coat
8. Egypt, Gunpowder age: a naffatun about to throw a flaming clay fire pot, thick felt coat, turban [gilded]
9. England, Ancient age: a Celtic slinger whirling a sling over his head, blue woad, bare head [gilded]
10. England, Classical age: a Saxon archer with a short bow, wool tunic and hood
11. England, Medieval age: an English longbowman drawing a tall yew longbow, padded jack with a red cross, cap [gilded]
12. England, Gunpowder age: a Tudor longbowman in red and white livery and a brigandine, longbow drawn [gilded]
13. Japan, engineer: a kanahori miner with a pick and a paper lantern, headband, sleeves tied back [gilded]
14. Egypt, engineer: an engineer with a surveying rod and a pick, linen headcloth, rolled plan under the arm
15. England, engineer: a sapper with a spade over his shoulder and a fascine bundle of sticks, leather cap
Cells 16 to 16: leave empty and transparent.
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `units/jp_yumi_hunter.png` | `jp_yumi_hunter` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Yumi Hunters |
| 2 | `units/jp_yumi_archer.png` | `jp_yumi_archer` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Yumi Archers |
| 3 | `units/jp_bushi_archer.png` | `jp_bushi_archer` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Bushi Archers |
| 4 | `units/eg_nubian_bow.png` | `eg_nubian_bow` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Nubian Bowmen |
| 5 | `units/eg_composite_archer.png` | `eg_composite_archer` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Composite Archers |
| 6 | `units/eg_kushite_archer.png` | `eg_kushite_archer` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Kushite Archers (elite) * |
| 7 | `units/eg_fatimid_archer.png` | `eg_fatimid_archer` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Fatimid Archers |
| 8 | `units/eg_naffatun.png` | `eg_naffatun` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Naffatun * |
| 9 | `units/en_briton_slinger.png` | `en_briton_slinger` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Briton Slingers * |
| 10 | `units/en_saxon_archer.png` | `en_saxon_archer` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Saxon Archers |
| 11 | `units/en_longbowman.png` | `en_longbowman` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Longbowmen * |
| 12 | `units/en_tudor_longbow.png` | `en_tudor_longbow` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Tudor Longbowmen * |
| 13 | `units/jp_kanahori.png` | `jp_kanahori` | Train tiles, selection tiles, line upgrade tile | Glyph (falls back to a plain diamond) | Kanahori Sappers * |
| 14 | `units/eg_engineer.png` | `eg_engineer` | Train tiles, selection tiles, line upgrade tile | Glyph (falls back to a plain diamond) | Engineers |
| 15 | `units/en_sapper.png` | `en_sapper` | Train tiles, selection tiles, line upgrade tile | Glyph (falls back to a plain diamond) | Sappers |

### Sheet 05: Units 4: light cavalry, generals and heroes (16 icons)

```text
Sheet 05 of 30. Follow the rules from my first message exactly.
Field colour: oxblood red (#5A2420) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Mounted units: show the rider and the front half of the horse (or the chariot), 3/4 view.
1. Japan, Classical age: a Kofun-era rider on a small stocky horse, iron armour, straight sword
2. Japan, Medieval age: a mounted samurai archer drawing a tall yumi from the saddle, red and black o-yoroi, billowing horo cloak [gilded]
3. Japan, Gunpowder age: a light horseman galloping with a yari, jingasa hat, light armour
4. Egypt, Classical age: a light two-horse war chariot with an archer and a driver, gold fittings, plumed horses [gilded]
5. Egypt, Medieval age: a Bedouin rider with a flowing headcloth and a curved sword, galloping
6. Egypt, Gunpowder age: a Bedouin lancer with a long lance, headcloth and blue robe, galloping
7. England, Ancient age: a Celtic war chariot pulled by two ponies, a warrior with a spear and a driver [gilded]
8. England, Classical age: a Saxon rider with a simple helmet, round shield and sword
9. England, Medieval age: a hobelar on a small hardy horse, light mail, spear
10. England, Gunpowder age: a border reiver on a shaggy nag, steel bonnet helmet, padded jack, lance [gilded]
11. Japan, general: a mounted taisho with a gilded crested kabuto, raising a gunbai war fan, horo cloak
12. Egypt, general: a mounted commander with a gilded turbaned helmet, raised scimitar, gold and blue banner behind
13. England, general: a mounted general with a plumed helmet, red sash and a baton raised, navy saddle cloth
14. Japan, hero: Minamoto no Yoshitsune on a rearing horse, ornate red and gold o-yoroi, tachi sword raised [gilded]
15. Egypt, hero: Saladin on a white horse, mail with a yellow surcoat, turbaned helmet, scimitar raised [gilded]
16. England, hero: Richard the Lionheart on a horse, crowned great helm, red surcoat with three gold lions, sword raised [gilded]
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `units/jp_kofun_rider.png` | `jp_kofun_rider` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Kofun Riders |
| 2 | `units/jp_bushi_horse_archer.png` | `jp_bushi_horse_archer` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Bushi Horse Archers * |
| 3 | `units/jp_kiba_raider.png` | `jp_kiba_raider` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Kiba Raiders |
| 4 | `units/eg_war_chariot.png` | `eg_war_chariot` | Train tiles, selection tiles, line upgrade tile | Glyph (chariot, shared) | War Chariots * |
| 5 | `units/eg_bedouin_raider.png` | `eg_bedouin_raider` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Bedouin Raiders |
| 6 | `units/eg_bedouin_lancer.png` | `eg_bedouin_lancer` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Bedouin Lancers |
| 7 | `units/en_briton_chariot.png` | `en_briton_chariot` | Train tiles, selection tiles, line upgrade tile | Glyph (chariot, shared) | Briton Chariots * |
| 8 | `units/en_saxon_rider.png` | `en_saxon_rider` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Saxon Riders |
| 9 | `units/en_hobelar.png` | `en_hobelar` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Hobelars |
| 10 | `units/en_border_reiver.png` | `en_border_reiver` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Border Reivers * |
| 11 | `units/jp_taisho.png` | `jp_taisho` | Train tiles, army panel (GENERAL_ICON star elsewhere) | Glyph (falls back to a plain diamond) | Taisho (general) |
| 12 | `units/eg_commander.png` | `eg_commander` | Train tiles, army panel | Glyph (falls back to a plain diamond) | Commander (general) |
| 13 | `units/en_general.png` | `en_general` | Train tiles, army panel | Glyph (falls back to a plain diamond) | General |
| 14 | `units/jp_yoshitsune.png` | `jp_yoshitsune` | Train tile, hero bar head (HERO_ICON crown) | Glyph (crown, shared) | Minamoto no Yoshitsune * |
| 15 | `units/eg_saladin.png` | `eg_saladin` | Train tile, hero bar head | Glyph (crown, shared) | Saladin * |
| 16 | `units/en_lionheart.png` | `en_lionheart` | Train tile, hero bar head | Glyph (crown, shared) | Richard the Lionheart * |

### Sheet 06: Units 5: siege engines and guard animals (16 icons)

```text
Sheet 06 of 30. Follow the rules from my first message exactly.
Field colour: oxblood red (#5A2420) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Engines: show the machine big with one small crewman for scale.
1. Japan, Classical age: an oyumi great crossbow on a wooden frame, loaded with a heavy bolt
2. Japan, Medieval age: an ishihajiki traction stone thrower, crewmen pulling its ropes
3. Japan, Gunpowder age: an ozutsu bombard, short fat bronze barrel on a wooden sled
4. Japan: a battering ram under a wooden roof on wheels, red and black planks
5. Egypt, Classical age: a tall wheeled siege ladder pushed by a crewman
6. Egypt, Medieval age: a manjaniq counterweight trebuchet with its arm raised
7. Egypt, Gunpowder age: a midfa bombard, bronze barrel on a heavy wooden bed, gold bands
8. Egypt: a battering ram under a hide-covered roof on wheels, gold and blue trim
9. England, Classical age: a ballista bolt thrower with torsion arms on a wooden stand
10. England, Medieval age: a counterweight trebuchet with a sling hanging from its arm
11. England, Medieval age: the Warwolf, a giant trebuchet towering over a tiny crewman, red and navy banner on top [gilded]
12. England, Gunpowder age: a wrought-iron hooped bombard on a wooden bed, big stone ball beside it
13. England: a battering ram under a timber roof on wheels, iron-capped ram head
14. Japan, guard animal: an Akita-type hunting dog with a curled tail, ears up, red cord collar
15. Egypt, guard animal: a snarling war lion with a gold and blue collar
16. England, guard animal: a war mastiff with a spiked iron collar, growling
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `units/jp_oyumi.png` | `jp_oyumi` | Train tiles, selection tiles, line upgrade tile | Glyph (bolt, shared) | Oyumi |
| 2 | `units/jp_ishihajiki.png` | `jp_ishihajiki` | Train tiles, selection tiles, line upgrade tile | Glyph (catapult, shared) | Ishihajiki |
| 3 | `units/jp_ozutsu.png` | `jp_ozutsu` | Train tiles, selection tiles, line upgrade tile | Glyph (artillery, shared) | Ozutsu Bombard |
| 4 | `units/jp_ram.png` | `jp_ram` | Train tiles, selection tiles, line upgrade tile | Glyph (ram, shared) | Battering Ram (Japan) |
| 5 | `units/eg_ladder_crew.png` | `eg_ladder_crew` | Train tiles, selection tiles, line upgrade tile | Glyph (ladder, shared) | Siege Ladder Crew |
| 6 | `units/eg_manjaniq.png` | `eg_manjaniq` | Train tiles, selection tiles, line upgrade tile | Glyph (catapult, shared) | Manjaniq |
| 7 | `units/eg_midfa.png` | `eg_midfa` | Train tiles, selection tiles, line upgrade tile | Glyph (artillery, shared) | Midfa Bombard |
| 8 | `units/eg_ram.png` | `eg_ram` | Train tiles, selection tiles, line upgrade tile | Glyph (ram, shared) | Battering Ram (Egypt) |
| 9 | `units/en_ballista.png` | `en_ballista` | Train tiles, selection tiles, line upgrade tile | Glyph (bolt, shared) | Ballista Crew |
| 10 | `units/en_trebuchet.png` | `en_trebuchet` | Train tiles, selection tiles, line upgrade tile | Glyph (catapult, shared) | Trebuchet |
| 11 | `units/en_warwolf.png` | `en_warwolf` | Train tiles, selection tiles, line upgrade tile | Glyph (catapult, shared) | Warwolf * |
| 12 | `units/en_bombard.png` | `en_bombard` | Train tiles, selection tiles, line upgrade tile | Glyph (artillery, shared) | Bombard |
| 13 | `units/en_ram.png` | `en_ram` | Train tiles, selection tiles, line upgrade tile | Glyph (ram, shared) | Battering Ram (England) |
| 14 | `units/jp_matagi_hound.png` | `jp_matagi_hound` | Selection tiles, kennel tile (PAW_ICON) | Glyph (role token, shared) | Matagi Hounds |
| 15 | `units/eg_war_lion.png` | `eg_war_lion` | Selection tiles, lion pen tile | Glyph (role token, shared) | War Lions |
| 16 | `units/en_war_mastiff.png` | `en_war_mastiff` | Selection tiles, kennel tile | Glyph (role token, shared) | War Mastiffs |

### Sheet 07: Units 6: heavy cavalry, citizens and scouts (14 icons)

```text
Sheet 07 of 30. Follow the rules from my first message exactly.
Field colour: oxblood red (#5A2420) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Citizens and scouts use the Economy field: they are civil units.
1. Japan, Medieval age: a mounted samurai with a horned kuwagata kabuto, lowered yari, red and black armour
2. Japan, Gunpowder age: a heavy rider in all-red lacquered armour and red horse tack, tall horn crest, yari [gilded]
3. Egypt, Classical age: a heavy chariot with a spearman, horses in quilted armour coats, gold fittings [gilded]
4. Egypt, Medieval age: a Mamluk horse archer in lamellar and a turbaned helmet, drawing a composite bow at the gallop [gilded]
5. Egypt, Gunpowder age: a Burji Mamluk heavy rider in mail and plates, tall helmet, lance, caparisoned horse [gilded]
6. England, Medieval age: a knight in a great helm and a red and navy heraldic surcoat, couched lance, caparisoned horse
7. England, Gunpowder age: an Ironside cuirassier in a lobster-tail pot helmet and breastplate, sword drawn [gilded]
8. England, elite squad: a Knight Templar in a white surcoat with a red cross, great helm, lance [gilded]
9. Japan, citizen: a peasant with a straw kasa hat and a hoe over his shoulder [field: deep olive green #3E4A2A]
10. Egypt, citizen: a fellah farmer in a white linen tunic and headcloth with a short hoe [field: deep olive green #3E4A2A]
11. England, citizen: a villager in a brown tunic and hood with a wood axe [field: deep olive green #3E4A2A]
12. Japan, scout: a light-footed scout in a straw hat, shading his eyes with one hand [field: deep olive green #3E4A2A]
13. Egypt, scout: a desert guide with a veiled headcloth and a long staff, looking far [field: deep olive green #3E4A2A]
14. England, scout: an outrider in a hooded green cloak holding a brass spyglass [field: deep olive green #3E4A2A]
Cells 15 to 16: leave empty and transparent.
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `units/jp_mounted_samurai.png` | `jp_mounted_samurai` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Mounted Samurai |
| 2 | `units/jp_akazonae.png` | `jp_akazonae` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Akazonae Cavalry * |
| 3 | `units/eg_heavy_chariot.png` | `eg_heavy_chariot` | Train tiles, selection tiles, line upgrade tile | Glyph (chariot, shared) | Heavy Chariots * |
| 4 | `units/eg_mamluk_horse_archer.png` | `eg_mamluk_horse_archer` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Mamluk Horse Archers * |
| 5 | `units/eg_burji_mamluk.png` | `eg_burji_mamluk` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Burji Mamluks * |
| 6 | `units/en_knight.png` | `en_knight` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Knights |
| 7 | `units/en_ironsides.png` | `en_ironsides` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Ironsides * |
| 8 | `units/en_templar.png` | `en_templar` | Train tiles, selection tiles, line upgrade tile | Glyph (line badge, shared) | Knights Templar (elite) * |
| 9 | `units/jp_citizen.png` | `jp_citizen` | Train tiles, selection tiles, idle button | Glyph (role token, shared) | Hyakusho (citizen) |
| 10 | `units/eg_citizen.png` | `eg_citizen` | Train tiles, selection tiles, idle button | Glyph (role token, shared) | Fellah (citizen) |
| 11 | `units/en_citizen.png` | `en_citizen` | Train tiles, selection tiles, idle button | Glyph (role token, shared) | Villager (citizen) |
| 12 | `units/jp_scout.png` | `jp_scout` | Train tiles, selection tiles | Glyph (role token, shared) | Scout (Japan) |
| 13 | `units/eg_scout.png` | `eg_scout` | Train tiles, selection tiles | Glyph (role token, shared) | Desert Guide |
| 14 | `units/en_scout.png` | `en_scout` | Train tiles, selection tiles | Glyph (role token, shared) | Outrider |

### Sheet 08: Units 7: supply, merchants, caravans, scholars, priests (15 icons)

```text
Sheet 08 of 30. Follow the rules from my first message exactly.
Field colour: deep olive green (#3E4A2A) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
All civil units. Carts: show the cart and the animal pulling it, 3/4 view.
1. Japan, supply: a konidaba packhorse loaded with rice bales and a red banner, led by a porter
2. Egypt, supply: a camel loaded with water skins and grain sacks
3. England, supply: a canvas-covered supply wagon pulled by a horse
4. Japan, merchant: a merchant in a dark kimono with a soroban abacus and a string of coins
5. Egypt, merchant: a merchant in a striped robe and turban holding small brass scales
6. England, merchant: a merchant in a fur-trimmed coat and a felt hat with a heavy coin purse
7. Japan, caravan: an ox cart with crates and a straw roof
8. Egypt, caravan: a donkey cart with amphorae and bright cloth bundles
9. England, caravan: a horse cart with barrels and wool sacks
10. Japan, scholar: a scholar in grey robes and a small black cap with a scroll and brush
11. Egypt, scholar: a scholar in white robes holding a papyrus scroll and a brass astrolabe
12. England, scholar: a scholar in a black gown and square cap reading a heavy book
13. Japan, priest: a Shinto kannushi in white robes and a tall black eboshi hat, waving a paper-streamer wand
14. Egypt, priest: a priest of Amun with a shaved head, leopard-skin over white linen, gold ankh staff
15. England, priest: a priest in a white and red robe holding a wooden cross and a book
Cells 16 to 16: leave empty and transparent.
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `units/jp_supply.png` | `jp_supply` | Train tiles, selection tiles | Glyph (role token, shared) | Konidaba (supply) |
| 2 | `units/eg_supply.png` | `eg_supply` | Train tiles, selection tiles | Glyph (role token, shared) | Supply Caravan |
| 3 | `units/en_supply.png` | `en_supply` | Train tiles, selection tiles | Glyph (role token, shared) | Supply Wagon |
| 4 | `units/jp_merchant.png` | `jp_merchant` | Train tiles, selection tiles | Glyph (role token, shared) | Merchant (Japan) |
| 5 | `units/eg_merchant.png` | `eg_merchant` | Train tiles, selection tiles | Glyph (role token, shared) | Merchant (Egypt) |
| 6 | `units/en_merchant.png` | `en_merchant` | Train tiles, selection tiles | Glyph (role token, shared) | Merchant (England) |
| 7 | `units/jp_caravan.png` | `jp_caravan` | Train tiles, selection tiles | Glyph (role token, shared) | Caravan (Japan) |
| 8 | `units/eg_caravan.png` | `eg_caravan` | Train tiles, selection tiles | Glyph (role token, shared) | Caravan (Egypt) |
| 9 | `units/en_caravan.png` | `en_caravan` | Train tiles, selection tiles | Glyph (role token, shared) | Caravan (England) |
| 10 | `units/jp_scholar.png` | `jp_scholar` | Train tiles (University), selection tiles | Glyph (role token, shared) | Scholar (Japan) |
| 11 | `units/eg_scholar.png` | `eg_scholar` | Train tiles (University), selection tiles | Glyph (role token, shared) | Scholar (Egypt) |
| 12 | `units/en_scholar.png` | `en_scholar` | Train tiles (University), selection tiles | Glyph (role token, shared) | Scholar (England) |
| 13 | `units/jp_priest.png` | `jp_priest` | Train tiles (Temple), selection tiles | Glyph (role token, shared) | Kannushi (priest) |
| 14 | `units/eg_priest.png` | `eg_priest` | Train tiles (Temple), selection tiles | Glyph (role token, shared) | Priest of Amun |
| 15 | `units/en_priest.png` | `en_priest` | Train tiles (Temple), selection tiles | Glyph (role token, shared) | Priest (England) |

### Sheet 09: Buildings 1: city buildings and wall pieces (16 icons)

```text
Sheet 09 of 30. Follow the rules from my first message exactly.
Field colour: warm umber brown (#4E3B28) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Nation-neutral buildings in 3/4 view from above, on a small patch of ground.
1. a town hall: a large timber and stone hall with a tall roof and a flag on top
2. a small cottage with a chimney, one door and one window
3. a farm field with rows of golden crops and a small barn
4. a woodcutter camp: a stump with an axe in it, a log pile and a pine tree
5. a mine entrance with a timber frame cut into rock, a pick and a cart of ore
6. a market stall with a striped awning and baskets of goods
7. a library: a stone building with columns and a triangular roof, books in the doorway
8. a university: a domed stone hall with columns
9. a barracks: a long timber hall with crossed spears and a shield over the door
10. a stable with open stall doors, a horse head looking out, a horseshoe over the door
11. a siege workshop yard with a half-built catapult and stacked timber
12. a temple with two tall pillars and a curved sacred gate roof
13. a stretch of stone wall with battlements
14. a fortified gatehouse with an arched gate and a raised portcullis
15. a round stone wall tower with battlements and an arrow slit
16. a deep defensive ditch cut into the earth with spoil banks on both sides
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `buildings/town_hall.png` | `town_hall` | Build menu, building panel, selection (BUILDING_ICONS) | SVG | Town Hall |
| 2 | `buildings/house.png` | `house` | Build menu, building panel | SVG | House |
| 3 | `buildings/farm.png` | `farm` | Build menu, building panel, job tile, Auto Farms tile | SVG | Farm |
| 4 | `buildings/woodcutter.png` | `woodcutter` | Build menu, building panel, job tile | SVG | Woodcutter Camp |
| 5 | `buildings/mine.png` | `mine` | Build menu, building panel, job tile | SVG | Mine |
| 6 | `buildings/market.png` | `market` | Build menu, building panel, job tile | SVG | Market |
| 7 | `buildings/library.png` | `library` | Build menu, building panel | SVG | Library |
| 8 | `buildings/university.png` | `university` | Build menu, building panel, job tile | SVG | University |
| 9 | `buildings/barracks.png` | `barracks` | Build menu, building panel | SVG | Barracks |
| 10 | `buildings/stable.png` | `stable` | Build menu, building panel | SVG | Stable |
| 11 | `buildings/siege_works.png` | `siege_works` | Build menu, building panel | SVG | Siege Works |
| 12 | `buildings/temple.png` | `temple` | Build menu, building panel | SVG | Temple |
| 13 | `buildings/wall.png` | `wall` | Building panel (wall piece), Fortify tile, fort offers | SVG | Wall |
| 14 | `buildings/gate.png` | `gate` | Building panel (gate piece), Make gate | SVG | Gate |
| 15 | `buildings/tower.png` | `tower` | Building panel (tower piece) | SVG | Tower |
| 16 | `buildings/ditch.png` | `ditch` | Building panel (ditch), Dig ditch tile | SVG | Ditch |

### Sheet 10: Buildings 2: forts, map sites, kennels, defense menu (16 icons)

```text
Sheet 10 of 30. Follow the rules from my first message exactly.
Field colour: warm umber brown (#4E3B28) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
The last three use the Defense field.
1. a tall wooden watch tower with a fire basket on top
2. a square stone border fort with corner towers and a flag
3. a walled storehouse fort with crates and sacks inside the gate
4. a siege fort: a wooden palisade of sharpened logs around a command tent
5. a stone fort standing on a river bank with water at its foot
6. a military camp: a large tent with a pennant and a small camp fire
7. a generic wonder: a great stepped monument with a golden top, scaffolding on one side
8. a stone signal tower with a big beacon fire burning on top
9. an ancient landmark: a ring of standing stones with a faint golden glow
10. a great stone dam holding back a lake, water spilling over one side
11. Japan: a wooden dog kennel with a red roof and a rope leash at the door
12. Egypt: a mudbrick lion pen with a barred gate and a gold lion head carving
13. England: a stone and timber kennel with an iron dog collar hanging by the door
14. a stone wall with a trowel and a plan of a wall ring above it [field: cold slate grey #3A3F45]
15. a hidden pit of sharpened stakes half covered with branches [field: cold slate grey #3A3F45]
16. a stone wall with a bright upward arrow over it [field: cold slate grey #3A3F45]
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `buildings/watch_fort.png` | `watch_fort` | Build menu, building panel | SVG | Watch Fort |
| 2 | `buildings/border_fort.png` | `border_fort` | Build menu, building panel | SVG | Border Fort |
| 3 | `buildings/supply_fort.png` | `supply_fort` | Build menu, building panel | SVG | Supply Fort |
| 4 | `buildings/siege_fort.png` | `siege_fort` | Build menu, building panel | SVG | Siege Fort |
| 5 | `buildings/river_fort.png` | `river_fort` | Build menu, building panel | SVG | River Fort |
| 6 | `buildings/siege_camp.png` | `siege_camp` | Selection, building panel, minimap | SVG | Siege Camp |
| 7 | `buildings/wonder.png` | `wonder` | Build menu wonder buttons (all wonders today) | Placeholder (triangle) | Wonder (generic) |
| 8 | `buildings/signal_tower.png` | `signal_tower` | Building panel (map site) | Placeholder | Signal Tower |
| 9 | `buildings/landmark.png` | `landmark` | Building panel (map site) | Placeholder | Evolving Landmark |
| 10 | `buildings/dam.png` | `dam` | Building panel (map site), Flood moat tile | Placeholder | Dam |
| 11 | `guards/japan.png` | `GUARDS.japan` | Kennel tile in the walled city panel (PAW_ICON) | Shared (PAW_ICON) | Kennel (Japan) |
| 12 | `guards/egypt.png` | `GUARDS.egypt` | Lion Pen tile in the walled city panel | Shared (PAW_ICON) | Lion Pen (Egypt) |
| 13 | `guards/england.png` | `GUARDS.england` | Mastiff Kennel tile in the walled city panel | Shared (PAW_ICON) | Mastiff Kennel (England) |
| 14 | `commands/fortify.png` | `UI: fortify` | Town Hall Fortify tile (wall icon today) | Shared (wall) | Fortify |
| 15 | `commands/traps.png` | `UI: traps` | Town Hall Traps tile, trap panel head | SVG (TRAP_ICON) | Traps menu |
| 16 | `commands/upgradeWalls.png` | `UI: upgradeWalls` | Fortify menu "Upgrade walls" (rebuild icon today) | Shared (REBUILD_ICON) | Upgrade walls |

### Sheet 11: Wonders and victory (16 icons)

```text
Sheet 11 of 30. Follow the rules from my first message exactly.
Field colour: deep teal (#1F4A48) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Wonders: gilded rim. The three Great Wonders: gilded rim with a small laurel wreath at the bottom of the rim.
1. Japan wonder: a great Shinto shrine with a huge red torii gate in front [gilded]
2. Japan wonder: the Great Buddha Hall, a vast wooden temple with sweeping double roofs and gold ridge ornaments [gilded]
3. Japan wonder: the fan-shaped island trade post of Dejima with warehouses and a Dutch ship [gilded]
4. Japan Great Wonder: White Heron Castle (Himeji), a tall white castle keep with many layered roofs [gilded]
5. Egypt wonder: the Lighthouse of Alexandria, a tall three-stage stone tower with a fire at the top [gilded]
6. Egypt wonder: Karnak Temple, a great pylon gate with an obelisk and painted columns [gilded]
7. Egypt wonder: the Suez Canal works, a straight canal through sand with a stone lock and a sailing ship [gilded]
8. Egypt Great Wonder: the Great Pyramid with a gold capstone shining in the sun [gilded]
9. England wonder: Stonehenge, a ring of great standing stones with lintels [gilded]
10. England wonder: the White Tower of the Tower of London, square keep with four corner turrets [gilded]
11. England wonder: the Crystal Palace, a huge glass and iron hall with an arched roof [gilded]
12. England Great Wonder: the Palace of Westminster with its tall clock tower [gilded]
13. a burning enemy capital town hall with a victorious banner planted in front
14. a golden relic casket on a temple altar with a soft glow
15. a golden pyramid-shaped monument under a laurel wreath
16. a gold star over a small hourglass
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `wonders/great_shrine.png` | `great_shrine` | Build menu wonder button, building panel, wonder notices | Placeholder (triangle) | Great Shrine * |
| 2 | `wonders/great_buddha_hall.png` | `great_buddha_hall` | Build menu, building panel | Placeholder (triangle) | Great Buddha Hall * |
| 3 | `wonders/dejima.png` | `dejima` | Build menu, building panel | Placeholder (triangle) | Dejima Trade Post * |
| 4 | `wonders/white_heron.png` | `white_heron` | Build menu (Great Wonder), building panel, countdown | Placeholder (triangle) | White Heron Castle (Great) * |
| 5 | `wonders/lighthouse.png` | `lighthouse` | Build menu, building panel | Placeholder (triangle) | Lighthouse of Alexandria * |
| 6 | `wonders/karnak.png` | `karnak` | Build menu, building panel | Placeholder (triangle) | Karnak Temple * |
| 7 | `wonders/suez.png` | `suez` | Build menu, building panel | Placeholder (triangle) | Suez Canal Works * |
| 8 | `wonders/great_pyramid.png` | `great_pyramid` | Build menu (Great Wonder), building panel, countdown | Placeholder (triangle) | Great Pyramid (Great) * |
| 9 | `wonders/stonehenge.png` | `stonehenge` | Build menu, building panel | Placeholder (triangle) | Stonehenge * |
| 10 | `wonders/tower_of_london.png` | `tower_of_london` | Build menu, building panel | Placeholder (triangle) | Tower of London * |
| 11 | `wonders/crystal_palace.png` | `crystal_palace` | Build menu, building panel | Placeholder (triangle) | Crystal Palace * |
| 12 | `wonders/westminster.png` | `westminster` | Build menu (Great Wonder), building panel, countdown | Placeholder (triangle) | Palace of Westminster (Great) * |
| 13 | `victory/conquest.png` | `capital win (always on)` | Skirmish setup, post-match, victory notice (text only today) | None | Conquest victory |
| 14 | `victory/relic.png` | `relicVictory` | Skirmish setup "Relics" toggle, relic strip head | None | Relic victory |
| 15 | `victory/wonder.png` | `wonderVictory` | Skirmish setup "Wonder" toggle, wonder countdown card | None | Wonder victory |
| 16 | `victory/countdown.png` | `OBJECTIVE_PATHS.wonder` | Minimap and objective card mark of a running Great Wonder countdown (objective glyph "wonder") | SVG (star path) | Wonder countdown |

### Sheet 12: Research 1: Library tracks (4 levels each) (16 icons)

```text
Sheet 12 of 30. Follow the rules from my first message exactly.
Field colour: deep indigo violet (#352B55) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Row 1 Military, row 2 Civic, row 3 Commerce, row 4 Science.
1. Drill: three spears held upright in a perfect row
2. Standing Army: a barracks banner over rows of helmets
3. Logistics: a supply cart with crates beside a rolled campaign map
4. Combined Arms: a sword, a bow and a small cannon crossed together
5. Taxation: a tax ledger with a sack of coins
6. Administration: a wax seal stamp pressed on a scroll
7. Bureaucracy: a tall stack of documents tied with ribbons and wax seals
8. Nation State: a crown over a map with bold borders
9. Trade Routes: a winding road with a small cart and a route line on a map
10. Coinage: a minting die and hammer striking a gold coin
11. Banking: an iron-bound strongbox with an open ledger on top
12. Free Markets: balanced brass scales with goods on one side and coins on the other
13. Writing: a quill and an ink pot on a clay tablet
14. Scholarship: an open book with an oil lamp burning beside it
15. Printing: a wooden printing press with a fresh printed sheet
16. Scientific Method: a brass telescope crossed with an astrolabe
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `techs/military_1.png` | `military_1` | Library research tiles (track icon today) | Shared (track) | Drill |
| 2 | `techs/military_2.png` | `military_2` | Library research tiles | Shared (track) | Standing Army |
| 3 | `techs/military_3.png` | `military_3` | Library research tiles | Shared (track) | Logistics |
| 4 | `techs/military_4.png` | `military_4` | Library research tiles | Shared (track) | Combined Arms |
| 5 | `techs/civic_1.png` | `civic_1` | Library research tiles | Shared (track) | Taxation |
| 6 | `techs/civic_2.png` | `civic_2` | Library research tiles | Shared (track) | Administration |
| 7 | `techs/civic_3.png` | `civic_3` | Library research tiles | Shared (track) | Bureaucracy |
| 8 | `techs/civic_4.png` | `civic_4` | Library research tiles | Shared (track) | Nation State |
| 9 | `techs/commerce_1.png` | `commerce_1` | Library research tiles | Shared (track) | Trade Routes |
| 10 | `techs/commerce_2.png` | `commerce_2` | Library research tiles | Shared (track) | Coinage |
| 11 | `techs/commerce_3.png` | `commerce_3` | Library research tiles | Shared (track) | Banking |
| 12 | `techs/commerce_4.png` | `commerce_4` | Library research tiles | Shared (track) | Free Markets |
| 13 | `techs/science_1.png` | `science_1` | Library research tiles | Shared (track) | Writing |
| 14 | `techs/science_2.png` | `science_2` | Library research tiles | Shared (track) | Scholarship |
| 15 | `techs/science_3.png` | `science_3` | Library research tiles | Shared (track) | Printing |
| 16 | `techs/science_4.png` | `science_4` | Library research tiles | Shared (track) | Scientific Method |

### Sheet 13: Research 2: Library upgrades and Temple techs (16 icons)

```text
Sheet 13 of 30. Follow the rules from my first message exactly.
Field colour: deep indigo violet (#352B55) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
1. Wheelbarrow: a wooden wheelbarrow full of logs and grain
2. Masonry: a trowel and a mallet on dressed stone blocks
3. Husbandry: a horse head with a rope halter and a hay bundle
4. Herbal Medicine: a stone mortar and pestle with green herbs
5. Shaft Mining: a mine shaft with a wooden winch headframe and a rope bucket
6. Architecture: a pair of compasses over a plan of a stone arch
7. Ballistics: an arrow flying on a curved dotted path into a target
8. Guilds: a hanging guild sign with a hammer and a coin
9. Conscription: a muster roll scroll with a spear leaning on it
10. Hoardings: a covered wooden gallery built out from the top of a stone tower
11. Sanitation: a stone well with a bucket of clear water
12. Fervor: a priest's sandals with a burning torch, sense of speed
13. Illumination: a glowing temple oil lamp with rays of warm light
14. Benediction: a raised open hand giving a blessing, rings of light around it
15. Theocracy: a temple roof with a priest's tall headdress above it
16. Reliquary: an ornate golden reliquary box with a gem on the lid
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `techs/wheelbarrow.png` | `wheelbarrow` | Library research tiles (TECH_ICONS, borrows the farm icon) | Shared (farm) | Wheelbarrow |
| 2 | `techs/masonry.png` | `masonry` | Library research tiles (borrows wall) | Shared (wall) | Masonry |
| 3 | `techs/husbandry.png` | `husbandry` | Stable research tiles since round 10b (borrows stable) | Shared (stable) | Husbandry |
| 4 | `techs/herbal_medicine.png` | `herbal_medicine` | Library research tiles (borrows heal) | Shared (HEAL_ICON) | Herbal Medicine |
| 5 | `techs/shaft_mining.png` | `shaft_mining` | Library research tiles (borrows mine) | Shared (mine) | Shaft Mining |
| 6 | `techs/architecture.png` | `architecture` | Library research tiles (borrows build) | Shared (BUILD_ICON) | Architecture |
| 7 | `techs/ballistics.png` | `ballistics` | Forge research tiles since round 10b | SVG (target) | Ballistics |
| 8 | `techs/guilds.png` | `guilds` | Library research tiles (borrows market) | Shared (market) | Guilds |
| 9 | `techs/conscription.png` | `conscription` | Library research tiles (borrows barracks) | Shared (barracks) | Conscription |
| 10 | `techs/hoardings.png` | `hoardings` | Library research tiles (borrows tower) | Shared (tower) | Hoardings |
| 11 | `techs/sanitation.png` | `sanitation` | Library research tiles (borrows population) | Shared (POP_ICON) | Sanitation |
| 12 | `techs/fervor.png` | `fervor` | Temple tech tiles (borrows send arrow) | Shared (SEND_ICON) | Fervor |
| 13 | `techs/illumination.png` | `illumination` | Temple tech tiles (borrows heal) | Shared (HEAL_ICON) | Illumination |
| 14 | `techs/benediction.png` | `benediction` | Temple tech tiles (borrows hammer) | Shared (WORKER_ICON) | Benediction |
| 15 | `techs/theocracy.png` | `theocracy` | Temple tech tiles (borrows temple) | Shared (temple) | Theocracy |
| 16 | `techs/reliquary.png` | `reliquary` | Temple tech tiles | SVG (relic) | Reliquary |

### Sheet 14: Research 3: gather upgrades, track badges, age-up (16 icons)

```text
Sheet 14 of 30. Follow the rules from my first message exactly.
Field colour: deep indigo violet (#352B55) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
The last cell (Auto Farms) uses the Economy field.
1. Iron Axes: a bright new iron axe head on a log
2. Crosscut Saws: a long two-man crosscut saw across a log
3. Sawmill: a water wheel driving a big saw blade through a log
4. Iron Picks: two crossed iron pickaxes over a rock
5. Ore Carts: a mine cart full of ore on wooden rails
6. Blasting Powder: a small powder keg with a lit fuse against a rock face
7. Ox Plough: a wooden plough pulled by an ox
8. Crop Rotation: a field split into four strips of different crops with a circular arrow
9. Seed Drill: a horse-drawn seed drill sowing neat rows
10. Military track: crossed swords over a round shield
11. Civic track: a town crest with a small tower and two figures
12. Commerce track: a stack of coins beside a small set of scales
13. Science track: an open book with a small star above it
14. Age up: three stone steps with a golden upward arrow
15. Line upgrade: a helmet with a golden upward chevron above it
16. Auto Farms: a farm field with a looping arrow around it [field: deep olive green #3E4A2A]
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `techs/woodcutter_1.png` | `woodcutter_1` | Woodcutter Camp upgrade tiles (borrows woodcutter) | Shared (woodcutter) | Iron Axes |
| 2 | `techs/woodcutter_2.png` | `woodcutter_2` | Woodcutter Camp upgrade tiles | Shared (woodcutter) | Crosscut Saws |
| 3 | `techs/woodcutter_3.png` | `woodcutter_3` | Woodcutter Camp upgrade tiles | Shared (woodcutter) | Sawmill |
| 4 | `techs/mine_1.png` | `mine_1` | Mine upgrade tiles (borrows mine) | Shared (mine) | Iron Picks |
| 5 | `techs/mine_2.png` | `mine_2` | Mine upgrade tiles | Shared (mine) | Ore Carts |
| 6 | `techs/mine_3.png` | `mine_3` | Mine upgrade tiles | Shared (mine) | Blasting Powder |
| 7 | `techs/farm_1.png` | `farm_1` | Farm upgrade tiles (borrows farm) | Shared (farm) | Ox Plough |
| 8 | `techs/farm_2.png` | `farm_2` | Farm upgrade tiles | Shared (farm) | Crop Rotation |
| 9 | `techs/farm_3.png` | `farm_3` | Farm upgrade tiles | Shared (farm) | Seed Drill |
| 10 | `tracks/military.png` | `military` | Library track rows, research done line (TRACK_ICONS) | Shared (KILLS_ICON) | Military track |
| 11 | `tracks/civic.png` | `civic` | Library track rows | Shared (POP_ICON) | Civic track |
| 12 | `tracks/commerce.png` | `commerce` | Library track rows | Shared (wealth) | Commerce track |
| 13 | `tracks/science.png` | `science` | Library track rows | Shared (knowledge) | Science track |
| 14 | `commands/ageUp.png` | `UI: ageUp` | Town Hall "Advance to the next age" tile, fallback tech icon | SVG (AGE_UP_ICON) | Age up |
| 15 | `commands/lineUpgrade.png` | `UI: lineUpgrade` | Building panel "Upgrade to X" line tile (unit glyph today) | Glyph | Line upgrade |
| 16 | `commands/autoFarms.png` | `UI: autoFarms` | Town Hall "Auto Farms" tile (farm icon today) | Shared (farm) | Auto Farms |

### Sheet 15: Empire: ages, nation crests, economy governor (16 icons)

```text
Sheet 15 of 30. Follow the rules from my first message exactly.
Field colour: deep indigo violet (#352B55) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Ages 6 to 8 come after the MVP: make them now so the set is whole. Crests use the Nation field (the nation's own colour). Governor foci use the Economy field.
1. Ancient Age: a bronze spearhead and a clay pot
2. Classical Age: a marble column capital with a laurel sprig
3. Medieval Age: a castle keep with a pennant
4. Gunpowder Age: a bronze cannon with a puff of smoke
5. Enlightenment Age: a brass telescope and a quill on a book
6. Industrial Age: a steam engine wheel with a smoking chimney
7. Modern Age: a steel helmet and a radio aerial
8. Information Age: a satellite dish under a small orbiting satellite
9. Japan crest: a red rising sun disc behind a black and gold kamon flower crest [gilded] [field: the nation's own colour]
10. Egypt crest: a gold winged sun disc with a lapis-blue Eye of Horus [gilded] [field: the nation's own colour]
11. England crest: a navy shield with three gold lions and a red St George cross border [gilded] [field: the nation's own colour]
12. Boom: a sprouting sapling growing out of a pile of coins [field: deep olive green #3E4A2A]
13. Military: an iron ingot and a sheaf of wheat with a spear across them [field: deep olive green #3E4A2A]
14. Balanced: level brass scales with wheat on one side and a log on the other [field: deep olive green #3E4A2A]
15. Custom: three slider knobs on wooden rails [field: deep olive green #3E4A2A]
16. Governor off: the same three slider knobs, greyed, with a small red bar across [field: deep olive green #3E4A2A]
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `ages/age_1.png` | `AGES age 1` | Top bar age (text only today), age-up tile, post-match | None | Ancient Age |
| 2 | `ages/age_2.png` | `AGES age 2` | Top bar age, age-up tile | None | Classical Age |
| 3 | `ages/age_3.png` | `AGES age 3` | Top bar age, age-up tile | None | Medieval Age |
| 4 | `ages/age_4.png` | `AGES age 4` | Top bar age, age-up tile | None | Gunpowder Age |
| 5 | `ages/age_5.png` | `AGES age 5` | Top bar age, age-up tile | None | Enlightenment Age |
| 6 | `ages/age_6.png` | `AGES age 6` | Top bar age, age-up tile (post-MVP) | None | Industrial Age |
| 7 | `ages/age_7.png` | `AGES age 7` | Top bar age, age-up tile (post-MVP) | None | Modern Age |
| 8 | `ages/age_8.png` | `AGES age 8` | Top bar age, age-up tile (post-MVP) | None | Information Age |
| 9 | `nations/japan.png` | `japan` | Skirmish setup nation pick, post-match, lobby (text only today) | None | Japan crest * |
| 10 | `nations/egypt.png` | `egypt` | Skirmish setup, post-match, lobby | None | Egypt crest * |
| 11 | `nations/england.png` | `england` | Skirmish setup, post-match, lobby | None | England crest * |
| 12 | `governor/boom.png` | `boom` | Governor panel focus buttons (text only today) | None | Boom focus |
| 13 | `governor/military.png` | `military` | Governor panel focus buttons | None | Military focus |
| 14 | `governor/balanced.png` | `balanced` | Governor panel focus buttons | None | Balanced focus |
| 15 | `governor/custom.png` | `custom` | Governor panel focus buttons | None | Custom focus |
| 16 | `governor/off.png` | `off` | Governor panel focus buttons | None | Governor off |

### Sheet 16: Orders 1: army orders (16 icons)

```text
Sheet 16 of 30. Follow the rules from my first message exactly.
Field colour: steel blue (#253A52) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Order symbols: a bold emblem, no people needed. Keep one shared language: banners mean armies, towers mean cities, dotted outlines mean regions.
1. Attack Region: a sword thrust into a dotted square map region
2. Defend Region: a shield standing inside a dotted square map region
3. Conquer City: a banner planted on top of a city tower
4. Chain Conquest: three small city towers linked by a chain, a banner on the first
5. Capture Objective: a hand grabbing a flag pole over a small gold star
6. Siege: a city tower ringed by a circle of small tents and spears
7. Hold Area: a planted spear in the middle of a dotted circle
8. Defend City: a big shield in front of a city tower
9. Dig In: a shovel stuck in a low earth bank with stakes
10. Front Line Hold: a row of three shields on a drawn line
11. Front Line Push: a row of three shields on a drawn line with bold forward arrows
12. Patrol: a looped dotted path between two small flags
13. Raid: a burning torch over a sheaf of wheat
14. Escort: a shield walking beside a small cart wheel
15. Retreat: a bold backward arrow toward a small city tower
16. Auto Scout: a brass spyglass over a winding dotted path
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `orders/attackRegion.png` | `attackRegion` | Order menu, army chip state (ORDER_ICONS) | SVG | Attack Region |
| 2 | `orders/defendRegion.png` | `defendRegion` | Order menu, army chip state | SVG | Defend Region |
| 3 | `orders/conquer.png` | `conquer` | Order menu, army chip state | SVG | Conquer City |
| 4 | `orders/chainConquest.png` | `chainConquest` | Order menu, army chip state | SVG | Chain Conquest |
| 5 | `orders/captureObjective.png` | `captureObjective` | Order menu, army chip state | SVG | Capture Objective |
| 6 | `orders/siege.png` | `siege` | Order menu, army chip state | SVG | Siege |
| 7 | `orders/holdArea.png` | `holdArea` | Order menu, army chip state | SVG | Hold Area |
| 8 | `orders/defendCity.png` | `defendCity` | Order menu, army chip state | SVG | Defend City |
| 9 | `orders/digIn.png` | `digIn` | Order menu, army chip state, squad Dig In button (DIG_ICON) | SVG | Dig In |
| 10 | `orders/frontLine.png` | `frontLine` | Order menu (Hold), army chip state | SVG | Front Line (Hold) |
| 11 | `orders/frontLinePush.png` | `frontLinePush` | Order menu (Push), army chip state | SVG | Front Line (Push) |
| 12 | `orders/patrol.png` | `patrol` | Order menu, army chip state | SVG | Patrol |
| 13 | `orders/raid.png` | `raid` | Order menu, army chip state | SVG | Raid |
| 14 | `orders/escort.png` | `escort` | Order menu, army chip state | SVG | Escort |
| 15 | `orders/retreat.png` | `retreat` | Order menu, squad Retreat button, tile state (RETREAT_ICON) | SVG | Retreat |
| 16 | `orders/autoScout.png` | `autoScout` | Order menu, squad Auto Scout button, job tile (AUTO_SCOUT_ICON) | SVG | Auto Scout |

### Sheet 17: Orders 2: idle order, stances, formations, doctrines, general skills (16 icons)

```text
Sheet 17 of 30. Follow the rules from my first message exactly.
Field colour: steel blue (#253A52) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
1. Idle order: a lowered banner leaning on a resting spear
2. Aggressive stance: a sword thrust forward with speed lines
3. Defensive stance: a raised round shield
4. Stand Ground: a spear planted upright in the ground with a firm base
5. Skirmish stance: a drawn bow with arrows pointing both ways
6. Hold Fire: an unstrung bow crossed by a red bar
7. Tight formation: a close block of nine helmets seen from above
8. Loose formation: nine helmets seen from above, spread wide apart
9. Bold doctrine: a charging bull head over double chevrons
10. Methodical doctrine: stacked stone blocks with a small siege engine
11. Raider doctrine: a lightning bolt over a galloping horse head
12. Rally: a war horn blowing with sound waves
13. Inspire: a general's star badge with rays of light
14. Forced March: a marching boot with speed lines
15. Siege Camp: a tent with a pennant and a small fire
16. Strike Camp: a folded tent bundle tied with rope beside a put-out fire
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `orders/none.png` | `none` | Order menu "Idle" button | SVG (pause bars) | Idle order |
| 2 | `stances/aggressive.png` | `aggressive` | Stance row in the selection panel (STANCE_ICONS) | SVG | Aggressive |
| 3 | `stances/defensive.png` | `defensive` | Stance row | SVG | Defensive |
| 4 | `stances/standGround.png` | `standGround` | Stance row | SVG | Stand Ground |
| 5 | `stances/skirmish.png` | `skirmish` | Stance row | SVG | Skirmish |
| 6 | `stances/holdFire.png` | `holdFire` | Stance row (G) | SVG | Hold Fire |
| 7 | `formations/tight.png` | `tight` | Formation toggle (FORM_TIGHT_ICON) | SVG (dots) | Tight formation |
| 8 | `formations/loose.png` | `loose` | Formation toggle (FORM_LOOSE_ICON) | SVG (dots) | Loose formation |
| 9 | `doctrines/bold.png` | `bold` | Army panel doctrine buttons (DOCTRINE_ICONS) | SVG | Bold doctrine |
| 10 | `doctrines/methodical.png` | `methodical` | Army panel doctrine buttons | SVG | Methodical doctrine |
| 11 | `doctrines/raider.png` | `raider` | Army panel doctrine buttons | SVG | Raider doctrine |
| 12 | `skills/rally.png` | `rally` | Skill bar (SKILL_ICONS) | SVG | Rally |
| 13 | `skills/inspire.png` | `inspire` | Skill bar | SVG | Inspire |
| 14 | `skills/forcedMarch.png` | `forcedMarch` | Skill bar | SVG | Forced March |
| 15 | `skills/siegeCamp.png` | `siegeCamp` | Skill bar (Siege Camp) | SVG | Siege Camp |
| 16 | `skills/strikeCamp.png` | `siegeCamp (strike state)` | Skill bar (same button reads Strike Camp while a camp stands) | Shared (siegeCamp) | Strike Camp |

### Sheet 18: Commands: squad, army and building panel buttons (16 icons)

```text
Sheet 18 of 30. Follow the rules from my first message exactly.
Field colour: steel blue (#253A52) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
1. Build: a hammer over a brick
2. Stop: an open raised palm on a red octagon plate
3. Attack Move: a sword over a forward arrow
4. Disarm: a wrench lifting a stake out of a trap pit
5. Leave Army: a soldier stepping away from an army banner
6. Reinforce: an army banner with a bold plus
7. Disband: an army banner torn and crossed out in red
8. Make Army: a new army banner with a small plus in a circle
9. Send All: three small banners following a bold forward arrow
10. Cancel: a bold red X on a parchment chit
11. Repeat training: a looping arrow around a small helmet
12. Re-arm: a looping arrow around a spike
13. Rebuild: a hammer and trowel crossed over a broken wall
14. Ring Bell: a big bronze town bell swinging, sound lines
15. Add worker: a small worker figure with a green plus
16. Remove worker: a small worker figure with a red minus
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `commands/build.png` | `UI: build` | Selection panel Build (B), job tile (BUILD_ICON) | SVG | Build |
| 2 | `commands/stop.png` | `UI: stop` | Selection panel Stop (H) | SVG | Stop |
| 3 | `commands/attackMove.png` | `UI: attackMove` | Selection panel Attack Move (R) | SVG | Attack Move |
| 4 | `commands/disarm.png` | `UI: disarm` | Selection panel Disarm (engineers) | SVG | Disarm trap |
| 5 | `commands/leaveArmy.png` | `UI: leaveArmy` | Selection panel and army panel Leave Army | SVG | Leave Army |
| 6 | `commands/reinforce.png` | `UI: reinforce` | Army panel Reinforce | SVG | Reinforce |
| 7 | `commands/disband.png` | `UI: disband` | Army panel Disband | SVG | Disband |
| 8 | `commands/makeArmy.png` | `UI: makeArmy` | Armies bar Make Army (PLUS_ICON) | SVG | Make Army |
| 9 | `commands/sendAll.png` | `UI: sendAll` | Armies bar Send All (SEND_ICON) | SVG | Send All |
| 10 | `commands/cancel.png` | `UI: cancel` | Train queue cancel, cancel build site (CANCEL_ICON) | SVG | Cancel |
| 11 | `commands/repeat.png` | `UI: repeat` | Repeat training toggle (LOOP_ICON) | SVG | Repeat training |
| 12 | `commands/rearm.png` | `UI: rearm` | Trap panel Re-arm, trap rearm tile (LOOP_ICON) | Shared (LOOP_ICON) | Re-arm trap |
| 13 | `commands/rebuild.png` | `UI: rebuild` | Town Hall Rebuild tile (REBUILD_ICON) | SVG | Rebuild |
| 14 | `commands/ringBell.png` | `UI: ringBell` | Town Hall Ring Bell tile (BELL_ICON) | Shared (BELL_ICON) | Ring town bell |
| 15 | `commands/workerAdd.png` | `UI: workerAdd` | Building panel worker +, builder + (text "+") | None (text) | Add worker |
| 16 | `commands/workerRemove.png` | `UI: workerRemove` | Building panel worker minus (text) | None (text) | Remove worker |

### Sheet 19: Defense 1: traps (all nations), Japan traps, dig ditch (16 icons)

```text
Sheet 19 of 30. Follow the rules from my first message exactly.
Field colour: cold slate grey (#3A3F45) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Show each trap at the moment it springs, so the danger reads at a glance.
1. Spike Pit: a pit of sharpened wooden stakes
2. Caltrops: a scatter of four-pointed iron caltrops on the ground
3. Fire Pots: clay pots bursting into flame dropped from a tower
4. Hot Oil: a tipped cauldron pouring steaming oil over a gate
5. Murder Holes: dark holes in a gate vault with stones falling through
6. Grapeshot Cannon: a short cannon in a gateway firing a spray of small shot
7. Chevaux-de-frise: a log bristling with long crossed spikes
8. Barbed Wire trap: coils of barbed wire on stakes
9. Tripwire Mine: a taut tripwire running to a small round mine
10. Minefield: three buried mines in the dirt with a blank warning post
11. Drone Mines: a small hovering drone over a buried mine
12. Japan trap: a pit of sharpened bamboo stakes
13. Japan trap: big rocks tumbling from a wooden tower ledge
14. Japan trap: triangular loopholes in a white castle wall with a gun barrel firing out
15. Japan trap: stone-drop openings at the base of a castle tower with stones falling
16. Dig ditch: a shovel cutting a ditch into the earth
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `traps/spike_pit.png` | `spike_pit` | Traps menu buttons, trap panel head (one shared TRAP_ICON today) | Shared (TRAP_ICON) | Spike Pit |
| 2 | `traps/caltrops.png` | `caltrops` | Traps menu, trap panel | Shared (TRAP_ICON) | Caltrops |
| 3 | `traps/fire_pots.png` | `fire_pots` | Traps menu, trap panel | Shared (TRAP_ICON) | Fire Pots |
| 4 | `traps/hot_oil.png` | `hot_oil` | Traps menu, trap panel | Shared (TRAP_ICON) | Hot Oil |
| 5 | `traps/murder_holes.png` | `murder_holes` | Traps menu, trap panel | Shared (TRAP_ICON) | Murder Holes |
| 6 | `traps/grapeshot.png` | `grapeshot` | Traps menu, trap panel | Shared (TRAP_ICON) | Grapeshot Cannon |
| 7 | `traps/chevaux.png` | `chevaux` | Traps menu, trap panel | Shared (TRAP_ICON) | Chevaux-de-frise |
| 8 | `traps/barbed_wire.png` | `barbed_wire` | Traps menu, trap panel (Industrial, post-MVP) | Shared (TRAP_ICON) | Barbed Wire |
| 9 | `traps/tripwire_mine.png` | `tripwire_mine` | Traps menu, trap panel (Industrial, post-MVP) | Shared (TRAP_ICON) | Tripwire Mine |
| 10 | `traps/minefield.png` | `minefield` | Traps menu, trap panel (Modern, post-MVP) | Shared (TRAP_ICON) | Minefield |
| 11 | `traps/drone_mine.png` | `drone_mine` | Traps menu, trap panel (Information, post-MVP) | Shared (TRAP_ICON) | Drone Mines |
| 12 | `traps/bamboo_stakes.png` | `bamboo_stakes` | Traps menu, trap panel (Japan) | Shared (TRAP_ICON) | Bamboo Stake Pit |
| 13 | `traps/rock_drop.png` | `rock_drop` | Traps menu, trap panel (Japan) | Shared (TRAP_ICON) | Rock Drop |
| 14 | `traps/hand_cannon_loopholes.png` | `hand_cannon_loopholes` | Traps menu, trap panel (Japan) | Shared (TRAP_ICON) | Hand-Cannon Loopholes |
| 15 | `traps/ishi_otoshi.png` | `ishi_otoshi` | Traps menu, trap panel (Japan) | Shared (TRAP_ICON) | Ishi-otoshi Stone Drops |
| 16 | `commands/digDitch.png` | `UI: digDitch` | Town Hall "Dig ditch" tile (ditch icon today) | Shared (ditch) | Dig ditch |

### Sheet 20: Defense 2: Egypt and England traps, field works (16 icons)

```text
Sheet 20 of 30. Follow the rules from my first message exactly.
Field colour: cold slate grey (#3A3F45) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Field works are what Dig In builds: show each as a short stretch of the work on bare ground.
1. Egypt trap: a sand pit collapsing inward, spikes at the bottom
2. Egypt trap: the ground caving into a timbered tunnel
3. Egypt trap: powder kegs half buried in sand, one exploding
4. Egypt trap: a small scorpion bolt thrower on a tower firing a bolt
5. England trap: heavy logs rolling down off a wall top
6. England trap: a drawbridge dropping open over a dark moat
7. England trap: a buried fougasse bursting stones and fire out of the ground
8. Sharp Stakes: a row of sharpened stakes angled forward
9. Shield Wall: a row of overlapping round shields standing on the ground
10. Field Palisade: a short fence of sharpened upright logs
11. Pavises: two tall painted pavise shields propped on the ground
12. Gabions: wicker baskets filled with earth, side by side
13. Abatis: felled trees with sharpened branches pointing outward
14. Shallow Trench: a shallow trench with a timber-lined front
15. Barbed Wire field work: a barbed wire fence on wooden posts
16. Sandbags: a low curved wall of stacked sandbags
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `traps/sand_pit.png` | `sand_pit` | Traps menu, trap panel (Egypt) | Shared (TRAP_ICON) | Sand Pit |
| 2 | `traps/tunnel_collapse.png` | `tunnel_collapse` | Traps menu, trap panel (Egypt) | Shared (TRAP_ICON) | Collapsing Tunnel |
| 3 | `traps/powder_kegs.png` | `powder_kegs` | Traps menu, trap panel (Egypt) | Shared (TRAP_ICON) | Powder Kegs in the Sand |
| 4 | `traps/scorpion_nest.png` | `scorpion_nest` | Traps menu, trap panel (Egypt) | Shared (TRAP_ICON) | Scorpion Bolt Nest |
| 5 | `traps/rolling_logs.png` | `rolling_logs` | Traps menu, trap panel (England) | Shared (TRAP_ICON) | Rolling Logs |
| 6 | `traps/drawbridge_drop.png` | `drawbridge_drop` | Traps menu, trap panel (England) | Shared (TRAP_ICON) | Drawbridge Drop |
| 7 | `traps/fougasse.png` | `fougasse` | Traps menu, trap panel (England) | Shared (TRAP_ICON) | Fougasse |
| 8 | `fieldworks/stakes.png` | `stakes` | Dig In field works, field work notices (no icon today) | None | Sharp Stakes |
| 9 | `fieldworks/shieldWall.png` | `shieldWall` | Dig In field works, notices | None | Shield Wall |
| 10 | `fieldworks/palisade.png` | `palisade` | Dig In field works, notices | None | Field Palisade |
| 11 | `fieldworks/pavise.png` | `pavise` | Dig In field works, notices | None | Pavises |
| 12 | `fieldworks/gabion.png` | `gabion` | Dig In field works, notices | None | Gabions |
| 13 | `fieldworks/abatis.png` | `abatis` | Dig In field works, notices | None | Abatis |
| 14 | `fieldworks/trench.png` | `trench` | Dig In field works, notices (post-MVP age) | None | Shallow Trench |
| 15 | `fieldworks/wire.png` | `wire` | Dig In field works, notices (post-MVP age) | None | Barbed Wire |
| 16 | `fieldworks/sandbags.png` | `sandbags` | Dig In field works, notices (post-MVP age) | None | Sandbags |

### Sheet 21: Defense 3: last field works, castle upgrades, fort layouts (16 icons)

```text
Sheet 21 of 30. Follow the rules from my first message exactly.
Field colour: cold slate grey (#3A3F45) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Fort layouts: a plan seen from above, like a map drawing on parchment, in the defense tile.
1. Tank Traps: three steel hedgehog tank traps
2. Deployable Cover: a folding armoured barrier panel
3. Make gate: a stretch of wall with an arched gate opening appearing, small up arrow
4. Wall up gate: a gate arch filled with new stone blocks
5. Bolt thrower: a ballista mounted on top of a stone tower
6. Stone thrower: a small catapult mounted on top of a stone tower
7. Stone hoardings: stone machicolations along a wall top
8. Iron-bound gate: a wooden gate with heavy iron bands and studs
9. Tight: a small close ring wall drawn tight around a few buildings, plan view
10. Roomy: a wide ring wall with open space inside, plan view
11. Teikaku: stepped enclosures backing onto a cliff edge, plan view
12. Renkaku: a row of linked enclosures along a ridge, plan view
13. Cataract Fort: a hilltop wall with spur walls running down to a river, plan view
14. Castle-and-Town: a town wall with a castle built into one corner, plan view
15. Flood moat: water pouring into a ditch around a wall
16. Wall to: a stone wall running toward a distant tower, arrow along it
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `fieldworks/tankTrap.png` | `tankTrap` | Dig In field works, notices (post-MVP age) | None | Tank Traps |
| 2 | `fieldworks/deployable.png` | `deployable` | Dig In field works, notices (post-MVP age) | None | Deployable Cover |
| 3 | `castle/toGate.png` | `toGate` | Wall piece panel "Make gate" (gate icon today) | Shared (gate) | Make gate |
| 4 | `castle/toWall.png` | `toWall` | Gate piece panel "Wall up gate" (wall icon today) | Shared (wall) | Wall up gate |
| 5 | `castle/ballista.png` | `ballista` | Tower and wall panel "Bolt thrower" mount (unit glyph today) | Glyph | Bolt thrower mount |
| 6 | `castle/stoneThrower.png` | `stoneThrower` | Tower and wall panel "Stone thrower" mount (unit glyph today) | Glyph | Stone thrower mount |
| 7 | `castle/hoardings.png` | `hoardings` | Wall piece panel "Stone hoardings" (chevron today) | Placeholder (chevron) | Stone hoardings |
| 8 | `castle/ironGate.png` | `ironGate` | Gate piece panel "Iron-bound gate" (chevrons today) | Placeholder (chevrons) | Iron-bound gate |
| 9 | `layouts/tight.png` | `tight` | Fortify menu offer buttons (wall icon today) | Shared (wall) | Tight ring |
| 10 | `layouts/roomy.png` | `roomy` | Fortify menu offer buttons | Shared (wall) | Roomy ring |
| 11 | `layouts/teikaku.png` | `teikaku` | Fortify menu offer buttons (Japan) | Shared (wall) | Teikaku Ladder |
| 12 | `layouts/renkaku.png` | `renkaku` | Fortify menu offer buttons (Japan) | Shared (wall) | Renkaku Line |
| 13 | `layouts/cataract.png` | `cataract` | Fortify menu offer buttons (Egypt) | Shared (wall) | Cataract Fort |
| 14 | `layouts/castleTown.png` | `castleTown` | Fortify menu offer buttons (England) | Shared (wall) | Castle-and-Town |
| 15 | `commands/floodMoat.png` | `UI: floodMoat` | Town Hall "Flood moat" tile (dam placeholder today) | Shared (dam placeholder) | Flood moat |
| 16 | `commands/wallTo.png` | `UI: wallTo` | Town Hall "Wall to the ..." tiles (wall icon today) | Shared (wall) | Wall to a city |

### Sheet 22: Map 1: objectives and the evolving landmark (16 icons)

```text
Sheet 22 of 30. Follow the rules from my first message exactly.
Field colour: deep teal (#1F4A48) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Landmark stages: the same hill site, one building per age.
1. City-State: a small walled town with a neutral white and grey banner
2. Pass Fort: a stone fort in a narrow mountain pass
3. Signal Tower: a hilltop tower with a beacon fire
4. Evolving Landmark: two standing stones under a lintel with a golden glow
5. Ruins: broken columns overgrown with vines
6. Main Gold Mine: a mine entrance with gold nuggets spilling out and a sparkle
7. The Dam: a great dam wall holding back water
8. Mercenary Camp: a tent with crossed swords and a coin purse in front
9. Supply Depot: stacked crates and barrels with a white cloth cross
10. Sacred Grove: an ancient great tree with a rope shrine belt and soft light
11. Relic site: a glowing gem on a stone pedestal
12. Landmark, age 1: a stone circle on a hill
13. Landmark, age 2: a small columned hill temple
14. Landmark, age 3: a stone castle on the hill
15. Landmark, age 4: a star-shaped artillery fort on the hill
16. Landmark, age 5: a domed observatory with a telescope slit
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `objectives/cityState.png` | `cityState` | Objective card head, minimap mark (objectiveIcons.ts) | SVG (path) | City-State |
| 2 | `objectives/neutralFort.png` | `neutralFort` | Objective card, minimap mark | SVG (path) | Pass Fort |
| 3 | `objectives/signalTower.png` | `signalTower` | Objective card, minimap mark | SVG (path) | Signal Tower |
| 4 | `objectives/landmark.png` | `landmark` | Objective card, minimap mark | SVG (path) | Evolving Landmark |
| 5 | `objectives/ruins.png` | `ruins` | Objective card, minimap mark, ruin explored notice | SVG (path) | Ruins |
| 6 | `objectives/goldMine.png` | `goldMine` | Objective card, minimap mark, gold rush notice | SVG (path) | Main Gold Mine |
| 7 | `objectives/dam.png` | `dam` | Objective card, minimap mark, dam broken notice | SVG (path) | The Dam |
| 8 | `objectives/mercenaryCamp.png` | `mercenaryCamp` | Objective card, minimap mark | SVG (path) | Mercenary Camp |
| 9 | `objectives/supplyDepot.png` | `supplyDepot` | Objective card, minimap mark | SVG (path) | Supply Depot |
| 10 | `objectives/sacredGrove.png` | `sacredGrove` | Objective card, minimap mark | SVG (path) | Sacred Grove |
| 11 | `objectives/relicSite.png` | `relicSite` | Objective card, minimap mark | SVG (path) | Relic site |
| 12 | `landmarks/landmark_1.png` | `LANDMARK[1]` | Landmark objective card by holder age 1 (no icon today) | None | Stone Circle |
| 13 | `landmarks/landmark_2.png` | `LANDMARK[2]` | Landmark objective card, age 2 | None | Hill Temple |
| 14 | `landmarks/landmark_3.png` | `LANDMARK[3]` | Landmark objective card, age 3 | None | Castle |
| 15 | `landmarks/landmark_4.png` | `LANDMARK[4]` | Landmark objective card, age 4 | None | Star Fort |
| 16 | `landmarks/landmark_5.png` | `LANDMARK[5]` | Landmark objective card, age 5 | None | Observatory |

### Sheet 23: Map 2: relics, game menu (16 icons)

```text
Sheet 23 of 30. Follow the rules from my first message exactly.
Field colour: deep teal (#1F4A48) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Relics: gilded rim. The ten menu icons use the System field.
1. Sun Disk relic: a golden sun disk with rays [gilded]
2. Ancient War Banner relic: a tattered ancient war banner on a bronze pole [gilded]
3. Star Chart relic: a round star chart with gold constellations [gilded]
4. Healing Spring Stone relic: a smooth blue-green stone with water welling from it [gilded]
5. Golden Scale relic: a small ornate golden balance scale [gilded]
6. Iron Crown relic: an old iron crown set with red stones [gilded]
7. Skirmish: two crossed banners over a small map [field: charcoal #26282C]
8. Tutorial: an open book with a pointing hand [field: charcoal #26282C]
9. Load Game: a scroll case with an arrow coming out of it [field: charcoal #26282C]
10. Save Game: a scroll case with an arrow going into it and a wax seal [field: charcoal #26282C]
11. Resume: a forward-pointing triangle carved in bronze [field: charcoal #26282C]
12. Post-match: a parchment with a rising line chart [field: charcoal #26282C]
13. Surrender: a white flag on a broken spear [field: charcoal #26282C]
14. Quit: an open wooden door with an arrow walking out [field: charcoal #26282C]
15. Rematch: two crossed swords inside a circular arrow [field: charcoal #26282C]
16. Main Menu: a castle gate with a home banner [field: charcoal #26282C]
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `relics/sun_disk.png` | `sun_disk` | Relic strip dots, relic tooltip, relic notices (no icon today) | None | Sun Disk * |
| 2 | `relics/war_banner.png` | `war_banner` | Relic strip, tooltip, notices | None | Ancient War Banner * |
| 3 | `relics/star_chart.png` | `star_chart` | Relic strip, tooltip, notices | None | Star Chart * |
| 4 | `relics/healing_spring.png` | `healing_spring` | Relic strip, tooltip, notices | None | Healing Spring Stone * |
| 5 | `relics/golden_scale.png` | `golden_scale` | Relic strip, tooltip, notices | None | Golden Scale * |
| 6 | `relics/iron_crown.png` | `iron_crown` | Relic strip, tooltip, notices | None | Iron Crown * |
| 7 | `menu/skirmish.png` | `UI: skirmish` | Main menu Skirmish (text only today) | None | Skirmish |
| 8 | `menu/tutorial.png` | `UI: tutorial` | Main menu Tutorial | None | Tutorial |
| 9 | `menu/loadGame.png` | `UI: loadGame` | Main menu and game menu Load Game | None | Load Game |
| 10 | `menu/saveGame.png` | `UI: saveGame` | Game menu Save Game | None | Save Game |
| 11 | `menu/resume.png` | `UI: resume` | Game menu Resume | None | Resume |
| 12 | `menu/postMatch.png` | `UI: postMatch` | Game menu Post-match, post-match screen | None | Post-match |
| 13 | `menu/surrender.png` | `UI: surrender` | Game menu Surrender | None | Surrender |
| 14 | `menu/quit.png` | `UI: quit` | Main menu Quit, game menu Quit to Menu | None | Quit |
| 15 | `menu/rematch.png` | `UI: rematch` | Post-match Rematch | None | Rematch |
| 16 | `menu/mainMenu.png` | `UI: mainMenu` | Post-match Main Menu | None | Main Menu |

### Sheet 24: HUD: top bar, time controls, small panel buttons (16 icons)

```text
Sheet 24 of 30. Follow the rules from my first message exactly.
Field colour: charcoal (#26282C) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
Simple, bold symbols: these sit at 20 to 24 px.
1. Population: two figures side by side
2. Game time: a round bronze clock face
3. Duration: a brass hourglass with sand running
4. Economy Governor: a steward's ledger with three slider knobs
5. Idle citizen: a peasant sitting on the ground leaning on his hoe, a small empty thought cloud above him
6. Game menu: three horizontal bronze bars
7. Pause: two vertical bronze bars
8. Play: a gold forward triangle
9. Slower: one bronze chevron pointing left
10. Faster: two forward chevrons in bronze
11. Alert settings: a small hand bell with a slider under it
12. Close: a bold bronze X
13. Done: a bold green check mark
14. Random seed: two ivory dice
15. Remove player: a small figure with a red minus
16. Settings: a bronze cog wheel
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `hud/pop.png` | `UI: pop` | Top bar population (POP_ICON) | SVG | Population |
| 2 | `hud/clock.png` | `UI: clock` | Top bar game time (CLOCK_ICON) | SVG | Game time |
| 3 | `hud/time.png` | `UI: time` | Build and train times in tooltips and buttons (TIME_ICON) | SVG | Duration |
| 4 | `hud/governor.png` | `UI: governor` | Top bar Economy Governor button (GOVERNOR_ICON) | SVG | Economy Governor |
| 5 | `hud/idleCitizen.png` | `UI: idleCitizen` | Idle citizen button (IDLE_CITIZEN_ICON) | SVG | Idle citizen |
| 6 | `hud/menu.png` | `UI: menu` | Time controls game menu button (MENU_ICON) | SVG | Game menu |
| 7 | `hud/pause.png` | `UI: pause` | Time controls Pause (PAUSE_ICON) | SVG | Pause |
| 8 | `hud/play.png` | `UI: play` | Time controls Resume (PLAY_ICON) | SVG | Play |
| 9 | `hud/slower.png` | `UI: slower` | Time controls Slower (SLOWER_ICON) | SVG | Slower |
| 10 | `hud/faster.png` | `UI: faster` | Time controls Faster (FASTER_ICON) | SVG | Faster |
| 11 | `hud/alertBell.png` | `UI: alertBell` | Alert mute button over the notices (BELL_ICON) | SVG | Alert settings |
| 12 | `hud/close.png` | `UI: close` | Panel close buttons (rw-x, "&times;" text in places) | None (text) | Close |
| 13 | `hud/check.png` | `UI: check` | Tutorial step done (CHECK_ICON) | SVG | Done |
| 14 | `hud/dice.png` | `UI: dice` | Skirmish setup random seed (DICE_ICON) | SVG | Random seed |
| 15 | `hud/removePlayer.png` | `UI: removePlayer` | Skirmish setup remove AI (REMOVE_ICON) | SVG | Remove player |
| 16 | `hud/settings.png` | `UI: settings` | Main menu and game menu Settings (text only today) | None | Settings |

### Sheet 25: Alerts and notices 1 (16 icons)

```text
Sheet 25 of 30. Follow the rules from my first message exactly.
Field colour: ember red-orange (#6E2E12) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
The first three are the hero war cries (Orders field). The six alerts use the Alerts field. The rest use the Notices field.
1. Hiyodori Charge: a horse leaping down a steep cliff with a red banner [field: steel blue #253A52]
2. Horns of Hattin: twin hill peaks under a blazing sun, a scimitar raised before them [field: steel blue #253A52]
3. Lionheart: a roaring gold lion head over a raised sword [field: steel blue #253A52]
4. Under attack: crossed swords over a red burst
5. City lost: a city tower with its banner torn down
6. Objective lost: a falling flag over a cracked gold star
7. Route missing: a broken road with an empty cart wheel
8. Idle units: a soldier asleep leaning on his spear under a small crescent moon
9. Low income: an empty coin purse with a downward arrow
10. Research done: a scroll with a wax seal and a small check [field: dark ochre #5C4A1E]
11. Building done: scaffolding coming down from a finished building [field: dark ochre #5C4A1E]
12. City founded: a new banner planted in fresh ground beside a foundation stone [field: dark ochre #5C4A1E]
13. City level up: a town hall with a gold upward chevron above it [field: dark ochre #5C4A1E]
14. Capture started: a flag half raised on a pole with a ring around its foot [field: dark ochre #5C4A1E]
15. City captured: a banner flying high on a city tower [field: dark ochre #5C4A1E]
16. City destroyed: a town hall in flames and smoke [field: dark ochre #5C4A1E]
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `cries/jp_yoshitsune.png` | `HERO_ABILITIES hero jp_yoshitsune` | Hero bar war cry button (one shared HERO_CRY_ICON today) | Shared (HERO_CRY_ICON) | Hiyodori Charge |
| 2 | `cries/eg_saladin.png` | `HERO_ABILITIES hero eg_saladin` | Hero bar war cry button | Shared (HERO_CRY_ICON) | Horns of Hattin |
| 3 | `cries/en_lionheart.png` | `HERO_ABILITIES hero en_lionheart` | Hero bar war cry button | Shared (HERO_CRY_ICON) | Lionheart |
| 4 | `alerts/attack.png` | `attack` | Notice card "Under attack", alert mutes (no icon today) | None | Under attack |
| 5 | `alerts/cityLost.png` | `cityLost` | Notice card "City lost", alert mutes | None | City lost |
| 6 | `alerts/objectiveLost.png` | `objectiveLost` | Notice card "Objective lost", alert mutes | None | Objective lost |
| 7 | `alerts/routeMissing.png` | `routeMissing` | Notice card "Route needs a caravan", alert mutes | None | Route missing |
| 8 | `alerts/idle.png` | `idle` | Notice card "Idle units", alert mutes | None | Idle units |
| 9 | `alerts/lowIncome.png` | `lowIncome` | Notice card "Low income", alert mutes | None | Low income |
| 10 | `notes/researchDone.png` | `event researchDone` | Notice "research done" (no icon today) | None | Research done |
| 11 | `notes/buildingDone.png` | `event buildingDone` | Notice "building done" | None | Building done |
| 12 | `notes/cityFounded.png` | `event cityFounded` | Notice "city founded" | None | City founded |
| 13 | `notes/cityLevel.png` | `event cityLevel` | Notice "city grew" | None | City level up |
| 14 | `notes/captureStart.png` | `event captureStart` | Notice "capture started", capture bars | None | Capture started |
| 15 | `notes/cityCaptured.png` | `event cityCaptured` | Notice "city captured" | None | City captured |
| 16 | `notes/cityDestroyed.png` | `event cityDestroyed` | Notice "city destroyed" | None | City destroyed |

### Sheet 26: Notices 2 (16 icons)

```text
Sheet 26 of 30. Follow the rules from my first message exactly.
Field colour: dark ochre (#5C4A1E) unless a line says otherwise. Bronze rim unless a line says [gilded].
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
1. Building razed: a heap of rubble with small flames
2. Player defeated: a broken banner pole lying on the ground
3. Refused: a red barred circle over a raised hand
4. Envoy message: a sealed letter with a ribbon
5. Water cut: a city well with a red cross over the bucket
6. Patriots: a pitchfork and a burning torch raised together
7. General fell: a fallen plumed helmet beside a dimmed star badge
8. Hero fell: a broken gold crown on the ground
9. Countdown: an hourglass with a red pennant on top
10. Event warning: a war horn on a post with warning waves
11. Barbarian raiders: a horned barbarian helmet over a crude axe
12. Gold rush: gold nuggets bursting up from a pan with sparkles
13. Dam broken: a cracked dam with water bursting through
14. Quest: an unrolled quest scroll with a red ribbon
15. Bribed: a coin purse handed over from one hand to another
16. Mercenaries hired: a sword resting on a pile of coins
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `notes/buildingRazed.png` | `event buildingRazed` | Notice "building razed" | None | Building razed |
| 2 | `notes/playerDefeated.png` | `event playerDefeated` | Notice "player defeated" | None | Player defeated |
| 3 | `notes/refused.png` | `event refused` | Notice "cannot do that" (refused orders) | None | Refused |
| 4 | `notes/aiMessage.png` | `event aiMessage` | AI message card | None | Envoy message |
| 5 | `notes/waterCut.png` | `event waterCut` | Notice "water cut" (siege) | None | Water cut |
| 6 | `notes/patriots.png` | `event patriots` | Notice "patriots rise" | None | Patriots |
| 7 | `notes/generalDied.png` | `event generalDied` | Notice "general fell" | None | General fell |
| 8 | `notes/heroFell.png` | `event heroFell` | Notice "hero fell" | None | Hero fell |
| 9 | `notes/countdown.png` | `event countdown` | Countdown cards (town hall, relics, wonder) | None | Countdown |
| 10 | `notes/eventAnnounced.png` | `event eventAnnounced` | Notice "event coming" | None | Event warning |
| 11 | `notes/raiders.png` | `event eventStarted (raiders)` | Notice "barbarian raiders" (event started) | None | Barbarian raiders |
| 12 | `notes/goldRush.png` | `event goldRush` | Notice "gold rush" | None | Gold rush |
| 13 | `notes/damBroken.png` | `event damBroken` | Notice "dam broken" | None | Dam broken |
| 14 | `notes/quest.png` | `events questStarted, questDone` | Notices "quest started" and "quest done" | None | Quest |
| 15 | `notes/bribed.png` | `event bribed` | Notice "city-state bribed" | None | Bribed |
| 16 | `notes/mercenariesHired.png` | `event mercenariesHired` | Notice "mercenaries hired" | None | Mercenaries hired |

### Sheet 27: MONO 1: unit line badges (16 icons)

```text
Sheet 27 of 30: MONO. Follow the rules from my first message exactly.
MONO sheet: flat pure white silhouettes on a transparent background, no tile, no rim, no shading.
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
MONO: no tile, flat pure white silhouette. Drawn on a player-colour shield badge over squads and on the strategic map.
1. a single spear, point up
2. two crossed swords
3. a drawn bow with an arrow
4. a musket, side view
5. a horse head with a flying mane
6. an armoured horse head with a chanfron plate
7. a catapult arm on a frame
8. a cannon on a wheel, side view
9. a cog with a small cross
10. a battering ram with a ram head
11. a tall ladder on two wheels
12. a trebuchet with a counterweight
13. a big crossbow seen from the front
14. a two-wheeled chariot, side view
15. a sling with a stone, swung in a loop
16. a round pot with a flame on top
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `badges/spear.png` | `spear` | Squad badge over units, strategic zoom, train tiles (badge.ts) | Glyph (canvas) | Spear line |
| 2 | `badges/shock.png` | `shock` | Squad badge, strategic zoom | Glyph (canvas) | Shock line |
| 3 | `badges/archers.png` | `archers` | Squad badge, strategic zoom | Glyph (canvas) | Archer line |
| 4 | `badges/gunpowder.png` | `gunpowder` | Squad badge, strategic zoom | Glyph (canvas) | Gunpowder line |
| 5 | `badges/lightCav.png` | `lightCav` | Squad badge, strategic zoom (shares a horse glyph with heavy cavalry today) | Glyph (canvas, shared) | Light cavalry |
| 6 | `badges/heavyCav.png` | `heavyCav` | Squad badge, strategic zoom (shares a horse glyph today) | Glyph (canvas, shared) | Heavy cavalry |
| 7 | `badges/siege.png` | `siege` | Squad badge, strategic zoom | Glyph (canvas) | Siege line |
| 8 | `badges/artillery.png` | `artillery` | Squad badge, strategic zoom | Glyph (canvas) | Artillery |
| 9 | `badges/support.png` | `support` | Squad badge for support units (falls back to a diamond today) | Glyph (diamond fallback) | Support |
| 10 | `badges/ram.png` | `ram` | Squad badge, strategic zoom | Glyph (canvas) | Ram |
| 11 | `badges/ladder.png` | `ladder` | Squad badge, strategic zoom | Glyph (canvas) | Ladder |
| 12 | `badges/catapult.png` | `catapult` | Squad badge, strategic zoom | Glyph (canvas) | Catapult |
| 13 | `badges/bolt.png` | `bolt` | Squad badge, strategic zoom | Glyph (canvas) | Bolt thrower |
| 14 | `badges/chariot.png` | `chariot` | Squad badge, strategic zoom | Glyph (canvas) | Chariot |
| 15 | `badges/sling.png` | `sling` | Squad badge, strategic zoom | Glyph (canvas) | Sling |
| 16 | `badges/firepot.png` | `firepot` | Squad badge, strategic zoom | Glyph (canvas) | Fire pot |

### Sheet 28: MONO 2: badges and civil role tokens, first map markers (16 icons)

```text
Sheet 28 of 30: MONO. Follow the rules from my first message exactly.
MONO sheet: flat pure white silhouettes on a transparent background, no tile, no rim, no shading.
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
1. a crown
2. a five-point star
3. a crossed pick and shovel
4. a hammer
5. an eye
6. a plus cross on a crate
7. a coin
8. a spoked cart wheel
9. an open book
10. a staff with a round top
11. a paw print
12. a rough rock outcrop
13. a rock with a vein of ore
14. a nugget with a sparkle
15. a faceted diamond
16. a small town hall with a flag
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `badges/hero.png` | `hero` | Squad badge of a hero (crown glyph) | Glyph (canvas) | Hero |
| 2 | `badges/general.png` | `general` | Squad badge of a general (diamond fallback today) | Glyph (diamond fallback) | General |
| 3 | `badges/engineer.png` | `engineer` | Squad badge of an engineer (diamond fallback today) | Glyph (diamond fallback) | Engineer |
| 4 | `roles/citizen.png` | `citizen` | Civil unit token (badge.ts drawRoleGlyph) | Glyph (canvas) | Citizen |
| 5 | `roles/scout.png` | `scout` | Civil unit token | Glyph (canvas) | Scout |
| 6 | `roles/supply.png` | `supply` | Civil unit token | Glyph (canvas) | Supply |
| 7 | `roles/merchant.png` | `merchant` | Civil unit token | Glyph (canvas) | Merchant |
| 8 | `roles/caravan.png` | `caravan` | Civil unit token | Glyph (canvas) | Caravan |
| 9 | `roles/scholar.png` | `scholar` | Civil unit token | Glyph (canvas) | Scholar |
| 10 | `roles/priest.png` | `priest` | Civil unit token | Glyph (canvas) | Priest |
| 11 | `roles/guard.png` | `guard` | Guard animal token (paw) | Glyph (canvas) | Guard animal |
| 12 | `markers/deposit_stone.png` | `UI: deposit_stone` | Minimap stone deposit dot, deposit tooltip (minimapDeposits.ts) | Canvas dot | Stone deposit |
| 13 | `markers/deposit_metal.png` | `UI: deposit_metal` | Minimap metal deposit dot | Canvas dot | Metal deposit |
| 14 | `markers/deposit_gold.png` | `UI: deposit_gold` | Minimap gold deposit dot | Canvas dot | Gold deposit |
| 15 | `markers/rare_site.png` | `UI: rare_site` | Minimap rare site diamond (minimapRares.ts) | Canvas diamond | Rare site |
| 16 | `markers/city.png` | `UI: city` | Minimap city mark, strategic zoom | Canvas shape | City |

### Sheet 29: MONO 3: map markers and squad tile states (16 icons)

```text
Sheet 29 of 30: MONO. Follow the rules from my first message exactly.
MONO sheet: flat pure white silhouettes on a transparent background, no tile, no rim, no shading.
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
1. a town hall with a crown above it
2. a square fort with four corner towers, top view
3. a swallow-tail flag on a pole
4. crossed swords inside a ring
5. a downward arrow onto a ring
6. a flag on a short pole with a ring at its foot
7. three spikes in a pit
8. a standing figure
9. a bandage cross
10. a plus inside a ring
11. two crossed swords, small
12. two clashing swords with a spark
13. a forward arrow with speed lines
14. a backward arrow
15. a figure sitting down
16. one upward chevron
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `markers/capital.png` | `UI: capital` | Minimap capital mark, strategic zoom | Canvas shape | Capital |
| 2 | `markers/fort.png` | `UI: fort` | Minimap standalone fort square | Canvas shape | Fort |
| 3 | `markers/army.png` | `UI: army` | Minimap army marker, army chips (ARMY_ICON) | SVG | Army |
| 4 | `markers/attackPing.png` | `UI: attackPing` | Minimap attack spot pulse, 3D attack marker | Canvas ring | Attack ping |
| 5 | `markers/movePing.png` | `UI: movePing` | Minimap move ping, 3D move marker | Canvas ring | Move ping |
| 6 | `markers/rally.png` | `UI: rally` | Building rally point marker | None | Rally point |
| 7 | `markers/trap.png` | `UI: trap` | Minimap own and seen trap dots | Canvas dot | Trap |
| 8 | `states/men.png` | `UI: men` | Squad card soldier count (MEN_ICON) | SVG | Soldiers |
| 9 | `states/wound.png` | `UI: wound` | Squad card wounded count (WOUND_ICON) | SVG | Wounded |
| 10 | `states/heal.png` | `UI: heal` | Squad card healing in city (HEAL_ICON) | SVG | Healing |
| 11 | `states/kills.png` | `UI: kills` | Squad card kills, engaged tile state (KILLS_ICON) | SVG | Kills |
| 12 | `states/engaged.png` | `UI: engaged` | Selection tile state engaged (borrows kills) | Shared (KILLS_ICON) | Engaged |
| 13 | `states/charging.png` | `UI: charging` | Selection tile state charging (CHARGE_ICON) | SVG | Charging |
| 14 | `states/retreating.png` | `UI: retreating` | Selection tile state retreating (borrows RETREAT_ICON) | Shared (RETREAT_ICON) | Retreating |
| 15 | `states/idle.png` | `UI: idle` | Idle civil tile (yellow edge only today) | None | Idle |
| 16 | `states/rank_1.png` | `UI: rank_1` | Squad veteran rank 1 (chevronsIcon) | SVG | Rank 1 |

### Sheet 30: MONO 4: last squad tile states (8 icons)

```text
Sheet 30 of 30: MONO. Follow the rules from my first message exactly.
MONO sheet: flat pure white silhouettes on a transparent background, no tile, no rim, no shading.
One 1024x1024 image, transparent background, exact 4x4 grid of 256x256 cells, reading order.
1. two stacked upward chevrons
2. three stacked upward chevrons
3. a flag on a pole over a ring
4. a five-point star in a small ring
5. a crown with three points
6. a hammer, small
7. spikes in a pit, small
8. a cracked brick with a hammer
Cells 9 to 16: leave empty and transparent.
No text, letters or numbers anywhere.
```

| # | File | In-game id | Used in | Today | Subject |
|---|---|---|---|---|---|
| 1 | `states/rank_2.png` | `UI: rank_2` | Squad veteran rank 2 (chevronsIcon) | SVG | Rank 2 |
| 2 | `states/rank_3.png` | `UI: rank_3` | Squad veteran rank 3 (chevronsIcon) | SVG | Rank 3 |
| 3 | `states/capture.png` | `UI: capture` | Capture row head, capture state (CAPTURE_ICON) | SVG | Capture |
| 4 | `states/generalBadge.png` | `UI: generalBadge` | Army chip "has a general" mark (GENERAL_ICON) | SVG | Has general |
| 5 | `states/heroBadge.png` | `UI: heroBadge` | Hero bar head (HERO_ICON) | SVG | Hero bar |
| 6 | `states/workers.png` | `UI: workers` | Building panel workers row, job tile Working (WORKER_ICON) | SVG | Workers |
| 7 | `states/trapState.png` | `UI: trapState` | Trap count badges (TRAP_ICON small) | SVG | Traps |
| 8 | `states/rebuildState.png` | `UI: rebuildState` | Razed foundation marker (REBUILD_ICON small) | SVG | Razed |

## Round 10 additions (2026-10-29)

New icon slots from play-test round 10. Each one already has a fallback in the game, so drop files in one at a time. Make them like the October 29 refinement (art/icon-refinement-20261029): one icon per image, broad clean cel shading, crisp dark contours, quiet smooth surfaces, a painted tile with a bronze rim (or gold where it says [gilded]), steel blue field (#253A52) for orders and commands, dark brown (#3B2A1E) for castle upgrades. Transparent background, no text. Export 128 x 128 with the art in a 112 px box.

| File | Used in | Subject |
|---|---|---|
| `commands/generalOrders.png` | Head of the gold-edged general orders group in the army panel (shown only when the army has a general) | [gilded] a commander's baton crossed over a furled marshal's banner |
| `commands/generalSkills.png` | Head of the general's skill grid | [gilded] a plumed commander's helmet over a small laurel |
| `commands/heroSkills.png` | Head of the skill grid when a hero is selected | [gilded] a raised sword inside a laurel wreath with a soft light behind it |
| `commands/joinArmy.png` | Add to army button (right of Retreat) | a blue army banner with a soldier stepping in toward it and a small green plus |
| `castle/arrowSlits.png` | Watch Fort upgrade: Arrow Slits | a stone tower face with two narrow arrow slits, one arrow flying out |
| `castle/fireArrows.png` | Watch Fort upgrade: Fire Arrows | a burning arrow with a bright flame head over a small stone tower |
| `states/noSupply.png` | Selection tile state "Out of supply" (NO_SUPPLY_ICON, round 10b: the squad fights worse until supplied) | a plain one-colour silhouette like the other states icons (no tile, no rim): a cart wheel struck through by a diagonal bar |
| `abilities/setSpears.png` | Squad ability Set Spears (spear line, toggle; squad bar beside the stances, round 10b) | a kneeling spearman with his spear butt planted in the ground and the point raised, a second spear levelled over his head |
| `abilities/charge.png` | Squad ability Charge! (shock line, 45 s cooldown, round 10b) | a foot soldier leaning hard into a run behind a levelled weapon, two motion streaks behind him |
| `abilities/plantStakes.png` | Squad ability Plant Stakes (archers, 60 s cooldown, round 10b) | a row of three sharpened wooden stakes driven into the ground at a slant, a mallet beside them |
| `abilities/holdVolley.png` | Squad ability Hold Volley (gunpowder line, toggle, round 10b) | a row of three musket muzzles held level with one small spark at the first pan |
| `abilities/scatter.png` | Squad ability Scatter (light cavalry, 40 s cooldown, round 10b) | three small riders fanning out apart from one point, an arrow falling between them |
| `abilities/wheelAway.png` | Squad ability Wheel Away (heavy cavalry, 30 s cooldown, round 10b) | an armoured horseman turning in a curved arc, a curved arrow sweeping round behind him |
| `abilities/incendiary.png` | Squad ability Incendiary Shot (stone throwers and trebuchets, toggle, round 10b) | a round stone wrapped in burning pitch with a bright flame trail behind it |
| `buildings/royal_keep.png` | Build menu, building card and notices: England's signature building, the Royal Keep (round 10b) | [gilded] a tall square stone keep with four corner turrets and battlements, a red and gold royal banner on top and a beacon brazier burning on the roof |
| `buildings/castra.png` | Build menu, building card and notices: Rome's signature building, the Castra Praetoria (round 10b) | [gilded] a square walled legion camp seen from above at a slant, a gate in the front wall, rows of tents inside, a golden eagle standard rising over the gate |
| `buildings/relay_station.png` | Build menu, building card and notices: Japan's signature building, the Hayauma Relay Station (round 10b) | [gilded] a Japanese post station: a tiled-roof hall beside a long stable, a lookout tower with a lit signal fire basket, a red nobori banner |
| `buildings/royal_stables.png` | Build menu, building card and notices: Egypt's signature building, the Pi-Ramesses Royal Stables (round 10b) | [gilded] a mudbrick pylon gate between two white beehive granaries, a light war chariot in front, a palm behind |
| `powers/beaconFires.png` | Royal Keep power button Beacon Fires (180 s cooldown, round 10b) | [gilded] a stone tower top with a big beacon fire blazing in an iron brazier, two more beacons glowing far behind in a chain |
| `powers/legionMuster.png` | Castra Praetoria power button Legion Muster (240 s cooldown, round 10b) | [gilded] a golden Roman eagle standard held high over a row of red legion shields and raised helmets |
| `powers/swiftRelay.png` | Relay Station power button Swift Relay (180 s cooldown, round 10b) | [gilded] a Japanese courier on a galloping horse with a message tube, wind streaks behind, a small signal fire on a hill |
| `powers/nileInundation.png` | Royal Stables power button Nile Inundation (300 s cooldown, round 10b) | [gilded] a blue river rising over green fields with golden wheat ears and small gold sparkles above the water |
| `buildings/forge.png` | Build menu, building card and notices: the Forge, all nations (round 10b; the nation files below win where they exist) | an anvil on a wooden block before a glowing forge hearth, a hammer resting on the anvil, a few orange sparks |
| `buildings/forge_japan.png` | The Kaji-ba (Japan's Forge) | a small timber sword smithy with a dark tiled roof and a raised smoke louver, a straw shimenawa rope with white paper strips over a glowing hearth |
| `buildings/forge_egypt.png` | The Armoury (Egypt's Forge) | an open mudbrick yard under a reed awning, a copper oxhide ingot, clay crucibles in a fire and a pair of foot bellows |
| `buildings/forge_england.png` | The Smithy (England's Forge) | a stone smithy with a thatched roof and a big stone chimney smoking, horseshoes hung on the wall and a mail shirt on a stand |
| `buildings/forge_rome.png` | The Fabrica (Rome's Forge) | a red brick and tile workshop with a short colonnade, a rack of red curved shields and a segmented armour cuirass |
| `techs/bronze_edges.png` | Forge tier Bronze Edges (melee, age 2) | a bronze leaf-shaped sword blade with a freshly honed bright edge |
| `techs/iron_weapons.png` | Forge tier Iron Weapons (melee, age 3) | a dark iron sword and axe crossed, a hot orange glow on the edges |
| `techs/steel_weapons.png` | Forge tier Steel Weapons (melee, age 4) | a polished steel blade with a blue-white gleam and a small star of light on its edge |
| `techs/padded_coats.png` | Forge tier Padded Coats (foot armour, age 2) | a quilted cream linen gambeson on a wooden stand |
| `techs/mail.png` | Forge tier Mail (foot armour, age 3) | a grey mail shirt of fine rings, slightly draped |
| `techs/plate.png` | Forge tier Plate (foot armour, age 4) | a polished steel breastplate with rivets and a bright rim |
| `techs/fletching.png` | Forge tier Fletching (bows, age 2) | three arrow ends with neat grey goose-feather fletching and a bow string behind |
| `techs/bodkin_points.png` | Forge tier Bodkin Points (arrows, age 3) | a narrow square steel arrowhead punching through a ring of mail |
| `techs/paper_cartridges.png` | Forge tier Paper Cartridges (guns, age 4) | three rolled paper cartridges tied with string, a lead ball showing at one end |
| `techs/flintlocks.png` | Forge tier Flintlocks (guns, age 5) | a musket lock with its flint in the cock and a small spark at the frizzen |
| `techs/horseshoes.png` | Forge tier Horseshoes (cavalry, age 2) | an iron horseshoe with nails on an anvil, a few sparks |
| `techs/barding.png` | Forge tier Barding (cavalry, age 3) | a horse head in a steel chanfron with a red cloth caparison below |
| `techs/couched_lances.png` | Forge tier Couched Lances (cavalry, age 4) | a long lance held level under an armoured arm, a pennant fluttering |
| `techs/plug_bayonets.png` | Forge tier Plug Bayonets (gunners, age 5) | a musket muzzle with a long plug bayonet blade fitted into it, held upright like a spear |
| `techs/hayagake.png` | Japan tech Hayagake (Barracks, age 2: Japanese foot run and charge faster) | an ashigaru in straw sandals running low and fast, a spear held level, wind streaks behind |
| `techs/bushido.png` | Japan tech Bushido (Forge, age 3: a shock squad at half strength makes a last stand) | a lone samurai standing firm with his katana raised two-handed, a torn red banner behind him |
| `techs/metsubushi.png` | Japan tech Metsubushi (Barracks, age 3: the Iga Shinobi's smoke bombs) | a small black round smoke bomb with a lit fuse, a grey cloud of smoke rising from it |
| `techs/yabusame.png` | Japan tech Yabusame (Stable, age 3: horse archers shoot at a trot) | a mounted archer in red and black armour drawing a long yumi bow from a trotting horse |
| `techs/umadome.png` | Japan tech Umadome Fences (Barracks, age 4: teppo gunners plant bamboo fences) | a section of lashed bamboo fence with two thick posts, a matchlock leaning on it |
| `techs/nagashino.png` | Japan tech Nagashino Volley (Forge, age 5: the general's signal volley) | [gilded] a war fan raised over three matchlock muzzles firing together in one line of smoke |
| `techs/nile_granaries.png` | Egypt tech Nile Granaries (Farm, age 2: farms by water make more food, watered cities heal faster) | two white beehive granaries beside a blue river channel, golden wheat ears in front |
| `techs/chariot_runners.png` | Egypt tech Chariot Runners (Stable, age 2: chariot charges kill more) | a running Egyptian foot soldier with a small shield and a short spear beside a chariot wheel |
| `techs/ta_seti.png` | Egypt tech Ta-Seti Bowmen (Forge, age 3: the Arrow Storm button) | a Nubian bowman drawing a recurved bow, three arrows already in the air above |
| `techs/furusiyya.png` | Egypt tech Furusiyya (Stable, age 3: Mamluk horse archers shoot at any pace) | a Mamluk horseman at a gallop turning in the saddle to shoot a short bow backwards |
| `techs/naft_fire.png` | Egypt tech Naft Fire (Forge, age 4: fire pots reach farther and set men alight) | a round clay naft grenade bursting in green-orange flame, a few burning drops flying |
| `techs/desert_heat.png` | Egypt tech Desert Heat (Temple, age 5: enemies out of supply in Egyptian land tire faster) | [gilded] a blazing sun over dunes, heat waves rising and a dropped helmet on the sand |
| `abilities/metsubushi.png` | Squad ability Metsubushi (Iga Shinobi, 60 s cooldown, round 10b) | a grey smoke cloud spreading from a small black bomb, a dark figure fading into it |
| `abilities/umadome.png` | Squad ability Umadome Fences (Teppo Ashigaru, 60 s cooldown, round 10b) | a lashed bamboo fence frame with a mallet beside it |
| `abilities/arrowStorm.png` | Squad ability Arrow Storm (Egyptian bowmen, 60 s cooldown, round 10b) | a dense flight of arrows in a fan, speed lines behind them |
| `skills/nagashino.png` | General skill Nagashino Volley (Japan, 75 s cooldown, round 10b) | [gilded] a raised war fan over three matchlock muzzles, one bright flash between them |
| `fieldworks/umadome.png` | Field work Bamboo Fences (Japan's Umadome, planted by the Teppo Ashigaru Fence button, round 10b) | a lashed bamboo fence frame with two thick posts and slanted braces behind |
| `techs/murder_holes.png` | England tech Murder Holes (Town Hall, age 3: gates and towers drop stones and hot oil on men at their foot) | a stone gate arch seen from below, dark square holes in its vault with stones and a stream of smoking oil falling |
| `techs/longbow_palings.png` | England tech Longbow Palings (Barracks, age 3: the Palings button) | an English longbow lying across a row of sharpened stakes slanted toward the viewer |
| `techs/network_of_castles.png` | England tech Network of Castles (Town Hall, age 3: squads near a castle in a fight shoot faster and fight better) | two small stone towers on hills joined by a dotted line, a red cross banner on each |
| `techs/bill_hooks.png` | England tech Bill Hooks (Forge, age 3: billmen drag riders from the saddle) | the head of an English bill: a broad hooked blade with a back spike, the hook catching a horseman's red cloak |
| `techs/warwolf_train.png` | England tech Warwolf Siege Train (Siege Works, age 4: the Warwolf moves and sets up faster) | a huge timber trebuchet on a wheeled wagon bed pulled forward, wheel dust behind |
| `techs/hollow_square.png` | England tech Hollow Square (Forge, age 5: the Square button for gun squads) | [gilded] a square of red-coated musketeers seen from above, bayonets pointing out on all four sides |
| `techs/viae.png` | Rome tech Viae (Town Hall, age 2: faster on roads and at home) | a paved Roman road of fitted stones running straight to the horizon past a milestone |
| `techs/pila.png` | Rome tech Pila (Forge, age 2: one pilum throw before contact strips shields) | a Roman pilum with its long thin iron shank, bent where it stuck in a red legion shield |
| `techs/marching_camps.png` | Rome tech Castra Aestiva (Town Hall, age 2: a fast, free siege camp with a ring of stakes) | a square Roman marching camp of leather tents behind a low bank and a row of sharpened stakes |
| `techs/cohort_drill.png` | Rome tech Cohort Drill (Forge, age 3: a faster, steadier testudo) | a centurion's vine staff over a small block of locked red shields |
| `techs/marian_reforms.png` | Rome tech Marian Reforms (Barracks, age 3: bigger foot squads that carry their rations) | a legionary's furca: a pole over the shoulder hung with a pack, a pot and a pick |
| `techs/theodosian_walls.png` | Rome tech Theodosian Walls (Town Hall, age 4: tougher walls, a free ditch) | [gilded] a double line of stone walls with brick bands and square towers behind a water-filled ditch |
| `abilities/palings.png` | Squad ability Longbow Palings (English longbowmen, 45 s cooldown, round 10b) | three sharpened stakes driven in at a slant with a longbow leaning on them |
| `abilities/hollowSquare.png` | Squad ability Hollow Square (English gun squads, toggle, round 10b) | a square of small musketeers seen from above, kneeling front ranks facing out on all four sides, the middle empty |
| `abilities/pila.png` | Squad ability Pila (Roman legion foot, 40 s cooldown, auto-cast on, round 10b) | two heavy javelins with long iron shanks in flight in a low arc, one bent in a shield |

## How to drop them in

1. Cut each sheet into 256 x 256 PNGs and name them as the tables say.
2. Put them in `src/assets/icons/<folder>/<id>.png` (for example `src/assets/icons/units/jp_yari_ashigaru.png`, `src/assets/icons/orders/attackRegion.png`). Keep the raw sheets in `art/icon-sheets/`.
3. You do not need to change any code. The lead wires them: painted tiles replace the inline SVG strings and canvas glyphs as `<img>` tiles; MONO icons go in as CSS masks (or canvas tints) so the game can colour them per player and per state. Missing files fall back to the icons the game has today, so you can drop sheets in one at a time.
4. If a picture comes out wrong in game (too busy at 32 px, wrong era), note the file name and redo that one cell.

Notes for the lead:

- One `iconUrl(folder, id)` helper with a fallback to the current SVG would let sheets land one by one.
- Units: one image per unit type id. The three battering rams (`jp_ram`, `eg_ram`, `en_ram`) are separate files so each can carry its nation colours.
- Ages 6 to 8, oil, the Industrial to Information traps and field works (`barbed_wire`, `tripwire_mine`, `minefield`, `drone_mine`, `trench`, `wire`, `sandbags`, `tankTrap`, `deployable`) are post-MVP, but they are in the data files, so they are in the list.
- Some notice cards can reuse other icons instead of a notice icon: unit trained (unit portrait), research done (the tech), age up (the age), objective captured or lost (the objective), relic taken, housed or dropped (the relic), ruin explored (`objectives/ruins`), trap fired, revealed or disarmed (the trap), field work done (the field work), wonder done (the wonder), skill used and hero ability (the skill or war cry), bell rung (`commands/ringBell`), army created (`markers/army`), camp struck (`skills/strikeCamp`), walls upgraded (`commands/upgradeWalls`), piece upgraded (the castle upgrade), fortify placed (the layout), ditch placed (`buildings/ditch`), moat flooded (`commands/floodMoat`), castle revealed (`buildings/tower`), signal (`objectives/signalTower`), line upgraded (`commands/lineUpgrade`), victory (`victory/conquest`).
