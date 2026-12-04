import { useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Camera } from 'lucide-react'
import type { Ability, BuffDefinition, Phase, Timing, TurnOwner } from '../types/roster'
import { effectiveTurnOwner } from '../lib/turnOwnerHeuristics'
import { TIMINGS, TIMING_LABELS } from '../lib/timing'
import { SafeMarkdownRenderer } from './SafeMarkdownRenderer'
import { ImageCropModal } from './ImageCropModal'
import { BuffRow } from './BuffEditorSheet'
import { readFileAsDataUrl } from '../lib/readFileAsDataUrl'

// Normalize a unit/datasheet name for comparison: strip the emphasis markup the
// export wraps datasheet names in (e.g. "^^**Blightlord Terminators^^**"), then
// uppercase and collapse whitespace. Without stripping, names parsed from a
// Leader ability never match the plain unit names and the "Attach to..."
// dropdown comes up empty.
function normalizeUnitName(name: string): string {
  return name.replace(/[*_^`]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()
}

// A Leader's ability lists the datasheets it can attach to as bulleted lines
// after "following units:". Extract those names so the "Attach to..." dropdown
// can be filtered. Returns null when no list is found (caller shows all units).
function extractAttachableUnitNames(abilities: Ability[]): Set<string> | null {
  const leaderAbility = abilities.find(a => /can be attached to the following units/i.test(a.description))
  if (!leaderAbility) return null

  const names = new Set<string>()
  for (const line of leaderAbility.description.split('\n')) {
    // Bulleted lines (■ ▪ • ▫ or -) hold the unit names; the trailing
    // explanatory paragraph has no bullet and is skipped.
    const match = line.match(/^\s*[■▪•▫-]\s*(.+?)\s*$/)
    if (match) names.add(normalizeUnitName(match[1]))
  }
  return names.size > 0 ? names : null
}

interface UnitAbilitiesSectionProps {
  units: Array<{
    id: string
    name: string
    abilities: Ability[]
  }>
  collapsedUnits: Set<string>
  onToggleCollapse: (unitId: string) => void
  onPhaseToggle: (id: string, phase: Phase) => void
  onTimingChange: (id: string, timing: Timing) => void
  onTurnOwnerChange: (id: string, turnOwner: TurnOwner) => void
  onNotesChange: (id: string, notes: string) => void
  onBuffsChange: (id: string, buffs: BuffDefinition[] | undefined) => void
  onResetAbility: (id: string) => void
  onAbilityRef: (id: string, node: HTMLDivElement | null) => void
  unitImages?: Record<string, string>
  onImagesChange?: (images: Record<string, string>) => void
  attachableUnits?: Array<{ id: string; name: string }>
  attachments?: Record<string, string>
  onAttachmentChange?: (leaderId: string, hostId: string) => void
}

export function UnitAbilitiesSection({
  units,
  collapsedUnits,
  onToggleCollapse,
  onPhaseToggle,
  onTimingChange,
  onTurnOwnerChange,
  onNotesChange,
  onBuffsChange,
  onResetAbility,
  onAbilityRef,
  unitImages,
  onImagesChange,
  attachableUnits,
  attachments,
  onAttachmentChange
}: UnitAbilitiesSectionProps) {
  const unitsWithAbilities = units.filter(unit => unit.abilities.length > 0)

  if (unitsWithAbilities.length === 0) return null

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-text mt-6">Unit Abilities</h2>
      {unitsWithAbilities.map(unit => {
        const isLeader = unit.abilities.some(a => /model can be attached/i.test(a.description))
        return (
          <UnitAbilityCard
            key={unit.id}
            unitName={unit.name}
            unitId={unit.id}
            abilities={unit.abilities}
            isCollapsed={collapsedUnits.has(unit.id)}
            onToggleCollapse={onToggleCollapse}
            onPhaseToggle={onPhaseToggle}
            onTimingChange={onTimingChange}
            onTurnOwnerChange={onTurnOwnerChange}
            onNotesChange={onNotesChange}
            onBuffsChange={onBuffsChange}
            onResetAbility={onResetAbility}
            onAbilityRef={onAbilityRef}
            unitImage={unitImages?.[unit.id]}
            onImageChange={onImagesChange ? (dataUrl) => onImagesChange({ ...unitImages, [unit.id]: dataUrl }) : undefined}
            isLeader={isLeader}
            attachableUnits={attachableUnits}
            currentAttachment={isLeader ? attachments?.[unit.id] : undefined}
            onAttachmentChange={isLeader ? (hostId) => onAttachmentChange?.(unit.id, hostId) : undefined}
          />
        )
      })}
    </div>
  )
}

interface UnitAbilityCardProps {
  unitName: string
  unitId: string
  abilities: Ability[]
  isCollapsed: boolean
  onToggleCollapse: (unitId: string) => void
  onPhaseToggle: (id: string, phase: Phase) => void
  onTimingChange: (id: string, timing: Timing) => void
  onTurnOwnerChange: (id: string, turnOwner: TurnOwner) => void
  onNotesChange: (id: string, notes: string) => void
  onBuffsChange: (id: string, buffs: BuffDefinition[] | undefined) => void
  onResetAbility: (id: string) => void
  onAbilityRef: (id: string, node: HTMLDivElement | null) => void
  unitImage?: string
  onImageChange?: (dataUrl: string) => void
  isLeader?: boolean
  attachableUnits?: Array<{ id: string; name: string }>
  currentAttachment?: string
  onAttachmentChange?: (hostId: string) => void
}

function UnitAbilityCard({
  unitName,
  unitId: _unitId,
  abilities,
  isCollapsed,
  onToggleCollapse,
  onPhaseToggle,
  onTimingChange,
  onTurnOwnerChange,
  onNotesChange,
  onBuffsChange,
  onResetAbility,
  onAbilityRef,
  unitImage,
  onImageChange,
  isLeader,
  attachableUnits,
  currentAttachment,
  onAttachmentChange
}: UnitAbilityCardProps) {
  const imageInputRef = useRef<HTMLInputElement>(null)
  // Uncropped data URL of the picked file; non-null while the crop modal is open.
  const [cropSource, setCropSource] = useState<string | null>(null)

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !onImageChange) return
    try {
      setCropSource(await readFileAsDataUrl(file))
    } catch {
      alert('Failed to process image.')
    }
    e.target.value = ''
  }
  const PHASES: Phase[] = ['Start of Game', 'Start of Battle Round', 'Command', 'Movement', 'Shooting', 'Charge', 'Fight']

  const unitId = _unitId
  // Datasheets this leader may attach to, per its ability text (null = no list).
  const allowedUnitNames = extractAttachableUnitNames(abilities)
  return (
    <div className="bg-surface p-4 rounded-lg border-l-4 border-surface2">
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          {unitImage ? (
            <img src={unitImage} alt={unitName} className="w-8 h-auto rounded flex-shrink-0" />
          ) : null}
          <button
            onClick={() => onToggleCollapse(unitId)}
            className="text-md font-semibold text-text hover:text-accent transition-colors text-left truncate"
          >
            {unitName}
          </button>
          {onImageChange && (
            <>
              <button
                onClick={() => imageInputRef.current?.click()}
                className="text-text2 hover:text-accent transition-colors flex-shrink-0"
                title="Upload unit image"
              >
                <Camera size={14} />
              </button>
              <input ref={imageInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageChange} />
              {cropSource && (
                <ImageCropModal
                  source={cropSource}
                  onSave={dataUrl => {
                    onImageChange(dataUrl)
                    setCropSource(null)
                  }}
                  onClose={() => setCropSource(null)}
                />
              )}
            </>
          )}
        </div>
        <button
          onClick={() => onToggleCollapse(unitId)}
          className="text-text2 hover:text-accent transition-colors flex-shrink-0"
        >
          {isCollapsed ? <ChevronDown size={20} /> : <ChevronUp size={20} />}
        </button>
      </div>
      {isLeader && attachableUnits && onAttachmentChange && (
        <div className="mb-3">
          <select
            value={currentAttachment ?? ''}
            onChange={e => onAttachmentChange(e.target.value)}
            className="w-full text-xs bg-surface2 border border-surface2 rounded px-2 py-1 text-text"
          >
            <option value="">Attach to...</option>
            {attachableUnits
              .filter(u => u.id !== unitId)
              // Restrict to datasheets named in this leader's ability; if the
              // ability has no parseable list, allowedUnitNames is null → show all.
              // The current attachment always stays listed: it can come from the
              // roster file, and a filtered-out option renders the select blank.
              .filter(u => u.id === currentAttachment
                || !allowedUnitNames || allowedUnitNames.has(normalizeUnitName(u.name)))
              .map(u => <option key={u.id} value={u.id}>{u.name}</option>)
            }
          </select>
        </div>
      )}
      {!isCollapsed && (
        <div className="space-y-4 mt-3">
          {abilities.map(ability => {
              const hasEmptyPhases = !ability.phases || ability.phases.length === 0
              return (
                <div
                  key={ability.id}
                  ref={(node) => onAbilityRef(ability.id, node)}
                  className={`border-b border-surface2/50 pb-4 last:border-0 last:pb-0 ${hasEmptyPhases ? 'pl-4 !border-l-4 !border-l-red-500' : ''}`}
                >
                  <div className="flex justify-between items-start mb-2">
                    <h4 className="font-semibold text-text">{ability.name}</h4>
                    <div className="flex gap-2">
                      {(ability.phases || []).length > 0 && (
                        <span className="text-xs bg-surface2 text-text2 px-2 py-1 rounded">
                          {(ability.phases || []).join(', ')}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mb-3 p-3 bg-surface2/50 rounded-lg">
                    <SafeMarkdownRenderer content={ability.description} className="text-text2 text-sm whitespace-pre-wrap" />
                  </div>

                  <div className="grid grid-cols-2 gap-2 mb-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs text-text2">Phases</label>
                        {(JSON.stringify(ability.phases) !== JSON.stringify(ability.autoDetectedPhases) || ability.timing !== ability.autoDetectedTiming || ability.turnOwner !== ability.autoDetectedTurnOwner) && (
                          <button
                            onClick={() => onResetAbility(ability.id)}
                            className="text-xs text-accent hover:text-accent/80"
                          >
                            auto
                          </button>
                        )}
                      </div>
                      <div className="space-y-1">
                        {PHASES.map(phase => {
                          const autoPhases = ability.autoDetectedPhases || []
                          const currentPhases = ability.phases || []
                          const isAutoSuggested = autoPhases.includes(phase)
                          const isChecked = currentPhases.includes(phase)

                          return (
                            <label key={phase} className="flex items-center gap-2 text-sm text-text">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => onPhaseToggle(ability.id, phase)}
                                className={isAutoSuggested ? 'accent-surface2' : 'accent-accent'}
                              />
                              <span className={isAutoSuggested ? 'text-text2' : ''}>
                                {phase}
                                {isAutoSuggested && <span className="ml-1 text-xs text-text2">(auto)</span>}
                              </span>
                            </label>
                          )
                        })}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <div>
                        <label className="text-xs text-text2 block mb-1">Timing</label>
                        <select
                          value={ability.timing || ability.autoDetectedTiming || ''}
                          onChange={(e) => onTimingChange(ability.id, e.target.value as Timing)}
                          className="w-full px-2 py-1 bg-surface2 border border-surface2 rounded text-text text-sm focus:outline-none focus:border-accent"
                        >
                          <option value="">
                            Auto ({ability.autoDetectedTiming ? TIMING_LABELS[ability.autoDetectedTiming] : 'None'})
                          </option>
                          {TIMINGS.map(timing => (
                            <option key={timing} value={timing}>{TIMING_LABELS[timing]}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs text-text2 block mb-1">Turn</label>
                        <select
                          value={effectiveTurnOwner(ability)}
                          onChange={(e) => onTurnOwnerChange(ability.id, e.target.value as TurnOwner)}
                          className="w-full px-2 py-1 bg-surface2 border border-surface2 rounded text-text text-sm focus:outline-none focus:border-accent"
                        >
                          <option value="yours">Yours</option>
                          <option value="opponent">Opponent</option>
                          <option value="either">Either</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <textarea
                    value={ability.notes || ''}
                    onChange={(e) => onNotesChange(ability.id, e.target.value)}
                    placeholder="Add notes..."
                    rows={2}
                    className="w-full px-3 py-1 bg-surface2 border border-surface2 rounded text-text placeholder-text2 text-sm focus:outline-none focus:border-accent resize-y"
                  />
                  <BuffRow
                    ability={ability}
                    onChange={buffs => onBuffsChange(ability.id, buffs)}
                  />
                </div>
              )
            })}
          </div>
      )}
    </div>
  )
}
