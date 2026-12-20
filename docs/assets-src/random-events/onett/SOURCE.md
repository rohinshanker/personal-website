# Onett car: reference frames

Two frames of *Super Smash Bros. Melee* (Nintendo / HAL Laboratory, 2001),
stage "Eagleland: Onett". Both are copyrighted game pictures with no free
licence. The owner asked on 2026-12-10 for the in-game black van and the exact
warning marker; no wiki carries either as a separate image (SmashWiki,
WikiBound and six others were checked that day), so these published video
stills are the source.

- `melee-onett-black-van-frame.jpg` (1280 x 720, SHA-256
  `0b3fe8aa6166f97e9fc65544ab0a1f586d5c4c0c38fbff679c32118c514c7606`).
  The Runaway Five tour bus in full side view, nose to the left, on the empty
  stage. Thumbnail of <https://www.youtube.com/watch?v=EQmlRaJMjFg>
  ("Eagleland: Onett | Super Smash Bros. Melee"), fetched unchanged from
  `https://i.ytimg.com/vi/EQmlRaJMjFg/maxresdefault.jpg` on 2026-12-10.
  The van occupies about x 460-602, y 500-572.
- `melee-onett-warning-marker-frame.jpg` (1280 x 720, SHA-256
  `e85288df2fccf823496f10cc13fb04cb59007d72b7a9d65d97526f84d82aa92d`).
  Gameplay with the warning marker on screen; the game picture is the 4:3
  area from x 203 to x 1077 and the marker occupies about x 846-950,
  y 322-408. Frame image of <https://www.youtube.com/watch?v=SdMvR3ZYm7k>
  ("dont play onett smash melee"), fetched unchanged from
  `https://i.ytimg.com/vi/SdMvR3ZYm7k/maxres2.jpg` on 2026-12-10. The marker
  shows in that video at about 0:07, 0:23 and 0:36.

Stage article: <https://www.ssbwiki.com/Onett>.

## Warning arrow sequence

`melee-onett-warning-arrow-1.png`, `melee-onett-warning-arrow-2.png` and
`melee-onett-warning-arrow-3.png` are 260 × 110 crops at (830, 305) of
frames 2156, 2180 and 2204 of the same
<https://www.youtube.com/watch?v=SdMvR3ZYm7k> video at 720p, 59.94 fps.
The coordinator measured these on 2026-12-10; Nintendo / HAL Laboratory own
the images, with no free licence. The triangle stays on for 58–60 frames.
The arrow has three positions: 12 frames on, 11 off, 13 on, 11 off, 12 on.
The 104 px triangle is followed by a 5 px gap and a 22 × 24 px arrow,
with each successive arrow position 28 px farther towards the entry edge.

## Engine choices (owner request, 2026-12-11)

`brawl-onett-stage-sounds-source.webm`: “SFX SSBB Onett sounds”,
KyutwoAnimations, <https://www.youtube.com/watch?v=0Fhi1ADB66c>,
uploaded 2009-11-19, archived unchanged by the coordinator on 2026-12-11.
40.46 s, Opus stereo 48 kHz; SHA-256
`4f22982bc0347a3010fc32a7a4e74492b58667fe1216a6fa213d051519557676`.
This is Brawl's returning Onett stage. No one has established that it is
Melee's recording. Nintendo and its partners own it; no licence. Nobody has
listened to these clips; the owner reviews them by ear.

Remeasured locally with:

```sh
ffmpeg -hide_banner -i docs/assets-src/random-events/onett/brawl-onett-stage-sounds-source.webm -af silencedetect=noise=-45dB:d=0.15 -f null -
```

Exact cuts (seconds), gain (dB) and loudest 10 ms mono RMS centre (seconds
into cut) were recorded in the draft; the shipping cut is `ENGINE` in `build-sound.mjs`. Each encoded mean measures
within 2 dB of the supplied site effect reference (-24.1 dB mean,
-11.5 dBFS peak). No fade was needed at the -45 dB boundaries.
The reproducible command for each row, with START, END, GAIN substituted:

```sh
ffmpeg -v error -i docs/assets-src/random-events/onett/brawl-onett-stage-sounds-source.webm -af 'atrim=start=START:end=END,asetpts=PTS-STARTPTS,volume=GAINdB' -c:a libmp3lame -b:a 128k -ar 44100 -f mp3 - > assets/random-events/onett/engine.mp3
```

`build-sound.mjs` executes this exact argument list without a shell and writes
the returned bytes. `--check` rebuilds and compares the shipping output.

| Clip | Start | End | Gain dB | Peak centre into clip |
| --- | ---: | ---: | ---: | ---: |
| engine-a | 16.499187 | 17.868646 | -3.8 | 0.495 |
| engine-b | 19.267479 | 20.521625 | -3.7 | 0.415 |
| engine-c | 22.204146 | 23.675562 | -3.6 | 0.435 |
| engine-d | 25.075521 | 26.592688 | -3.6 | 0.345 |
| engine-e | 28.029458 | 29.398708 | -3.3 | 0.445 |
| engine-f | 30.930479 | 32.190021 | -3.4 | 0.395 |

Peak centres were remeasured deterministically by decoding each trimmed cut
as mono 48 kHz float PCM, summing squared amplitudes in consecutive 480-sample
windows, and selecting the largest window's centre. These are signal-energy
measurements, not judgments from listening.

## Production cut

Only engine-a ships, renamed `assets/random-events/onett/engine.mp3`: start 16.499187 s, end 17.868646 s, gain -3.8 dB, peak 0.495 s. Other candidate cuts are not runtime assets.

Rebuild and verify from the repository root:

```sh
node docs/assets-src/random-events/onett/build-art.mjs --check
node docs/assets-src/random-events/onett/build-sound.mjs --check
```
