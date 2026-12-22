# Thirteen ways to play

Written on 21 December 2026. One proposal for each nation. None of these is built.

The test for each: would a friend who watches over your shoulder know which nation it is, with the names switched off? So each nation gets one big rule, and pays for it with something the others keep.

I read the code, the GDD, the war moves (GDD 5.8c) and the old notes in docs/FACTION_CONCEPTS.md. I did not play these. All numbers and minutes are first guesses to start testing from.

The list is in the order I would build it. Small is under a day, medium is a few days, large is a week or more. The size includes the computer player and the first balance check.

## 1. Mongols: You have no home, so nobody can take it.

Size: medium.

- **Minutes 0 to 5.** You keep one camp and never found a second. Your people feed the camp from herds, so there are no farms to lay out. Around minute 5 the grass gets thin and the whole town drives off to the next valley.
- **Minutes 5 to 15.** You park the camp near whoever is weakest and ride out from there. A town you take is stripped: horses, wealth, timber, all on the wagons. Then it burns and you are gone.
- **Minute 15 to the end.** The camp stands 150 m from his capital and new riders reach the fight in seconds. When his big army comes for you, you drive round it.

**The one rule.** You own one camp, and all of it moves, at any time, even with arrows falling on it. You are out of the match only when the wagon that carries the Great Tent is destroyed.

**What you give up.** No second town, ever. No walls, no farms, no mines away from the camp. A town you take is gone in a minute and gives you no land.

**What you will shout.** “He marched for six minutes and found a camp fire.”

**What the enemy does.** He scouts for the wagons and hits them on the road, at a ford or in a pass. He puts spears round his farms, because a Mongol who finds nothing to strip is poor.

**In the code already.** The camp already packs, drives and unpacks with all its buildings (src/sim/nations/migration.ts). Tired pastures (pasture.ts), stolen herds (captureHerd in easternRules.ts) and workshops on wagons (easternWagons.ts) are there.

**New.** Packing under attack (today it needs 15 quiet seconds). No Town Hall or field farm for Mongols (cities/placement.ts, economy/commands.ts). Strip a town in place of keeping it (capture/flip.ts). Being out when the wagon falls (flip.ts, defeat).

**How the computer plays it.** Today the computer never moves its camp: src/sim/ai has no moveCamp order. It needs one rule: pack when the grass is poor or when a stronger army is within 200 m, and go to the best grass near the weakest enemy. It already raids a lot (raidShare 0.5).

## 2. Japan: Half of your army is straw, and he does not know which half.

Size: medium.

- **Minutes 0 to 5.** You build a workshop for straw men before your second Barracks. At minute 4 four squads with banners stand on his hill. Three are hay on sticks. He pulls his workers in and loses a minute of food.
- **Minutes 5 to 15.** You show a big army at his front gate and send the real one round the back. When his archers open fire on the hay, you know where his archers are.
- **Minute 15 to the end.** Three armies march on three towns. One is real. He has to guess, and you can change your mind on the road.

**The one rule.** You can make straw squads for 30 timber. The enemy sees a normal squad with a normal flag, on the map and on the minimap. He learns the truth when one of his men gets within 30 m, or a scout within 60 m.

**What you give up.** A straw squad takes the same room in your population as a real one. So your real army is always smaller than his. If he calls the bluff, you lose the fight.

**What you will shout.** “He shot four hundred arrows at a haystack!”

**What the enemy does.** He sends a scout or one rider to touch every squad. He keeps a guard at home when he sees a big Japanese army that only stands there.

**In the code already.** A Japanese siege fort can already hide in a forest while it goes up (economy/castle.ts). Shinobi hide until close (heroes/index.ts). What a player sees is worked out per player (src/sim/vision).

**New.** A straw squad type that walks, holds a flag and never hits (data/units.ts, combat). The unmasking (vision). A straw model and a puff of hay (render/units). What another player’s screen may know in multiplayer (src/multiplayer/replica).

**How the computer plays it.** As your enemy it shows straw at your gate and strikes your farms from the other side. When it plays against Japan it must fall for it: ai/military/perception.ts stores the strength it thinks it saw, so a straw squad is stored as real until it is touched. Hard and Expert send a scout first.

