export type Phase = 'Start of Game' | 'Start of Battle Round' | 'Command' | 'Movement' | 'Shooting' | 'Charge' | 'Fight'
export type Timing = 'start' | 'beforeTarget' | 'afterTargeted' | 'beforeExecution' | 'execution' | 'afterExecution' | 'end'
export type TurnOwner = 'yours' | 'opponent' | 'either'

export interface Ability {
  id: string
  name: string
  description: string
  sourceUnit?: string
  autoDetectedPhases?: Phase[]
  autoDetectedTiming?: Timing
  autoDetectedTurnOwner?: TurnOwner
  turnOwner?: TurnOwner
  oncePerBattle?: boolean
  oncePerBattleRound?: boolean
  phases?: Phase[]
  timing?: Timing
  notes?: string
  // Custom stratagems set this so they group/display like stratagems (purple
  // + CP badge). Real stratagems still carry their own required cpCost below.
  cpCost?: string
  // Planner-defined buffs; saved in PhasePlan.buffs (custom stratagems keep
  // them on the stored Ability itself).
  buffs?: BuffDefinition[]
}

export interface Stratagem extends Ability {
  cpCost: string
  type: string
  subtype: string
  lore?: string
  when: string
  target?: string
  effect: string
  restrictions?: string
  enabled?: boolean
  autoDetectedTurnOwner?: TurnOwner
  turnOwner?: TurnOwner
}

export interface Rule {
  id: string
  name: string
  description: string
  sourceUnit?: string
}

export interface Keyword {
  id: string
  name: string
  sourceUnit?: string
}

export interface Weapon {
  name: string
  // How many of this weapon the owning model group carries in total (the
  // export's wargear count). Optional: rosters parsed before this field
  // existed fall back to the model count.
  count?: number
  range: string
  attacks: string
  damage: string
  ap: string
  bs: string
  s: string
  keywords: string[]
}

export interface Model {
  id: string
  name: string
  count: number
  movement: string
  toughness: string
  wounds: string
  save: string
  invulnerableSave: string
  // Best "X+" from a "Feel No Pain X+" rule, '-' when none (see lib/feelNoPain).
  feelNoPain: string
  leadership: string
  objectiveControl: string
  weapons: Weapon[]
  rules: Rule[]
}

export interface Unit {
  id: string
  name: string
  points: number
  abilities: Ability[]
  rules: Rule[]
  keywords: Keyword[]
  models: Model[]
  // Set from the export's outgoing association: which unit this character is
  // attached to and in what role ("Leading" / "Supporting"). Absent for units
  // the file left unattached, and for .ros imports.
  attachment?: { hostUnitId: string; role: string }
}

export interface Roster {
  id: string
  name: string
  faction: string
  // 11th edition armies can contain more than one detachment
  detachments: string[]
  points: number
  units: Unit[]
  armyAbilities: Ability[]
}

export interface RosterMeta {
  id: string
  name: string
  faction: string
  detachments: string[]
  points: number
  lastUsed: number
}

// --- Buffs (see docs/buff-design.md) ---

// Model characteristics a buff can change (keys of Model).
export type BuffUnitStat =
  | 'movement' | 'toughness' | 'save' | 'wounds' | 'leadership' | 'objectiveControl'
  | 'invulnerableSave' | 'feelNoPain'
// Weapon characteristics a buff can change (keys of Weapon).
export type BuffWeaponStat = 'range' | 'attacks' | 'bs' | 's' | 'ap' | 'damage'
// hit/wound/damage are weapon rolls; advance/charge are unit rolls.
export type BuffRoll = 'hit' | 'wound' | 'damage' | 'advance' | 'charge'
// self = the source unit (with attached characters); pick = choose units
// when activating; army = picker opens with every eligible unit preselected
// (not auto-applied, so a wrong eligibility match can be corrected).
export type BuffTarget = 'self' | 'pick' | 'army'

