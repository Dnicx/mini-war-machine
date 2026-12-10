import { describe, it, expect } from 'vitest'
import {
  buffModel, buffWeapon, summarizeEffect, summarizeOption, weaponInScope,
  type AppliedEffect
} from '../src/lib/buffs'
import type { BuffEffect, BuffWeaponScope, Model, Weapon } from '../src/types/roster'

function model(overrides: Partial<Model> = {}): Model {
  return {
    id: 'm1', name: 'Intercessor', count: 5, movement: '6"', toughness: '4', wounds: '2',
    save: '3+', invulnerableSave: '-', feelNoPain: '-', leadership: '6+', objectiveControl: '2',
    weapons: [], rules: [], ...overrides
  }
}

function weapon(overrides: Partial<Weapon> = {}): Weapon {
  return {
    name: 'Bolt rifle', range: '24"', attacks: '2', bs: '3+', s: '4', ap: '-1', damage: '1',
    keywords: ['Assault', 'Heavy'], ...overrides
  }
}

const applied = (effect: BuffEffect, source = 'Test', sourceModel?: string): AppliedEffect =>
  ({ effect, source, sourceModel })

const ALL = { weapons: 'all' } as const

describe('buffModel stats', () => {
  it('improves higher-is-better stats upward', () => {
    const result = buffModel(model(), [
      applied({ kind: 'unitStat', stat: 'movement', change: 'improve', amount: 2 })
    ])
    expect(result.stats.movement).toMatchObject({ base: '6"', value: '8"', direction: 'up' })
  })

  it('improves lower-is-better stats downward', () => {
    const result = buffModel(model(), [
      applied({ kind: 'unitStat', stat: 'save', change: 'improve', amount: 1 }),
      applied({ kind: 'unitStat', stat: 'leadership', change: 'worsen', amount: 1 })
    ])
    expect(result.stats.save).toMatchObject({ value: '2+', direction: 'up' })
    expect(result.stats.leadership).toMatchObject({ value: '7+', direction: 'down' })
  })

  it('never improves a roll target past 2+', () => {
    const result = buffModel(model({ save: '2+' }), [
      applied({ kind: 'unitStat', stat: 'save', change: 'improve', amount: 1 })
    ])
    expect(result.stats.save).toMatchObject({ value: '2+', direction: null })
  })

  it('cancels equal improve and worsen back to the base', () => {
    const result = buffModel(model(), [
      applied({ kind: 'unitStat', stat: 'toughness', change: 'improve', amount: 1 }),
      applied({ kind: 'unitStat', stat: 'toughness', change: 'worsen', amount: 1 })
    ])
    expect(result.stats.toughness).toMatchObject({ value: '4', direction: null })
  })

  it('applies a set value before modifiers', () => {
    const result = buffModel(model(), [
      applied({ kind: 'unitStat', stat: 'objectiveControl', change: 'improve', amount: 1 }),
      applied({ kind: 'unitStat', stat: 'objectiveControl', change: 'set', setTo: '10' })
    ])
    expect(result.stats.objectiveControl).toMatchObject({ value: '11', direction: 'up' })
  })

  it('shows a worse set value as down', () => {
    const result = buffModel(model(), [
      applied({ kind: 'unitStat', stat: 'objectiveControl', change: 'set', setTo: '0' })
    ])
    expect(result.stats.objectiveControl).toMatchObject({ value: '0', direction: 'down' })
  })

  it('keeps conditional effects out of the value and lists them', () => {
    const result = buffModel(model(), [
      applied({
        kind: 'unitStat', stat: 'leadership', change: 'set', setTo: '5+',
        condition: 'in range of objective'
      }, 'Seeker of the Unfound')
    ])
    expect(result.stats.leadership.value).toBe('6+')
    expect(result.stats.leadership.conditionals).toEqual([
      { text: 'Ld = 5+', condition: 'in range of objective', source: 'Seeker of the Unfound' }
    ])
  })

  it('applies modelOnly effects to the source model only', () => {
    const effect: BuffEffect = {
      kind: 'unitStat', stat: 'objectiveControl', change: 'set', setTo: '10', modelOnly: true
    }
    const effects = [applied(effect, 'Seeker', 'Chaplain')]
    expect(buffModel(model({ name: 'Chaplain' }), effects).stats.objectiveControl.value).toBe('10')
    expect(buffModel(model(), effects).stats.objectiveControl.value).toBe('2')
  })

  it('shows modelOnly effects as conditional on a merged model block', () => {
    const effect: BuffEffect = {
      kind: 'unitStat', stat: 'objectiveControl', change: 'set', setTo: '10', modelOnly: true
    }
    const effects = [applied(effect, 'Seeker', 'Sergeant')]
    const result = buffModel(model(), effects, ['Sergeant', 'Intercessor'])
    expect(result.stats.objectiveControl.value).toBe('2')
    expect(result.stats.objectiveControl.conditionals).toEqual([
      { text: 'OC = 10', condition: 'Sergeant only', source: 'Seeker' }
    ])
  })

  it('collects advance and charge rolls', () => {
    const result = buffModel(model(), [
      applied({ kind: 'roll', roll: 'charge', amount: 1 }),
      applied({ kind: 'reroll', roll: 'advance' })
    ])
    expect(result.charge).toMatchObject({ modifier: 1, reroll: null })
    expect(result.advance).toMatchObject({ modifier: 0, reroll: '' })
  })
})