## 3. Khmer: Your walls are made of rice.

Size: medium.

- **Minutes 0 to 5.** You choose where the first paddies go. You leave one dry road into town and you know exactly where it is.
- **Minutes 5 to 15.** Each new farm closes one more side. Knights arrive, stop at the water and look for a way round. Your archers stand behind the rice and shoot.
- **Minute 15 to the end.** From the Medieval Age the elephants walk straight out through the water. They are few and slow, and they need no road.

**The one rule.** Khmer farms are flooded fields. Enemy foot wade through at a third of their pace. Enemy horses, rams and guns cannot cross at all. Your own people use the little dykes, and your elephants do not care.

**What you give up.** No walls, no gates, no towers and no horses. Your food is your wall, so a hole in the wall also makes you hungry.

**What you will shout.** “His whole cavalry is standing in front of a rice field.”

**What the enemy does.** He comes in on the dry road, or sends foot to break the dykes one field at a time (30 seconds each, under your arrows). Cannon outrange the archers.

**In the code already.** Dry ditches already do this: slow for foot, closed to horses and wheels (setDitch in src/sim/nav/NavGrid.ts, src/sim/forts/ditch.ts). The Temple Mountain, elephants and Stampede are there.

**New.** Paddy cells that count per owner, and an elephant that may cross (NavGrid.ts, nav/heavy.ts). Breaking a dyke, which copies filling a ditch. A place tool that shows the dry road. Water in the farm model (render/buildings).

**How the computer plays it.** It lays its fields in a ring and leaves the side to its own woods dry. It puts archers behind the field an enemy walks to. An enemy computer already knows ditches: it takes the open way first, else it fills one.

## 4. Byzantines: His best squad is for sale.

Size: medium.

- **Minutes 0 to 5.** You own one city and it is the only one you will ever have. You add shops, because gold is your army.
- **Minutes 5 to 15.** He stands before your wall with ten squads. A price hangs over each. You buy his Knights for 400 wealth and they turn round in the middle of his line.
- **Minute 15 to the end.** Your wall has English bowmen, Roman foot and a Samurai squad on it. All of them came to conquer you.

**The one rule.** You can buy an enemy squad that stands within 60 m of your walls. It is yours for good. The price is three times what it cost to train, and more for each rank. You can buy one a minute.

**What you give up.** One city for the whole match. You found no other, and a town you take is sold for wealth and left in ruins. You can train only half as many soldiers as others.

**What you will shout.** “Those are MY knights. Why are they shooting at me?”

**What the enemy does.** A squad within 25 m of its general cannot be bought, so he keeps his men close to him. He stops your caravans, then your purse is empty. He shoots from far away.

**In the code already.** A squad can already change sides cleanly (changeOwner in src/sim/objectives/util.ts, used when a city-state is bribed). The apartments, shops, arcade, Greek Fire and the city with plazas exist (nations/easternTowns.ts, cities/urban.ts).

**New.** The price tag and the buy command (multiplayer/orders.ts, SkillBar.ts). The one city rule (economy/commands.ts, capture/flip.ts). The smaller army (economy/players.ts).

**How the computer plays it.** It saves 600 wealth before it spends on anything else, then buys the strongest squad that has no general near. When it fights Byzantines, it must keep its general with the men at the wall.

## 5. Chinese: You save up for twenty minutes, then you burn it all in one.

Size: medium.

- **Minutes 0 to 5.** You build a Powder Works first, far from the houses. Everybody asks why it stands so far away.
- **Minutes 5 to 15.** You fill one powder house after another and choose where they stand. One big one is easy to guard. Five small ones cannot all blow up together.
- **Minute 15 to the end.** You press the button. Every archer, crossbow and gun fires rockets without a pause until the powder is gone. Then the crowd walks in.

**The one rule.** Rockets and guns have no waiting time. They use powder, and powder is made slowly and kept in houses you can see. All your men may fire at once for as long as the powder lasts.

**What you give up.** A powder house that burns blows up and takes everything within 20 m with it. With no powder there are no rockets and your guns are silent.

**What you will shout.** “He threw one torch and lost his whole street.” Or: “Light everything!”

