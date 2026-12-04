import type { Ability, BuffDefinition } from '../types/roster'
import type { TargetUnit } from './unitFocus'
import { stratagemTargetsUnit } from './stratagemTarget'

// Decides which units a buff goes on when its ⚡ is tapped: either apply
// straight away, or open the unit picker. See docs/buff-design.md.

export type TargetResolution =
  | { kind: 'apply', unitIds: string[] }
  | {
      kind: 'pick'
      candidates: TargetUnit[]
      // Shown normally; other candidates are greyed out but still tappable.
      eligibleIds: string[]
      preselectedIds: string[]
    }

// "Faction: Adeptus Astartes" in exports vs "Adeptus Astartes" typed by the
// user: compare without the prefix, case and extra spaces.
function normalizeTerm(term: string): string {
  return term.toLowerCase().replace(/^faction:\s*/, '').replace(/\s+/g, ' ').trim()
}

export function isEligible(
  unit: TargetUnit, buff: BuffDefinition, ability: Ability, armyTerms: string[]
): boolean {
  const wanted = (buff.unitKeywords ?? []).map(normalizeTerm).filter(Boolean)
  if (wanted.length > 0) {
    const terms = new Set(unit.terms.map(normalizeTerm))
    if (!wanted.some(keyword => terms.has(keyword))) return false
  }
  // Stratagems also have a TARGET text; custom stratagems have none.
  const target = 'target' in ability ? (ability.target as string | undefined) : undefined
  return stratagemTargetsUnit(target, unit.terms, armyTerms)
}

/**
 * @param fromUnitId Set when activated from a unit's detail screen; any id
 *                   within the table unit (host or attached character).
 */
export function resolveBuffTarget(
  buff: BuffDefinition,
  ability: Ability,
  units: TargetUnit[],
  armyTerms: string[],
  fromUnitId?: string
): TargetResolution {
  const fromUnit = fromUnitId
    ? units.find(unit => unit.unitIds.includes(fromUnitId))
    : undefined

  if (buff.target === 'self') {
    if (fromUnit) return { kind: 'apply', unitIds: [fromUnit.unitId] }
    // Phase view cards only know the source unit's name, so same-name squads
    // still need a choice. A source not in the roster (e.g. a shared common
    // ability card) leaves every unit as a candidate.
    const named = ability.sourceUnit
      ? units.filter(unit => unit.unitNames.includes(ability.sourceUnit as string))
      : []
    const candidates = named.length > 0 ? named : units
    if (candidates.length === 1) return { kind: 'apply', unitIds: [candidates[0].unitId] }
    return {
      kind: 'pick',
      candidates,
      eligibleIds: candidates.map(unit => unit.unitId),
      preselectedIds: []
    }
  }

  const eligibleIds = units
    .filter(unit => isEligible(unit, buff, ability, armyTerms))
    .map(unit => unit.unitId)
  // Army preselects every eligible unit instead of applying, so a wrong
  // eligibility match can still be corrected. A pick started from a unit's
  // own screen preselects that unit.
  const preselectedIds = buff.target === 'army'
    ? eligibleIds
    : fromUnit ? [fromUnit.unitId] : []
  return { kind: 'pick', candidates: units, eligibleIds, preselectedIds }
}
