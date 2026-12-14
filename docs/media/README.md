# Nations Reforged media

These eight screenshots are frames from the game's current promo recordings, exported at their original 1920 x 1080 resolution as JPEGs with FFmpeg `-q:v 3`. They have no added labels, crops, retouching or generated scenery.

Source timestamps below refer to the individual 30 fps recordings in `promo/rushes`, not the finished trailer. Frame numbers are zero-based.

| Screenshot | Source recording | Time / frame | Capture context |
| --- | --- | --- | --- |
| `japanese-capital.jpg` | `capitalwide.mp4` | 3.3 s / 99 | Staged Japanese capital defense in the game, normal simulation speed, custom camera. |
| `winchester-city.jpg` | `timelapse.mp4` | 10.8 s / 324 | Actual AI-match replay showing the completed English capital. |
| `city-defense.jpg` | `defense.mp4` | 1.8 s / 54 | Staged Japanese capital defense in the game, normal simulation speed, custom camera. |
| `cavalry-charge.jpg` | `charge.mp4` | 1.1 s / 33 | Staged cinematic battle using the game's simulation and renderer. |
| `close-combat.jpg` | `melee.mp4` | 1.5 s / 45 | Staged cinematic battle using the game's simulation and renderer. |
| `roman-city.jpg` | `rome.mp4` | 1.2 s / 36 | Staged Roman city using the game's simulation and renderer. |
| `egyptian-siege.jpg` | `breach.mp4` | 1.4 s / 42 | Staged Egyptian siege using the game's simulation and renderer. |
| `army-command.jpg` | `orders.mp4` | 5.5 s / 165 | Built-in battle sandbox, 24 squads, recorded at 1.5x speed with the game interface. |

Winchester comes from a fresh Open Plains match on the small map, seed 41: Expert England against Normal Japan, high starting resources and random map events off. Both sides use the game's AI. The recording follows 24 minutes of the same match using a time lapse and a moving camera. Transient alerts are hidden. The sandbox has no towns, which explains its population display.

The original trailer is `promo/Nations-Reforged.mp4`: approximately 67 seconds (66.93 s), 1920 x 1080, 30 fps, H.264 video and stereo AAC audio. It combines the actual match replay, sandbox footage and staged cinematics. The glowing scripted age-up transition is trailer-specific. The current Japanese banners use the repaired cloth geometry shared with the game.

The [README trailer](https://github.com/user-attachments/assets/9e4aaef7-9312-49be-b334-94a1c2f7d4fc) is an 8.9 MB, 1280 x 720 copy with the same duration and frame rate, H.264 video and stereo AAC audio. The video is hosted as a GitHub attachment, keeping it out of the repository's Git history. The original recordings and editing project remain local production files.

## Trailer audio credits

Music: **The King's Resolve** by **danielson183**, from the game's menu track `public/music/kings-resolve.mp3`. Its embedded comment credits Suno and identifies track `1655b537-4a5f-4030-9702-86e5df067166`. The trailer edit uses the source at its original speed, with a repeated passage, crossfade and reverb tail.

Sound credits and source license labels are preserved from `promo/audio/SFX-CREDITS.md`:

| Sound | Credit and source | Source license |
| --- | --- | --- |
| Horse gallop | [Horse fast gallop in the dirt](https://mixkit.co/free-sound-effects/horse/), Mixkit sound 77 | Mixkit |
| Sword clash | [Swords Clash HQ #2](https://freesound.org/s/364530/) by Christopherderp | CC0 |
| Charging crowd | [Crowd Yells Charge](https://freesound.org/s/764158/) by ShangusBurger | CC0 |
| Hammering | [hammering.L.wav](https://freesound.org/s/125531/) by krissyeliot | CC0 |
| Arrow whoosh | [Arrow Whoosh 1](https://freesound.org/s/384908/) by Ali_6868 | CC0 |
| Arrow volley | [Five arrows whoosh by](https://freesound.org/s/675821/) by craigsmith, layered in the game's fourth variant | CC0 |
| Cannon | [Cannon shot](https://freesound.org/s/187767/) by qubodup | CC0 |
| Wall impact | [Cannon hit wall](https://opengameart.org/content/battle-at-sea) by Thimras | CC0 |
| Town bell, coin chime, collapse rumble and distant hoofbeats | Game synthesizer (`bellToll`, `coins`, `crumble`, `hooves`) | Game synthesis |
| Two age-progression chimes | Original synthesis composed for the trailer | Original synthesis |

These credits describe the included trailer audio; the source license labels are not a blanket license for the game's other assets.
