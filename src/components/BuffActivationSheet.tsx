import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronLeft, User, X } from 'lucide-react'
import type { Ability, BuffDefinition, BuffOption } from '../types/roster'
import type { TargetUnit } from '../lib/unitFocus'
import { resolveBuffTarget } from '../lib/buffTarget'
import { summarizeBuff, summarizeOption } from '../lib/buffs'

// Steps of activating a buff from its ⚡: which buff (if the ability has
// several), which option (pick-one), then which units (unless the target
// resolves directly). The opener applies the no-choice case itself and
// only opens the sheet when a choice is needed. See docs/buff-design.md.

interface BuffActivationSheetProps {
  ability: Ability
  buffs: BuffDefinition[]
  fromUnitId?: string
  targetUnits: TargetUnit[]
  armyTerms: string[]
  unitImages: Record<string, string>
  onActivate: (buff: BuffDefinition, option: BuffOption, unitIds: string[]) => void
  onClose: () => void
}

export function BuffActivationSheet({
  ability, buffs, fromUnitId, targetUnits, armyTerms, unitImages, onActivate, onClose
}: BuffActivationSheetProps) {
  const [buff, setBuff] = useState<BuffDefinition | null>(buffs.length === 1 ? buffs[0] : null)
  const [option, setOption] = useState<BuffOption | null>(
    buffs.length === 1 && buffs[0].options.length === 1 ? buffs[0].options[0] : null
  )

  const resolution = buff && option
    ? resolveBuffTarget(buff, ability, targetUnits, armyTerms, fromUnitId)
    : null
  const [selectedIds, setSelectedIds] = useState<string[] | null>(null)
  // Preselection depends on the chosen buff, so it is seeded lazily.
  const selected = selectedIds ?? (resolution?.kind === 'pick' ? resolution.preselectedIds : [])

  // Called from clicks, not an effect, so StrictMode cannot activate twice.
  // A target that needs no choice applies right away.
  const choose = (nextBuff: BuffDefinition, nextOption: BuffOption) => {
    const next = resolveBuffTarget(nextBuff, ability, targetUnits, armyTerms, fromUnitId)
    if (next.kind === 'apply') onActivate(nextBuff, nextOption, next.unitIds)
    else { setBuff(nextBuff); setOption(nextOption) }
  }

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  // React events bubble through portals to the Play view root, which carries
  // the phase swipe handlers; stop them so the sheet cannot drag the carousel.
  const stopTouch = (e: React.TouchEvent) => e.stopPropagation()

  const goBack = () => {
    setSelectedIds(null)
    if (option && buff && buff.options.length > 1) setOption(null)
    else if (buffs.length > 1) { setOption(null); setBuff(null) }
  }
  const canGoBack = (option && buff && buff.options.length > 1) || (buff && buffs.length > 1)

  const toggleUnit = (unitId: string) => setSelectedIds(
    selected.includes(unitId) ? selected.filter(id => id !== unitId) : [...selected, unitId]
  )

  let title = 'Choose buff'
  let body: React.ReactNode = null
  if (!buff) {
    body = buffs.map(candidate => (
      <button
        key={candidate.id}
        onClick={() => {
          if (candidate.options.length === 1) choose(candidate, candidate.options[0])
          else setBuff(candidate)
        }}
        className="w-full text-left p-3 rounded-lg bg-surface2 text-sm"
      >
        <span className="block font-semibold text-text">{candidate.name || 'Buff'}</span>
        <span className="block text-text2">{summarizeBuff(candidate)}</span>
      </button>
    ))
  } else if (!option) {
    title = 'Choose option'
    body = buff.options.map(candidate => (
      <button
        key={candidate.id}
        onClick={() => choose(buff, candidate)}
        className="w-full text-left p-3 rounded-lg bg-surface2 text-sm"
      >
        <span className="block font-semibold text-text">{candidate.name || 'Option'}</span>
        <span className="block text-text2">{summarizeOption(candidate)}</span>
      </button>
    ))
  } else if (resolution?.kind === 'pick') {
    title = 'Choose units'
    const { candidates, eligibleIds } = resolution
    body = (
      <>
        <p className="text-xs text-text2">
          {option.name ? `${option.name}: ` : ''}{summarizeOption(option)}
        </p>
        {eligibleIds.length > 0 && eligibleIds.length < candidates.length && (
          <button
            onClick={() => setSelectedIds(eligibleIds)}
            className="text-xs text-accent"
          >
            Select all eligible ({eligibleIds.length})
          </button>
        )}
        <div className="grid grid-cols-3 gap-2">
          {candidates.map(unit => {
            const isSelected = selected.includes(unit.unitId)
            const isEligible = eligibleIds.includes(unit.unitId)
            const image = unitImages[unit.imageUnitId]
            return (
              <button
                key={unit.unitId}
                onClick={() => toggleUnit(unit.unitId)}
                className={`relative flex flex-col items-center gap-1 p-2 rounded-lg text-xs
                  text-center border-2
                  ${isSelected
                    ? 'border-accent bg-accent/20 text-accent'
                    : 'border-transparent bg-surface2 text-text'}
                  ${isEligible || isSelected ? '' : 'opacity-40'}`}
              >
                {isSelected && (
                  <Check size={14} className="absolute top-1 right-1 text-accent" />
                )}
                {image ? (
                  <img src={image} alt="" className="w-14 h-14 rounded object-cover" />
                ) : (
                  <div className="w-14 h-14 rounded bg-surface3 flex items-center justify-center">
                    <User size={24} className="text-text2" />
                  </div>
                )}
                <span className="leading-tight break-words">{unit.label}</span>
              </button>
            )
          })}
        </div>
      </>
    )
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-end bg-black/60"
      onClick={onClose}
      onTouchStart={stopTouch}
      onTouchMove={stopTouch}
      onTouchEnd={stopTouch}
    >
      <div
        className="bg-surface border-t border-surface2 rounded-t-2xl w-full max-h-[75vh]
          flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-surface2">
          {canGoBack && (
            <button onClick={goBack} className="p-1 text-text2 hover:text-accent" aria-label="Back">
              <ChevronLeft size={18} />
            </button>
          )}
          <h3 className="flex-1 min-w-0 text-sm font-semibold text-text truncate">
            {title} · {ability.name}
          </h3>
          <button onClick={onClose} className="p-1 text-text2 hover:text-accent" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto p-3 space-y-2">{body}</div>
        {resolution?.kind === 'pick' && buff && option && (
          <div className="px-4 py-3 border-t border-surface2">
            <button
              disabled={selected.length === 0}
              onClick={() => onActivate(buff, option, selected)}
              className="w-full py-2 rounded bg-accent text-white text-sm font-semibold
                disabled:opacity-40"
            >
              Activate on {selected.length} unit{selected.length === 1 ? '' : 's'}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}