**What the enemy does.** He raids with torches and looks for the powder houses. He attacks early, before the first one is full, or right after the big day.

**In the code already.** Rocket Swarm (data/horizonWar.ts), fire that spreads on buildings (combat/structureFire.ts), kegs that burst (Egypt’s Powder Kegs trap, data/traps.ts), the Imperial Foundry, and the big cheap army.

**New.** Powder as a count on a building (it fits building.legacy, as in easternManufacture.ts). The use of powder in abilities/effects and the guns (combat). The blast on nearby houses. A “fire everything” button for an army.

**How the computer plays it.** It plans one big day: when it has powder for 60 seconds of fire, the wave leaves with all of it. Its houses stand 30 m from other buildings. It already sends large, rare waves (waveSize 1.4, waveEvery 1.35).

## 6. Kievan Rus: He took Kyiv. You have six more.

Size: medium.

- **Minutes 0 to 5.** You found your second town at minute 3. It is a hall, a fence and four houses. It costs almost nothing and it is finished at once.
- **Minutes 5 to 15.** You own six small towns while he owns two big ones. He takes one, and two others send militia before his men sit down.
- **Minute 15 to the end.** You press Muster and one squad walks out of every town at the same time. They come at him from six sides.

**The one rule.** You have no capital. A new town costs a quarter of the price, and you may have three more than others. You lose only when fewer than three towns are left after minute 15.

**What you give up.** No town grows past level 2. You get no big castle, no large garrison and no great city. Every town alone is weak and made of wood.

**What you will shout.** “How many towns does this man HAVE?”

**What the enemy does.** He brings two or three armies and hits several towns in the same minute. He keeps what he takes, because an empty town comes back. He cuts the roads between them.

**In the code already.** Cityforts that build themselves (cities/urban.ts, cities/squareBuild.ts), Gate Fairs, caravans that go faster, patriots when a town falls (capture/flip.ts), and The Last Bell that sends militia.

**New.** A nation with no capital: capture/flip.ts, the alerts and both computer views (ai/economy/view.ts, ai/military/forces.ts) read “capital” today. The town limit and price (economy/fx.ts, growth.ts). The Muster button.

**How the computer plays it.** It founds towns first and soldiers second (extraCities goes from 3 to 6). It answers a siege from the two nearest towns and never empties more than three. An enemy computer must pick the weakest town, since no capital is marked.

## 7. Mexica: You do not train workers. You bring them home.

Size: medium.

- **Minutes 0 to 5.** You have 12 citizens and you cannot train more. So at minute 5 you must go and pick a fight, even a small one.
- **Minutes 5 to 15.** Each fight sends a line of captives down the road to your town. They work the floating gardens. You guard that line with your best squad.
- **Minute 15 to the end.** Your town is full, and half of the people in it once marched against you. A few quiet minutes and your growth stops, so you never sit still.

**The one rule.** Half of the men your foot beat in hand-to-hand fights are taken captive. They walk to your nearest town, and three of them make one worker.

**What you give up.** Your Town Hall trains no citizen after the twelfth. Without a war you stay small. The road home is long and everybody can see it.

**What you will shout.** “I need more farmers. Attack!”

**What the enemy does.** He cuts the road. Freed captives run back to their own town and stand up again as soldiers. Or he shoots from afar and never lets you close.

**In the code already.** Prestige for promotions, the Warrior Lodge, tribute bearers who walk home with an escort (nations/western.ts), Death Whistle and Final Levy (nations/levy.ts).

**New.** A beaten man who is tied and not dead (combat). A captive line that walks and can be freed (it can copy the tribute bearers). The citizen limit (economy/training.ts). Captives at work in the gardens.

**How the computer plays it.** It attacks when it has fewer workers than jobs, so its wars come early and often (waveEvery is already 0.65). One squad walks with each line. An enemy computer sends riders after a line with no guard.

## 8. England: You camp on his lawn and eat his dinner until he comes out.

Size: medium.

- **Minutes 0 to 5.** You train archers first and look for a small hill beside his farms.
- **Minutes 5 to 15.** You plant the King’s Banner next to his fields. His farms and mines within 50 m now pay you. Your archers put stakes in the ground and wait. He must come.
- **Minute 15 to the end.** From the Medieval Age the banner can become a castle. You take his land one hill at a time, and engines take the town when it is poor.

