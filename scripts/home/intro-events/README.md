# Intro event kit

The cats and effects every intro event uses: `fx.js` (effects), `actor.js`
(the cat, ported from the startup animation's `shared/neko-actor.js`) and
`scene.js` (what an event receives). The registry loads all three before the
first event. Coordinates are viewport px; a cat's `x`, `y` is its sprite's
centre. Anything not written here is not part of the kit.

## An event

```js
window.IntroEvents.define("C99", async (ctx) => { ... }, "<your module>");
```

The registry calls `run(ctx)`, then ends the scene: `finish(true)` when `run`
resolves, `finish(false)` on Stop, a second trigger or page hide. Ending
removes everything the scene made, cancels what it started and gives the
resident back. Do not call `finish` yourself.

## What a scene gives an event (`ctx`)

| Member | What it does |
| --- | --- |
| `signal`, `detail` | The run's abort signal and the trigger's detail. |
| `reduced` | `true` for `prefers-reduced-motion: reduce` (the calm form). |
| `await ctx.resident()` | Borrows the desktop Neko (see "The resident"). Same cat on every call. |
| `ctx.guest(where, options)` | A visiting cat. `where` is `{ side: "left" \| "right" \| "top" \| "bottom", at }` (just off that edge, `at` px along it; default its middle) or `{ x, y }`. `options` is `{ speed, footprints }` as for actors. |
| `await ctx.wait(ms)` | A timer. |
| `await ctx.animate(el, keyframes, ms, options)` | A Web Animation. In the calm form one that moves lasts at most 80 ms; a fade keeps its length. A `forwards` fill is released at the end. |
| `ctx.own(animation)` | Returns it; the scene cancels it at the end. For animations you do not await. |
| `await ctx.frames(step)` | Calls `step(deltaMs)` every animation frame until it returns a value, and resolves to that value. `deltaMs` is real elapsed time, capped at 1000. Use it for any motion of your own so it keeps time at any frame rate. |
| `ctx.add(el, parent = body)` | Appends; removed at the end. |
| `ctx.clean(fn)` | Runs `fn` at the end, newest first. |
| `ctx.fx` | Effects, below. |
| `await ctx.settled()` | Resolves once every footprint and effect of this scene has ended. Await it last when a trail should fade on screen. |
| `await ctx.scratchShut(cat, el, { isOpen, dismiss, side, cycles = 2 })` | The intro's dismissal by claws, below. |
| `ctx.endInBed()` | Ask that the resident end asleep in its bed if the run finishes (owner notes for C11, C16). |
| `ctx.home()` | The bed's centre. |

After the run has ended, `resident`, `guest` and `add` throw `AbortError`, and
every pending `wait`, `animate`, `frames` and actor verb rejects with it. Let it
propagate. Every promise a verb or `ctx` helper returns is marked handled, so one
nobody awaits reports nothing at Stop; an `await` still sees the rejection.

## Actors

Both kinds have the same verbs. Every verb **claims** the cat: it resolves
`false` (or `"interrupted"`) as soon as another verb is called, `stop()` is
called, or the cat is gone. Verbs on a cat that is gone resolve `false` at
once. A verb's own animation (the startle's jump, the fade) ends with it when
another verb takes the cat.

The carrying verbs `pickUp`, `putDown` and `release` are the exception: they
do not claim the cat. They ride along with whatever verb moves it, and
`stop()` does not end them. Each item has one carrying motion at a time,
across every cat on the page: the latest `pickUp`, `putDown` or `release` on
it wins, and an earlier one still under way resolves `false`. A cat that picks
up an item another cat carries takes it off that cat.

