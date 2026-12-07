import { appIcon } from '../config/icons'
import type { Ability } from '../types/roster'
import { useBuffs } from '../lib/buffContext'

// Not lucide's Zap: that is already the Charge phase icon in the same strip.
const BuffIcon = appIcon('buff')

// Buff button at the bottom of a Play card's right-hand strip. Only shown in Play mode
// and only for abilities with a buff defined in the Planner.
export function BuffActivateButton({ ability, unitId }: { ability: Ability, unitId?: string }) {
  const buffs = useBuffs()
  if (!buffs || buffs.buffsFor(ability).length === 0) return null
  // Matched by name: the same ability has different ids in the phase view
  // (shared) and the unit detail (per unit).
  const isActive = buffs.activeBuffs.some(active => active.abilityName === ability.name)

  return (
    <button
      type="button"
      // The card itself toggles collapse on click.
      onClick={e => {
        e.stopPropagation()
        buffs.activate(ability, unitId)
      }}
      className={`mt-auto p-1 rounded ${isActive ? 'text-accent' : 'text-text2/60'}
        hover:text-accent`}
      aria-label={`Activate buff: ${ability.name}`}
    >
      <BuffIcon size={18} fill={isActive ? 'currentColor' : 'none'} />
    </button>
  )
}
