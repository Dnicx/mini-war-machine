# Buffs — design decisions

Toggleable buffs from abilities/stratagems, shown on unit and weapon stats in
Play mode. Decisions agreed before implementation; update this file when one
changes.

## Scope

- Manual on/off during play. No board or tokens.
- Buff types:
  - **Characteristic**: improve / worsen / set.
    Unit: M, T, Sv, Inv. Save, FNP, W, Ld, OC. Weapon: Range, A, BS/WS, S,
    AP, D.
  - **Roll modifier** ±1: Hit, Wound, Damage, Advance, Charge.
    Net modifier on one roll is capped at ±1 (also in 11th edition).
  - **Re-roll**: same rolls. No label = re-roll all; a label marks special
    cases (e.g. "1s").
  - **Granted weapon keyword** (e.g. Lethal Hits).
- Out of scope for now: other defensive buffs (e.g. -1 Damage, cover),
  critical thresholds, action permissions (those stay in notes).
- Effects may carry a free-text **condition** (e.g. "target within 9″").

## Definition (Planner)

- Stored per roster on the ability's `PhasePlan.buffs` (`BuffDefinition[]` in
  `src/types/roster.ts`). An ability can have several buffs, each activated
  on its own (e.g. Parasitic Biomorphology: always-on +1 S, +1 A earned
  mid-game).
- `target`: `self` (source unit incl. attached characters) / `pick` / `army`.
  Defaults: unit ability → self, stratagem → pick, army/detachment → army.
- Optional unit keyword filter (any match) for eligibility, e.g. Enduring
  Vengeance → Dreadnought.
- One or more **options**; more than one = pick-one ability (Combat Doctrines).
  Each option has one or more **effects**.
- Weapon effects have a **scope**: all / ranged / melee, optional with/without
  keyword lists. A list matches if any entry matches, case-insensitive prefix
  ("Melta" matches "Melta 2"). Scope checks the weapon's original keywords
  only.
