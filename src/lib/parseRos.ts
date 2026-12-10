import { v4 as uuidv4 } from 'uuid'
import type { Roster, Unit, Ability, Weapon, Rule, Keyword, Model } from '../types/roster'
import { withFeelNoPain } from './feelNoPain'

// Helper function to extract ability from profile
function extractAbilityFromProfile(profile: Element, unitId: string, sourceUnit: string, prefix?: string): Ability | null {
  const abilityName = profile.getAttribute('name')
  if (!abilityName) return null

  const characteristics = profile.querySelectorAll('characteristics > characteristic')
  let description = ''
  characteristics.forEach((char) => {
    const charName = char.getAttribute('name')
    const charValue = char.textContent || ''
    if (charName === 'Description') description = charValue.trim()
  })

  return {
    id: prefix ? `${unitId}-${prefix}-${abilityName}` : `${unitId}-${abilityName}`,
    name: abilityName,
    description,
    sourceUnit
  }
}

// Helper function to extract weapon from profile
function extractWeaponFromProfile(profile: Element, count: number): Weapon | null {
  const weaponName = profile.getAttribute('name')
  if (!weaponName) return null

  const characteristics = profile.querySelectorAll('characteristics > characteristic')
  let range = '-'
  let attacks = '-'
  let damage = '-'
  let ap = '-'
  let bs = '-'
  let s = '-'
  const keywords: string[] = []
  // console.log( characteristics.item(0) )

  characteristics.forEach((char) => {
    const charName = char.getAttribute('name')
    const charValue = char.textContent?.trim() || '-'
    if (charName === 'Range') range = charValue
    if (charName === 'A') attacks = charValue
    if (charName === 'BS' || charName === 'WS') bs = charValue
    if (charName === 'S') s = charValue
    if (charName === 'AP') ap = charValue
    if (charName === 'D') damage = charValue
    if (charName === 'Keywords') {
      const keywordValue = charValue.split(',').map(k => k.trim())
      keywords.push(...keywordValue)
    }
    // console.log(`[Weapon] ${weaponName}: ${charName} = ${charValue}`)
  })

  return {
    name: weaponName,
    count,
    range,
    attacks,
    damage,
    ap,
    bs,
    s,
    keywords
  }
}

// Helper function to extract rule from profile
function extractRuleFromProfile(profile: Element, idPrefix: string, sourceUnit: string): Rule | null {
  const ruleName = profile.getAttribute('name')
  if (!ruleName) return null

  const description = profile.querySelectorAll('description')[0]?.textContent?.trim() || ''
  // console.log( ruleName, description)
  return {
    id: `${idPrefix}-rule-${ruleName}`,
    name: ruleName,
    description,
    sourceUnit
  }
}

// Extract invulnerable save value from an Abilities profile named "Invulnerable Save"
function extractInvulnerableSave(selectionEl: Element): string {
  const profiles = selectionEl.querySelectorAll(':scope > profiles > profile[typeName="Abilities"]')
  for (const profile of Array.from(profiles)) {
    if (profile.getAttribute('name')?.toLowerCase() === 'invulnerable save') {
      const desc = profile.querySelector('characteristics > characteristic[name="Description"]')
      const value = desc?.textContent?.trim()
      if (value) return value
    }
  }
  return '-'
}

// Helper function to extract model characteristics from typeName="Unit" profile
function extractModelCharacteristics(profile: Element): {
  movement: string
  toughness: string
  wounds: string
  save: string
  invulnerableSave: string
  leadership: string
  objectiveControl: string
} {
  const characteristics = profile.querySelectorAll('characteristics > characteristic')
  let movement = '-'
  let toughness = '-'
  let wounds = '-'
  let save = '-'
  let invulnerableSave = '-'
  let leadership = '-'
  let objectiveControl = '-'

  characteristics.forEach((char) => {
    const charName = char.getAttribute('name')
    const charValue = char.textContent?.trim() || '-'
    if (charName === 'M') movement = charValue
    if (charName === 'T') toughness = charValue
    if (charName === 'W') wounds = charValue
    // 10th edition exports use "SV"; 11th edition New Recruit exports renamed it to "Sv"
    if (charName === 'SV' || charName === 'Sv') save = charValue
    // 11th edition moved the invulnerable save into an "InSv" characteristic
    if (charName === 'Invulnerable Save' || charName === 'InSv') invulnerableSave = charValue
    if (charName === 'LD') leadership = charValue
    if (charName === 'OC') objectiveControl = charValue
  })

  return { movement, toughness, wounds, save, invulnerableSave, leadership, objectiveControl }
}