**The one rule.** An English army can plant its banner on enemy land. While it flies, everything the enemy gathers within 50 m goes to you.

**What you give up.** English foot never charge and carry no torches. The army that planted the banner stays within 45 m of it until you take it down. That takes 10 seconds.

**What you will shout.** “Come on then! I’m eating your bread!”

**What the enemy does.** He comes round the side with horses, away from the stakes. He uses cannon. Or he sends his farmers to another field and lets you sit there.

**In the code already.** Longbows, Longbow Palings, the Hollow Square, a siege fort on enemy land (cities/forts.ts), the general’s Siege Camp (src/sim/camps), and one place where all income is counted (creditIndex in economy/gather.ts).

**New.** The banner as a small camp that takes income (camps, gather.ts). The leash and the missing charge (armies, combat/charge.ts, torches.ts). The step from banner to castle.

**How the computer plays it.** It plants the banner by the farm that is farthest from towers and brings two archer squads for each spear squad. A computer under a banner uses a rule it has: it attacks an army by its town when it is stronger, 1.3 to 1.

## 9. Persians: Every town you win brings its own soldiers.

Size: medium.

- **Minutes 0 to 5.** You train traders before soldiers. The first Free City is your friend by minute 5, and it lends you one squad of its own kind.
- **Minutes 5 to 15.** You take an English town and it keeps its bowmen. Next is a Roman one with a legion inside. You look at the map and pick towns by what they train.
- **Minute 15 to the end.** One army with elephants, longbows, legion and Immortals. It looks like a parade and nobody knows how to counter it.

**The one rule.** A town you win stays what it was. Its people, its houses and its Barracks keep their nation, and it trains that nation’s soldiers for you.

**What you give up.** Your own towns train only spears, archers and Immortals, and you found no new town after the second. A town that no caravan visits for 4 minutes leaves you and is free again.

**What you will shout.** “I have elephants AND longbows!”

**What the enemy does.** He robs the caravans, then your towns walk away one by one. He makes friends with the Free Cities first, or takes them.

**In the code already.** Free Cities, embassies, treaties and the way to make a town free again (objectives/freeCities.ts). City-states that train a foreign unit (data/objectives.ts). Undying.

**New.** A town that remembers its nation. Today training.ts answers “Not your nation”. The four-minute clock (it can read caravan visits in economy/trade.ts). The smaller list at home (data/roster.ts).

**How the computer plays it.** Today the computer makes no treaties at all: src/sim/ai never uses a Free City order. It needs that first. Then it picks the next town by the line it lacks, and keeps one caravan for each town.

## 10. Rome: You build a wall round HIS city.

Size: large.

- **Minutes 0 to 5.** Your citizens only gather. The Hastati squad builds the houses, so you choose: one more house, or a guard at the farms.
- **Minutes 5 to 15.** The legion marches, and where it stops it builds. Road, camp, tower. Each day the road is longer and the next legion comes faster.
- **Minute 15 to the end.** You reach his city and you do not storm it. You close a ring round it. No caravan gets in and no new squad gets out. After four minutes his Town Hall counts as broken.

**The one rule.** Soldiers build everything, and they may build walls, towers and roads on any ground, also right in front of his gate. A closed ring starves the town.

**What you give up.** Citizens cannot build at all. When the legion is away, nothing goes up at home. A squad that builds does not fight.

**What you will shout.** “I locked him in his own house.”

**What the enemy does.** He breaks out before the ring closes, while half of the legion holds shovels. Or he attacks Rome itself, where nobody is left to mend a wall.

**In the code already.** Viae, Castra Aestiva with free stakes (nations/camps.ts), border walls between forts, a siege fort near an enemy hall (cities/forts.ts), and cutting a town’s water (capture/water.ts).

**New.** Soldiers as builders: economy/work.ts and commands.ts ask for a citizen in many places. Wall pieces on enemy land (cities/placement.ts). A test that the ring is closed (NavGrid can already say if two places are connected). Hunger in the ring.

