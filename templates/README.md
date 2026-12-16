# FW design pipeline template -- how to use it

`fw-design-pipeline.json` is a ready-to-restore Fieldboard workspace for an FPGA/FW
element program: requirements through hardware verification. It carries one project,
two boards, 30 sized cards, five block roll-up epics, five milestones, two board
templates and eight card templates. The quote it produces (133.5-234.4 IED at the
default nominal 1.0 FTE) is a starting point, not a commitment.

## Load it

Restore **replaces the whole workspace**. Before restoring:

1. In Fieldboard's sidebar, download a backup of anything you already have
   ("Download backup"), or open Fieldboard in a fresh browser profile.
2. Sidebar -> **Restore JSON backup** -> pick `fw-design-pipeline.json`.
3. Check the storage indicator says "Saved".

The single project auto-selects; the engineering board is the default view.

## The two boards

| Board | Audience | What it is |
|---|---|---|
| FW design pipeline | Engineering team | The stage ladder: nine columns from Requirements to Done, grouped by label (spec / design / verification / lab / process). |
| Program overview (stakeholders) | Project manager | Planned / In progress / Needs your decision / Delivered. Its five cards ARE the block roll-up epics, in plain language. |

The roll-up epics live on the PM board and the engineering cards hang off them via
the Epic/parent field. Do NOT duplicate a roll-up card on the engineering board:
project totals count every board, and a duplicate doubles the estimate.

## How cards move

A card's column answers "what stage is this work in right now". Drag it right when
the work actually moves, never when it is merely planned.

```
Requirements & scoping      answer the 2 scoping cards -> Done
        |                   (this sets spec maturity + verification bar)
Spec & architecture         freeze the 3 spec cards -> Done   [milestone: Spec freeze]
        |
Design (RTL / FW)           one card per module; the module's testbench is INSIDE
        |                   its estimate (verification share), so a design card
        |                   moves right when code + TB are done
Verification (sim)          the 3 system-level TB cards (conformance, CDC,
        |                   full-system regression)
Integration & synthesis     top level, pinout, timing closure -> Done
        |                                                           [milestone: Timing closed]
Bring-up (bench)            the one bring-up card                     [milestone: First bit]
        |
HW verification             register tests, SNR/ENOB, eye scan,
        |                   field update, environmental               [milestone: HW sign-off]
Release -> Done             release card                              [milestone: Release]
```

Rules that make the board honest:

- **Finished work goes all the way to Done.** A dependent card's "Waiting on:"
  badge clears only when its blocker reaches a done column, so freezing a spec
  card and dragging it to Done is what visibly unblocks the design cards behind it.
- **Unstarted work stays where it is.** The Blocked-by links paint the "Waiting on:"
  badge; the badge says the card cannot start, its column position says where it
  will live when it does.
- **WIP limits are real.** Design caps at 4 (plus a 14-day aging badge), sim
  verification at 3, bring-up at 2, HW verification at 3, Release at 1. Hitting a
  cap means finish something before starting something.
- **Blocked means blocked.** Tick "Blocked" with a reason (spec gap, lab access,
  waiting on a bitstream). The Filter blocked control is your standup agenda.

## What NOT to do

- **Do not drag cards to meet a milestone.** Milestones are dates with a capacity
  verdict (Fits / At risk / Does not fit) in the Milestones overview. An At-risk
  verdict is fixed by scope or capacity, not by moving cards right.
- **Do not work the PM board daily.** Its roll-ups show children progress
  automatically as engineers move cards on the engineering board. Move a roll-up
  Planned -> In progress -> Delivered only when the whole block starts/finishes,
  and park anything stuck on a business call (spec sign-off, lab budget, scope
  cut) in Needs your decision.
- **Do not assign sprints before scoping.** The template leaves sprints empty on
  purpose. Answer the two Requirements cards first, then assign sprints in the
  Sprints view, which flags over-capacity loads.

## The rhythm

- **Weekly, engineering board:** Filter blocked, amber/red WIP badges, aging
  cards. Those views are the whole management loop.
- **Per milestone, PM board + Milestones overview:** do the dated outcomes still
  fit? Answer or re-date anything in Needs your decision.
- **On finishing any card:** enter Actual IED and Log calibration (with the missed
  factor). After roughly 10 finished cards, the planning summary proposes measured
  per-subcategory factors from your own history; accept one only when the median
  supports it.

## First-week checklist

1. Rename the project to your element; edit the two scoping cards' descriptions.
2. Answer the six scoping questions; set the program type and spec maturity in
   Effort & planning; record the assumptions.
3. Resize estimates to your scope: every card already carries a catalog-based IED
   estimate (category, subcategory, named factor presets) -- adjust sizes, factors
   and the Lab access factor to your reality.
4. Decide the verification bar; it sets the verification factor on module cards.
5. Assign sprints in the Sprints view; check no sprint reads Over capacity.
6. Delete the cards that do not apply to your program (deleting a card removes it
   from every dependent's blocker list automatically).

## Regenerating and testing the template

- `bun scripts/make-fw-template.ts` rebuilds `fw-design-pipeline.json` from
  `scripts/make-fw-template.ts` (milestone dates are relative to the run day).
- `bun test tests/fw-template.test.ts` validates the JSON through the app's own
  workspace validator and checks the quote is clean (every card sized, no
  architecture gaps).
- `bun test tests/fw-template-browser.test.ts` restores the template into the
  delivered `dist/fieldboard.html` in headless Chromium through the real restore
  path and asserts both boards render (needs `CHROMIUM_PATH` pointing at a
  Chromium binary).