// Which weapons a weapon effect applies to. Keyword lists match if any entry
// matches (case-insensitive prefix, so "Melta" matches "Melta 2"). Checks use
// the weapon's original keywords only; keywords granted by buffs never count.
export interface BuffWeaponScope {
  weapons: 'all' | 'ranged' | 'melee'
  withKeywords?: string[]
  withoutKeywords?: string[]
}

interface BuffEffectBase {
  // Free text, e.g. "target within 9″". A conditional effect is not added to
  // the shown value; it is only hinted at and listed in a balloon.
  condition?: string
  // Applies to the source model only (e.g. a character's own OC), not the
  // whole attached unit. On a weapon row shared with other models it is
  // shown as conditional, since the merged row cannot be split.
  modelOnly?: boolean
}

// improve/worsen move the stat by `amount` in its better/worse direction
// (lower is better for Sv, Ld, BS and AP). set replaces it with `setTo`.
interface BuffStatChange {
  change: 'improve' | 'worsen' | 'set'
  amount?: number
  setTo?: string
}

export type BuffEffect =
  | (BuffEffectBase & BuffStatChange & { kind: 'unitStat', stat: BuffUnitStat })
  | (BuffEffectBase & BuffStatChange & {
      kind: 'weaponStat', stat: BuffWeaponStat, scope: BuffWeaponScope
    })
  // scope is used for weapon rolls (hit/wound/damage) only.
  | (BuffEffectBase & { kind: 'roll', roll: BuffRoll, amount: 1 | -1, scope?: BuffWeaponScope })
  // No `only` means re-roll all; otherwise a label such as "1s".
  | (BuffEffectBase & { kind: 'reroll', roll: BuffRoll, only?: string, scope?: BuffWeaponScope })
  | (BuffEffectBase & { kind: 'keyword', keyword: string, scope: BuffWeaponScope })

// One choice of a buff. Most buffs have a single unnamed option; pick-one
// abilities (e.g. Combat Doctrines) have several, chosen on activation.
export interface BuffOption {
  id: string
  name: string
  effects: BuffEffect[]
}

export interface BuffDefinition {
  id: string
  // Tells several buffs of one ability apart when activating; may be empty
  // when the ability has a single buff.
  name: string
  target: BuffTarget
  // Unit keywords that make a unit eligible (any match); empty = all units.
  // Ineligible units stay selectable in the picker, only greyed out.
  unitKeywords?: string[]
  options: BuffOption[]
}

export interface PhasePlan {
  abilityId: string
  phases: Phase[]
  timing: Timing
  notes: string
  turnOwner?: TurnOwner
  enabled?: boolean
  // User-defined buffs this ability/stratagem gives, each activated on its
  // own (e.g. an always-on +1 S and a +1 A earned mid-game).
  buffs?: BuffDefinition[]
}

export interface Plan {
  rosterId: string
  phasePlans: PhasePlan[]
  customStratagems: Ability[]
  // Legacy field: detachments now come from the roster itself
  selectedDetachment?: string
  corePhasePlans?: (PhasePlan & { enabled?: boolean })[]
  detachmentPhasePlans?: PhasePlan[]
  // leaderUnitId → hostUnitId; a leader can only attach to one unit
  attachments?: Record<string, string>
}

// One activation of a buff during a game, on one or more units. The chosen
// option's effects and names are copied in, so later Planner edits or Play
// view id differences cannot change or orphan a buff already in play.
export interface ActiveBuff {
  id: string
  abilityName: string
  // Buff name (only set when the ability has several buffs).
  buffName: string
  // Option name for pick-one buffs; empty otherwise.
  optionName: string
  effects: BuffEffect[]
  // Planner note of the ability, shown in the active buffs panel.
  note?: string
  // Datasheet name of the source unit; identifies its model for modelOnly
  // effects (a character's model shares its unit's name).
  sourceModel?: string
  // Host unit ids (TargetUnit.unitId) the buff was applied to.
  unitIds: string[]
  activatedAt: number
}

export interface GameState {
  battleRound: number
  turnOwner: TurnOwner
  currentPhase: Phase
  currentTiming: Timing
  yourScore: number
  opponentScore: number
  yourCP: number
  opponentCP: number
  usedAbilities: Record<string, number>
}
