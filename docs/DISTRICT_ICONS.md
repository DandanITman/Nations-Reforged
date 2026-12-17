# Building upgrade and command icons

The built-in image generator produced these four transparent sheets. The game uses individual 128 × 128 WebP files in [src/assets/icons](../src/assets/icons/). The corresponding PNG files are in [art/icons-png](../art/icons-png/). For each sheet, append the subject prompt to the shared prompt. Paths in the grids are relative to both directories. Follow the [icon style guide](ICON_PROMPTS.md#style-guide) when adding more.

## Shared prompt

```text
Create one new square 4x4 sprite sheet for Nations Reforged. Use the attached transparent game PNGs as EXACT visual style references, not as subjects. Precisely copy their cheerful highly readable hand illustrated historical RTS style, rich vivid reds, blues and gold, crisp dark brown contour ink, clean chunky forms, smooth cel-like dimensional shading, warm upper-left highlights, dark lower-right shading. Each icon reads at 32px. Same slightly exaggerated isometric three quarter perspective as the attached game icons. Isolated full objects, visibly complete, no clipping.
MANDATORY layout: 16 distinct equally sized icons on one TRUE TRANSPARENT PNG canvas. EXACT 4 columns x 4 rows. ONE centered isolated silhouette per invisible equal square cell, approximately 80% of the cell, keep a generous empty transparent margin on ALL four sides of EACH icon. No pixels at cell edges. No touching. Absolutely no frames, no borders around cells, no backplates, no tiles, no squares, no discs behind subjects, no scenery, no ground or shadows on the ground, no glow, no lettering or text anywhere. Just 16 floating game icons in separate spaces. Each must look like another member of the attached game's art set. Reading order left to right, four items per row.
```

## Byzantine building levels

Reference PNGs from the source directory include `buildings/house.png`, `buildings/market.png`, `buildings/barracks.png`, `abilities/arrowStorm.png`, `techs/architecture.png`.

| 1 | 2 | 3 | 4 |
|---|---|---|---|
| `districts/house_1` | `districts/house_2` | `districts/market_1` | `districts/market_2` |
| `districts/library_1` | `districts/library_2` | `districts/university_1` | `districts/university_2` |
| `districts/temple_1` | `districts/temple_2` | `districts/barracks_1` | `districts/barracks_2` |
| `districts/stable_1` | `districts/stable_2` | `districts/siege_works_1` | `districts/siege_works_2` |

```text
Subject matter: Byzantine Empire buildings. Pairs of two upgrade stages. Each even-numbered icon is larger in stature than its paired odd one, and more ornate, with imperial purple accents, gold and white stone. Make each building distinctive, simple, colorful, compact. Full structures with visible roofs, walls, bases.
Row 1: red tiled two story courtyard apartments with small arches; taller ornate multi-story white imperial apartments with terracotta roof and purple banners; covered market stall with red striped awning and fresh produce; larger grand bazaar with purple fabric awnings and golden rooftop.
Row 2: little red-roofed scriptorium with tall cream writing quill at the door; tall gilt library archive with visible bookshelves and purple gable; classical academy with triangular red pediment and white columns; grand university with golden dome, purple banners and open book at entrance.
Row 3: Byzantine white church with turquoise rounded dome and golden cross; impressive white cathedral with huge gold dome, cross and extra smaller domes; low red-roofed barracks with shield and spear by doorway; grand imperial stone fort with crenellated towers and purple flags.
Row 4: small red roof stable with chestnut horse in door; imperial golden stable with white horse and purple banner; wooden catapult with small open-sided siege workshop behind; dark masonry cannon foundry, cannon barrel in front and glowing orange furnace.
```

## Arsenal, charters, appointments and local projects

Reference PNGs from the source directory include `buildings/house.png`, `buildings/market.png`, `buildings/barracks.png`, `abilities/arrowStorm.png`, `techs/architecture.png`.

| 1 | 2 | 3 | 4 |
|---|---|---|---|
| `districts/forge_1` | `districts/forge_2` | `districts/sich` | `districts/charter` |
| `districts/agriculture` | `districts/works` | `districts/treasury` | `districts/fur` |
| `districts/sow` | `districts/logging` | `districts/maple` | `districts/basket` |
| `districts/regrow` | `districts/plenty` | `districts/paths` | `districts/renew` |

```text
Row 1: iron anvil and big hammer in an open red roof smithy; a Byzantine imperial grand armory with purple shield, gold dome and crossed swords; a Kievan Rus Cossack wooden stockade fort with blue banner and two pointed towers; rolled parchment charter with red wax seal.
Row 2: Chinese official with green cap and a bundle of golden wheat, torso portrait; Chinese engineer in blue with big hammer, torso portrait; Chinese treasurer in red holding golden ingot, torso portrait; rusty steel open jaw trap with a chain, round pressure plate and two semicircles of triangular teeth, on a small brown fur pelt.
Row 3: golden maize cob and orange squash; woodcutter axe embedded in log; red maple leaf above small sap bucket; golden woven willow basket.
Row 4: bright fresh green sapling sprouting from tree stump; harvest cornucopia full of fruit; wooden direction signposts and trade goods; two mature green pine trees with golden protective shield.
```

## Local projects and national buildings

Reference PNGs from the source directory include `buildings/house.png`, `buildings/market.png`, `buildings/barracks.png`, `abilities/arrowStorm.png`, `techs/architecture.png`.

| 1 | 2 | 3 | 4 |
|---|---|---|---|
| `districts/extension` | `districts/herbs` | `districts/stock` | `districts/distribute` |
| `districts/mita` | `districts/festival` | `districts/eagles` | `districts/tribute` |
| `districts/jaguar` | `districts/estate` | `districts/sanctuary` | `districts/rice` |
| `districts/paper` | `districts/kiln` | `districts/garden` | `districts/stud` |

```text
Row 1: elongated bark longhouse with rounded roof; leafy healing herbs with purple flowers in mortar; closed Inca round stone granary with straw roof; open grain sack spilling golden grain.
Row 2: crossed bronze hammer and pickaxe; ceremonial brazier with fire and colorful flower petals; golden eagle standard on pole with red plumage; tribute hoard of gold and turquoise.
Row 3: Mesoamerican Jaguar Warrior wearing spotted jaguar headdress, upper body; golden Khmer Angkor temple mountain; elephant head with gold armor and red cloth; two ripe golden heads of rice with green blades.
Row 4: cream paper roll and ink brush; blue and white Chinese porcelain vase; royal garden with blue fountain surrounded by short manicured trees; bridled chestnut stallion head with white blaze.
```

## Buildings, army controls, abilities and orders

Reference PNGs from the source directory include `buildings/barracks.png`, `buildings/house.png`, `abilities/arrowStorm.png`, `commands/reinforce.png`, `orders/conquer.png`.

| 1 | 2 | 3 | 4 |
|---|---|---|---|
| `buildings/supply_fort` | `buildings/siege_works` | `buildings/relay_station` | `buildings/forge_egypt` |
| `commands/disband` | `commands/makeArmy` | `commands/disarm` | `commands/wallTo` |
| `abilities/kirikomi` | `abilities/scatter` | `abilities/pila` | `abilities/holdVolley` |
| `orders/siege` | `orders/chainConquest` | `abilities/hollowSquare` | `orders/digIn` |

```text
Improve readability at 20 pixels. Focus on one bold shape per icon, thick contours, big bright highlights. These are the new subjects, four per row:
Row 1 buildings: cream stone supply fort with very large brown covered wagon and golden crates outside gate; engineering workshop with a BIG wheeled timber catapult and stone, tiny red awning behind; Japanese courier relay post, prominent white horse head with gold harness bursting out under blue eaves and red banner; Egyptian forge, sandstone brick furnace with roaring orange fire and large iron anvil in front.
Row 2 controls: disband army symbol, one blue army banner crossed out by a massive bright red X in front; create army, two crossed blue and gold flags with a huge bright green plus sign at their base; disarm traps, oversized bright gold pliers wedging open the silver toothed jaws of a steel trap; link two forts, two squat grey crenellated stone towers linked by one wide golden arrow pointing right.
Row 3 battle abilities: a red Japanese samurai helmet with crescent-shaped gold crest behind TWO broad sweeping silver katana slash arcs; two bright chestnut horse heads looking out in opposite directions with yellow arrows pointing out to both sides; large red rectangular Roman shield pierced at an angle by one heavy thick silver javelin; a raised ivory palm in front of two big diagonally pointing musket muzzles for 'hold fire'.
Row 4 tactical orders: a large battering ram with silver ram's head smashing a brown gate, flying wood chips; two blue flag stone castles joined diagonally by three huge interlocking gold chain links; hollow square of four big colorful red shields arranged around a very visible empty diamond-shaped gap; shiny broad spade stuck in a chunky mound of freshly shoveled soil with short pointed wooden stakes.
```
