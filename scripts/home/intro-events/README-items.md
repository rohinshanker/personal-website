# Items: things cats knock, throw and carry

`items.js` moves real desktop icons and taskbar buttons, and decorative props,
for the intro events. A displaced icon stays the same element in the same
place in the DOM, moved only by inline `translate`, `rotate`, `scale` and
`z-index`, so click, double-click, hover, keyboard focus and the context menu
answer where it is drawn, in flight and at rest.

```js
window.IntroEvents.define("C02", async (ctx) => {
  await window.IntroEvents.load("items");
  const items = window.IntroItems(ctx);
  // ...
}, "icons");
```

Load it inside the event's run function, never at the top of a module: the
offline gallery inlines every file in this folder in name order.

`window.IntroItems(ctx)` uses only `ctx.signal`, `ctx.reduced`, `ctx.add`
and `ctx.clean`. Everything it does ends with the scene: at scene end or
abort every real element is back in its slot with exactly the inline style it
had (an element that had no `style` attribute has none again), props are
removed unless kept, dust and timers are gone.

## The item contract

Shared with the cat kit, which carries items. A carrier only ever calls
`item.place` every frame; it never reparents an item or writes its styles.

| Member | |
| --- | --- |
| `item.el` | The element: a real icon or button, or the prop. |
| `item.width`, `item.height` | Drawn size in px. |
| `item.x`, `item.y` | Viewport centre of where it is drawn now. |
| `item.place(x, y, { rotate = 0 } = {})` | Draw it centred at (x, y), turned `rotate` degrees. Takes over from any toss or tween in progress, which then resolves `null` (toss) or `false` (others), and gives up its landing claim. |

Also on every item:

| Member | |
| --- | --- |
| `item.rotate` | Degrees it is drawn turned now. |
| `item.real` | `true` for a real element, `false` for a prop. |
| `item.claim` | The `[left, right, top, bottom]` box it holds on the ground, or `null`. Set by `landing` and `toss`, cleared by `place`, `home` and `release`. |
| `item.toss(options)` | Throw it. See below. |
| `item.wobble({ ms = 360, angle = 6 })` | A shiver in place, as something coming loose. Resolves `true`; at once under reduced motion. |
| `item.flight` | The last toss's planned path (`path` x, y, angle per 1/240 s step; `steps`; `impacts`; `rest`), for probes. |

Real elements only:

| Member | |
| --- | --- |
| `item.slot` | `{ x, y }`: the centre of its home slot, measured again on resize. An item at rest is redrawn then: in its slot if it was there, otherwise where `item.x`/`item.y` say. |
| `item.home({ ms })` | A short hop back into the slot, or under reduced motion a fade out and in. With no `ms` the hop takes 0.6 ms per px of distance, within 300 to 900 ms (`IntroItems.homeMs(distance)`); a given `ms` wins. Releases it at the end. Resolves `true` once home, `false` when a carrier took it over. For the cases with no cat: reduced motion, a cat that could not come. |
| `item.release()` | Back in the slot at once with its own inline style. Safe to call twice; a later `place` or `toss` takes it again (a taskbar button is lifted out of its strip again). |

Props only:

| Member | |
| --- | --- |
| `item.remove({ ms = 0 })` | Fade out over `ms` (not under reduced motion) and take it off the page, kept or not. Resolves `true`. |

Every promise rejects with an `AbortError` when the scene ends or is aborted
while it runs; one that nobody awaits does not report an unhandled rejection.

## Making items

`items.real(element)`: a visible desktop icon or taskbar button. Asking twice
in one scene returns the same item; an element another scene holds throws.
While moved it is drawn above its neighbours (`z-index: 1` in its own
container), but `.desktop` and `.taskbar` are stacking contexts below the
window stack, so at rest a real icon sits behind open windows and behind cats.
While it is aloft (a toss or a hop home in flight, or a carry from `pickUp`
until it is put down) a decorative copy on `body` is drawn over it at the prop
layer (`z-index: 1200`: above windows, below cats). The copy follows the
element's painted pose every frame, including a ground shake and a resize; it
has no id, `data-*` or ARIA hooks, is `aria-hidden`, `inert` and takes no
pointer events. It is removed in the frame a flight ends, two frames after a
carrier's last move once the carry is put down, on `release()` and at scene
end. Fades under reduced motion draw no copy. A
carrier should hold a real icon where the cat does not cover it, for example
above its back. A taskbar button inside the scrolling strip would be
clipped by it, so it is taken out of the flow at its own spot
(`position: fixed`) and an invisible spacer holds its place until it is back.

`items.prop(source, { width, height = width, x = 0, y = 0, rotate = 0, persist = false })`:
`source` is an image path (write the full `"assets/..."` literal so the
gallery builder finds it) or a node. Decorative: `aria-hidden`, no pointer
events. It is posed before it is attached, so it never flashes at the corner.
Drawn above windows (`z-index: 1200`) and below cats. Removed at scene end
unless `persist: true`, which leaves it on the page until reload, still
decorative, moved under the windows (`z-index: 1`), and still taken into
account by later landings.

## Throwing: `item.toss(options)`

