import { describe, it, expect } from 'vitest'
import { buildTargetUnits, rosterTerms } from '../src/lib/unitFocus'
import { resolveBuffTarget } from '../src/lib/buffTarget'
import type { Ability, BuffDefinition, Roster, Stratagem, Unit } from '../src/types/roster'

function makeUnit(id: string, name: string, keywords: string[]): Unit {
  return {
    id, name, points: 0, abilities: [], rules: [], models: [],
    keywords: keywords.map(keyword => ({ id: `${id}-${keyword}`, name: keyword }))
  }
}

const astartes = 'Faction: Adeptus Astartes'
const roster: Roster = {
  id: 'r', name: 'r', faction: 'Space Marines', detachments: [], points: 0, armyAbilities: [],
  units: [
    makeUnit('i1', 'Intercessor Squad', ['Infantry', astartes]),
    makeUnit('i2', 'Intercessor Squad', ['Infantry', astartes]),
    makeUnit('lt', 'Lieutenant', ['Infantry', 'Character', astartes]),
    makeUnit('dr', 'Redemptor Dreadnought', ['Vehicle', 'Walker', 'Dreadnought', astartes]),
    makeUnit('rh', 'Rhino', ['Vehicle', 'Transport', astartes])
  ]
}
const attachments = { lt: 'i2' }
const units = buildTargetUnits(roster, attachments)
const armyTerms = rosterTerms(roster)

const buff = (overrides: Partial<BuffDefinition> = {}): BuffDefinition =>
  ({ id: 'b', name: '', target: 'pick', options: [], ...overrides })
const ability = (overrides: Partial<Ability> = {}): Ability =>
  ({ id: 'a', name: 'a', description: '', ...overrides })

describe('buildTargetUnits', () => {
  it('lists every squad separately and numbers duplicates', () => {
    expect(units.map(unit => unit.label)).toEqual([
      'Intercessor Squad #1', 'Intercessor Squad #2 + Lieutenant',
      'Redemptor Dreadnought', 'Rhino'
    ])
  })

  it('keeps host and character ids together', () => {
    expect(units[1]).toMatchObject({ unitId: 'i2', unitIds: ['i2', 'lt'] })
  })
})

describe('resolveBuffTarget: self', () => {
  it('applies directly to the only unit with that name', () => {
    expect(resolveBuffTarget(buff({ target: 'self' }),
      ability({ sourceUnit: 'Rhino' }), units, armyTerms))
      .toEqual({ kind: 'apply', unitIds: ['rh'] })
  })

  it('treats a character ability as the whole attached unit', () => {
    expect(resolveBuffTarget(buff({ target: 'self' }),
      ability({ sourceUnit: 'Lieutenant' }), units, armyTerms))
      .toEqual({ kind: 'apply', unitIds: ['i2'] })
  })

  it('asks between same-name squads', () => {
    const result = resolveBuffTarget(buff({ target: 'self' }),
      ability({ sourceUnit: 'Intercessor Squad' }), units, armyTerms)
    expect(result.kind).toBe('pick')
    if (result.kind === 'pick') {
      expect(result.candidates.map(unit => unit.unitId)).toEqual(['i1', 'i2'])
      expect(result.preselectedIds).toEqual([])
    }
  })

  it('applies to the unit it was activated from', () => {
    expect(resolveBuffTarget(buff({ target: 'self' }),
      ability({ sourceUnit: 'Intercessor Squad' }), units, armyTerms, 'lt'))
      .toEqual({ kind: 'apply', unitIds: ['i2'] })
  })

  it('offers every unit when the source is unknown', () => {
    const result = resolveBuffTarget(buff({ target: 'self' }), ability(), units, armyTerms)
    expect(result.kind === 'pick' && result.candidates.length).toBe(4)
  })
})

describe('resolveBuffTarget: pick and army', () => {
  it('marks units matching the keyword filter as eligible', () => {
    const result = resolveBuffTarget(buff({ unitKeywords: ['dreadnought'] }), ability(),
      units, armyTerms)
    expect(result).toMatchObject({ kind: 'pick', eligibleIds: ['dr'], preselectedIds: [] })
  })

  it('matches faction keywords without the "Faction:" prefix', () => {
    const result = resolveBuffTarget(buff({ unitKeywords: ['Adeptus Astartes '] }), ability(),
      units, armyTerms)
    expect(result.kind === 'pick' && result.eligibleIds.length).toBe(4)
  })

  it('uses a stratagem\'s target text', () => {
    const strat: Stratagem = {
      id: 's', name: 's', description: '', cpCost: '1CP', type: '', subtype: '', when: '',
      effect: '', target: 'One Character unit from your army.'
    }
    const result = resolveBuffTarget(buff(), strat, units, armyTerms)
    expect(result).toMatchObject({ kind: 'pick', eligibleIds: ['i2'] })
  })

  it('preselects the unit a pick was started from', () => {
    const result = resolveBuffTarget(buff(), ability(), units, armyTerms, 'rh')
    expect(result).toMatchObject({ kind: 'pick', preselectedIds: ['rh'] })
  })

  it('preselects every eligible unit for army buffs', () => {
    const result = resolveBuffTarget(buff({ target: 'army', unitKeywords: ['Vehicle'] }),
      ability(), units, armyTerms)
    expect(result).toMatchObject({
      kind: 'pick', eligibleIds: ['dr', 'rh'], preselectedIds: ['dr', 'rh']
    })
    expect(result.kind === 'pick' && result.candidates.length).toBe(4)
  })
})
