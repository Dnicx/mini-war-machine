import type { LucideIcon } from 'lucide-react'
import type { RollResult, StatResult } from '../lib/buffs'
import { BuffBalloonTrigger } from './BuffBalloon'
import { ModifierChip, RerollChip } from './StatTile'

// Pill under a model's stat tiles for values that are not datasheet tiles:
// invulnerable save and Feel No Pain (a value), Charge (roll chips only).
// See docs/buff-design.md.

interface StatPillProps {
  icon: LucideIcon
  label: string
  // Absent for Charge, which has no value of its own.
  buff?: StatResult
  roll?: RollResult
}

const isEmpty = (value: string) => !value || value === '-' || value === '—'

export function StatPill({ icon: Icon, label, buff, roll }: StatPillProps) {
  const changed = buff !== undefined && buff.value !== buff.base
  const hasRollChips = roll !== undefined && (roll.modifier !== 0 || roll.reroll !== null)
  const conditionals = [...(buff?.conditionals ?? []), ...(roll?.conditionals ?? [])]
  // A worsened value tints the pill red; any other buff tints it up-colored.
  const isDown = buff?.direction === 'down'
  const isBuffed = changed || hasRollChips

  let tint = 'bg-surface2 text-text'
  let iconColor = 'text-text2'
  if (isBuffed) {
    tint = isDown ? 'bg-buff-down/15 text-buff-down' : 'bg-buff-up/15 text-buff-up'
    iconColor = ''
  }

  const content = (
    <>
      <Icon size={14} strokeWidth={2.5} className={`shrink-0 ${iconColor}`} aria-hidden />
      {buff && (
        <span>
          {isEmpty(buff.value) ? '—' : buff.value}
          {changed && (
            <span className="ml-0.5 text-xs font-normal text-text2">
              ({isEmpty(buff.base) ? '—' : buff.base})
            </span>
          )}
        </span>
      )}
    </>
  )

  return (
    <div
      className={`flex items-center justify-center gap-1 h-7 px-1 rounded-full text-sm
        font-bold ${tint}`}
      title={label}
    >
      {conditionals.length > 0 ? (
        // Same hint as the tiles: conditional buffs are not in the value. A
        // border, not a text underline, so it also shows under Charge's icon.
        <BuffBalloonTrigger
          notes={conditionals}
          className="flex items-center gap-1 border-b-2 border-buff-cond"
        >
          {content}
        </BuffBalloonTrigger>
      ) : content}
      {roll && roll.modifier !== 0 && <ModifierChip modifier={roll.modifier} />}
      {roll && roll.reroll !== null && <RerollChip reroll={roll.reroll} />}
    </div>
  )
}
