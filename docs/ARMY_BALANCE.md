# Army and progression balance

The field tests cover all 13 nations. Each comparison ran on flat ground for 45 seconds or until elimination, with eight seeds and both starting sides. A lead is the difference in the two forces' remaining shares of starting HP, in percentage points. A gap of five points or less counts as close. These tests measure opening engagements. They do not predict full-match win rates.

## Field comparisons

One shock squad and one archer squad fought the equivalent Roman pair. The test uses Age III, except for Inca and Haudenosaunee, whose last regular pair is Age II. Both sides spent 220 except the new Chinese pair, which spent 176.

| Nation | Mean lead before | Mean lead after |
| --- | ---: | ---: |
| England, Byzantines, Kievan Rus | +18.2 | +18.2 |
| Japan | +6.6 | +6.6 |
| Rome | 0 | 0 |
| Egypt, Khmer, Persians | −6.2 | −6.2 |
| Mexica | −12.5 | −12.5 |
| Mongols | −12.8 | −12.8 |
| Inca, Haudenosaunee | −13.8 | −13.8 |
| Chinese | −12.8 | −30.3 |

**Chinese armies.** A 20% discount buys five squads for the price of four. Each regular soldier has 12% less HP and 0.05 less melee skill. Standard archers, horse archers and musketeers have 14% less aim. Repeaters keep their accuracy. Training takes 10% less time, or 15% less for siege. Heroes, generals and engineers retain their prices and stats. Five regular squads use 25% more population than four and still occupy a barracks for 12.5% longer, so parallel training matters. Chinese cities have 50% more base capacity and each house adds 16 spaces. China and Rome can research tier IV at the Library.

At equal cost, five Chinese squads against four Japanese squads averaged +1.8 points for spears, +12.0 for archers and +16.0 for gunners. Chinese shock infantry averaged +16.8 against the Mongols but −75.6 against Japanese swordsmen. The latter was already a poor matchup at −70.2 with the old stats and five squads against four. Japanese sword charges remain a strong counter.

**Khmer Elephant Guard.** Each herd has six elephants, 6,300 HP and a 10-population footprint. A stable trains one from Age III for 480 food, 200 metal, 200 wealth and 80 seconds. An upgraded sanctuary takes 360 food, 150 metal, 150 wealth and 60 seconds before other speed bonuses. Even that discounted price exceeds the Warwolf's 650 total resources. With the AI's 1.5 weight on wealth and knowledge, the three prices are 980, 735 and 700. A replacement elephant costs a sixth of the full price.

Lighter chargers cannot knock an elephant down for an instant kill. Spears can stop a charge and deal 1.5 times base melee damage to elephants. The herd led against three Knight squads in 16 of 16 trials and four squads in 14 of 16. Against eight Pikeman squads costing 720, it led once, fell behind eight times and finished close seven times.

| One herd against | Mean lead before | Mean lead after |
| --- | ---: | ---: |
| One Knight squad | −25.3 | +99.7 |
| Two Knight squads | −84.6 | +72.6 |
| Three Knight squads | −85.8 | +37.3 |
| Four Knight squads | −93.7 | +12.6 |
| Three Pikeman squads | −51.5 | +54.9 |

## Gunpowder

Musket and matchlock damage fell from 130 to 115. The archer modifier preserves 119.6 damage per hit before armour. Less aim loss when shooting through a friendly screen keeps mixed formations useful. Field shot fell from 220 to 200, bombard shot from 260 to 215, and canister from 50 to 42 per exposed soldier before distance and counters. A direct cannon hit can still kill three tightly packed pikemen. Gun range, reload and structural damage are unchanged. Fortified gun towers retain their heavier 130 damage shot to preserve the timing of assaults and counterattacks.