// Helper function to extract weapons from any element (model selection, wargear selection, etc.)
// The element's own number attribute is the total carried by the model group (a
// 1-model Land Raider can hold 2 Flamestorm Cannons), so it is not multiplied by
// the model count; modelCount only stands in when the attribute is missing.
function extractWeaponsFromElement(element: Element, modelCount: number): Weapon[] {
  const weapons: Weapon[] = []
  const count = parseInt(element.getAttribute('number') || String(modelCount))

  // Extract from typeName="Ranged Weapons"
  const rangedProfiles = element.querySelectorAll('profiles > profile[typeName="Ranged Weapons"]')
  rangedProfiles.forEach((profile) => {
    const weapon = extractWeaponFromProfile(profile, count)
    if (weapon) weapons.push(weapon)
  })

  // Extract from typeName="Melee Weapons"
  const meleeProfiles = element.querySelectorAll('profiles > profile[typeName="Melee Weapons"]')
  meleeProfiles.forEach((profile) => {
    const weapon = extractWeaponFromProfile(profile, count)
    if (weapon) {
      // Override range for melee
      weapons.push({ ...weapon, range: 'Melee' })
    }
  })

  return weapons
}

// Extract abilities from a selection
function extractAbilities(selection: Element, unitId: string, unitName: string): Ability[] {
  const abilities: Ability[] = []

  // Extract from profile[typeName="Abilities"]
  const abilityProfiles = selection.querySelectorAll('profiles > profile[typeName="Abilities"]')
  abilityProfiles.forEach((profile) => {
    const ability = extractAbilityFromProfile(profile, unitId, unitName)
    if (ability) abilities.push(ability)
  })

  // Extract from nested selections
  const nestedSelections = selection.querySelectorAll('selections selection')
  nestedSelections.forEach((nested) => {
    const nestedName = nested.getAttribute('name')
    const nestedAbilityProfiles = nested.querySelectorAll('profiles > profile[typeName="Abilities"]')
    nestedAbilityProfiles.forEach((profile) => {
      const ability = extractAbilityFromProfile(profile, unitId, unitName, nestedName ?? undefined)
      if (ability) abilities.push(ability)
    })
  })

  return abilities
}

// Extract keywords from a selection
function extractKeywords(selection: Element, unitId: string, unitName: string): Keyword[] {
  const keywords: Keyword[] = []
  const categories = selection.querySelectorAll(':scope > categories > category')
  categories.forEach((category) => {
    const keywordName = category.getAttribute('name')
    if (keywordName) {
      keywords.push({
        id: `${unitId}-keyword-${keywordName}`,
        name: keywordName,
        sourceUnit: unitName
      })
    }
  })
  return keywords
}

// Extract rules from a selection
function extractRules(selection: Element, unitId: string, unitName: string): Rule[] {
  const rules: Rule[] = []
  const ruleProfiles = selection.querySelectorAll('rules > rule')
  ruleProfiles.forEach((profile) => {
    const rule = extractRuleFromProfile(profile, unitId, unitName)
    if (rule) rules.push(rule)
  })
  return rules
}

// Extract wargear rules from a wargear selection
function extractWargearRules(wargearSelection: Element, modelId: string, modelName: string): Rule[] {
  const rules: Rule[] = []
  const ruleProfiles = wargearSelection.querySelectorAll('profiles > profile[typeName="Rules"]')
  ruleProfiles.forEach((profile) => {
    const rule = extractRuleFromProfile(profile, modelId, modelName)
    if (rule) rules.push(rule)
  })
  return rules
}

