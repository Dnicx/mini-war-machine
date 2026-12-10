import type {
  Ability, ActiveBuff, BuffDefinition, BuffEffect, BuffOption, BuffRoll, BuffUnitStat,
  BuffWeaponScope, BuffWeaponStat, Model, Weapon
} from '../types/roster'

// Pure buff math: turns active buff effects into display values for model and
// weapon stats. See docs/buff-design.md for the display rules.

// One effect from an active buff, plus where it came from (for balloons).
export interface AppliedEffect {
  effect: BuffEffect
  // Ability name, plus the option name for pick-one abilities.
  source: string
  // Name of the model that gave a modelOnly effect; unused otherwise.
  sourceModel?: string
}

// A conditional effect, listed in a balloon instead of changing the value.
export interface ConditionalNote {
  text: string
  condition: string
  source: string
}

// up = better than base, down = worse, null = unchanged or not comparable.
export type BuffDirection = 'up' | 'down' | null

export interface StatResult {
  base: string
  // Base plus unconditional effects only.
  value: string
  direction: BuffDirection
  conditionals: ConditionalNote[]
}

export interface RollResult {
  // Net unconditional modifier, capped to ±1 (core rule).
  modifier: number
  // null = no re-roll, '' = re-roll all, otherwise labels such as "1s".
  reroll: string | null
  conditionals: ConditionalNote[]
}

export interface BuffedModel {
  stats: Record<BuffUnitStat, StatResult>
  advance: RollResult
  charge: RollResult
}

export interface BuffedWeapon {
  stats: Record<BuffWeaponStat, StatResult>
  hit: RollResult
  wound: RollResult
  damage: RollResult
  // Keywords granted by unconditional effects, not already on the weapon.
  grantedKeywords: string[]
  // Keywords granted only under a condition; note.text is the keyword.
  conditionalKeywords: ConditionalNote[]
}

const UNIT_STATS: BuffUnitStat[] = [
  'movement', 'toughness', 'save', 'invulnerableSave', 'feelNoPain', 'wounds', 'leadership',
  'objectiveControl'
]
const WEAPON_STATS: BuffWeaponStat[] = ['range', 'attacks', 'bs', 's', 'ap', 'damage']

export const STAT_LABELS: Record<BuffUnitStat | BuffWeaponStat, string> = {
  movement: 'M', toughness: 'T', save: 'Sv', wounds: 'W', leadership: 'Ld',
  objectiveControl: 'OC', invulnerableSave: 'Inv. Save', feelNoPain: 'FNP',
  range: 'Range', attacks: 'A', bs: 'BS/WS', s: 'S', ap: 'AP', damage: 'D'
}

export const ROLL_LABELS: Record<BuffRoll, string> = {
  hit: 'Hit', wound: 'Wound', damage: 'Damage', advance: 'Advance', charge: 'Charge'
}

// For these a smaller number is better (3+ beats 4+, AP -2 beats -1).
const LOWER_IS_BETTER = new Set<string>([
  'save', 'leadership', 'bs', 'ap', 'invulnerableSave', 'feelNoPain'
])

// A model uses only its best invulnerable save / Feel No Pain, so a buff that
// gives one ("Gain" in the editor) never makes an existing one worse.
export const KEEP_BETTER_STATS = new Set<string>(['invulnerableSave', 'feelNoPain'])

type ParsedStat =
  | { kind: 'number', number: number, suffix: string }
  | { kind: 'dice', dice: string, number: number }

