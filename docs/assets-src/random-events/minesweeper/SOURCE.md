# Minesweeper explosion sound

“Roblox Rocket Explosion Sound”, uploaded by Heavy Pupper:
https://www.youtube.com/watch?v=0fr3_f9vKa8

The coordinator fetched `roblox-rocket-explosion-source.webm` on 2026-12-10
at the owner's request. Opus stereo, 48 kHz, 1.64 s container duration.

Runtime derivative: `assets/random-events/minesweeper/rocket-explosion.mp3`.
Encode locally with:

```sh
ffmpeg -i docs/assets-src/random-events/minesweeper/roblox-rocket-explosion-source.webm \
  -af 'atrim=start=0.362167,asetpts=PTS-STARTPTS,volume=-11dB' \
  -vn -c:a libmp3lame -b:a 128k -ar 44100 \
  assets/random-events/minesweeper/rocket-explosion.mp3
```

The leading silence ends at 0.362167 s (-45 dB threshold). The gain matches
approximately the mean level of the site's Solitaire hero-parry effect.
No licence grant is inferred from the source URL.