| Verb | Resolves | Notes |
| --- | --- | --- |
| `walkTo(x, y, { speed, until })` | `true` on arrival, `false` if stopped, superseded or `until()` turned true | Straight line in 100 ms ticks (default 10 px per tick; `speed` is nominal px/s). Position, sprite and carried props hold between ticks; a delayed RAF takes one step and discards elapsed debt. Uses production direction thresholds (each axis exceeds half the distance). Ends on the `awake` frame. |
| `walkPath(points, { speed, until })` | as `walkTo` | Through `[{ x, y }, ...]` without stopping; the stride and trail carry on across points. |
| `chase(target, { speed, catchDistance = 24, until, maxMs = 6000, bounds })` | `"caught"`, `"ended"` (until), `"timeout"`, `"interrupted"` | Follows `target.x`, `target.y` (getters are fine), moving and re-aiming only on a 100 ms tick. Interruption, `until` and timeout still poll every RAF. `bounds` `{ left, top, right, bottom }` keeps the cat on screen. |
| `stop()` | — | Ends the current verb where the cat stands. |
| `hopTo(x, y, { ms = 260, rise = 18 })` | `true` on landing | Arc in the run frame facing the jump. |
| `startle({ rise = 12, ms = 240 })` | `true` | A jump on the spot. |
| `click(point, { side = "left", taps = 1, frameMs = 90 })` | `true` | Claw frames toward `side` (the side of the cat the point is on), a tap ring at `point` each tap. It does not press anything: run the control's own action yourself. |
| `scratch(side, { cycles = 3, target, frameMs = 110, onStrike })` | `true`; `false` if a strike returned `false` | Claw frames that face a surface on `side` of the cat (`top`: `upclaw`, `right`: `rightclaw`, ...). Each cycle draws claw marks on `target`'s edge facing the cat, then calls `onStrike(cycle)`. |
| `scratchElement(el, { side = "right", cycles = 2, frameMs = 110, gap = 14, speed })` | as `scratch` | Walks to `side` of `el`, then scratches it. |
| `play(frames, { frameMs = 100, repeat = 1 })` | `true` | Any sprite names in turn. |
| `awake(ms = 400)` | `true` | Sits on the `awake` frame. |
| `yawn({ frameMs = 220, settle = "awake" })`, `wash()` | `true` | |
| `sleep({ ms = Infinity })` | `true` after `ms`, `false` when woken by another verb | The two sleeping frames every 850 ms. Don't await an endless sleep. |
| `pickUp(item, { carry = "head" \| "back", hop = true })` | `true`; `false` if a later carrying call took the item | Hops the item onto a stack above the head, or onto the back (leans back from the travel direction, sways and bobs with the stride). |
| `putDown(item, x, y, { duration = 340 })` | `true`; `false` if not carried, or if a later carrying call took the item | Arc to centre `(x, y)`, a 3 px give on landing, dust. |
| `release(item)` | `true` if this cat carried it | Lets go upright where it is drawn. |
| `setSprite(name)`, `place(x, y)` | — | Show a frame; put the cat somewhere at once. |
| `x`, `y`, `facing`, `sprite`, `carried`, `el`, `removed` | — | `el` is the cat's box (`.intro-neko-actor`, `aria-hidden`, no pointer events). |

Guests only: `exit(side = "right")` walks off that edge and removes the cat;
`fadeOut(ms = 220)` fades it out in place and removes it; `remove()`.

### Footprints

A walking cat leaves the production Neko's trail: the same `fp_*` sprites,
32 × 32 CSS px, `desktop-neko-footprint` class and 3 s fade, at most 10 prints.
An actor starts its trail on its first step. Later pairs land at least 30 px
from the last pair, including through turns and between consecutive runs. The shared `getFootprintPair`
accepts the sprite centre; it compensates for desktop Neko's pointer anchor
10 px below that centre, then applies the same 12 px backward offset, 6 px
side offset, 5 px stagger and artwork offsets. The sprite is 42 × 42 CSS px.
Reduced motion lays settled prints along normal 10 px steps with this same
geometry. Options per cat: `footprints: { ttlMs, max, zIndex }`, or `false`;
legacy `scale` and `spacing` are ignored so callers cannot resize the trail. Prints
belong to the scene: a cat that leaves does not take its trail. When the scene
ends, a guest's prints that are left go with it, and the resident's fade over
the rest of their normal life.

### Carried items

The cat moves an item only through this contract and never reparents it or
writes its styles:

```
item.el                     the element (a real icon or a prop)
item.width, item.height     drawn size in px
item.x, item.y              viewport centre where it is drawn now
item.place(x, y, { rotate = 0 } = {})   draw it centred at (x, y), rotated by degrees
```

An optional `item.pose.rotate` is the angle in degrees the item lies at now;
`pickUp` turns it from there to its carried angle the short way round (missing
counts as 0). The actor sets `item.carry` (`"head"`, `"back"`, then `null`). An optional
`item.backHeight` is how far above the spine a back load rides (default its
height). A gone cat lets go of everything where it is drawn.

## The resident

`await ctx.resident()` borrows the real desktop Neko.

