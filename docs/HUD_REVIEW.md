# HUD review

This is a list of ideas. Ideas 1 and 2 are built (round 17, second wave). The others are not. The measurements are from 21 December 2026 on a 1600 x 900 screen, with all map art hidden, so only HUD pixels count. The HUD scales with the window, so the shares are close to the same at 1280 x 720 and 1920 x 1080.

## What the HUD covers

"Before" is the HUD at the time of the review. "Now" has ideas 1 and 2, measured the same way. States without a "Now" number were not measured again.

| State | Before, pixels | Before | Now, pixels | Now |
|---|---:|---:|---:|---:|
| Match start, nothing selected | 164,059 | 11.4% | 164,059 | 11.4% |
| Two countdown banners | 218,179 | 15.2% | | |
| Six notifications | 223,882 | 15.5% | | |
| Map landmark selected (the Dam) | 226,955 | 15.8% | | |
| Citizens selected, or placing a building | 252,275 | 17.5% | 242,127 | 16.8% |
| Governor panel open | 317,523 | 22.1% | | |
| One squad | 325,839 | 22.6% | 265,203 | 18.4% |
| Army order menu | 386,725 | 26.9% | 366,036 | 25.4% |
| Build palette | 387,983 | 26.9% | 363,637 | 25.3% |
| Town Hall | 387,984 | 26.9% | 309,957 | 21.5% |
| Siege, ten squads | 399,897 | 27.8% | | |
| Big army, nine squads | 405,639 | 28.2% | 331,489 | 23.0% |
| Barracks with a queue | 431,216 | 29.9% | 290,747 | 20.2% |
| Match end | 1,440,000 | 100% (the screen is dimmed) | | |

The barracks number includes the queue card on the map (about 1%). About 0.4% of the drop for the army and the order menu is a note that was on screen in the first picture only. The new "Two Scouts" note at the start of a match (1.5%) is left out of "Now".

The fixed parts are the top bar with the crest (6.3%), the minimap with the idle button (4.5%) and the Armies tab (0.6%).

## Enhancements, best first

"Measured" means tried with temporary CSS. "Estimate" means worked out from the panel sizes.

1. **Make the bottom dock as big as its content.** BUILT.
   Result: 8.5% more map for a barracks with a queue (with idea 2), 5.4% for a Town Hall, 5.2% for a big army, 4.2% for one squad, 1.6% for the build palette. The palette is far from the 7.1% below: the trial picture had squashed its tiles, so that number was wrong.
   The first column is 212 px wide in every state, so the first button always starts at the same place. Groups with one row of buttons also keep their height.
   Now: it is always 1264 px wide and 126 to 204 px tall. One squad fills a strip 1350 px wide with the tab. Do: fit the width and height to the buttons, and round the free corner. Room won: 7.1% for the build palette, 5.3% for a barracks, 5.0% for a Town Hall, 4.7% for one squad, 0.7% for a big army (measured). Work: medium. Risk: buttons move when the selection changes, so keep the first group in one fixed place.

2. **Show the training queue at the building.** BUILT.
   Result: the card hangs under the selected building. Click an item to cancel it. When the building is out of view, the queue is a tab on top of the dock. Other busy buildings show a ring, 12 at most.
   Now: the queue adds a second row to the dock, 204 px tall in place of 172. Do: hang a small queue card on the building on the map, with the time left. Show it for each building that trains, so the player sees work without a click. Room won: 4.4% more for a barracks, after ideas 1 and 3 (measured). Work: medium. The worker count above a building already works this way. Risk: many cards in a dense city. Show only a thin ring when the building is not selected.

3. **Split the top bar into two short pieces.**
   Now: a full strip of 1600 x 56 px, and most of it is empty wood. Do: put nation, resources and clock in one piece at the left, and the time buttons in one at the right, at 44 px tall. The map shows between them. Room won: 3.1% in every state (measured). Work: small. Risk: text gets 22% smaller, so keep a size setting.

4. **Show the eight main army orders and fold the rest.**
   Now: the dock has 45 buttons and 29 key caps in this state, and takes 15.6%. Do: show Move, Attack, Defend, Siege, Retreat, stance, skills and "More". All keys still work. Room won: about 6% (estimate). Work: large. Risk: new players may not find an order in "More".

5. **Make the governor a small strip.**
   Now: the panel is 406 x 378 px, 10.7%, in the middle of the map. Do: open one row with the five focus buttons under the governor button. Show the sliders only for Custom. Room won: about 8% while open (estimate). Work: small. Risk: the "Assigned" numbers need one more click.

6. **Point at trouble on the map.**
   Now: six notifications cover 4.1% at the right, and the player must read them to know where. Do: put a pin at the place, or at the screen edge in its direction. Keep three cards at most and fade the others. Room won: about 2% (estimate). Work: medium. Risk: a missed alert, so attacks must stay until seen.

7. **Put name, health and level over the selected building.**
   Now: an info column of 235 px sits in the dock and repeats what the map can show. Do: draw a name plate over the building, like the army label. Room won: about 2.5% (estimate). Work: medium. Risk: the plate is lost when the building is off the screen. Then show it in the dock.

8. **Turn countdown banners into one line each.**
   Now: two banners take 3.8% at the top centre for the whole countdown. Do: show the full text for ten seconds, then shrink to an icon and a clock. Room won: about 3% (estimate). Work: small. Risk: low. Grow it again for the last minute.

9. **Make the minimap smaller until it is needed.**
   Now: 248 x 248 px, 4.3%, and about 12 px on each side is frame. Do: draw it at 200 px with a thin frame, and grow it under the pointer. Room won: about 1.5% (estimate). Work: medium. Risk: clicks can miss while it grows, so grow it only to the left and up.

10. **Do not dim the map at the match end.**
    Now: the victory card is small but the whole screen goes dark. Do: keep the map bright, let the banners wave, and put the card at the top. Room won: about 83% on that one screen (estimate). Work: small. Risk: low.

11. **Show key caps only when wanted.**
    Now: up to 29 small key labels cover the icons. Do: show them while Alt is held, with a setting for "always". Room won: none, but the pictures read better. Work: small. Risk: new players need them, so leave them on in the tutorial.

12. **Hide the Armies tab until there is an army.**
    Now: an 88 x 94 px tab stays at the bottom left in every match, 0.6%. Do: show it when the first army or soldier exists. Later, show one small banner per army there. Room won: 0.6% at the start (measured). Work: small. Risk: low.

## The three to do first

This was the advice: ideas 1, 2 and 3. Ideas 1 and 2 are built. The user said no to idea 3.
