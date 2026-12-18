# Empires Beyond the Horizon balance checks

This table records the original expansion baseline. See [Army balance](ARMY_BALANCE.md) for the current Chinese army, Elephant Guard and gun comparisons. The two new price differences are intentional.

These checks compare opening income and selected field formations. They do not establish full-match win rates. The same seeds were used while tuning, so the table is a regression baseline for future changes.

## Results

The sample covers **36 AI openings and 432 field trials**. An HP lead is the difference in the two forces’ remaining fractions of initial health, in percentage points. Positive values favor the expansion nation. Survivors are mean headcounts for the expansion nation and Rome. In the last column, a close result means a gap of five percentage points or less at the end of the trial.

| Nation | Resources at 2 min | Regular HP lead | Regular survivors | Elite alone HP lead | Supported elite HP lead | Supported ahead / close / behind |
|---|---:|---:|---:|---:|---:|---:|
| Inca | 511.0 | -13.8 | 7.6 / 10.9 | -3.7 | -14.1 | 6 / 0 / 10 |
| Mexica | 479.8 | -12.5 | 9.8 / 12.7 | +10.0 | -10.5 | 4 / 1 / 11 |
| Mongols | 527.5 | -12.8 | 10.3 / 13.4 | -2.7 | +23.2 | 12 / 1 / 3 |
| Haudenosaunee | 485.4 | -13.8 | 7.6 / 10.9 | +26.6 | -2.3 | 6 / 5 / 5 |
| Khmer | 479.8 | -6.2 | 10.1 / 11.8 | -25.3 | -14.0 | 3 / 3 / 10 |
| Byzantines | 479.8 | +18.2 | 13.6 / 9.4 | +8.1 | -9.3 | 6 / 1 / 9 |
| Kievan Rus | 390.2 | +18.2 | 13.6 / 9.4 | -1.7 | -4.5 | 6 / 3 / 7 |
| Chinese | 479.8 | -12.8 | 10.3 / 13.4 | -20.0 | +6.1 | 6 / 4 / 6 |
| Persians | 482.1 | -6.2 | 10.1 / 11.8 | +29.7 | -5.0 | 8 / 1 / 7 |

### Economy

In the December 16 run, Rome averaged 479.8 resources at two minutes. Inca terraces yielded 291 food and Mongol pastures yielded 307.6, compared with Rome’s 259.9. The Haudenosaunee harvested 355.5 timber, but only 129.9 food. The AI now funds a second garden section earlier.

Rus workers walk beyond the walls to plant fields. Faster Frontier Farm construction brought the opening from 364.6 to 390.2 gathered resources, about 19% below Rome. The Rus also finished automatic defenses. The resource column does not assign those walls a value. The Haudenosaunee and Rus trained eight squads on average. The other seven expansion nations trained nine.

For Inca and Haudenosaunee, the regular-unit comparison uses Age II on both sides. In Age III one of the two regular lines becomes an elite automatically. The solo and supported trials use those Age III elites. Other nations use Age III for all trials.

### Field results

The strongest supported group was the Mongol Keshig plus shock infantry (+23.2 points). Khmer elephants averaged a 14.0-point deficit in the supported test and 25.3 points alone against Knights. The four-elephant squad remains worth watching against ranged troops and in tight passages. Persian Immortals and Forest Wardens were strong alone, but their advantages disappeared with support. The most favorable regular pairing was Byzantine or Rus infantry and archers against Rome (+18.2).

The initial Mongol and Chinese regular pair lost all 16 trials by an average 62.9 points. Giving their age-three shock infantry medium armor and large shields narrowed the shortfall to 12.8 points without changing Japan. Each elite now uses the price of its comparison squad. A trial of 18 better-armored Chinese repeaters won every solo comparison, so the final roster retains 14 lightly armored troops. The tests also cover the smaller, tougher mounted squads and the adjustments to Jaguar Warriors and Immortals.

## Reproduce

Run from the repository root in PowerShell. The environment variable applies to this process.

```powershell
$env:HORIZON_BALANCE = '1'
npm test -- tests/sim/horizonBalance.test.ts --no-file-parallelism --reporter=verbose
```

The ordinary test run checks paired field deployments with one seed. The full run logs weighted costs, remaining soldiers, health differences and opening production.

- **Openings.** Each nation played Rome using the normal AI in both starting positions on small Open Plains (seed 5) and Twin Rivers (seed 17). Both sides started in the Ancient Age with normal resources. Random map events were off. Totals count resources gathered through second 120, excluding starting stocks. The AI values wealth and knowledge at 1.5 and other resources at 1.
- **Field trials.** Seeds 11, 23, 37, 53, 67, 79, 101 and 131 each ran twice with sides exchanged. Armies used matching resource costs on flat terrain. Regular Inca and Haudenosaunee trials used Age II on both sides. All other trials used Age III. The test issued the same attack-move orders to both sides, with no strategic AI, reinforcements or researched upgrades. Trials ended at 45 seconds or elimination. Front squads started 56 m apart, with archers 11 m farther back on each side.
- **Regular troops.** A shock infantry squad and an archer squad faced the corresponding Roman squads. Each side cost 220. Identical regular results reflect shared starting rosters and the same seeds.
- **Elite comparisons.** Sun Guard, Jaguar Warriors and Immortals faced Roman Praetorian Guards (210). Forest Wardens and Repeating Crossbowmen faced Egyptian Kushite Archers (150). Keshig faced Japanese Bushi Horse Archers (140). Elephant Guard, Cataphracts and Druzhina faced English Knights (220). Each elite matchup ran alone and then with one supporting squad per side. The three foot melee pairs received archers. Other pairs received shock infantry. Support came from each army’s own roster.
