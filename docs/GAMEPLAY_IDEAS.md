# Gameplay ideas

Written on 21 December 2026. Ideas 1, 2, 4 and 5 are built (round 17). The rest are not. Each one was checked against the code and the GDD, so it is not in the game yet and you have not turned it down. The order is by fun gained for the work it takes, best first.

I read the design, the code and the test numbers. I did not play a match for this list, so the minutes are targets.

Size: small is under a day, medium is a few days, large is a week or more.

## 1. The Last Bell

**Built in round 17** (GDD 7.3).

Size: medium. When: the end of a match, and comebacks. Who: all 13 nations.

**What you see.** Minute 27. Roman rams break your Town Hall and the 30 second countdown starts. One big button lights up. You play the Khmer, so you open the elephant yard, and four elephants with no riders run out through everybody.

**Why it is fun.** Today those 30 seconds are the same for every nation, and mostly you watch. With this, the last half minute is the best part of the match, for the winner too. Each nation goes down in its own way.

**It builds on.** The broken Town Hall and its countdown (sim/capture/countdown.ts), the nine new war moves, the Mexica Final Levy and the Mongol moving camp. The computer uses the same button. It works once a match, at the capital only.

**Main risk.** If it saves the city too often, matches never end. Aim for one save in four.

| Nation | What each nation does |
|---|---|
| Japan | Seven Elite Samurai step out of the hall. |
| Egypt | The dykes are cut. Ground round the hall is mud for 30 seconds, and attackers move at half speed. |
| England | Every citizen in town takes a longbow for one minute. |
| Rome | Rome does not give up. The countdown is 60 seconds. |
| Inca | Stones roll down from the hall on all sides, three times. |
| Mexica | The Final Levy, in any age, even if you used it before. |
| Mongols | The Great Tent is already on its wagon. Get it 150 m away and you are still in the match. The town is lost. |
| Haudenosaunee | All your foot near the hall vanish, trees or no trees. Then they strike as an ambush. |
| Khmer | Four elephants with no riders run out. They trample friends too. |
| Byzantines | A ring of Greek Fire burns round the hall for 20 seconds. |
| Kievan Rus | The great bell rings. Each of your other towns sends one militia squad at a run. |
| Chinese | The empty fort. The gates open, a man plays music on the wall, and the countdown stops for 25 seconds. |
| Persians | Every shock squad you own is back to full strength at once. |

## 2. Thirteen Starts

**Built in round 17** (GDD 15).

Size: medium. When: the first five minutes. Who: all 13 nations.

**What you see.** 0:00. You play the Mongols and you have no town. Your Great Tent is on its wagon and you have 60 seconds to choose where it stops. In the next match you play the Chinese and nine people run out of the hall.

**Why it is fun.** You feel which nation you picked in the first ten seconds. Today every nation starts with the same hall, six citizens and one scout.

**It builds on.** One start function for all players (sim/economy/skirmish.ts) and things that nations own already: the Qullqa, prestige, embassies, planted forests, wagons. The test with 36 computer openings can check the balance.

**Main risk.** One start is much stronger than the rest. Keep each gift worth about 150 resources and run that test.

| Nation | What each nation starts with |
|---|---|
| Japan | Two scouts, so you can race for ruins on both sides. |
| Egypt | Two farms that are ready to work. |
| England | A finished palisade round the hall. |
| Rome | One squad of Hastati under arms. |
| Inca | A Qullqa with 300 food in it. You choose when to open it. |
| Mexica | One prestige, so the first warrior society is free. |
| Mongols | A wagon, and 60 seconds to choose the spot. |
| Haudenosaunee | A thick wood next to the hall, good for an ambush from minute one. |
| Khmer | One old work elephant. The woodcutters near it bring in double. |
| Byzantines | One apartment. You pick its shop at once. |
| Kievan Rus | A Trapper’s Lodge with its trapline set, so furs pay from the start. |
| Chinese | Nine citizens and less food. |
| Persians | An embassy in the nearest Free City. |

## 3. The General Who Comes Back

Size: medium. When: the middle, when it gets slow. Who: every computer enemy.

**What you see.** Minute 14. You break the Japanese attack and their general rides off. A card shows his face, his name and one angry line. At minute 21 he is back with a scar, and he brings archers because your spears beat his horses.

**Why it is fun.** You get an enemy with a face. You want to catch him, so the quiet minutes have a hunt in them. Catch him and you choose: sell him home for 400 wealth, or hang his banner on your Town Hall.

**It builds on.** Computer armies already pull their general out first when they lose a fight. We have one portrait for each nation and the computer’s short messages. Names for generals are still on the to do list in the GDD.

