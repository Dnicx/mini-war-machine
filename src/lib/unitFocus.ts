import type { Ability, Roster, Unit } from '../types/roster'
import { stratagemTargetsUnit } from './stratagemTarget'

// One entry in the phase view's unit focus picker. An attached unit (bodyguard
// plus its leader/support characters) is one entry, because on the table it
// is a single unit.
export interface FocusUnit {
  // Bodyguard name + sorted character names; also the picker label.
  // Same-name units with the same characters share a key (and an entry),
  // since they share abilities.
  key: string
  // Datasheet names in this unit; phase-view abilities are matched by these.
  unitNames: string[]
  // Union of all models' keywords and datasheet names: in 11th edition an
  // attached unit has every keyword of the units that form it.
  terms: string[]
  // Unit id whose image represents the entry in the picker.
  imageUnitId: string
}

function unitTerms(unit: Unit): string[] {
  return [unit.name, ...unit.keywords.map(keyword => keyword.name)]
}

// A table unit: a bodyguard (or standalone unit) plus its attached
// characters. attachments: characterUnitId → bodyguardUnitId (Plan.attachments)
function groupAttachedUnits(
  roster: Roster, attachments: Record<string, string>
): { host: Unit, characters: Unit[] }[] {
  const charactersByHost = new Map<string, Unit[]>()
  for (const unit of roster.units) {
    const hostId = attachments[unit.id]
    if (!hostId) continue
    const characters = charactersByHost.get(hostId) ?? []
    characters.push(unit)
    charactersByHost.set(hostId, characters)
  }

  const groups: { host: Unit, characters: Unit[] }[] = []
  for (const unit of roster.units) {
    // Attached characters appear only inside their bodyguard's entry. A stale
    // attachment to a unit no longer in the roster leaves the character alone.
    const hostId = attachments[unit.id]
    if (hostId && roster.units.some(host => host.id === hostId)) continue
    const characters = [...(charactersByHost.get(unit.id) ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name))
    groups.push({ host: unit, characters })
  }
  return groups
}

export function buildFocusUnits(
  roster: Roster, attachments: Record<string, string>
): FocusUnit[] {
  const focusUnits = new Map<string, FocusUnit>()
  for (const { host, characters } of groupAttachedUnits(roster, attachments)) {
    const characterNames = characters.map(character => character.name)
    const key = [host.name, ...characterNames].join(' + ')
    if (focusUnits.has(key)) continue
    focusUnits.set(key, {
      key,
      unitNames: [host.name, ...characterNames],
      terms: [...unitTerms(host), ...characters.flatMap(unitTerms)],
      imageUnitId: host.id
    })
  }
  return [...focusUnits.values()]
}

// One entry per table unit, for picking buff targets. Unlike FocusUnit,
// same-name units stay separate (a buff goes on one specific squad), and
// duplicates are told apart as "#1", "#2" in roster order.
export interface TargetUnit {
  // Bodyguard (or standalone) unit id; activations are stored against it.
  unitId: string
  // Host plus attached character ids.
  unitIds: string[]
  label: string
  unitNames: string[]
  terms: string[]
  imageUnitId: string
}

export function buildTargetUnits(
  roster: Roster, attachments: Record<string, string>
): TargetUnit[] {
  const groups = groupAttachedUnits(roster, attachments)
  const totalByName = new Map<string, number>()
  for (const { host } of groups) totalByName.set(host.name, (totalByName.get(host.name) ?? 0) + 1)

  const seenByName = new Map<string, number>()
  return groups.map(({ host, characters }) => {
    const index = (seenByName.get(host.name) ?? 0) + 1
    seenByName.set(host.name, index)
    const hostLabel = (totalByName.get(host.name) ?? 0) > 1 ? `${host.name} #${index}` : host.name
    return {
      unitId: host.id,
      unitIds: [host.id, ...characters.map(character => character.id)],
      label: [hostLabel, ...characters.map(character => character.name)].join(' + '),
      unitNames: [host.name, ...characters.map(character => character.name)],
      terms: [...unitTerms(host), ...characters.flatMap(unitTerms)],
      imageUnitId: host.id
    }
  })
}

export function rosterTerms(roster: Roster): string[] {
  return roster.units.flatMap(unitTerms)
}

// Decides whether a phase-view item stays visible while a unit is focused.
export function abilityMatchesFocus(
  ability: Ability, focusUnit: FocusUnit, armyTerms: string[], rosterUnitNames: Set<string>
): boolean {
  // Stratagems (custom ones included) carry cpCost; see getAbilitiesByTiming.
  if ('cpCost' in ability) {
    const target = 'target' in ability ? (ability.target as string | undefined) : undefined
    return stratagemTargetsUnit(target, focusUnit.terms, armyTerms)
  }
  // Anything not sourced from a roster unit is army-wide and always applies.
  if (!ability.sourceUnit || !rosterUnitNames.has(ability.sourceUnit)) return true
  return focusUnit.unitNames.includes(ability.sourceUnit)
}
