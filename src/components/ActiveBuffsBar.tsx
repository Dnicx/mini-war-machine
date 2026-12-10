import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronUp, User, X } from 'lucide-react'
import type { ActiveBuff } from '../types/roster'
import type { TargetUnit } from '../lib/unitFocus'
import { activeBuffLabel, summarizeEffect } from '../lib/buffs'
import { appIcon } from '../config/icons'

const BuffIcon = appIcon('buff')

// Units listed in a panel row before the rest collapse into "+N more".
const MAX_UNIT_NAMES = 3

// Thin bar sitting on top of the Play tab bar while any buff is active.
// Tapping it opens the panel listing each active buff, newest first, with
// a ✕ to switch it off. See docs/buff-design.md (step 7).

interface ActiveBuffsBarProps {
  activeBuffs: ActiveBuff[]
  targetUnits: TargetUnit[]
  unitImages: Record<string, string>
  onRemove: (id: string) => void
}

export function ActiveBuffsBar({
  activeBuffs, targetUnits, unitImages, onRemove
}: ActiveBuffsBarProps) {
  const [isOpen, setIsOpen] = useState(false)
  // Close once the last buff is removed, otherwise an empty panel lingers.
  const showPanel = isOpen && activeBuffs.length > 0

  if (activeBuffs.length === 0) return null

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="w-full flex items-center gap-2 px-3 py-1.5 bg-surface2 border-t
          border-surface2 text-xs text-accent"
      >
        <BuffIcon size={14} className="shrink-0" />
        <span className="font-semibold shrink-0">{activeBuffs.length} active</span>
        <span className="flex-1 min-w-0 truncate text-left text-text2">
          {activeBuffs.map(activeBuffLabel).join(' · ')}
        </span>
        <ChevronUp size={14} className="shrink-0" />
      </button>
      {showPanel && (
        <ActiveBuffsPanel
          activeBuffs={activeBuffs}
          targetUnits={targetUnits}
          unitImages={unitImages}
          onRemove={onRemove}
          onClose={() => setIsOpen(false)}
        />
      )}
    </>
  )
}

interface ActiveBuffsPanelProps extends ActiveBuffsBarProps {
  onClose: () => void
}

function ActiveBuffsPanel({
  activeBuffs, targetUnits, unitImages, onRemove, onClose
}: ActiveBuffsPanelProps) {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  // React events bubble through portals to the Play view root, which carries
  // the phase swipe handlers; stop them so the panel cannot drag the carousel.
  const stopTouch = (e: React.TouchEvent) => e.stopPropagation()

  const labelById = new Map(targetUnits.map(unit => [unit.unitId, unit.label]))
  const unitText = (unitIds: string[]) => {
    // A unit removed from the roster since activation has no label; skip it.
    const names = unitIds.flatMap(id => labelById.get(id) ?? [])
    // Covers army-wide buffs without storing the target type; an army
    // activation with units deselected falls back to the names.
    if (names.length > 1 && names.length === targetUnits.length) return 'All units'
    const extra = names.length - MAX_UNIT_NAMES
    const shown = names.slice(0, MAX_UNIT_NAMES).join(', ')
    return extra > 0 ? `${shown}, +${extra} more` : shown
  }

  // Unit id of the unit whose ability gave the buff; undefined for
  // stratagems and army abilities. sourceModel only holds a unit name, so
  // same-name squads are told apart by the group the buff was applied to.
  const sourceUnitId = (active: ActiveBuff): string | undefined => {
    const name = active.sourceModel
    if (!name) return undefined
    const groups = [
      ...targetUnits.filter(unit => active.unitIds.includes(unit.unitId)),
      ...targetUnits
    ]
    const group = groups.find(unit => unit.unitNames.includes(name))
    return group?.unitIds[group.unitNames.indexOf(name)]
  }

  const unitImagesFor = (active: ActiveBuff) => {
    const unitId = sourceUnitId(active)
    return unitId ? unitImages[unitId] : undefined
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
          <BuffIcon size={16} className="text-accent" />
          <h3 className="flex-1 text-sm font-semibold text-text">
            Active buffs ({activeBuffs.length})
          </h3>
          <button onClick={onClose} className="p-1 text-text2 hover:text-accent" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto p-3 space-y-2">
          {activeBuffs.map(active => (
            <div key={active.id} className="flex items-start gap-2 p-3 rounded-lg bg-surface2">
              {active.sourceModel && <SourceThumbnail image={unitImagesFor(active)} />}
              <div className="flex-1 min-w-0 text-sm">
                <span className="block font-semibold text-text">{activeBuffLabel(active)}</span>
                <span className="block text-xs text-accent">{unitText(active.unitIds)}</span>
                <span className="block text-xs text-text2">
                  {active.effects.map(effect => summarizeEffect(effect)).join(' · ')}
                </span>
                {active.note && (
                  <span className="block text-xs text-text2 italic">{active.note}</span>
                )}
              </div>
              <button
                onClick={() => onRemove(active.id)}
                className="p-1 text-text2 hover:text-accent"
                aria-label={`Remove ${activeBuffLabel(active)}`}
              >
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body
  )
}

// Picture of the unit whose ability gave the buff, or the same placeholder
// the unit cards use when it has none.
function SourceThumbnail({ image }: { image?: string }) {
  return image ? (
    <img src={image} alt="" className="w-10 h-10 rounded object-cover shrink-0" />
  ) : (
    <div className="w-10 h-10 rounded bg-surface3 flex items-center justify-center shrink-0">
      <User size={20} className="text-text2" />
    </div>
  )
}