**Main risk.** A man who always escapes feels like a cheat. Let him escape twice at most, and only if nobody catches his horse.

## 4. Nine Heroes, Nine War Cries

**Built in round 17** (GDD 5.8d).

Size: medium. When: from minute 15, in big battles. Who: the nine newer nations.

**What you see.** Minute 19. Olga of Kyiv stops outside a wooden town and birds with burning threads fly over the wall. Three roofs catch fire before your first ram moves.

**Why it is fun.** A hero should be the reason you pick a nation. Today the nine newer heroes borrow the war cry of the first four: run faster and take fewer losses for 15 seconds. Only the name changes.

**It builds on.** One cast function (sim/heroes/index.ts), the button, the cooldown and the computer’s use of it. Fire, hiding, prestige and healing all exist.

**Main risk.** Nine new effects need nine balance checks. Build three first: Olga, Cyrus and Jigonhsasee.

| Nation | What each cry does |
|---|---|
| Inca | Pachacuti. For 15 seconds flat ground counts as high ground for his men. |
| Mexica | Itzcoatl. Each enemy squad that falls near him in 15 seconds pays one prestige. |
| Mongols | Börte. Fresh horses: every rider near her can use Feigned Retreat again now. |
| Haudenosaunee | Jigonhsasee. For six seconds nobody near her strikes, friend or enemy. Walk a beaten army out. |
| Khmer | Jayavarman. Men near him get a quarter of their health back, in the middle of a fight. |
| Byzantines | Theodora. Squads near her cannot retreat for 15 seconds, and they take half damage. |
| Kievan Rus | Olga. Birds set the three nearest enemy buildings on fire. |
| Chinese | Wu Zetian. The squad in training at your nearest Barracks is ready now. |
| Persians | Cyrus. An enemy squad near him with four men or fewer joins you. |

## 5. Thieves on the Hill

**Built in round 17** (GDD 12.2).

Size: medium. When: the first five minutes. Who: every nation.

**What you see.** Minute 3. Your scout finds two tents, ten thieves and a stolen cart about 110 m from your hall. You send your first spear squad and your first archers. You win, and you keep the cart or let the thieves scout for you.

**Why it is fun.** You get a small fight that you can win, and a reason to train soldiers early. Today no raid comes before minute 6, and the first army of a Normal computer comes at about minute 10.

**It builds on.** Neutral guards that stay at their post (sim/objectives/guards.ts), the Mercenary Camp model, and the map rule that gives each start the same things at the same distance.

**Main risk.** It can become a chore you do every match. Use three kinds of camp and three kinds of prize, and leave some matches without one.

## 6. White Flag

Size: small. When: the end of a match. Who: every computer enemy.

**What you see.** Minute 31. England has one town left and a quarter of your soldiers. A rider with a white flag comes out of the gate. Take the keys and win now, with the walls still standing, or say no and storm it.

**Why it is fun.** You skip the last slow siege when the war is already won, and you decide how it ends. Each nation asks in its own voice. Rome never asks.

**It builds on.** A city can already change hands in peace, with its walls whole (sim/capture/flip.ts). The computer already counts its strength against yours.

**Main risk.** If the flag comes too early, the win feels stolen. Wait until the enemy has one city and has lost two attacks in a row.

## 7. Pay or Burn

Size: medium. When: minutes 10 to 25. Who: Mongols.

**What you see.** Minute 12. You stop four squads of riders outside an Egyptian town and send in a rider. The town has 30 seconds to pay a quarter of its wealth. If it refuses, your men burn the farms, and the next town pays faster.

**Why it is fun.** The Mongols get rich from fear, and they do not need a siege. It is also fun from the other side: when the computer plays Mongols, the rider comes to you, and you choose.

**It builds on.** The Raid order, the herds that Mongols take from captured farms, the computer’s way of weighing two armies, and its messages.

**Main risk.** If the computer always pays, it is free money. It must say no when its army is close.

## 8. Land for the Old Legion

Size: medium. When: the middle of the match. Who: Rome.

**What you see.** Minute 20. Your 3rd Legionaries have 25 kills and only five men left. You give them land at the town you just took. They hang up their shields, work two farms and push the border out. When Persia attacks that town, the old men take their shields down again.

**Why it is fun.** You must choose between your best fighters and a safe new town. You also remember the squad, because you see where it lives.

**It builds on.** Squads already have a name, a kill count and a rank. Farms, borders and the free defenders you get when you lose a town exist too.

**Main risk.** If the land is too good, nobody keeps a Veteran squad. Allow one for each town.

## 9. One Goal for Each Nation

Size: large. When: the middle, from minute 10 to 30. Who: all 13 nations.

