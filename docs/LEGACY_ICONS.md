# National buildings and services

The four groups below use the built-in image generator with transparent output. Each row of the reference sheet consists of four original PNGs in the order listed under the group, centred at 128 pixels in equal 156 pixel cells. All references are relative to `art/icons-png`. The final PNGs live under `art/icons-png/legacy/` and the game uses the 128 × 128 WebPs in `src/assets/icons/legacy/`. The [icon style guide](ICON_PROMPTS.md#style-guide) covers cropping and HUD checks.

## Shared prompt

Append the corresponding group text after this prompt and attach its reference sheet.

```text
Make a new square sheet of 16 original painted icons for Nations Reforged, a historical real-time strategy game. The attached 4 by 4 PNG is the exact existing family and spacing reference. Copy its brilliant jewel colours, crisp dark warm ink contours, lively golden highlights from top left, clean broad painted shading, playful chunky exaggerated forms and clear 3/4 angle viewed slightly from above. Draw only the new subjects listed below. Do not duplicate the reference subjects. Use bold simple forms easily recognizable even at 32 pixels.

MANDATORY FORMAT. One square transparent PNG, 1024 x 1024. Exactly FOUR rows and FOUR columns of equally spaced separate icons, 16 icons in reading order. Centre each complete cutout inside its own 256x256 cell, occupying about 78 percent of its width or height, consistent scale. Leave generous empty transparent gutters and outside margins. At least 20px clear all around EACH icon. Keep the entire silhouette inside its cell, including peaks and tips. No touching neighbours. True transparent alpha, no white fill, checkerboard, shadows on the ground, ground, scenery, backdrop, frames, tiles, backplates, badges, labels, text, symbols in corners, prices or grid lines. Each icon is one self-contained painted object or coherent group, not a button.
```

## Longhouses and highland villages

| Row | Source PNGs for the style reference | Output IDs |
| --- | --- | --- |
| 1 | `districts/extension.png`, `districts/herbs.png`, `districts/basket.png`, `techs/fletching.png` | `ha_family`, `ha_medicine`, `ha_craft`, `ha_bows` |
| 2 | `districts/maple.png`, `districts/forge_1.png`, `buildings/house.png`, `buildings/farm.png` | `ha_elders`, `ha_warrior`, `ha_grove`, `in_village` |
| 3 | `districts/temple_2.png`, `districts/stock.png`, `districts/sow.png`, `districts/tribute.png` | `in_sun`, `in_store`, `in_share`, `in_exchange` |
| 4 | `districts/mita.png`, `districts/paper.png`, `buildings/forge.png`, `techs/viae.png` | `in_sling`, `in_weave`, `in_stone`, `in_road` |

```text
ROW 1. Four distinct Haudenosaunee longhouse additions, each an arched bark longhouse structure with ONE very large identifying object prominent in the foreground.
1. Family wing. Bark longhouse with golden thatch arch, warm orange fire and rolled red sleeping blankets at entrance.
2. Medicine wing. Green bark canopy over a huge stone pestle and mortar of purple flowers and green herbs.
3. Craft wing. Orange bark work shelter with an oversized woven golden basket with purple woven stripe and spools of thread.
4. Bowyer wing. Open bark shelter with a big golden curved bow and red-fletched arrows leaning across front.
ROW 2.
5. Elders wing. Bark-roofed council porch with purple and white woven band and two wooden seats around a small ceremonial fire.
6. Warrior wing. Longhouse doorway with two crossing stone clubs and red round hide shield.
7. Sacred grove. Three tall healthy emerald pine trees, purple and white woven band around central trunk, prominent roots.
8. Inca terrace village. Two small stone dwellings with golden thatch roofs on two tiers of stepped stone terraces.
ROW 3. Inca economy.
9. Sun Temple. Bright golden Andean stepped temple with a large round gold sun sculpted over central doorway, red banners.
10. Store. Round cream stone Andean storehouse with golden conical roof, red geometric trim, corn sacks piled at front.
11. Share. Two open hands offering a large yellow ear of maize with vivid green husk.
12. Exchange. Cream fluffy Andean llama in profile carrying red and gold striped saddle packs, whole animal and ears visible.
ROW 4. Inca equipment.
13. Sling. Sturdy braided red-brown slingshot cords in loop with a large grey stone held inside leather sling pouch. No Y-shaped stick.
14. Weaving. A small wooden loom holding a vivid red, teal and gold geometric Andean cloth, hanging down with tassels.
15. Masonry. Big stone mallet resting diagonally against two precisely interlocking grey stone blocks.
16. Highland road. One compact section of light stone stairway with chunky stone parapets and red-topped milestone at top.
```

## Warrior societies, migrating camps and Rus fairs

| Row | Source PNGs for the style reference | Output IDs |
| --- | --- | --- |
| 1 | `districts/jaguar.png`, `districts/eagles.png`, `districts/festival.png`, `districts/forge_2.png` | `mx_jaguar`, `mx_eagle`, `mx_skull`, `mx_shield` |
| 2 | `districts/estate.png`, `districts/tribute.png`, `districts/stock.png`, `buildings/forge.png` | `mx_pyramid`, `mx_tribute`, `mx_colony`, `mo_smith` |
| 3 | `buildings/market.png`, `districts/paper.png`, `units/mo_caravan.png`, `buildings/barracks.png` | `mo_merchant`, `mo_scholar`, `mo_ritual`, `mo_armorer` |
| 4 | `districts/stud.png`, `buildings/house.png`, `districts/sich.png`, `units/kr_cossack.png` | `mo_horse`, `mo_council`, `kr_fair`, `kr_hetman` |

```text
ROW 1. Four distinctive Mexica warrior society equipment items, each isolated and worn by nobody. Strong colors, big silhouettes.
1. Roaring gold jaguar head war helmet with inky black spots, large white fangs, a few short turquoise feathers on the crown.
2. Golden eagle warrior helmet in profile, large downturned yellow beak and flaring ruby-red and white feathers.
3. Ivory skull war mask with dark eye sockets, turquoise and red feather fan and gold ear plugs.
4. Round turquoise and gold hide shield with red and yellow fringe and black-edged obsidian sword crossing behind it.
ROW 2.
5. Mexica stepped limestone pyramid with long central stairs and twin tiny shrines on top, turquoise and red roofs.
6. Tribute. Big open woven carrying basket overflowing with chunky gold bars, bright turquoise beads and long green feathers.
7. Subject settlement. Small white stucco village of two red-roofed houses, one tall turquoise banner and three large golden tribute coins by doorway.
8. Mongol smith wagon. Iron anvil and hammer prominent in front of a fiery red domed forge mounted on a two-wheeled wood cart.
ROW 3. Four Mongol service wagons with large wooden spoked wheels, compact and unmistakably different cargo and canopy colors. No horses or people.
9. Merchant wagon with a red and cream striped awning full of bright goods, coins and silk rolls.
10. Scholar wagon under royal blue felt canopy, several oversized rolled scrolls and brush.
11. Ritual wagon with white round yurt on wheels, blue pennants, sacred brass brazier with orange flame.
12. Armorer wagon with open frame and large steel lamellar cuirass, pointy red-plumed helmet and round iron shield.
ROW 4.
13. Mongol hardy tawny horse head in 3/4 view with dark mane, red reins and blue and gold harness.
14. Council. White wool round Mongol ger with bright blue ornamental border, open vermilion doorway and two tall horsehair standards.
15. Kievan Rus gate fair. Two wooden towers with conical roofs framing a blue and white striped outdoor market stall with furs and apples, facing us.
16. Hetman. Proud Cossack commander head and upper chest with dark curled moustache, tall red fur-trimmed hat, blue coat with gold trim and gold mace beside him.
```

## Khmer temples and Byzantine workshops

| Row | Source PNGs for the style reference | Output IDs |
| --- | --- | --- |
| 1 | `districts/estate.png`, `buildings/library.png`, `districts/forge_1.png`, `districts/market_1.png` | `kh_monastery`, `kh_school`, `kh_artisan`, `kh_trade` |
| 2 | `districts/sanctuary.png`, `buildings/barracks.png`, `districts/sow.png`, `buildings/house.png` | `kh_elephant`, `kh_guard`, `kh_grain`, `kh_housing` |
| 3 | `districts/temple_2.png`, `districts/house_1.png`, `rares/silk.png`, `rares/gems.png` | `kh_temple`, `by_baker`, `by_tailor`, `by_jeweler` |
| 4 | `districts/paper.png`, `districts/herbs.png`, `districts/market_2.png`, `districts/sich.png` | `by_books`, `by_healer`, `by_cellar`, `by_industry` |

```text
ROWS 1 AND 2. Eight Khmer temple annexes. Rich honey sandstone walls and red or blue angled Khmer roofs, upturned golden tips. Short compact buildings with one large identifying feature right at front. Clear differences in silhouette.
1. Monastery. Tan carved bell-shaped stupa with a saffron drape, short staircase.
2. School. Blue-roofed school house with an oversized open cream book in front.
3. Artisan. Open red-roofed workshop with a big mallet and a partly carved stone lotus at front.
4. Trade. Open Khmer stall under a bright green fabric awning, golden coins and fruit for sale.
5. Elephant house. A large friendly grey elephant head in a scarlet and gold caparison emerging from a stone stable.
6. Guard post. Khmer stone watchtower with a large red shield and two gold-tipped spears.
7. Rice barn. Woven granary on stilts with thatch roof and a gold rice sheaf tied with red cord at front.
8. Housing. Pair of raised wooden dwellings with tall orange-red pointed gables and wooden exterior steps.
ROW 3.
9. Khmer mother temple. Massive Angkor-style sandstone sanctuary with five carved golden lotus towers and central stairway, red doorway.
10. Byzantine baker. Three golden scored loaves tied together with purple ribbon, wheat ears.
11. Byzantine tailor. Purple fabric with gold trim draped over a wooden spool and large open brass sewing scissors.
12. Byzantine jeweler. Massive faceted ruby set in a richly decorated gold ring.
ROW 4.
13. Byzantine bookseller. Stack of three thick red, blue and purple leather books with gold corners and ivory quill.
14. Byzantine healer. Round turquoise glass medicine flask with cork and gold neck wrap, green mint leaves.
15. Byzantine cellar. Small stone arch cellar with an oak wine barrel and bunch of purple grapes.
16. Byzantine industry. Large blacksmith hammer and interlocking bronze cogwheel in front of a fiery brick furnace.
```

## Guilds, imperial offices and Persian inns

| Row | Source PNGs for the style reference | Output IDs |
| --- | --- | --- |
| 1 | `districts/paper.png`, `districts/kiln.png`, `districts/mita.png`, `rares/silk.png` | `kr_guild`, `cn_paper`, `cn_porcelain`, `cn_arms` |
| 2 | `buildings/library.png`, `buildings/temple.png`, `districts/treasury.png`, `districts/market_2.png` | `cn_silk`, `cn_print`, `cn_hall`, `cn_ministry` |
| 3 | `buildings/stable.png`, `districts/garden.png`, `districts/tribute.png`, `buildings/market.png` | `pe_inn`, `pe_stable`, `pe_garden`, `pe_mint` |
| 4 | `rares/spices.png`, `buildings/royal_stables.png`, `districts/forge_2.png`, `units/mo_caravan.png` | `pe_carpet`, `pe_spice`, `pe_embassy`, `pe_import` |

```text
ROW 1.
1. Kievan Rus craft guild. Dark timber guild hall with tall blue peaked roof, golden eaves, carved wood, large hanging brass scales.
2. Chinese paper. Stack of ivory handmade paper sheets, one corner curled over and one black ink brush with red lacquered handle.
3. Chinese porcelain. Elegant white ceramic teapot with cobalt painted flowers and blue handle, curled spout.
4. Chinese arms. Rack of bright steel broad curved dao swords and spears with red tassels on a dark wood stand.
ROW 2.
5. Chinese silk. Two glossy folded bolts of bright scarlet silk with gold cloud embroidery and jade green tie.
6. Chinese printing. A dark wooden printing block with carved decorative flower relief, black ink roller, cream paper. No writing.
7. Chinese hall. Imperial two-tier examination hall with upturned jade tiled roofs and red columns, gold roof tips.
8. Chinese ministry. Formal red administrative building with bright yellow glazed roofs, broad white steps and two big red hanging lanterns.
ROW 3. Persian roadside facilities with vivid turquoise and golden domes.
9. Persian caravanserai inn. Compact sand-colored fortified caravanserai with tall turquoise-tiled arch, terracotta dome and a pack camel by doorway.
10. Persian stable. White Arabian horse head looking out of a blue-tiled arched stable doorway with a gold horseshoe above.
11. Persian garden. Ornate turquoise fountain with four neatly trimmed cypress trees and red flowers.
12. Persian mint. Sandstone mint with gold dome behind large stacks of shiny gold coins, a single large stamped coin leaning against them.
ROW 4.
13. Persian carpet. Rolled crimson rug with bright blue and gold diamond motifs and cream tassels.
14. Persian spice. Three heaps of deep red, yellow and orange spices spilling out of a soft open sack, with cinnamon sticks.
15. Persian embassy. Stately ivory palace with twin slender turquoise minarets, bright turquoise dome, tall gold doorway and purple hanging flags.
16. Persian imports. Open cargo chest full of colorful silk bolts, jewels and a large blue amphora bound with golden cord.
```