- **Asleep in its bed**: it sits up (the `awake` frame) for about a second,
  then is yours. When the scene ends it walks back to its bed at walking speed
  (the production Neko's own walk home) and sleeps; the bed and taskbar show a
  sleeping Neko once it is there.
- **Awake** (chasing, idle or napping): it is taken where it stands, in the
  frame it shows, and given back where it stands, chasing the pointer. It does
  not go to bed. `cat.origin` is `"asleep"` or `"awake"`.
- `ctx.endInBed()`: when the run finishes (not on Stop), an awake cat walks
  home and sleeps too.
- **Stop or any interruption**: no snapping. An awake cat resumes chasing from
  where it stands; a cat that was asleep walks home from where it stands. That
  walk is the production Neko's, so the next scene can borrow the cat again
  mid-walk, and a bed click during it turns it back to chasing, as usual.
- **A bed or taskbar click during a scene** is queued, and the scene's ending
  follows it: "Put Neko to bed" sends it home to sleep, "Wake" keeps it awake.
- Calm form: a cat that ends asleep goes straight to bed, without the walk.

## Effects (`ctx.fx`)

All are decorative (`aria-hidden`, no pointer events) and removed at the end.

| Effect | What it draws | Calm form |
| --- | --- | --- |
| `clawMarks(rect, side, { hold = 0 })` | The intro's three pixel slashes (45 px), inside `rect`'s `side` edge, drawn top to bottom in steps, held, faded (640 ms). `hold` keeps them drawn that many ms longer. | Appear already drawn, then go. |
| `tapRing({ x, y }, { count = 8, reach = 14 })` | Chips flying apart where a paw tapped. | None. |
| `dust(x, y, { count, colors, reach, angle, size, ms, drop })` | Stepped square chips thrown up and falling. `window.IntroFx.CHROME_COLORS` and `DUST_COLORS` are the intro's palettes. | None. |
| `hit(el)` | The struck-window jolt (160 ms, added on top of its own transform). | None. |
| `shake({ amplitude = 4, duration = 180 })` | A decaying rumble of the ground, in hard steps. It moves the wallpaper (a copy behind the desktop layer), `.desktop` with its icons and bed, every cat and the cats' prints. The body and every window, a game in progress included, stay still. Capped at 6 px and 400 ms. One at a time page-wide: a new shake from any event replaces a running one. Returns the wallpaper's animation. | None; returns `null`. |
| `flash({ peak = 0.25, duration = 220 })` | A white wash. Peak capped at 0.35, 400 ms. Returns `null` and draws nothing when any intro event lit one less than 350 ms ago or one is still lit, so the page never gets more than three a second. | None (`null`). |

## Dismissing a window by claws (`scratchShut`)

`await ctx.scratchShut(cat, el, { isOpen, dismiss, side, cycles })` is the
intro's alert dismissal (`operationUnsupported` in its cameos): the cat walks
at walking speed to `el`'s top edge (or `side`; without room there, the nearer
side, then the bottom), following the window if the visitor drags it; rakes it
`cycles` times with the claw frames facing it while marks appear and the
window jolts; throws chrome dust; then calls `dismiss()`, which must run the
window's own close action (for an alert, its OK button's `click()`).

Resolves `"scratched"`; `"visitor"` when `isOpen()` turns false first (the cat
stops where it is, startles and sits a moment, and `dismiss` is not called);
or `"interrupted"` when another verb took the cat. Use it only on windows the
event opened; never on a window with a game in progress.

## Calm form, verb by verb

Walks, paths and exits arrive at once (an exit fades out in place) and lay
their trail already faded (opacity 0.3, no fade animation). A chase keeps the
cat at the catch distance with no run. `hopTo` lands at once, `startle` jumps
nowhere, `pickUp` and `putDown` place the item with no hop, arc or dust. Frame
verbs (`click`, `scratch`, `play`, `yawn`, `wash`, `sleep`, `awake`) are
unchanged: they swap sprites in place.

## Example

```js
// A visitor sits by the About window, scratches it once and leaves.
window.IntroEvents.define(
  "C99",
  async (ctx) => {
    const about = document.getElementById("about-window");
    const box = about.getBoundingClientRect();
    const cat = ctx.guest({ side: "right", at: box.top + box.height / 2 });
    if (!(await cat.scratchElement(about, { side: "right", cycles: 2 }))) return;
    await cat.yawn();
    await cat.exit("right");
    await ctx.settled();
  },
  "cats",
);
```

## Round-one shims

Kept so round-one events keep playing; they go at integration. Do not use
them in new code: `ctx.cat()` (borrows the resident without the sit-up and
adds `walk` and `pose`), `cat.walk(x, y, ms)` (sets the nominal speed for
that duration and arrives on a gait tick),
`cat.pose(name)`, `ctx.guest(x, y)`, `ctx.sleepAfter()` (= `endInBed`),
`ctx.awake`, `ctx.asset(path)`.
