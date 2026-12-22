# Random-Event Frequency

- Purpose: Preserve how often random events fire, how repeats are spaced, and which triggers are exempt.
- Scope: The scheduler in `scripts/home/events/runtime.js`: trigger odds, click counters, quiet checks, the saved draw memory, cooldowns, the Start press, and the exemptions.
- Last verified: 2026-12-21

## One trigger, one roll

A trigger reaches `triggerRandomEvents`. It stops when Home is not activated, the Administrator pause is on, an event holds the gameplay lock, or the 7.5 s global cooldown is running. Otherwise every registered event that passes its own `canTrigger` and its kind limit (one interactive, two non-interactive; a limit that has stayed full for 30 s admits one more) is eligible, and the trigger makes one roll at its odds. A hit picks one event, starts the cooldown, and shows the event 0–2 s later if the gameplay lock is still free and `canTrigger` still holds.

| Trigger | Odds |
| --- | --- |
| Window open, window close | 15% |
| Start button | 25% |
| Window drag | 18% |
| Carousel step | 5% |
| New-tab link | 35% |
| File download | 65% |
| Page reload | 50% |
| Calendar open | 30% |
| Game win | 80% |
| Game loss | 30% |
| Failed action | 10% |
| Click check (desktop and each game) | 50%, 70%, then 90% |
| Two quiet minutes with an app window active | 60% |
| Four quiet minutes with no app window active | 40% |
| Neko-awake clock (intro events that use the resident Neko) | 24% |

Neko awake adds 7.5 points to every roll. Outside Promo random mode no click check reaches 100%: the browser suite pins `Math.random` to 0.999999 to keep events out of unrelated specs.

## Click counters

- Five counters: the desktop (14 clicks), Minesweeper (18), Solitaire (22), Sudoku (22) and Snake (22). A trusted click inside a game window counts for that game only; every other click counts for the desktop.
- Not counted: Administrator windows and clicks inside any `.random-event-window`. A click an event claims through `registerRandomEventClickSource` counts only as that event decides; the Lancer and Brand Burns fights pass on part of their presses to the desktop counter.
- A counter rolls when it reaches its pace, and every roll starts its count again. A miss raises the odds of that counter's next check by 20 points, twice at most.
- A check that comes due while a gate above is closed is not spent. One check is made on the first click after the gate opens, however many clicks the wait collected.
- Any event that starts the cooldown returns every counter and its odds to the start.

## Quiet checks

- Quiet means no trusted press, key or scroll anywhere on the page. A press inside an Administrator window is not input.
- An app window is active from the moment it is opened or pressed. Two quiet minutes then make that app's check, and it repeats every two minutes while the quiet lasts.
- With no app window active, four quiet minutes make the desktop's check, repeating every four. While an app's check is running the desktop's is not made, so one quiet spell never rolls twice at the same moment.
- A press outside the window, a press on an event window or closing the window ends the app's check until the window is pressed again. The page losing focus ends it too; when focus returns, the window manager activates the same window again and its two-minute wait starts afresh. The Administrator window never has one.
- Neither check is made in a hidden tab.

## Repeats

- `localStorage["personalSiteRandomEventDrawsV1"]` holds `{ draws, recent }`: how often each event has shown, and the twenty most recently shown events, each listed once, oldest first.
- A hit picks among the eligible events outside their two-minute lockdown. It prefers those not in `recent`, then those shown the fewest times, and chooses among the rest by weight. Every event therefore shows once before one repeats, across visits.
- An event is recorded at the moment it runs, never when it is only scheduled. Its count rises to at least the highest count, so a new or long-ineligible event joins the current round instead of owing the earlier ones.
- Promo random mode picks by its own compact-window weights among every eligible event outside its lockdown; the memory does not steer it. What it shows is still recorded.
- Stored data is read once per page. Malformed data is dropped, and blocked storage keeps the memory for the page only.

## Intro-event clock

While Neko is awake, a clock in `scripts/home/intro-events/registry.js` makes the Neko-awake check every 38–67 s. It goes through the scheduler like any trigger, and only the intro events that use the resident Neko answer it.

## Exemptions

- Start closes every open window. Those closes make no rolls: Start's own roll is the only one for the press.
- The Neko Stream prompt is forced on Start. It skips the roll, the cooldown and the kind limits, is not recorded, and does not restart the counters.
- Feliz Jueves is a fallback, not a scheduled event: once each Thursday, a calendar open or game win that draws nothing shows it. It starts the cooldown and restarts the counters.
- The Minesweeper loss explosion has its own 33% draw and never reaches the scheduler.
- The intro event C26 (soot out of a desktop icon) has its own 5% draw each time a closed app is opened from its desktop icon, and never reaches the scheduler. The cooldown, the lockdown, the memory, the counters and the kind limits neither hold it nor are started by it. Only the pause on natural events, a hidden tab and another intro scene already playing hold it.
- Administrator runs call an event directly, and Administrator Random picks uniformly outside the lockdown. Neither is recorded.

## Changing the rules

`runtime.js` is not an input of the published game build, so a change here bumps only its cache token in `home.html` and `index.html`. The Sudoku and Snake paces live in `runtime.js` for that reason; Minesweeper's and Solitaire's stay in their game scripts, which are build inputs.

## Verification

```sh
node --test tests/random-event-frequency.test.mjs tests/random-event-cooldown.test.mjs
npx playwright test --project=ui tests/ui/random-event-frequency.spec.mjs
```

The Node file runs the real `core/util.js`, `core/activity.js` and `events/runtime.js` against a hand clock and a queue of rolls; a roll the test did not queue fails it. The browser file makes real clicks in the real page and reloads it to prove the memory is saved. Both were checked by breaking one rule at a time and confirming a test failed.

The quiet checks run in the Node file on the hand clock, and in the browser file on an installed clock with real keys, scrolling and presses.