describe('invulnerable save and Feel No Pain', () => {
  const gain = (stat: 'invulnerableSave' | 'feelNoPain', setTo: string, source = 'Test') =>
    applied({ kind: 'unitStat', stat, change: 'set', setTo }, source)

  it('gains a value the model does not have', () => {
    const result = buffModel(model(), [gain('invulnerableSave', '4+')]).stats.invulnerableSave
    expect(result).toMatchObject({ base: '-', value: '4+', direction: 'up' })
  })

  it('keeps the better of the base and the gained value', () => {
    expect(buffModel(model({ feelNoPain: '6+' }), [gain('feelNoPain', '5+')])
      .stats.feelNoPain).toMatchObject({ value: '5+', direction: 'up' })
    expect(buffModel(model({ feelNoPain: '4+' }), [gain('feelNoPain', '6+')])
      .stats.feelNoPain).toMatchObject({ value: '4+', direction: null })
  })

  it('keeps the best of several gains, whatever their order', () => {
    const result = buffModel(model(), [gain('feelNoPain', '4+'), gain('feelNoPain', '5+')])
    expect(result.stats.feelNoPain.value).toBe('4+')
  })

  it('improves an existing value and leaves a missing one alone', () => {
    const improve = applied({
      kind: 'unitStat', stat: 'invulnerableSave', change: 'improve', amount: 1
    })
    expect(buffModel(model({ invulnerableSave: '5+' }), [improve])
      .stats.invulnerableSave).toMatchObject({ value: '4+', direction: 'up' })
    expect(buffModel(model(), [improve]).stats.invulnerableSave.value).toBe('-')
  })

  it('summarizes a gain in the rules\' wording', () => {
    expect(summarizeEffect({ kind: 'unitStat', stat: 'feelNoPain', change: 'set', setTo: '5+' }))
      .toBe('Gain FNP 5+')
  })
})