// Extract models from a selection
// For type="model" (character units): creates 1 model from the selection's own Unit profile
// For type="unit" (squad units): iterates nested model selections, using parent Unit profile as fallback
function extractModels(unitSelection: Element, unitId: string, unitName: string, isCharacterUnit: boolean): Model[] {
  const models: Model[] = []

  if (isCharacterUnit) {

    const modelProfile = unitSelection.querySelector('profiles > profile[typeName="Unit"]')

    // Character unit: create exactly one model from this selection
    const count = parseInt(unitSelection.getAttribute('number') || '1')
    const modelId = unitSelection.getAttribute('id') || `${unitId}-model`

    // Extract characteristics from the selection's own Unit profile
    let stats = { movement: '-', toughness: '-', wounds: '-', save: '-', invulnerableSave: '-', leadership: '-', objectiveControl: '-' }
    if (modelProfile) {
      stats = extractModelCharacteristics(modelProfile)
    }
    else {
      console.warn( unitName, 'character is missing model profile')
    }
    // Older (10th edition) exports keep the invuln in a separate Abilities profile
    // instead of the InSv characteristic
    if (stats.invulnerableSave === '-') {
      stats.invulnerableSave = extractInvulnerableSave(unitSelection)
    }

    // Extract weapons from direct wargear selections only; a descendant query would
    // also return wargear nested inside other wargear and double-count its weapons
    const wargearSelections = unitSelection.querySelectorAll(':scope > selections > selection')
    const modelWeapons: Weapon[] = []
    const modelRules: Rule[] = []

    wargearSelections.forEach((wargear) => {
      modelWeapons.push(...extractWeaponsFromElement(wargear, count))
      modelRules.push(...extractWargearRules(wargear, modelId, unitName))
    })

    models.push({
      id: modelId,
      name: unitName,
      count,
      ...stats,
      // Filled in from the unit's rules by mergeUnitModels.
      feelNoPain: '-',
      weapons: modelWeapons,
      rules: modelRules
    })
  } else {
    // Squad unit: iterate nested model selections
    const modelSelections = unitSelection.querySelectorAll('selections > selection[type="model"]')

    // get unit profile
    let unitStat = { movement: '-', toughness: '-', wounds: '-', save: '-', invulnerableSave: '-', leadership: '-', objectiveControl: '-' }
    const unitProfile = unitSelection.querySelector(`:scope > profiles > profile[typeName="Unit"]`)

    // extract unit profile
    if (unitProfile) {
      unitStat = extractModelCharacteristics(unitProfile)
    } else{
      console.warn( unitName, 'failed to extract unit stat' )
    }

    modelSelections.forEach((modelSelection) => {
      const modelName = modelSelection.getAttribute('name')
      if (!modelName) return

      const count = parseInt(modelSelection.getAttribute('number') || '1')
      const modelId = modelSelection.getAttribute('id') || `${unitId}-model-${modelName}`

      // Extract characteristics - try model's own Unit profile first, then fallback to parent
      let stats = { ...unitStat }
      const modelProfile = modelSelection.querySelector(`profiles > profile[typeName="Unit"]`)
      if (modelProfile) {
        stats = extractModelCharacteristics(modelProfile)
      }
      else {
        // use unit profile
        if (unitProfile)
          console.warn( unitName, modelName,'is using unit profile')
        else
          console.error( unitName, modelName, 'profile is blank')
      }
      // Same 10th edition fallback as the character path above
      if (stats.invulnerableSave === '-') {
        const invuln = extractInvulnerableSave(modelSelection)
        stats.invulnerableSave = invuln !== '-' ? invuln : extractInvulnerableSave(unitSelection)
      }

      // Direct wargear selections only, see comment on the character path above
      const wargearSelections = modelSelection.querySelectorAll(':scope > selections > selection')
      const modelWeapons: Weapon[] = []
      const modelRules: Rule[] = []

      wargearSelections.forEach((wargear) => {
        modelWeapons.push(...extractWeaponsFromElement(wargear, count))
        modelRules.push(...extractWargearRules(wargear, modelId, modelName))
      })

      models.push({
        id: modelId,
        name: modelName,
        count,
        ...stats,
        // Filled in from the unit's rules by mergeUnitModels.
        feelNoPain: '-',
        weapons: modelWeapons,
        rules: modelRules
      })
    })
  }

  return models
}

// Within each unit, deduplicate abilities/keywords/rules by name and merge
// models that share a name (summing their counts). Distinct units are NOT
// merged, even when they share a datasheet name: two units of the same
// datasheet can carry different loadouts, so collapsing them would drop one
// loadout's weapons and report the wrong model count for the unit. Shared with
// parseRosJson.ts.
export function mergeUnitModels(units: Unit[]): Unit[] {
  return units.map(unit => {
    // Deduplicate abilities (a rule/ability can be collected more than once,
    // e.g. from several weapons that share a keyword)
    const abilities: Ability[] = []
    const abilityNames = new Set<string>()
    unit.abilities.forEach(ability => {
      if (!abilityNames.has(ability.name)) {
        abilityNames.add(ability.name)
        abilities.push(ability)
      }
    })

    // Deduplicate keywords
    const keywords: Keyword[] = []
    const keywordNames = new Set<string>()
    unit.keywords.forEach(keyword => {
      if (!keywordNames.has(keyword.name)) {
        keywordNames.add(keyword.name)
        keywords.push(keyword)
      }
    })

    // Deduplicate rules
    const rules: Rule[] = []
    const ruleNames = new Set<string>()
    unit.rules.forEach(rule => {
      if (!ruleNames.has(rule.name)) {
        ruleNames.add(rule.name)
        rules.push(rule)
      }
    })

    // Merge same-name models within this unit, summing counts
    const modelsByName = new Map<string, Model>()
    unit.models.forEach(model => {
      const existing = modelsByName.get(model.name)
      if (existing) {
        existing.count += model.count
      } else {
        modelsByName.set(model.name, { ...model })
      }
    })

    // Feel No Pain comes from rules, which are only complete at this point.
    return withFeelNoPain({
      ...unit,
      abilities,
      keywords,
      rules,
      models: Array.from(modelsByName.values())
    })
  })
}

