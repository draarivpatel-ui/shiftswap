# ShiftSwap

**Live demo** [https://aariv.xyz/shiftswap/](https://aariv.xyz/shiftswap/)

Open the demo and press **Run 30s Judge Demo**. One click judges two real trades against the four rules, ten seconds per phase, and shows the verdict, the deciding rule and the measured value above the fold. The demo runs on a copy of the sample week, so your own board is never changed.

[![The judge demo rejecting a trade that breaks the rest gap rule](docs/judge-demo.png)](docs/judge-demo.png)

| Judge demo finished | A rejected trade in the swap desk |
| --- | --- |
| [![Judge demo proof summary](docs/judge-proof.png)](docs/judge-proof.png) | [![Failed rule explanation](assets/screenshots/02-rule-failure.png)](assets/screenshots/02-rule-failure.png) |

ShiftSwap is an offline, printable, phone-free shift-swap board for small retail and food teams that do not use scheduling software.

Built Nov 2026 for LaunchPad Hacks.

## What it does

A manager can publish shifts for a week with a day, start time, end time, role, headcount and initial assignees. Staff use the board to propose a direct one-for-one trade between two assigned shifts. Before anything changes, ShiftSwap evaluates both workers against four named hard constraints. A passing trade can be accepted and republished. A failing trade stays unpublished and the interface names the exact rule, worker, measured value and threshold behind the rejection.

The accepted week is revisioned and turned into a clean print payload. The print view hides the screen controls and produces a black-and-white board that can be posted in the shop.

## Rule table

| Code | Rule | Threshold | What a rejection explains |
| --- | --- | --- | --- |
| R1 | Rest gap | 10 hours minimum | The worker, the adjacent shifts and the measured gap |
| R2 | Weekly hours | 40 hours maximum | The worker, total scheduled hours after the trade and the ceiling |
| R3 | Role match | Exact approved role | The worker and each assigned role they are not approved for |
| R4 | Double booking | 0 overlapping minutes | The worker, the overlapping shifts and the overlap size |

Every rule is visible in the product's policy panel. The same policy object is used by the browser interface, the print payload and the Node tests.

## Run it

No package install is needed. There are no runtime dependencies.

```sh
node scripts/serve.mjs
```

Then open the printed local URL. Any static file server can serve the same directory. The app also registers a small service worker when served over HTTP, so the shell can load again without a network after the first visit. Board data stays in local storage on the same browser.

## Judge demo in 30 seconds

The first screen states the problem in one sentence and offers **Run 30s Judge Demo**. Pressing it plays three phases of ten seconds each on the same validation engine the swap desk uses.

1. A trade that breaks the rest gap is rejected. The panel names R1, the worker and the measured gap against the threshold.
2. A trade that passes all four rules is accepted for both workers, with each worker's scheduled hours against the weekly ceiling.
3. The accepted week is republished as a new revision, and the panel lists who takes which shift.

The two shifts in the trade are tagged on the week board while each phase plays. The script lives in `js/judge.js`, is computed on a copy of the sample week and is covered by the Node tests, so a change to the rules changes the demo rather than breaking it. Driving the board yourself stops the demo, and a second click on the button stops it early.

## Test it

Requires Node 22 or newer.

```sh
npm test
```

Current suite result is 54 test cases with 210 deterministic assertion statements. Coverage includes pass, fail and boundary cases for each constraint, trade validation, malformed input, schedule diff application, republishing, print payload generation, new-shift publication and the script behind the 30-second judge demo.

## Screenshots and video

The screenshots below are real 1440 by 900 headless-Chrome captures produced by `npm run shots`. The same command writes the judge demo screenshots in `docs/` and the 1200 by 630 social card `docs/og-preview.png`, which is assembled from a real capture of the demo and reads its figures from the judge script.

[![Weekly board](assets/screenshots/01-week-board.png)](assets/screenshots/01-week-board.png)

[![Failed rule explanation](assets/screenshots/02-rule-failure.png)](assets/screenshots/02-rule-failure.png)

[![Republished board](assets/screenshots/03-republished-board.png)](assets/screenshots/03-republished-board.png)

[Watch the narrated demo video](video/demo.mp4). It was recorded from the real local app.

## Honest limits

- Trades are direct one-for-one exchanges between two assigned shifts. There is no open-shift pickup workflow yet.
- There are no payroll or export integrations. The printable board is an operational schedule, not payroll evidence.
- The policy thresholds are fixed in the shipped policy object. A real workplace would need review before relying on them as labor-law compliance.
- Data is local to one browser. There is no multi-user concurrency, account system, audit log or manager approval identity.
- Staff names and shifts in the seed week are fictional sample data. The prototype does not yet include a roster editor.
- The board validates the rules shown in the policy panel. It does not infer overtime, minor-work restrictions, sick leave, breaks or union rules.
- A week holds one local schedule. There is no multi-location or multi-week comparison view.

## Project structure

| Path | Purpose |
| --- | --- |
| `index.html` | Static app shell |
| `styles.css` | Screen and print design |
| `js/core.js` | Board model, validation rules, diffs, republishing and print payload |
| `js/app.js` | Browser interface and local persistence |
| `js/judge.js` | The three-phase script behind the 30-second judge demo |
| `tests/` | Node test suite |
| `scripts/serve.mjs` | Dependency-free local static server |
| `scripts/capture-screenshots.mjs` | Headless-Chrome screenshot and social card capture |
| `scripts/browser.mjs` | Shared headless Chrome harness for screenshots and browser checks |
| `scripts/verify-judge-demo.mjs` | Real-browser check of the judge demo (`npm run verify:judge`) |
| `docs/` | Judge demo screenshots and the 1200 by 630 social card |
| `scripts/verify-demo-steps.mjs` | Real-browser replay check for the demo steps |
| `assets/fonts/` | Self-hosted IBM Plex fonts under the SIL Open Font License |
| `video/` | Narration script, recording steps and finished demo video |
| `DEVPOST.md`, `DEVPOST_SUBMISSION.md` | Paste-ready submission copy |

## AI disclosure

AI assistance was used for implementation, debugging, test design, documentation and demo-production scripting during the hackathon window. The validation behavior was checked by the deterministic Node test suite, and the screenshots and video were captured from the running local app. The demo narration was synthesized locally. No AI output is accepted by the app as scheduling authority; accepted trades come only from the deterministic rules in `js/core.js`.
