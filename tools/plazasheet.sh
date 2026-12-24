#!/bin/bash
# quads of 4 stills (labelled) from runs/polish/plaza/<tag>/ for review: q0.jpg, q1.jpg, ...
cd "$(dirname "$0")/../runs/polish/plaza/$1" || exit 1
rm -f q*.jpg
ls -tr *.jpg | grep -v -e sheet -e '^q' > /tmp/opencode/plz-$1.txt
split -l 4 -d /tmp/opencode/plz-$1.txt /tmp/opencode/plz-$1-part
i=0
for f in /tmp/opencode/plz-$1-part*; do
  montage -label '%t' $(cat $f) -tile 2x -geometry 960x540+2+2 -background '#111' -fill white -pointsize 18 q$i.jpg
  i=$((i+1)); rm $f
done
ls q*.jpg