// Extract army-wide abilities
function extractArmyAbilities(force: Element): Ability[] {
  const armyAbilities: Ability[] = []
  const sharedRulesSelector = force.querySelector('rules')
  const sharedRules = sharedRulesSelector?.querySelectorAll( 'rule' ) ?? []
  sharedRules.forEach((rule) => {
    const ruleName = rule.getAttribute('name')
    const description = rule.querySelector('description')?.textContent?.trim() || ''
    if (ruleName) {
      armyAbilities.push({
        id: `army-${ruleName}`,
        name: ruleName,
        description
      })
    }
  })

  // get rules from every detachment (11th edition allows more than one)
  const detachmentRulesSelections = findDetachmentSelections(force)
  if (detachmentRulesSelections.length === 0) {
    console.error( 'Can\'t find detachment rules' )
  }
  detachmentRulesSelections.forEach((detachmentRulesSelection) => {
    const rules = detachmentRulesSelection.querySelectorAll(':scope > rules > rule')
    rules.forEach((rule) => {
      const ruleName = rule.getAttribute('name')
      const description = rule.querySelector('description')?.textContent?.trim() || ''
      if (ruleName) {
        armyAbilities.push({
          id: `army-${ruleName}`,
          name: ruleName,
          description
        })
      }
    })
  })
  return armyAbilities
}

// Find every chosen detachment inside "Detachment" configuration selections
function findDetachmentSelections(force: Element): Element[] {
  const result: Element[] = []
  force.querySelectorAll(':scope > selections > selection[name="Detachment"]')
    .forEach((selection) => {
      selection.querySelectorAll(
        ':scope > selections > selection[group="Detachment"], ' +
        ':scope > selections > selection[group="Detachments"]'
      ).forEach((det) => result.push(det))
    })
  return result
}

export async function parseRosFile(file: File, debug: boolean = false): Promise<Roster> {
  const text = await file.text()
  const parser = new DOMParser()
  const doc = parser.parseFromString(text, 'text/xml')

  const rosterElement = doc.querySelector('roster')
  if (!rosterElement) {
    throw new Error('Invalid .ros file: no roster element found')
  }

  const rosterName = rosterElement.getAttribute('name') || 'Unknown Roster'
  const rosterId = uuidv4()
  const points = parseInt(rosterElement.querySelector('costs > cost')?.getAttribute('value') || '0')

  // Get faction from force
  const force = doc.querySelector('forces > force')
  const faction = force?.getAttribute('catalogueName') || 'Unknown Faction'

  // Get every detachment from force selections (11th edition allows more than one)
  const detachmentNames = force
    ? findDetachmentSelections(force)
        .map(det => det.getAttribute('name'))
        .filter((name): name is string => !!name)
    : []

  // Extract units
  const units: Unit[] = []
  const selectionsEl = force?.querySelector('selections')
  const selections = selectionsEl ? Array.from(selectionsEl.querySelectorAll(':scope > selection[from="entry"]')) : []

  selections.forEach((selection) => {
    const name = selection.getAttribute('name')
    const type = selection.getAttribute('type')
    // console.log('unit name:', name, 'type:', type)
    if (!name) return

    // Skip upgrade selections
    if (type === 'upgrade') return

    const unitId = selection.getAttribute('id') || `${rosterId}-${name}`
    // A unit's cost is spread across its own costs plus nested selections
    // (enhancements, paid wargear), so sum every pts cost in the subtree
    let unitPoints = 0
    selection.querySelectorAll('costs > cost[name="pts"]').forEach((cost) => {
      unitPoints += Number(cost.getAttribute('value') || '0')
    })

    const abilities = extractAbilities(selection, unitId, name)
    const keywords = extractKeywords(selection, unitId, name)
    const rules = extractRules(selection, unitId, name)
    const isCharacterUnit = type === 'model'
    const models = extractModels(selection, unitId, name, isCharacterUnit)

    units.push({
      id: unitId,
      name,
      points: unitPoints,
      abilities,
      rules,
      keywords,
      models
    })
  })

  // Merge models within each unit (same-name units are kept separate)
  const mergedUnits = mergeUnitModels(units)

  // Extract army abilities
  const armyAbilities = force ? extractArmyAbilities(force) : []

  const roster: Roster = {
    id: rosterId,
    name: rosterName,
    faction,
    detachments: detachmentNames,
    points,
    units: mergedUnits,
    armyAbilities
  }

  // Debug: dump roster to JSON file
  if (debug) {
    downloadRosterDebug(roster)
  }

  return roster
}

// Trigger a browser download of the parsed roster. Shared with parseRosJson.ts
export function downloadRosterDebug(roster: Roster) {
  const json = JSON.stringify(roster, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `roster-debug-${roster.id}.json`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