describe('buffWeapon stats', () => {
  it('handles AP, dice and inch values', () => {
    const result = buffWeapon(weapon({ attacks: 'D6+1', damage: 'D3' }), ['Intercessor'], [
      applied({ kind: 'weaponStat', stat: 'ap', change: 'improve', amount: 1, scope: ALL }),
      applied({ kind: 'weaponStat', stat: 'attacks', change: 'improve', amount: 1, scope: ALL }),
      applied({ kind: 'weaponStat', stat: 'damage', change: 'improve', amount: 2, scope: ALL }),
      applied({ kind: 'weaponStat', stat: 'range', change: 'improve', amount: 6, scope: ALL })
    ])
    expect(result.stats.ap).toMatchObject({ value: '-2', direction: 'up' })
    expect(result.stats.attacks).toMatchObject({ value: 'D6+2', direction: 'up' })
    expect(result.stats.damage).toMatchObject({ value: 'D3+2', direction: 'up' })
    expect(result.stats.range).toMatchObject({ value: '30"', direction: 'up' })
  })

  it('lets AP be worsened above 0, keeping the sign', () => {
    const result = buffWeapon(weapon({ ap: '0' }), [], [
      applied({ kind: 'weaponStat', stat: 'ap', change: 'worsen', amount: 1, scope: ALL })
    ])
    expect(result.stats.ap).toMatchObject({ value: '+1', direction: 'down' })
    const improved = buffWeapon(weapon({ ap: '+1' }), [], [
      applied({ kind: 'weaponStat', stat: 'ap', change: 'improve', amount: 2, scope: ALL })
    ])
    expect(improved.stats.ap).toMatchObject({ value: '-1', direction: 'up' })
  })

  it('leaves unparseable values unchanged', () => {
    const result = buffWeapon(weapon({ bs: 'N/A', range: 'Melee' }), [], [
      applied({ kind: 'weaponStat', stat: 'bs', change: 'improve', amount: 1, scope: ALL }),
      applied({ kind: 'weaponStat', stat: 'range', change: 'improve', amount: 6, scope: ALL })
    ])
    expect(result.stats.bs).toMatchObject({ value: 'N/A', direction: null })
    expect(result.stats.range).toMatchObject({ value: 'Melee', direction: null })
  })

  it('ignores effects outside the weapon scope', () => {
    const result = buffWeapon(weapon(), [], [
      applied({ kind: 'weaponStat', stat: 's', change: 'improve', amount: 1,
        scope: { weapons: 'melee' } })
    ])
    expect(result.stats.s.value).toBe('4')
  })
})

describe('buffWeapon rolls', () => {
  it('caps the net hit modifier at +1', () => {
    const result = buffWeapon(weapon(), [], [
      applied({ kind: 'roll', roll: 'hit', amount: 1 }),
      applied({ kind: 'roll', roll: 'hit', amount: 1 })
    ])
    expect(result.hit.modifier).toBe(1)
  })

  it('lets a bonus and a penalty cancel out', () => {
    const result = buffWeapon(weapon(), [], [
      applied({ kind: 'roll', roll: 'wound', amount: 1 }),
      applied({ kind: 'roll', roll: 'wound', amount: -1 })
    ])
    expect(result.wound.modifier).toBe(0)
  })

  it('merges re-rolls, with re-roll all winning', () => {
    const partial = buffWeapon(weapon(), [], [
      applied({ kind: 'reroll', roll: 'hit', only: '1s' }),
      applied({ kind: 'reroll', roll: 'hit', only: '1s' })
    ])
    expect(partial.hit.reroll).toBe('1s')
    const all = buffWeapon(weapon(), [], [
      applied({ kind: 'reroll', roll: 'hit', only: '1s' }),
      applied({ kind: 'reroll', roll: 'hit' })
    ])
    expect(all.hit.reroll).toBe('')
  })

  it('does not put advance or charge on weapons', () => {
    const result = buffWeapon(weapon(), [], [applied({ kind: 'roll', roll: 'charge', amount: 1 })])
    expect([result.hit.modifier, result.wound.modifier, result.damage.modifier]).toEqual([0, 0, 0])
  })

  it('lists conditional rolls without counting them', () => {
    const result = buffWeapon(weapon(), [], [
      applied({ kind: 'roll', roll: 'wound', amount: 1, condition: 'target battle-shocked' },
        'Node Lash')
    ])
    expect(result.wound.modifier).toBe(0)
    expect(result.wound.conditionals).toEqual([
      { text: '+1 Wound', condition: 'target battle-shocked', source: 'Node Lash' }
    ])
  })
})

describe('buffWeapon keywords', () => {
  it('grants new keywords once and skips ones the weapon has', () => {
    const result = buffWeapon(weapon(), [], [
      applied({ kind: 'keyword', keyword: 'Lethal Hits', scope: ALL }),
      applied({ kind: 'keyword', keyword: 'lethal hits', scope: ALL }),
      applied({ kind: 'keyword', keyword: 'Assault', scope: ALL })
    ])
    expect(result.grantedKeywords).toEqual(['Lethal Hits'])
  })

  it('keeps conditional keywords separate', () => {
    const result = buffWeapon(weapon(), [], [
      applied({ kind: 'keyword', keyword: 'Devastating Wounds', scope: ALL,
        condition: 'target within 12"' }, 'Wrath of the Machine Spirit')
    ])
    expect(result.grantedKeywords).toEqual([])
    expect(result.conditionalKeywords).toEqual([{
      text: 'Devastating Wounds', condition: 'target within 12"',
      source: 'Wrath of the Machine Spirit'
    }])
  })
})

