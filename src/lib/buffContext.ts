import { createContext, useContext } from 'react'
import type { Ability, ActiveBuff, BuffDefinition } from '../types/roster'

// Buff state for Play mode, provided by PlayDashboard. A context (rather
// than props) because the cards that activate buffs sit 2–5 levels deep in
// three separate views, and the components in between do not use it.
export interface BuffContextValue {
  activeBuffs: ActiveBuff[]
  // Buffs defined in the Planner for this ability or stratagem; [] if none.
  buffsFor: (ability: Ability) => BuffDefinition[]
  // Starts activation (opens the activation sheet). fromUnitId: the unit
  // whose detail screen the card is on, if any.
  activate: (ability: Ability, fromUnitId?: string) => void
  removeActiveBuff: (id: string) => void
}

export const BuffContext = createContext<BuffContextValue | null>(null)

// null outside Play mode: cards then show no ⚡ button.
export function useBuffs(): BuffContextValue | null {
  return useContext(BuffContext)
}
