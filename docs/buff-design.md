# Buffs — design decisions

Toggleable buffs from abilities/stratagems, shown on unit and weapon stats in
Play mode. Decisions agreed before implementation; update this file when one
changes.

## Scope

- Manual on/off during play. No board or tokens.
- Buff types:
  - **Characteristic**: improve / worsen / set.
    Unit: M, T, Sv, W, Ld, OC. Weapon: Range, A, BS/WS, S, AP, D.
  - **Roll modifier** ±1: Hit, Wound, Damage, Advance, Charge.
    Net modifier on one roll is capped at ±1 (also in 11th edition).
  - **Re-roll**: same rolls. No label = re-roll all; a label marks special
    cases (e.g. "1s").
  - **Granted weapon keyword** (e.g. Lethal Hits).
- Out of scope for now: defensive buffs, critical thresholds, action
  permissions (those stay in notes).
- Effects may carry a free-text **condition** (e.g. "target within 9″").

## Definition (Planner)

- Stored per roster on the ability's `PhasePlan.buff` (`BuffDefinition` in
  `src/types/roster.ts`).
- `target`: `self` (source unit incl. attached characters) / `pick` / `army`.
  Defaults: unit ability → self, stratagem → pick, army/detachment → army.
- One or more **options**; more than one = pick-one ability (Combat Doctrines).
  Each option has one or more **effects**.
- Weapon effects have a **scope**: all / ranged / melee, optional with/without
  keyword. Scope checks the weapon's original keywords only.
- UI: every Planner section (army, common, unit, core and detachment
  stratagems, custom stratagems) gets a row under the notes: `+ Add buff`, or
  the buff summary once defined. Tapping opens a shared bottom-sheet editor.

## Activation (Play)

- ⚡ icon at the bottom of the card's right-hand strip, in Phase, Stratagems
  and Unit views; only on abilities with a buff defined. Dim when inactive,
  accent when active anywhere.
- Tapping ⚡ on an active buff adds another instance. Removal is only from the
  panel.
- Pick-one: choose the option first, then the unit (same sheet, two steps).
- `self`: applies directly if one unit has that name, otherwise picker limited
  to those units. From unit detail it applies to that unit directly.
- `pick`: picker filtered by the stratagem's target keywords; non-matching
  units are shown dimmed but still tappable. Falls back to all units when the
  target cannot be parsed.
- Picker reuses the focus sheet's look but lists every unit separately,
  duplicates labelled `#1`, `#2`.

## Active buffs bar and panel

- Thin bar above the tab bar: `⚡ 3 · names…`. Hidden when nothing is active.
  Tap (no drag) opens the panel.
- Panel: flat list, newest first. Row: name (+ option), target unit or
  "Army", auto summary + planner note, ✕ to discard. No "Clear all" for now.
- Persistence: one store tagged with the roster id. Survives exit/reload;
  cleared when a different roster is loaded or the roster is updated.

## Display

- Colors are per theme: `buff-up`, `buff-down`, `buff-cond`.
- Characteristic: new value in up/down color, original in brackets:
  `WS 2+ (3+)`. Set values display the same way. Equal improve and worsen
  cancel out to the plain base value.
- Roll modifier and re-roll appear in tinted chips on a second line inside
  the related tile, at fixed slots: modifier left, re-roll right.
  Hit → BS/WS, Wound → S, Damage → D, Advance/Charge → M.
- Weapon-scoped buffs show on every matching weapon.
- Granted keyword: extra pill in up color.
- Conditional effects are not added to the shown value. The value gets an
  amber dotted underline (conditional pill: dashed outline); tapping shows a
  balloon listing each condition, amount and source.
- Unit list line (`UnitStatBlock`): only the modified value in up/down color.
  No brackets, chips, badges or conditionals.
- Unit detail model and weapon tiles: full display as above.

## Code

- State: `BuffContext` provided by `PlayDashboard`; cards outside the provider
  show no ⚡ button.
- Stat math and target resolution are pure, unit-tested functions in
  `src/lib/`.