describe('modelOnly weapon effects', () => {
  const effect: BuffEffect = {
    kind: 'weaponStat', stat: 'attacks', change: 'improve', amount: 1, scope: ALL, modelOnly: true
  }

  it('is a normal buff on a row carried only by the source model', () => {
    const result = buffWeapon(weapon(), ['Librarian'], [applied(effect, 'X', 'Librarian')])
    expect(result.stats.attacks).toMatchObject({ value: '3', direction: 'up' })
  })

  it('is conditional on a row shared with other models', () => {
    const result = buffWeapon(weapon(), ['Librarian', 'Intercessor'],
      [applied(effect, 'X', 'Librarian')])
    expect(result.stats.attacks.value).toBe('2')
    expect(result.stats.attacks.conditionals[0].condition).toBe('Librarian only')
  })

  it('is ignored on rows the source model does not carry', () => {
    const result = buffWeapon(weapon(), ['Intercessor'], [applied(effect, 'X', 'Librarian')])
    expect(result.stats.attacks).toMatchObject({ value: '2', conditionals: [] })
  })
})

describe('weaponInScope', () => {
  const melta = weapon({ keywords: ['Melta 2'] })
  const torrent = weapon({ keywords: ['Torrent', 'Ignores Cover'] })
  const plain = weapon({ keywords: ['Assault'] })
  const sword = weapon({ range: 'Melee', keywords: [] })

  it('splits ranged and melee', () => {
    expect(weaponInScope(sword, { weapons: 'ranged' })).toBe(false)
    expect(weaponInScope(sword, { weapons: 'melee' })).toBe(true)
    expect(weaponInScope(plain, { weapons: 'melee' })).toBe(false)
  })

  it('matches any listed keyword by case-insensitive prefix', () => {
    const scope: BuffWeaponScope = { weapons: 'all', withKeywords: ['melta', 'Torrent'] }
    expect(weaponInScope(melta, scope)).toBe(true)
    expect(weaponInScope(torrent, scope)).toBe(true)
    expect(weaponInScope(plain, scope)).toBe(false)
  })

  it('excludes weapons with any of the withoutKeywords', () => {
    expect(weaponInScope(torrent, { weapons: 'all', withoutKeywords: ['Torrent'] })).toBe(false)
    expect(weaponInScope(plain, { weapons: 'all', withoutKeywords: ['Torrent'] })).toBe(true)
  })

  it('ignores blank keyword entries', () => {
    expect(weaponInScope(plain, { weapons: 'all', withKeywords: ['  '] })).toBe(true)
  })
})

describe('summaries', () => {
  it('describes effects with scope, model-only and condition', () => {
    expect(summarizeEffect({
      kind: 'weaponStat', stat: 's', change: 'improve', amount: 2,
      scope: { weapons: 'all', withKeywords: ['Melta', ' Torrent '] }, condition: 'vs selected unit'
    })).toBe('S ↑2 (Melta/Torrent) if vs selected unit')
    expect(summarizeEffect({ kind: 'reroll', roll: 'wound', only: '1s',
      scope: { weapons: 'melee' } })).toBe('Re-roll Wound 1s (melee)')
    expect(summarizeEffect({ kind: 'unitStat', stat: 'objectiveControl', change: 'set',
      setTo: '10', modelOnly: true })).toBe('OC = 10 (model only)')
  })

  it('joins an option\'s effects', () => {
    expect(summarizeOption({ id: 'o', name: '', effects: [
      { kind: 'roll', roll: 'hit', amount: 1 },
      { kind: 'keyword', keyword: 'Lethal Hits', scope: { weapons: 'melee' } }
    ] })).toBe('+1 Hit · Lethal Hits (melee)')
  })
})
