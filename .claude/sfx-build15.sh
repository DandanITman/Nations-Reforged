#!/bin/bash
# Play-test round 15: cut single work blows from the chosen recordings into mono ogg under public/sfx.
# Usage: sfx-build15.sh <download dir with the freesound hq previews named <id>.mp3> <public/sfx>
# Sources, licences and credits: docs/SOUND_PICKS.md (round 15). Same encoder settings as sfx-build.sh.
set -e
D="$1"; O="$2"
mkdir -p "$O"/{build,wood,farm,mine}
# cut <src id> <start s> <length s> <fade start s> <lead threshold dB> <extra filters> <out>
# Each cut starts just before its blow; the extra filters run first, then the lead silence (below the
# threshold) is removed, a 60 Hz high-pass drops handling rumble, and the tail fades out to the cut's end.
cut(){ ffmpeg -v error -y -ss "$2" -t "$3" -i "$D/$1.mp3" \
  -af "${6:+$6,}silenceremove=start_periods=1:start_threshold=$5dB,highpass=f=60,afade=t=out:st=$4:d=$(awk "BEGIN{print $3-$4}")" \
  -ac 1 -ar 44100 -c:a libvorbis -q:a 4 "$O/$7"; }
# Building: hammer on wood outdoors (krissyeliot 125531), a nail into a board (CapsLok 204946), a far
# outdoor hammer (sgrowe 342542).
cut 125531   1.985 0.50 0.30 -30 ""            build/hammer-wood-outdoor-1.ogg
cut 125531   5.000 0.45 0.28 -30 ""            build/hammer-wood-outdoor-2.ogg
cut 204946   2.020 0.30 0.16 -45 ""            build/hammer-nail-board.ogg
cut 342542   0.450 0.42 0.25 -50 ""            build/hammer-outside.ogg
# Woodcutters: an axe into a tree trunk (JesterWhoo 706978), felling a tree (tomattka 401730).
cut 706978   0.890 0.45 0.25 -45 ""            wood/axe-chop-trunk-1.ogg
cut 706978   6.625 0.45 0.25 -45 ""            wood/axe-chop-trunk-2.ogg
cut 401730   2.920 0.60 0.36 -35 ""            wood/axe-felling-1.ogg
cut 401730  13.705 0.50 0.32 -35 ""            wood/axe-felling-2.ogg
# Farms: a shovel breaking very dry dirt (ernstBWP 568846), a spade chopping into dirt (TRP 574860).
cut 568846   2.110 0.50 0.30 -45 ""            farm/dry-dirt-dig-1.ogg
cut 568846  17.415 0.40 0.22 -45 ""            farm/dry-dirt-dig-2.ogg
cut 574860   8.010 0.40 0.20 -35 ""            farm/spade-chop-dirt-1.ogg
cut 574860  11.010 0.35 0.18 -35 ""            farm/spade-chop-dirt-2.ogg
# Mines: a pickaxe on a stone wall (lollosound 387001), a pickaxe on rock (Sadiquecat 855629).
cut 387001  56.820 0.50 0.30 -40 ""            mine/pickaxe-stone-wall-1.ogg
cut 387001 107.630 0.50 0.30 -40 ""            mine/pickaxe-stone-wall-2.ogg
cut 855629  26.310 0.35 0.18 -50 ""            mine/pickaxe-rock-1.ogg
cut 855629  36.440 0.35 0.18 -50 ""            mine/pickaxe-rock-2.ogg
