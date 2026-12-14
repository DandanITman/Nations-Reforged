Recorded sound effects (play-test round 8)
===========================================

The game synthesises every sound in code. Files in this folder replace or add to those sounds.
With manifest.json empty ({}), nothing changes.

How to add a file
-----------------
1. Put the file in this folder, or a sub folder (for example public/sfx/sword/clash1.ogg).
   Use .ogg, .mp3 or .wav. Short and trimmed (no silence at the start). Mono is best: the game
   folds stereo to mono and places the sound itself.
2. List it in manifest.json under the sound's id. Paths are relative to this folder:

   {
     "clang": ["sword/clash1.ogg", "sword/clash2.ogg"],
     "warCry": [{ "file": "voices/charge1.ogg", "gain": 0.8 }]
   }

   Several files for one id: the game picks one at random each time (variants).
   "gain" (optional, above 0, at most 4) makes one file louder or softer. Every file is first
   scaled to the same peak level as the synth sounds, so most files need no gain.
   Keys that start with "_" are comments and are ignored.
3. Reload the game. A sound switches to its files once they decode. Bad paths, unknown ids and
   files that will not load are skipped with one warning in the browser console.

Ids
---
Replace a synth sound: twang (bow release), whoosh (arrow flyby), clang (sword on sword), knock,
tick, hit, thud, swish, crack (musket), boom (cannon), shotThud (cannonball on the ground),
stoneHit (heavy shot on stone), crumble (collapse), hooves (cavalry charge), chime (building
complete), hammer (building work), and any other id in src/audio/sounds.ts.

Sample only (silent, or a synth stand-in, until a file is listed):
  swordArmor   blade on armour        (stand-in: tick)
  shieldBash   blade on a shield      (stand-in: knock)
  fleshHit     blade into a man       (stand-in: hit)
  arrowFlesh   arrow into a man       (stand-in: hit)
  arrowShield  arrow into a shield    (stand-in: knock)
  arrowGround  arrow into the ground  (stand-in: thud)
  volley       a squad looses arrows  (silent)
  gunVolley    a squad fires muskets  (silent)
  warCry       a squad starts a charge (silent)
  yell         a man cuts one down    (silent)
  deathCry     a man dies             (silent)
  groan        a man is wounded       (silent)
  buildPlace   you place a building   (silent)
  plow         a farmer hoes his field (silent; play-test round 15)
  pick         a miner's pick at a mine (stand-in: clink; play-test round 15)

Licences
--------
Only files whose licence allows use in a commercial game without asking (CC0, CC-BY with the
credit line in docs/SOUND_PICKS.md, Pixabay or Mixkit licence). The approved list and credit
lines are in docs/SOUND_PICKS.md.