// Formats seen in exports: 6", 3+, -1, 4, D6, 2D6, D6+3. Anything else
// (N/A, Melee, -) returns null and is left unchanged by buffs.
function parseStat(value: string): ParsedStat | null {
  const trimmed = value.trim()
  // A leading + only appears on positive AP (e.g. "+1").
  const numberMatch = /^([+-]?\d+)(\+|")?$/.exec(trimmed)
  if (numberMatch) {
    return { kind: 'number', number: Number(numberMatch[1]), suffix: numberMatch[2] ?? '' }
  }
  const diceMatch = /^(\d*D\d+)([+-]\d+)?$/i.exec(trimmed)
  if (diceMatch) {
    return { kind: 'dice', dice: diceMatch[1].toUpperCase(), number: Number(diceMatch[2] ?? 0) }
  }
  return null
}

function formatStat(stat: string, parsed: ParsedStat): string {
  if (parsed.kind === 'number') {
    // Positive AP keeps its sign so it is not read as a plain count.
    const sign = stat === 'ap' && parsed.number > 0 ? '+' : ''
    return `${sign}${parsed.number}${parsed.suffix}`
  }
  if (parsed.number === 0) return parsed.dice
  return `${parsed.dice}${parsed.number > 0 ? '+' : ''}${parsed.number}`
}

// Moves a stat `steps` towards better (positive) or worse (negative).
// Returns null when the value cannot be parsed.
function shiftStat(stat: string, value: string, steps: number): string | null {
  const parsed = parseStat(value)
  if (!parsed) return null
  const delta = LOWER_IS_BETTER.has(stat) ? -steps : steps
  let number = parsed.number + delta
  if (parsed.kind === 'number') {
    // Sanity limits only: a roll target never beats 2+ (an unmodified 1
    // always fails), counts never go negative. AP is not limited: some
    // rules can worsen it above 0.
    if (parsed.suffix === '+') number = Math.max(number, 2)
    else if (stat !== 'ap') number = Math.max(number, 0)
  }
  return formatStat(stat, { ...parsed, number })
}

// Which of two values of a stat is better; null when not comparable.
function compareStat(stat: string, value: string, base: string): BuffDirection {
  const a = parseStat(value)
  const b = parseStat(base)
  if (!a || !b || a.kind !== b.kind) return null
  if (a.kind === 'dice' && b.kind === 'dice' && a.dice !== b.dice) return null
  if (a.number === b.number) return null
  const higher = a.number > b.number
  return higher !== LOWER_IS_BETTER.has(stat) ? 'up' : 'down'
}

// The better of two values of a stat; an unparseable current value (e.g. '-',
// no invulnerable save) always loses.
function betterOf(stat: string, current: string, candidate: string): string {
  if (!parseStat(current)) return candidate
  return compareStat(stat, candidate, current) === 'up' ? candidate : current
}

function conditionOf(applied: AppliedEffect, extraCondition?: string): string | undefined {
  const parts = [applied.effect.condition?.trim(), extraCondition].filter(Boolean)
  return parts.length > 0 ? parts.join('; ') : undefined
}

function noteFor(applied: AppliedEffect, condition: string): ConditionalNote {
  return { text: summarizeEffect(applied.effect, false), condition, source: applied.source }
}

type StatEffect = Extract<BuffEffect, { kind: 'unitStat' | 'weaponStat' }>

// `items` are the effects already filtered to this stat, each with its
// resolved condition (undefined = unconditional).
function computeStat(
  stat: string, base: string, items: { applied: AppliedEffect, condition?: string }[]
): StatResult {
  const conditionals: ConditionalNote[] = []
  let setTo: string | undefined
  let steps = 0
  for (const { applied, condition } of items) {
    if (condition) {
      conditionals.push(noteFor(applied, condition))
      continue
    }
    const effect = applied.effect as StatEffect
    // Last activated set wins, except where the better value is kept.
    if (effect.change === 'set') {
      const next = effect.setTo?.trim()
      if (next) setTo = KEEP_BETTER_STATS.has(stat) ? betterOf(stat, setTo ?? base, next) : next
    }
    else steps += (effect.change === 'improve' ? 1 : -1) * (effect.amount ?? 0)
  }
  // A set value replaces the characteristic before modifiers apply.
  // ASSUMPTION: matches the core rules' order; confirm for 11th edition.
  let value = setTo ?? base
  if (steps !== 0) value = shiftStat(stat, value, steps) ?? value
  let direction = value === base ? null : compareStat(stat, value, base)
  // Gaining an invulnerable save / Feel No Pain the model did not have ('-')
  // is not comparable but is always an improvement.
  if (value !== base && KEEP_BETTER_STATS.has(stat) && !parseStat(base) && parseStat(value)) {
    direction = 'up'
  }
  return { base, value, direction, conditionals }
}

function computeRoll(items: { applied: AppliedEffect, condition?: string }[]): RollResult {
  const conditionals: ConditionalNote[] = []
  let modifier = 0
  let rerollAll = false
  const rerollLabels: string[] = []
  for (const { applied, condition } of items) {
    if (condition) {
      conditionals.push(noteFor(applied, condition))
      continue
    }
    const effect = applied.effect
    if (effect.kind === 'roll') modifier += effect.amount
    if (effect.kind === 'reroll') {
      const only = effect.only?.trim()
      if (!only) rerollAll = true
      else if (!rerollLabels.includes(only)) rerollLabels.push(only)
    }
  }
  const hasReroll = rerollAll || rerollLabels.length > 0
  return {
    modifier: Math.max(-1, Math.min(1, modifier)),
    // Re-roll all covers every partial re-roll, so labels are dropped.
    reroll: !hasReroll ? null : rerollAll ? '' : rerollLabels.join(', '),
    conditionals
  }
}

function keywordMatches(keyword: string, wanted: string): boolean {
  return keyword.trim().toLowerCase().startsWith(wanted.trim().toLowerCase())
}

function hasAnyKeyword(weapon: Weapon, wanted: string[] | undefined): boolean {
  return (wanted ?? []).some(entry =>
    entry.trim() !== '' && weapon.keywords.some(keyword => keywordMatches(keyword, entry)))
}

export function isMeleeWeapon(weapon: Weapon): boolean {
  return weapon.range.trim().toLowerCase() === 'melee'
}

export function weaponInScope(weapon: Weapon, scope: BuffWeaponScope | undefined): boolean {
  if (!scope) return true
  const melee = isMeleeWeapon(weapon)
  if (scope.weapons === 'ranged' && melee) return false
  if (scope.weapons === 'melee' && !melee) return false
  const required = (scope.withKeywords ?? []).filter(entry => entry.trim() !== '')
  if (required.length > 0 && !hasAnyKeyword(weapon, required)) return false
  if (hasAnyKeyword(weapon, scope.withoutKeywords)) return false
  return true
}

const isUnitRoll = (roll: BuffRoll) => roll === 'advance' || roll === 'charge'

// modelNames: names of the models merged into this stat block (identical
// profiles share one block); defaults to the model's own name.
export function buffModel(
  model: Model, applied: AppliedEffect[], modelNames: string[] = [model.name]
): BuffedModel {
  const items: { applied: AppliedEffect, condition?: string }[] = []
  for (const item of applied) {
    let extraCondition: string | undefined
    if (item.effect.modelOnly) {
      // A modelOnly effect counts only on its own model's tiles.
      if (!item.sourceModel || !modelNames.includes(item.sourceModel)) continue
      // A block shared with other models shows it as conditional, as weapons do.
      if (modelNames.some(name => name !== item.sourceModel)) {
        extraCondition = `${item.sourceModel} only`
      }
    }
    items.push({ applied: item, condition: conditionOf(item, extraCondition) })
  }

  const stats = {} as Record<BuffUnitStat, StatResult>
  for (const stat of UNIT_STATS) {
    const statItems = items.filter(({ applied: item }) =>
      item.effect.kind === 'unitStat' && item.effect.stat === stat)
    stats[stat] = computeStat(stat, model[stat], statItems)
  }
  const rollItems = (roll: BuffRoll) => items.filter(({ applied: item }) =>
    (item.effect.kind === 'roll' || item.effect.kind === 'reroll') && item.effect.roll === roll)
  return {
    stats,
    advance: computeRoll(rollItems('advance')),
    charge: computeRoll(rollItems('charge'))
  }
}

// carriers: names of the models carrying this (possibly merged) weapon row.
export function buffWeapon(
  weapon: Weapon, carriers: string[], applied: AppliedEffect[]
): BuffedWeapon {
  const items: { applied: AppliedEffect, condition?: string }[] = []
  for (const item of applied) {
    const effect = item.effect
    if (effect.kind === 'unitStat') continue
    if ((effect.kind === 'roll' || effect.kind === 'reroll') && isUnitRoll(effect.roll)) continue
    if (!weaponInScope(weapon, effect.scope)) continue
    let extraCondition: string | undefined
    if (effect.modelOnly) {
      if (!item.sourceModel || !carriers.includes(item.sourceModel)) continue
      // A row shared with other models cannot show a one-model buff as a
      // plain value, so it becomes conditional on that model.
      if (carriers.some(carrier => carrier !== item.sourceModel)) {
        extraCondition = `${item.sourceModel} only`
      }
    }
    items.push({ applied: item, condition: conditionOf(item, extraCondition) })
  }

  const stats = {} as Record<BuffWeaponStat, StatResult>
  for (const stat of WEAPON_STATS) {
    const statItems = items.filter(({ applied: item }) =>
      item.effect.kind === 'weaponStat' && item.effect.stat === stat)
    stats[stat] = computeStat(stat, weapon[stat], statItems)
  }
  const rollItems = (roll: BuffRoll) => items.filter(({ applied: item }) =>
    (item.effect.kind === 'roll' || item.effect.kind === 'reroll') && item.effect.roll === roll)

  const grantedKeywords: string[] = []
  const conditionalKeywords: ConditionalNote[] = []
  for (const { applied: item, condition } of items) {
    if (item.effect.kind !== 'keyword') continue
    const keyword = item.effect.keyword.trim()
    if (!keyword) continue
    const alreadyHas = weapon.keywords.some(existing =>
      existing.trim().toLowerCase() === keyword.toLowerCase())
    if (alreadyHas) continue
    if (condition) {
      conditionalKeywords.push({ text: keyword, condition, source: item.source })
    } else if (!grantedKeywords.some(granted => granted.toLowerCase() === keyword.toLowerCase())) {
      grantedKeywords.push(keyword)
    }
  }

  return {
    stats,
    hit: computeRoll(rollItems('hit')),
    wound: computeRoll(rollItems('wound')),
    damage: computeRoll(rollItems('damage')),
    grantedKeywords,
    conditionalKeywords
  }
}

function scopeText(scope: BuffWeaponScope | undefined): string {
  if (!scope) return ''
  const parts: string[] = []
  if (scope.weapons !== 'all') parts.push(scope.weapons)
  // Entries are stored untrimmed (see the Planner's comma-separated input).
  const clean = (list: string[] | undefined) =>
    (list ?? []).map(entry => entry.trim()).filter(entry => entry !== '')
  const withList = clean(scope.withKeywords)
  const withoutList = clean(scope.withoutKeywords)
  if (withList.length > 0) parts.push(withList.join('/'))
  if (withoutList.length > 0) parts.push(`not ${withoutList.join('/')}`)
  return parts.length > 0 ? ` (${parts.join(', ')})` : ''
}

// Short text for an effect, e.g. "BS/WS ↑1 (ranged)", "+1 Hit",
// "Re-roll Wound 1s", "Lethal Hits (melee)". withDetails adds scope,
// model-only and condition, for the Planner/panel summary.
export function summarizeEffect(effect: BuffEffect, withDetails = true): string {
  let text: string
  switch (effect.kind) {
    case 'unitStat':
    case 'weaponStat': {
      const label = STAT_LABELS[effect.stat]
      if (effect.change === 'set') {
        text = KEEP_BETTER_STATS.has(effect.stat)
          ? `Gain ${label} ${effect.setTo ?? ''}`
          : `${label} = ${effect.setTo ?? ''}`
      }
      else text = `${label} ${effect.change === 'improve' ? '↑' : '↓'}${effect.amount ?? 0}`
      break
    }
    case 'roll':
      text = `${effect.amount > 0 ? '+' : '−'}1 ${ROLL_LABELS[effect.roll]}`
      break
    case 'reroll': {
      const only = effect.only?.trim()
      text = `Re-roll ${ROLL_LABELS[effect.roll]}${only ? ` ${only}` : ''}`
      break
    }
    case 'keyword':
      text = effect.keyword
      break
  }
  if (!withDetails) return text
  if (effect.kind !== 'unitStat') text += scopeText(effect.scope)
  if (effect.modelOnly) text += ' (model only)'
  if (effect.condition?.trim()) text += ` if ${effect.condition.trim()}`
  return text
}

export function summarizeOption(option: BuffOption): string {
  return option.effects.map(effect => summarizeEffect(effect)).join(' · ')
}

// Text summary of a whole buff, e.g. "+1 Hit · Lethal Hits (melee)", or
// "Assault: … / Devastator: …" for pick-one buffs.
export function summarizeBuff(buff: BuffDefinition): string {
  if (buff.options.length === 1) return summarizeOption(buff.options[0])
  return buff.options
    .map(option => `${option.name || 'Option'}: ${summarizeOption(option)}`)
    .join(' / ')
}

// Records one activation. Effects and names are copied from the definition
// (see ActiveBuff for why).
export function createActiveBuff(
  ability: Ability, buff: BuffDefinition, option: BuffOption, unitIds: string[]
): ActiveBuff {
  return {
    id: `active-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    abilityName: ability.name,
    buffName: buff.name,
    optionName: buff.options.length > 1 ? option.name : '',
    effects: option.effects,
    note: ability.notes || undefined,
    sourceModel: ability.sourceUnit,
    unitIds,
    activatedAt: Date.now()
  }
}

// Balloon/panel label, e.g. "Combat Doctrines: Devastator Doctrine".
export function activeBuffLabel(active: ActiveBuff): string {
  const detail = active.optionName || active.buffName
  return detail ? `${active.abilityName}: ${detail}` : active.abilityName
}

// Effects of the active buffs on one table unit, keyed by its host unit id
// (TargetUnit.unitId), ready for buffModel / buffWeapon.
export function appliedEffectsForUnit(active: ActiveBuff[], hostUnitId: string): AppliedEffect[] {
  return active
    .filter(item => item.unitIds.includes(hostUnitId))
    .flatMap(item => item.effects.map(effect => ({
      effect, source: activeBuffLabel(item), sourceModel: item.sourceModel
    })))
}