The gun scenarios use four core gun lines, three fixed seeds per comparison and fixed sides. Against four types of charging infantry from 60 and 120 metres, the gunners won 64 of 96 engagements, down from 80. Five gun squads against six bow squads cost 600 resources per side and split 6 of 12 both before and after. Adding four pike squads per side changed gun wins from 7 to 6 of 12.

## City defenders

| Pack | Food | Wealth | Seconds per replacement |
| --- | ---: | ---: | ---: |
| Matagi hounds | 125 | 65 | 30 |
| Molossians | 140 | 85 | 30 |
| Mastiffs | 150 | 100 | 30 |
| Lions | 240 | 130 | 60 |

Egypt, Khmer and Persia field three lions per pen. Each lion pounces on one target. In 65-second battles on flat ground without towers or replacements, the pack eliminated two Classical Huskarl squads in 12 of 16 trials and three squads in 3 of 16. The previous pack won neither matchup in any trial. The test swaps sides across eight seeds and checks that each kill triggers one mauling animation.

## Library and age progression

All nations retain four branches through level III and four national subjects. China and Rome reach level IV and have six subjects each. The [national lists](../src/data/library.ts) apply to the player, the AI and discoveries at ruins.

| Branch | Border | Added benefit |
| --- | --- | --- |
| Military | Red | 8 population per rank across the nation |
| Civic | Green | 5 more population per city at II and again at IV |
| Commerce | Yellow | 12 Wealth per minute at II, 24 at III and 36 at IV, plus merchant visits |
| Science | Blue | Scholar output bonus rises from 25% to 35% at each of II and IV |

After Coinage, the first merchant sets out after 6 to 15 seconds. Later visits are scheduled 65 to 95 seconds apart, with only one visitor at a time. A buyer pays once on arrival, offering 26 to 38 Wealth at a Market or 18 to 30 at a Town Hall if there is no Market. A blocked route or lost destination can prevent payment. Passive income continues between visits.

| Age | Total resources before → after | AI weighted cost before → after | Base seconds before → after |
| --- | ---: | ---: | ---: |
| Classical | 350 → 350 | 400 → 400 | 40 → 40 |
| Medieval | 800 → 1,000 | 900 → 1,125 | 55 → 75 |
| Gunpowder | 1,650 → 2,100 | 1,925 → 2,450 | 70 → 100 |
| Enlightenment | 2,650 → 3,500 | 3,175 → 4,200 | 85 → 130 |

Four 15-minute Normal AI games used Japan against England on Nile Valley (seed 33) and China against Rome on Open Plains (seed 47), with sides reversed for each rematch. These timings include all changes in this pass, including allowing the AI to use savings for its first University and scholars.

| Measure across eight players | Before | After |
| --- | ---: | ---: |
| Median time to Medieval | 7:56 | 10:29 |
| Reached Medieval | 8 | 7 |
| Gathered any Knowledge | 2 | 6 |
| Reached Gunpowder | 0 | 1 |

The median includes the unfinished Roman run as later than 15 minutes. One Chinese player reached Gunpowder at 14:52. The sample is too small to estimate human progression or late-game win rates.

## Reproduce

Run in PowerShell. The first command uses the same seeds as [the expansion baseline](HORIZON_BALANCE.md). The second includes the supported bow and gun cases. Set a fresh path for `SCENARIO_OUT` to save per-case counts.

```powershell
$env:HORIZON_BALANCE = '1'
$env:ARMY_BALANCE = '1'
npm test -- tests/sim/horizonBalance.test.ts -t '^(?!Horizon AI openings)' --reporter=verbose
$env:SCENARIO_OUT = Join-Path $env:TEMP ("army-" + [guid]::NewGuid() + ".md")
npm test -- tests/sim/scenarioGuns.test.ts tests/sim/horizonRecruitment.test.ts
$env:AGE_PACE = '1'
npm test -- tests/sim/aiSoak.test.ts -t 'Age progression' --reporter=verbose --silent=false
npm test -- tests/sim/guardBalance.test.ts tests/sim/library.test.ts
```