**How the computer plays it.** At home it leaves two squads as builders. At an enemy city it lays the ring in one plan, gates of the enemy first, and holds the rest in line in front of the diggers. An enemy computer must learn to sally early.

## 11. Egypt: You build one pyramid, and the whole world comes to stop you.

Size: medium.

- **Minutes 0 to 5.** You lay the first stone at minute 2. Everybody gets a message and a mark on the map.
- **Minutes 5 to 15.** The pyramid has six steps. Each finished step sends you one free chariot squad. You decide every minute: more hands on the stone, or more men on the road.
- **Minute 15 to the end.** The last stone goes on. A clock starts for all to see: 10 minutes. You drive chariots round and round your own building.

**The one rule.** Egypt wins with the Great Pyramid in every match, and may begin it in the first age. It rises step by step and it is the only thing you must defend.

**What you give up.** Egypt cannot take a capital. You may beat his army and burn his farms, and his capital still stands. If the pyramid falls, you start at step one.

**What you will shout.** “ONE more stone! Hold them for ONE more stone!”

**What the enemy does.** All enemies have the same goal and they know where it is. Engines hurt the pyramid. A raid on the stone cutters stops the work for minutes.

**In the code already.** The Great Pyramid and the wonder win with its countdown, today a lobby option for all nations (objectives/victory.ts). Chariots, Nile farms, Royal Stables.

**New.** The win for Egypt without the option (victory.ts). Six steps with a model for each (render/buildings/kit). No capital for Egypt (capture/hall.ts, square.ts). The gift for each step.

**How the computer plays it.** Its plan is already called Wonder Builder. It keeps half of the citizens on the stone while no enemy is near. The hard part is the enemy computer: its army code has no order to attack a wonder, so it must get one.

## 12. Haudenosaunee: The forest is coming.

Size: large.

- **Minutes 0 to 5.** You plant before you build. Your town is a few longhouses among trees and he may walk past it.
- **Minutes 5 to 15.** The wood grows toward him, a few metres each minute, on the side you point at. Your land is wherever your trees are. Your men step out from any tree at its edge.
- **Minute 15 to the end.** He looks out of his gate and there are trees where his fields were. He does not know if there are ten men in them or a hundred.

**The one rule.** Your border is your forest. It spreads by itself in the direction you choose. Soldiers you train may come out at any edge of it, not only at the lodge.

**What you give up.** You build only among trees. No walls, no towers, no forts, no gates. On open ground you own nothing and your men are ordinary.

**What you will shout.** “That wood was not there yesterday!”

**What the enemy does.** He sends woodcutters with a guard. Each tree he fells pushes your border back and pays him timber. He burns lodges and fights you on open grass.

**In the code already.** Planting a forest (nations/woodland.ts), trees that grow and fall (economy/trees.ts), Ambush for foot among trees (nations/warPassives.ts), the Longhouse wings and the Grand Council.

**New.** Land that comes from trees (cities/territory.ts counts cities and border forts today). Spread over time and the arrow that points it. New squads at a forest edge (economy/training.ts). Keep it off roads and mines.

**How the computer plays it.** It points the wood at the nearest enemy town and trains there when the edge is within 80 m. An enemy computer needs a new job: cut this wood, with two squads beside the cutters.

## 13. Inca: You have no money. You have everybody.

Size: large.

- **Minutes 0 to 5.** You press Mit’a for the first time at minute 2. All your people drop their tools, run up the hill and build three terraces in 20 seconds.
- **Minutes 5 to 15.** You see him coming. One call, and a fort with a wall stands on the ridge that was empty half a minute ago. Then all go back to work, and you have lost half a minute of food.
- **Minute 15 to the end.** You climb from ridge to ridge until a fort stands above his town. The stones do the rest.

**The one rule.** Inca do not use wealth. What costs others wealth costs you a call: every citizen stops, runs there and works eight times as fast for up to 30 seconds. One call every 90 seconds.

**What you give up.** No market, no caravans for wealth, no merchants, no hired soldiers, no gold mine. During a call nobody gathers, and all your people stand in one place.

**What you will shout.** “There was no castle here a minute ago!”

**What the enemy does.** He watches for the call and rides at the crowd, or at the empty fields. He makes you call again and again. He fights you on flat land.

