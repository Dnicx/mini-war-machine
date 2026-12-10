import type { Rule, Unit } from '../types/roster'

// Feel No Pain is not a datasheet characteristic: exports carry it as a rule
// named "Feel No Pain 5+". A bare "Feel No Pain" rule (e.g. Norn Emissary)
// only describes a conditional one in its text, so it gives no base value.
// Shared by the roster parsers and the stored-roster migration.

const FEEL_NO_PAIN_PATTERN = /^feel no pain\s+(\d)\+$/i

// Best (lowest) "X+" named by the rules, or '-' when none names a value.
export function feelNoPainFromRules(rules: Rule[]): string {
  const values = rules
    .map(rule => FEEL_NO_PAIN_PATTERN.exec(rule.name.trim()))
    .filter((match): match is RegExpExecArray => match !== null)
    .map(match => Number(match[1]))
  // A model with several Feel No Pains uses only one, so the best is shown.
  return values.length > 0 ? `${Math.min(...values)}+` : '-'
}

// Sets each model's feelNoPain from its own rules and the unit's rules (a unit
// rule covers every model, a wargear rule only its model).
export function withFeelNoPain(unit: Unit): Unit {
  return {
    ...unit,
    models: unit.models.map(model => ({
      ...model,
      feelNoPain: feelNoPainFromRules([...unit.rules, ...model.rules])
    }))
  }
}
