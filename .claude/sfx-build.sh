#!/bin/bash
# Trim and convert the chosen clips to mono ogg under public/sfx (round 14).
# The historical Mixkit horse clip is excluded from source distribution.
# Hoofbeats use the game's synthesizer, so this script must not recreate it.
set -e
D="$1"; O="$2"
mkdir -p "$O"/{sword,armour,shield,flesh,bow,arrow,gun,cannon,voice,ambience}
LEAD="silenceremove=start_periods=1:start_threshold=-50dB"
enc(){ ffmpeg -v error -y -i "$1" -af "$2" -ac 1 -ar 44100 -c:a libvorbis -q:a 4 "$O/$3"; }
# enc <src> <filter> <out>; short clips: lead silence cut, short fade out at the end.
enc "$D/sw_qubodup.mp3"   "$LEAD,afade=t=out:st=0.55:d=0.2"              sword/sword-hit-qubodup.ogg
enc "$D/sw_10sword01.mp3" "$LEAD,afade=t=out:st=0.4:d=0.14"              sword/real-swords-10sword01.ogg
enc "$D/sw_clashhq2.mp3"  "$LEAD,atrim=0:0.9,afade=t=out:st=0.45:d=0.45" sword/swords-clash-hq2.ogg
enc "$D/ar_01armor02.mp3" "$LEAD,afade=t=out:st=0.28:d=0.07"             armour/real-sword-armour-01armor02.ogg
enc "$D/ar_clank.mp3"     "$LEAD,atrim=0:0.45,afade=t=out:st=0.3:d=0.15" armour/clank-sword-fight.ogg
enc "$D/sh_fx009.mp3"     "$LEAD,atrim=0:0.35,afade=t=out:st=0.22:d=0.13" shield/fx009-sword-contact-wood.ogg
enc "$D/sh_wood.mp3"      "$LEAD,afade=t=out:st=0.15:d=0.06"             shield/sword-hitting-wood.ogg
enc "$D/fl_deepcut.mp3"   "$LEAD,afade=t=out:st=0.3:d=0.07"              flesh/deep-cut-slash-gash.ogg
enc "$D/fl_body.mp3"      "$LEAD,atrim=0:0.62,afade=t=out:st=0.45:d=0.17" flesh/sword-hits-the-body.ogg
enc "$D/bow1.mp3"         "$LEAD,atrim=0:0.4,afade=t=out:st=0.25:d=0.15" bow/longbow-release-1.ogg
enc "$D/bow2.mp3"         "$LEAD,afade=t=out:st=0.2:d=0.08"              bow/longbow-release-2.ogg
enc "$D/wh_arrow1.mp3"    "$LEAD,atrim=0:0.6,afade=t=out:st=0.35:d=0.25" arrow/arrow-whoosh-1.ogg
enc "$D/wh_flyby2.mp3"    "$LEAD,afade=t=out:st=0.33:d=0.1"              arrow/archery-flyby-2.ogg
enc "$D/arflesh.mp3"      "$LEAD,afade=t=out:st=0.4:d=0.2"               arrow/large-swede-stab-whoosh.ogg
enc "$D/arshield.mp3"     "$LEAD,atrim=0:0.5,afade=t=out:st=0.25:d=0.25" arrow/arrow-into-wood-shed.ogg
enc "$D/arground.mp3"     "$LEAD,atrim=0:0.4,afade=t=out:st=0.2:d=0.2"   arrow/arrow-into-archery-target.ogg
enc "$D/musket.mp3"       "$LEAD,atrim=0:1.1,afade=t=out:st=0.6:d=0.5"   gun/musket-ignition-fire.ogg
# Cannon: the file holds two shots (0.1 s and 6.3 s); keep the first, tail faded.
enc "$D/cannon.mp3"       "atrim=0.05:4.2,$LEAD,afade=t=out:st=2.4:d=1.7" cannon/cannon-shot.ogg
enc "$D/cannonwall.ogg"   "$LEAD,afade=t=out:st=1.2:d=0.4"               cannon/cannon-hit-wall.ogg
# Charge: about 3 s of the 11 s crowd yell, faded in and out.
enc "$D/charge.mp3"       "atrim=0.42:3.6,afade=t=in:d=0.15,afade=t=out:st=2.3:d=0.88" voice/crowd-yells-charge.ogg
enc "$D/cry79.mp3" "$LEAD,afade=t=out:st=1.0:d=0.4" voice/battle-cry-1.ogg
for i in 2 3 4 5 6; do enc "$D/cry8$((i-2)).mp3" "$LEAD,afade=t=out:st=1.2:d=0.5" "voice/battle-cry-$i.ogg"; done
# Five arrows: split into its 5 whooshes (peaks at 0.5, 1.5, 2.6, 3.7, 5.0 s).
i=1; for seg in 0.1:0.95 1.05:2.0 2.1:3.1 3.2:4.3 4.4:5.5; do a=${seg%:*}; b=${seg#*:}; L=$(awk "BEGIN{print $b-$a}")
  enc "$D/five.mp3" "atrim=$a:$b,asetpts=PTS-STARTPTS,highpass=f=120,afade=t=in:d=0.05,afade=t=out:st=$(awk "BEGIN{print $L-0.15}"):d=0.15" "arrow/volley-whoosh-$i.ogg"; i=$((i+1)); done
# Volleys: the 5 whooshes layered, each loosed a little after the last, in 4 orders.
mix(){ out=$1; shift; args=(); f=""; n=0
  for p in "$@"; do w=${p%@*}; ms=${p#*@}; args+=(-i "$O/arrow/volley-whoosh-$w.ogg"); f+="[$n]adelay=$ms[a$n];"; n=$((n+1)); done
  ins=""; for ((k=0;k<n;k++)); do ins+="[a$k]"; done
  ffmpeg -v error -y "${args[@]}" -filter_complex "${f}${ins}amix=inputs=$n:normalize=0:duration=longest,alimiter=limit=0.9" -ac 1 -ar 44100 -c:a libvorbis -q:a 4 "$O/arrow/$out"; }
mix volley-1.ogg 1@0 2@70 3@160 4@230 5@340
mix volley-2.ogg 3@0 5@90 1@150 4@260 2@380
mix volley-3.ogg 2@0 4@50 5@140 3@200 1@310
mix volley-4.ogg 5@0 1@110 2@180 3@290 4@420
# Battle bed: 40 s from 125 s, its end crossfaded into 120 s so it loops without a seam.
ffmpeg -v error -y -i "$D/ambient.mp3" -i "$D/ambient.mp3" -filter_complex \
  "[0]atrim=125:165,asetpts=PTS-STARTPTS[m];[1]atrim=120:125,asetpts=PTS-STARTPTS[h];[m][h]acrossfade=d=5:c1=tri:c2=tri" \
  -ac 1 -ar 44100 -c:a libvorbis -q:a 3 "$O/ambience/battle-swords-shouting.ogg"