**In the code already.** Terraces, Ayllu Villages, the Qullqa and llama trains for food and timber, forts, faster feet on hills and Rolling Stones (nations/western.ts, warPassives.ts). Prices are paid in one place (pay in economy/players.ts).

**New.** The call and its button. A second price for everything that costs wealth: ages, research, some units (data/ages.ts, techs.ts). Hiding the market and gold for Inca. Mit’a is an old, unbuilt line in FACTION_CONCEPTS.md.

**How the computer plays it.** It calls for a fort when an army comes within 200 m of a ridge it holds, and for research in quiet times. It never calls with riders within 100 m of the workers. An enemy computer needs nothing new.

## No two are the same

| Nation | Where do they fight | When are they strong | What they never do | How they win |
|---|---|---|---|---|
| Mongols | On your land, then somewhere else | Minute 8 to 20 | Hold a town | Strip his towns until his capital stands alone |
| Japan | Where he is not looking | Minute 4 to 15 | Show the truth | Take the town he left empty |
| Khmer | At the edge of your own fields | After minute 20 | Build a wall | One slow walk with ten elephants |
| Byzantines | On and in front of one wall | Whenever the purse is full | Own a second city | His army becomes yours and walks home with you |
| Chinese | Before his walls, from far off | On one day that you choose | Shoot a little | One minute of rockets, then a crowd |
| Kievan Rus | Everywhere at once | All match long, a little more each minute | Build one great city | He runs out of armies before you run out of towns |
| Mexica | Close, hand to hand, anywhere | Minute 5 to 18 | Sit in peace | He bleeds people, you gain them |
| England | On his farmland, behind your stakes | Minute 10 to 25 | Charge | He attacks uphill into arrows until he has nobody left |
| Persians | On the roads between towns | From the third town on | Fight with one kind of army | More kinds of soldiers than he has answers |
| Rome | In a ring round his city | From minute 18, and it does not stop | Hurry | He starves behind two walls, his and yours |
| Egypt | On open ground round one building | Later and later, against a clock | Take a capital | The clock runs out |
| Haudenosaunee | Under trees that you planted | When the wood touches his fields | Stand in the open | The wood reaches his gate and everybody steps out |
| Inca | On the ridge above him | In bursts of 30 seconds | Pay | A fort above every town he has |

Four pairs came close, so here is the difference:

- **Mongols and Kievan Rus** are both hard to finish. The Mongols have one home that moves. The Rus have many homes that stay.
- **England and Rome** both sit on enemy land. England wants him to come out and fight. Rome wants to keep him in.
- **Byzantines and Persians** both lead foreign soldiers. The Byzantines buy the men who attack them, at one wall. The Persians win whole towns and must keep visiting them.
- **Japan and the Haudenosaunee** both trick him. Japan shows soldiers who are not there. The Haudenosaunee hide soldiers who are.

## Build these three first

1. **Mongols.** The biggest change to how a match feels, and the hard part, a town that drives, is already in the game. Medium, where the others like it would be large.
2. **Japan.** The most laughs for the work. It is good when you play Japan and also when the computer does it to you.
3. **Khmer.** It turns a farm, the most boring thing you place, into your best weapon. The ditch code already does half of it.

They are also three different kinds of play: one runs, one lies, one sits still. If all three feel good, the other ten are safe to start.

## Before you say yes

- These rules take things away. Byzantines lose their second city, Khmer lose walls and Mongols lose farms on fields. That is the point, and it also means some work we have goes unused for that nation.
- They sit on top of the six ideas built in round 17. Three need care: Cyrus's war cry also makes squads change sides (keep it to four men or fewer, so it stays smaller than the Byzantine rule), England starts with a palisade (fine, the banner comes later), and The Last Bell for the Rus must work without a capital.
- The Rus, Egypt and Mongols change how a player is beaten. Do them one at a time, each with its own test.
- Each rule needs a balance run after it works. The open field tests we have do not measure any of this. Whole matches between two computers do.

## Things I found on the way

- A computer that plays Mongols never moves its camp today.
- A computer that plays Persians makes no treaty with a Free City today.
- With the wonder win switched on, no computer army goes for the enemy wonder. It only sends a message about it.
