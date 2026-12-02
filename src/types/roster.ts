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
  'movement' | 'toughness' | 'save' | 'wounds' | 'leadership' | 'objectiveControl'
// Weapon characteristics a buff can change (keys of Weapon).
export type BuffWeaponStat = 'range' | 'attacks' | 'bs' | 's' | 'ap' | 'damage'
// hit/wound/damage are weapon rolls; advance/charge are unit rolls.
export type BuffRoll = 'hit' | 'wound' | 'damage' | 'advance' | 'charge'
// self = the source unit (with attached characters), pick = choose a unit
// when activating, army = every unit.
export type BuffTarget = 'self' | 'pick' | 'army'

// Which weapons a weapon effect applies to. Keyword checks use the weapon's
// original keywords only, so keywords granted by other buffs never count.
export interface BuffWeaponScope {
  weapons: 'all' | 'ranged' | 'melee'
  withKeyword?: string
  withoutKeyword?: string
}

interface BuffEffectBase {
  // Free text, e.g. "target within 9″". A conditional effect is not added to
  // the shown value; it is only hinted at and listed in a balloon.
  condition?: string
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
  target: BuffTarget
  options: BuffOption[]
}

export interface PhasePlan {
  abilityId: string
  phases: Phase[]
  timing: Timing
  notes: string
  turnOwner?: TurnOwner
  enabled?: boolean
  // User-defined buff this ability/stratagem gives; absent = none.
  buff?: BuffDefinition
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
