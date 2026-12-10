import { describe, it, expect, beforeEach } from 'vitest'
import { feelNoPainFromRules, withFeelNoPain } from '../src/lib/feelNoPain'
import { mergeUnitModels } from '../src/lib/parseRos'
import { loadRosterById } from '../src/lib/storage'
import type { Model, Roster, Rule, Unit } from '../src/types/roster'

// storage.ts is localStorage-backed and vitest runs in the `node` environment.
function installLocalStorageStub(): Map<string, string> {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key)
    }
  })
  return store
}

const rule = (name: string): Rule => ({ id: name, name, description: '' })

function model(overrides: Partial<Model> = {}): Model {
  return {
    id: 'm1', name: 'Trooper', count: 5, movement: '6"', toughness: '4', wounds: '2',
    save: '3+', invulnerableSave: '-', feelNoPain: '-', leadership: '6+',
    objectiveControl: '2', weapons: [], rules: [], ...overrides
  }
}

function unit(overrides: Partial<Unit> = {}): Unit {
  return {
    id: 'u1', name: 'Squad', models: [model()], abilities: [], keywords: [], rules: [],
    ...overrides
  } as Unit
}

describe('feelNoPainFromRules', () => {
  it('reads the value from a "Feel No Pain X+" rule name', () => {
    expect(feelNoPainFromRules([rule('Deep Strike'), rule('Feel No Pain 6+')])).toBe('6+')
  })

  it('gives no base value for a bare "Feel No Pain" rule or no rule', () => {
    expect(feelNoPainFromRules([rule('Feel No Pain')])).toBe('-')
    expect(feelNoPainFromRules([])).toBe('-')
  })

  it('keeps the best value when several rules name one', () => {
    expect(feelNoPainFromRules([rule('Feel No Pain 6+'), rule('Feel No Pain 5+')])).toBe('5+')
  })
})

describe('withFeelNoPain', () => {
  it('applies a unit rule to every model and a model rule to its model only', () => {
    const result = withFeelNoPain(unit({
      rules: [rule('Feel No Pain 6+')],
      models: [
        model({ id: 'a', name: 'Trooper' }),
        model({ id: 'b', name: 'Sergeant', rules: [rule('Feel No Pain 4+')] })
      ]
    }))
    expect(result.models.map(m => m.feelNoPain)).toEqual(['6+', '4+'])
  })

  it('is applied by mergeUnitModels, which both roster parsers end with', () => {
    const [merged] = mergeUnitModels([unit({ rules: [rule('Feel No Pain 5+')] })])
    expect(merged.models[0].feelNoPain).toBe('5+')
  })
})

describe('stored roster migration', () => {
  let store: Map<string, string>
  beforeEach(() => { store = installLocalStorageStub() })

  it('fills in feelNoPain for rosters saved before the field existed', () => {
    const legacyModel: Partial<Model> = { ...model() }
    delete legacyModel.feelNoPain
    const roster = {
      id: 'r1', name: 'Old', faction: 'Test', detachments: [], points: 0,
      armyAbilities: [],
      units: [unit({ rules: [rule('Feel No Pain 6+')], models: [legacyModel as Model] })]
    } as unknown as Roster
    store.set('wh40k_rosters', JSON.stringify([roster]))

    expect(loadRosterById('r1')?.units[0].models[0].feelNoPain).toBe('6+')
  })
})