- Optional **model only** flag per effect (e.g. Seeker of the Unfound: the
  character's own OC/Ld). Off by default, so a character's buff applies to the
  whole attached unit. Unit stats apply to that model's tiles only. A weapon
  row carried only by that model shows it as a normal buff; a row shared with
  other models shows it as conditional ("<model> only").
- UI: every Planner section (army, common, unit, core and detachment
  stratagems, custom stratagems) gets a row under the notes: `+ Add buff`, or
  the buff summary once defined. Tapping opens a shared bottom-sheet editor.

## Activation (Play)

- Buff icon (`ArrowUp` placeholder, configurable as `buff` in
  `ui.config.json`; not ⚡, which is the Charge phase icon) at the bottom of
  the card's right-hand strip, in Phase, Stratagems and Unit views; only on
  abilities with a buff defined. Boxed in an accent outline so it reads as a
  button; filled accent when active anywhere (matched by
  ability name). Below, "⚡" means this button.
- The activation sheet only opens when there is a choice to make (which
  buff, which option, which units); otherwise the buff applies at once.
- An ability with several buffs asks which one on ⚡.
- Tapping ⚡ on an active buff adds another instance. Removal is only from the
  panel.
- Pick-one: choose the option first, then the unit (same sheet, two steps).
- `self`: applies directly if one unit has that name, otherwise picker limited
  to those units. From unit detail it applies to that unit directly.
- `pick`: multi-select picker. Eligibility comes from the buff's unit
  keyword filter and the stratagem's target keywords; ineligible units are
  greyed out but still tappable. "Select all eligible" button. Falls back to
  all units when the target cannot be parsed.
- `army`: same picker, opened with every eligible unit preselected (not
  auto-applied, until the eligibility logic is trusted).
- Picker reuses the focus sheet's look but lists every unit separately,
  duplicates labelled `#1`, `#2`.

## Active buffs bar and panel

- Thin bar above the tab bar: `↑ 3 active · names…`. Hidden when nothing is
  active. Tap (no drag) opens the panel.
- Panel: flat list, newest first. Row: thumbnail of the source unit (unit
  abilities only; placeholder when it has no picture), name (+ option),
  target units (first 3 then "+N more", or "All units" when every unit is
  covered), auto summary + planner note, ✕ to discard. No "Clear all" for now.
- Persistence: one store tagged with the roster id. Survives exit/reload;
  cleared when a different roster is loaded or the roster is updated.

## Display

- Colors are per theme: `buff-up`, `buff-down`, `buff-cond`.
- Characteristic: new value in up/down color, original in brackets:
  `WS 2+ (3+)`. Set values display the same way. Equal improve and worsen
  cancel out to the plain base value.
- Roll modifier and re-roll appear in tinted chips on a second line inside
  the related tile, at fixed slots: modifier left, re-roll right.
  Hit → BS/WS, Wound → S, Damage → D, Advance → M (advancing is part of
  movement). Charge is not a characteristic, so it has its own pill (see
  below).
- Hit chips also show on Torrent weapons (no BS); kept on purpose, it causes
  no confusion.
- Weapon-scoped buffs show on every matching weapon.
- Granted keyword: extra pill in up color.
- Conditional effects are not added to the shown value. The value gets an
  amber underline (conditional pill: dashed outline); tapping shows a
  balloon listing each condition, amount and source.
- Unit list line (`UnitStatBlock`): only the modified value in up/down color.
  No brackets, chips, badges or conditionals.
- Unit detail model and weapon tiles: full display as above. A model-only
  buff on a block or weapon row shared with other models shows as
  conditional ("X only"). Attached leaders take their host unit's buffs.

## Invulnerable save, Feel No Pain and Charge

- Data: invulnerable save is the model's `InSv` characteristic. Feel No Pain
  is not a characteristic; `Model.feelNoPain` is read from a rule named
  "Feel No Pain X+" on the unit or model (best value wins; a bare "Feel No
  Pain" rule gives none). Rosters saved before the field are migrated on load.
- Both are buffable unit characteristics ("Inv. Save", "FNP"; lower is
  better). For these two the editor's "Set to" reads "Gain" and keeps the
  better of base and gained value, since a model uses only its best
  invulnerable save / Feel No Pain. Improve/worsen on a missing one does
  nothing.
- Display: a row of pills under the model tiles, one tile column wide, fixed
  slots: invulnerable save (shield) left, Charge (Zap, same chips as other
  tiles) middle, Feel No Pain (HeartPulse) right. A slot shows only with a
  value or a buff; a buffed pill is tinted, a conditional one has an amber
  bottom border that opens the balloon. Gaining one from none counts as up.
  Unit list line: "Inv. Save … FNP …", each distinct value across the unit's
  models, recolored when buffed.
## Why some things work the way they do

- **Active buffs are snapshots.** An activation copies the option's effects,
  because Play mode ability ids differ from the Planner's. Editing a buff in
  the Planner mid-game does not change buffs already active; re-activate.
- **A buff is stored against the unit it was applied to at activation**
  (the bodyguard for an attached leader). Attaching or moving a leader
  afterwards does not move the buff.
- **Feel No Pain is a stored model field** read by the parsers, not looked
  up from rules at display time, so stat math, model merging and display
  treat it like any other stat. Saved rosters are migrated on load.
- **Conditional values are underlined, not dotted** (dotted was hard to see
  on single digits). Pills use a bottom border so it also shows under the
  Charge icon, which has no value.

## Open questions

1. **Save roll type.** Agreed there should be one (re-roll saves). Open: only
   re-roll, or ±1 to save rolls too; whether a save modifier also applies to
   invulnerable saves (rules need checking); and where it shows (SV tile
   chips, the invulnerable save pill, or both).
2. **Final buff icon.** `ArrowUp` is a placeholder (Sparkles read as "AI").
   Option raised: change the Charge phase icon so ⚡ can mean "buff".
3. **Buffs and attachment changes.** Should an active buff follow its units
   when a leader is attached or moved after activation (see above)?
4. **Editing a buff mid-game.** Should active snapshots refresh from the
   Planner, or is re-activating enough?
5. **Conditional Feel No Pain / invulnerable saves in ability text** (e.g.
   Norn Emissary's 4+ only against mortal wounds) are not read from the
   roster; they need a Planner buff with a condition. Worth detecting?
6. **"Clear all" in the active buffs panel.** Left out for now.
7. **Army target auto-apply.** Army buffs open the picker with eligible
   units preselected until the eligibility logic is trusted.
8. **Rule assumptions not yet checked against the 11th edition rules:** a set
   value applies before modifiers; a model uses only its best Feel No Pain /
   invulnerable save; ±1 cap on the net roll modifier.

Not buff-related, noticed along the way: at 360px the Planner scrolls
sideways slightly because of a stratagem card's CP badge.

## Code

- State: `BuffContext` provided by `PlayDashboard`; cards outside the provider
  show no ⚡ button.
- Stat math and target resolution are pure, unit-tested functions in
  `src/lib/`.
