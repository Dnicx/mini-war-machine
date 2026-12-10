import { RefreshCw } from 'lucide-react'
import type { RollResult, StatResult } from '../lib/buffs'
import { BuffBalloonTrigger } from './BuffBalloon'

interface StatTileProps {
  label: string
  value: string
  highlight?: boolean
  // Active buff result for this characteristic (Play mode only).
  buff?: StatResult
  // Roll buffs shown in this tile: Hit on BS/WS, Wound on S, Damage on D,
  // Advance on M.
  roll?: RollResult
}

const isEmpty = (value: string) => !value || value === '-' || value === '—'

// Filled die with three pips, drawn inline: lucide's dice are outlines,
// which read poorly at chip size.
function DieIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-3 h-3 shrink-0" aria-hidden>
      <rect x="2" y="2" width="20" height="20" rx="5" className="fill-current" />
      <circle cx="8" cy="8" r="1.9" className="fill-surface2" />
      <circle cx="12" cy="12" r="1.9" className="fill-surface2" />
      <circle cx="16" cy="16" r="1.9" className="fill-surface2" />
    </svg>
  )
}

const chipClass = (up: boolean) =>
  `inline-flex items-center gap-0.5 px-1 rounded-full
  ${up ? 'text-buff-up bg-buff-up/20' : 'text-buff-down bg-buff-down/20'}`

// Roll modifier chip, e.g. "🎲+1". Shared with StatPill (Charge).
export function ModifierChip({ modifier }: { modifier: number }) {
  return (
    <span className={chipClass(modifier > 0)}>
      <DieIcon />{modifier > 0 ? '+1' : '−1'}
    </span>
  )
}

// Re-roll chip; an empty label means re-roll all.
export function RerollChip({ reroll }: { reroll: string }) {
  return (
    <span className={chipClass(true)}>
      <RefreshCw size={11} strokeWidth={3} className="shrink-0" />
      <DieIcon />{reroll}
    </span>
  )
}

export function StatTile({ label, value, highlight, buff, roll }: StatTileProps) {
  const displayValue = isEmpty(value) ? '—' : value
  const changed = buff !== undefined && buff.value !== buff.base
  const shownValue = changed ? buff.value : displayValue
  const conditionals = [...(buff?.conditionals ?? []), ...(roll?.conditionals ?? [])]
  const hasRollChips = roll !== undefined && (roll.modifier !== 0 || roll.reroll !== null)

  let valueColor = highlight ? 'text-accent' : 'text-text'
  if (buff?.direction === 'up') valueColor = 'text-buff-up'
  else if (buff?.direction === 'down') valueColor = 'text-buff-down'

  const valueContent = (
    <>
      {shownValue}
      {changed && (
        <span className="ml-1 text-xs font-normal text-text2">
          ({isEmpty(buff.base) ? '—' : buff.base})
        </span>
      )}
    </>
  )

  return (
    <div className="bg-surface2 rounded-lg p-2 text-center min-w-[3.5rem]">
      <div className="text-text2 text-xs uppercase tracking-wide">{label}</div>
      {conditionals.length > 0 ? (
        // Conditional buffs are not in the value; the amber underline hints
        // that tapping shows them.
        <BuffBalloonTrigger
          notes={conditionals}
          className={`font-bold text-base ${valueColor} underline
            decoration-2 decoration-buff-cond underline-offset-4`}
        >
          {valueContent}
        </BuffBalloonTrigger>
      ) : (
        <div className={`font-bold text-base ${valueColor}`}>{valueContent}</div>
      )}
      {hasRollChips && (
        // Fixed slots, modifier left and re-roll right, so a chip is always
        // in the same place whichever of the two is active.
        <div className="grid grid-cols-2 gap-x-1 mt-1 text-xs font-bold">
          <span className="justify-self-end">
            {roll.modifier !== 0 && <ModifierChip modifier={roll.modifier} />}
          </span>
          <span className="justify-self-start">
            {roll.reroll !== null && <RerollChip reroll={roll.reroll} />}
          </span>
        </div>
      )}
    </div>
  )
}