Ballistic flight under gravity with bounces off the ground (the top of the
taskbar), the side walls and, for a blast, the top of the viewport; energy
lost at every bounce; spin that slows and settles it onto a face with a lean;
a squash and pixel dust on each hard landing. The whole path is integrated
in fixed 1/240 s steps before the first frame and played back by elapsed
time, so it is identical at 60 and at 10 frames a second and repeatable for a
seed. It is aimed: the sideways speed is solved so it comes to rest exactly
on a clear landing spot.

| Option | |
| --- | --- |
| `preset` | `"knock"` (default), `"blast"` or `"drop"`. |
| `to` | A spot from `items.landing`. Without it, it lands at the free spot nearest where it would fall by itself. |
| `near` | Without `to`: the x to land near instead. |
| `away` | `{ x, y }` it was hit from: it flies away from that point. Without it, the side is random. |
| `seed` | Repeatable launch numbers, spin and dust. |
| `lift`, `spin` | Upward speed (px/s) and spin (degrees/s) instead of the preset's. A given spin is kept as is. |
| `onImpact(hit)` | Called on every touch of the ground with `{ x, y, strength, step, index }`: a place for a thud, a startled cat or a shake. `strength` is 0 to 1. The handler may take the item over (`place`, a cat's pickup) or end the scene; the flight then stops at once and draws nothing more. |

Resolves with the resting pose `{ x, y, rotate }` (rotate in (-180, 180]), or
`null` with the element left where it was when there is nowhere clear to
land, or when a carrier's `place` took it over in flight. On `null` from a
real icon at rest, leave it in its slot: never land it under a window or make
it jump upward.

| Preset | Use | Feel |
| --- | --- | --- |
| `knock` | A paw or a stray shot knocks it off its slot. | A short hop sideways, one somersault before the first touch (the intro's `tumble`), a small bounce, rests upright leaning 8 to 14°. About 1.1 s from the top of the desktop. |
| `blast` | An explosion throws it. | Fast and high, heavier than a knock (after the Minesweeper loss explosion's pieces), off the walls and the top, two or three bounces, rests on any face. About 1 s. Add the explosion sprite or flash yourself. |
| `drop` | A running cat lets go of what it carries. | A small hop, a rock forward and a skid; rests upright leaning 4 to 10°. A quarter of a second from back height. |

Under reduced motion a toss is a fade out, then a fade in upright at the same
landing spot: nothing flies, spins or bounces, no dust.

A button that starts below the ground line (in the taskbar) is given enough
lift to clear it first.

## Landing: `items.landing(item, { near = item.x })`

The free spot on the ground row nearest `near`, clear by 8 px of open windows,
desktop icons (a held icon counts at its slot), the Neko bed, other items'
claims, props in this scene and kept props, inside the viewport (375 px
phones included). Returns `{ x, y, claim }` (y is the centre for an upright
item) and reserves `claim` for the item, so the next call lands elsewhere; or
`null` when the row is full.

## Choosing icons

`items.pickIcons({ count = 1, exclude = [], seed, bed = false })`: `count`
random visible desktop icons, different from call to call unless a `seed` is
given. Never one another scene holds, one an open window overlaps, one in
`exclude` (elements or `data-app` ids), nor the Neko bed unless `bed: true`.

`items.isBed(element)`: `true` for the Neko bed's desktop icon. If an event
knocks the bed loose, the Neko must bring it back (owner's rule, 2026-12-10).

`items.bounds()`: `{ left, top, right, ground }` in viewport px; `ground` is
the line items rest on, just above the taskbar.

`items.random(seed)`: the seeded random source the library uses: `rng()` in
[0, 1), `rng.between(low, high)`, `rng.sign()`, `rng.shuffle(list)`.

`items.PRESETS` holds the numbers behind each preset.

## Example: knock an icon off, let it fall, carry it home

`carrier` stands in for the cat kit's cat: anything that walks and calls
`item.place` every frame.

```js
window.IntroEvents.define("C02", async (ctx) => {
  await window.IntroEvents.load("items");
  const items = window.IntroItems(ctx);
  const [icon] = items.pickIcons();
  if (!icon) return;
  const item = items.real(icon);
  const spot = items.landing(item);
  if (!spot) return; // Nowhere clear to fall: the icon keeps its slot.

  const carrier = await bringCat(ctx, item.slot);
  await item.wobble();
  const rest = await item.toss({
    preset: "knock",
    to: spot,
    away: { x: carrier.x, y: carrier.y },
    onImpact: ({ strength }) => strength > 0.5 && carrier.startle?.(),
  });
  if (!rest) return;

  // Carry it home on the cat's back, one place() per frame.
  await carrier.walkTo(rest.x, rest.y + 20);
  await carrier.walkTo(item.slot.x, item.slot.y + 30, {
    onFrame: (cat) => item.place(cat.x, cat.y - 46),
  });
  // Settle it into the slot and give it back exactly as it was.
  await item.home({ ms: 160 });
}, "icons");
```

With no cat (reduced motion, or a cat that could not come), `await item.home()`
after the toss brings it back on its own.