**What you see.** Minute 16. Below your crest it says: “Persia. Friends in three Free Cities. You have two.” So you send guards with a caravan across the map, while your friend with China is racing to finish the Great Wall.

**Why it is fun.** You always know what your nation wants next, and it is a different thing for each. The goal gives a strong prize for the rest of the match. It does not win the match.

**It builds on.** The game already reports cities taken, promotions, caravan trips, wonders and raids, so a goal can count them. The ring round the crest at the top left can show the steps.

**Main risk.** Some maps cannot give some goals. A map with no city-state needs a second goal for the Haudenosaunee.

| Nation | The goal and the prize |
|---|---|
| Japan | Beat a bigger army three times. Prize: new sword squads start as Seasoned. |
| Egypt | Two wonders stand at once. Prize: the next one costs half. |
| England | One castle holds against three attacks. Prize: all towers shoot 10 m farther. |
| Rome | Five cities joined by road. Prize: armies on roads march a quarter faster. |
| Inca | A town on three hills. Prize: those towns roll stones at attackers. |
| Mexica | Ten promotions and a full pyramid. Prize: Jaguar Warriors cost two prestige, down from three. |
| Mongols | Raid every enemy town once. Prize: all riders cost a quarter less. |
| Haudenosaunee | Win three towns over without a siege. Prize: each sends you one squad every four minutes. |
| Khmer | All eight courtyards at the Temple Mountain. Prize: one elephant squad for free. |
| Byzantines | No enemy inside your walls until minute 25. Prize: every tower carries Greek Fire. |
| Kievan Rus | One caravan visits four towns in one trip. At each stop you may cash in or ride on. Prize: double pay on that road. |
| Chinese | Close the Great Wall. Prize: its beacon crews shoot rockets. |
| Persians | Friends in three Free Cities at once. Prize: each lends you its best squad. |

## 10. Ways Only You Can Walk

Size: large. When: the middle of the match. Who: Haudenosaunee, Inca, Khmer.

**What you see.** Minute 18. England has closed the pass with a fort. Your Inca spearmen climb a stair that you cut in the ridge, and they come down behind the fort. It has no wall on that side.

**Why it is fun.** The same map becomes a different map. Your enemy starts to watch places that looked safe.

**It builds on.** The path finder already knows who is walking, because a gate opens only for its owner (sim/nav/NavGrid.ts). The planted forests exist too.

**Main risk.** It is slow to build and can slow the path finder. The computer must learn to guard its back. Try one nation first: Inca on Mountain Passes.

| Nation | The three ways |
|---|---|
| Haudenosaunee | A trail through thick forest. If somebody cuts the trees, the trail is gone. |
| Inca | A stair over one ridge. The enemy can break it, and cannot use it. |
| Khmer | A river crossing. Let water out of your reservoir and the river is shallow there for one minute, for everybody. |

## If you pick only three

Start, middle and end: one for each.

1. **The Last Bell.** It gives every match a big finish, and every nation its own.
2. **Thirteen Starts.** You feel your nation from the first second, in every match you play.
3. **The General Who Comes Back.** It fills the slow middle with somebody you want to beat.

## Looked at and dropped

- **More new units.** Each nation has a hero, an elite squad and now a war move. New goals change a match more than new men.
- **One commander power for each age (on the GDD list).** The army panel already has 45 buttons.
- **Heroes who fight a duel.** The battle stops while two men fight, and you wait.
- **A hill in the middle that everybody must hold.** The gold mine and the landmark do this already.
- **A river flood for Egypt every few minutes.** The Royal Stables power doubles the farms already, and you turned down weather.
- **Skirmish challenges such as “win without walls” (on the GDD list).** Good later. They add reasons to replay, and the match itself stays the same.
- **A story page after the match.** Nice to read. It comes when the fun is over.
- **A campaign map where squads carry over.** Probably great, and far too big for now. It is on the future list.
- **Fear that makes squads run away.** You removed morale on 24 October.

## Things I found on the way

- The nine newer nations also share the four powers of the first four signature buildings. After idea 4, the same work there makes them more different again.
- Japan, Egypt, England and Rome have no Traditions (the local building choices in docs/TRADITIONS.md). The nine newer nations do. So the towns of the first four have fewer choices. Ideas 1, 2, 8 and 9 help them.
- Some of idea 9 and idea 10 comes from old notes in docs/FACTION_CONCEPTS.md that nobody built: the Kievan Rus caravan trip, the forest trail and the Khmer crossing.
- For idea 3: from memory, Warner has a US patent on the rival system in the Shadow of Mordor games. I did not look it up. One general who comes back is much simpler, but check it before you sell the game.
