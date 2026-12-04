import { describe, it, expect, beforeEach } from 'vitest'
import {
  loadActiveBuffs, saveActiveBuffs, updateRosterInPlace, saveRosterToLibrary
} from '../src/lib/storage'
import { activeBuffLabel, appliedEffectsForUnit, createActiveBuff } from '../src/lib/buffs'
import type { Ability, ActiveBuff, BuffDefinition, Roster } from '../src/types/roster'

// storage.ts is localStorage-backed and vitest runs in the `node` environment.
function installLocalStorageStub(): void {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key)
    }
  })
}

const ability: Ability = {
  id: 'cd', name: 'Combat Doctrines', description: '', notes: 'one per battle',
  sourceUnit: 'Captain'
}
const buff: BuffDefinition = {
  id: 'b', name: '', target: 'army', options: [
    { id: 'o1', name: 'Devastator Doctrine', effects: [
      { kind: 'keyword', keyword: 'Assault', scope: { weapons: 'ranged' } }
    ] },
    { id: 'o2', name: 'Tactical Doctrine', effects: [] }
  ]
}
const active = (unitIds: string[]): ActiveBuff =>
  createActiveBuff(ability, buff, buff.options[0], unitIds)

describe('active buff storage', () => {
  beforeEach(installLocalStorageStub)

  it('round-trips buffs for the same roster', () => {
    const buffs = [active(['u1'])]
    saveActiveBuffs('r1', buffs)
    expect(loadActiveBuffs('r1')).toEqual(buffs)
  })

  it('clears when a different roster loads', () => {
    saveActiveBuffs('r1', [active(['u1'])])
    expect(loadActiveBuffs('r2')).toEqual([])
    expect(loadActiveBuffs('r1')).toEqual([])
  })

  it('clears when the roster is updated in place', () => {
    const roster: Roster = {
      id: 'r1', name: 'List', faction: 'F', detachments: [], points: 0, units: [],
      armyAbilities: []
    }
    saveRosterToLibrary(roster)
    saveActiveBuffs('r1', [active(['u1'])])
    updateRosterInPlace('r1', { ...roster, points: 5 })
    expect(loadActiveBuffs('r1')).toEqual([])
  })

  it('survives corrupt data by starting empty', () => {
    localStorage.setItem('wh40k_active_buffs', '{oops')
    expect(loadActiveBuffs('r1')).toEqual([])
  })
})

describe('active buff helpers', () => {
  it('copies the chosen option and names', () => {
    const item = active(['u1', 'u2'])
    expect(item).toMatchObject({
      abilityName: 'Combat Doctrines', optionName: 'Devastator Doctrine', note: 'one per battle',
      sourceModel: 'Captain', unitIds: ['u1', 'u2'], effects: buff.options[0].effects
    })
    expect(activeBuffLabel(item)).toBe('Combat Doctrines: Devastator Doctrine')
  })

  it('returns only the effects on the given unit', () => {
    const buffs = [active(['u1']), active(['u2'])]
    const effects = appliedEffectsForUnit(buffs, 'u2')
    expect(effects).toHaveLength(1)
    expect(effects[0]).toMatchObject({
      source: 'Combat Doctrines: Devastator Doctrine', sourceModel: 'Captain'
    })
  })
})
