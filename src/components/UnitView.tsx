import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { User } from 'lucide-react'
import type { Roster, Unit, Ability, Model, Phase } from '../types/roster'
import { UnitDetail } from './UnitDetail'
import { KeywordPill } from './KeywordPill'
import { loadKeywordColors, saveKeywordColors, normalizeKeyword } from '../lib/storage'
import { useBuffs } from '../lib/buffContext'
import {
  appliedEffectsForUnit, buffModel, type AppliedEffect, type BuffDirection
} from '../lib/buffs'

interface UnitViewProps {
  roster: Roster
  unitImages: Record<string, string>
  onImagesChange: (images: Record<string, string>) => void
  attachments?: Record<string, string>
  // leaderUnitId → "Leading" / "Supporting", from the roster file's
  // associations. Absent for attachments made by hand in the Planner.
  attachmentRoles?: Record<string, string>
  // Ability notes keyed by ability id (from the saved plan).
  abilityNotes?: Record<string, string>
  // Ability phases keyed by ability id (from heuristics/plan) for phase icons.
  abilityPhases?: Record<string, Phase[]>
  // Common abilities expanded per unit (keyed by unit id) for unit detail.
  commonAbilitiesByUnit?: Record<string, Ability[]>
}

// Keywords hidden in the unit list view (still shown in unit detail).
// Add lowercase names here to suppress them. Prefix-based rules are below.
const REDUNDANT_KEYWORDS = new Set([
  'epic hero',
  'character',
  'imperium',
  'chaos',
])

// Keywords whose names start with any of these prefixes are also hidden.
const REDUNDANT_KEYWORD_PREFIXES = [
  'faction:',
]

function UnitStatBlock({ unit, appliedEffects }: {
  unit: Unit
  appliedEffects: AppliedEffect[]
}) {
  const groups = new Map<string, { names: string[]; m: typeof unit.models[0]; models: Model[] }>()
  for (const model of unit.models) {
    const key = [model.movement, model.toughness, model.save, model.wounds, model.leadership, model.objectiveControl].join('|')
    const existing = groups.get(key)
    if (existing) {
      existing.names.push(model.name)
      existing.models.push(model)
    } else groups.set(key, { names: [model.name], m: model, models: [model] })
  }
  const entries = Array.from(groups.values())
  const showNames = entries.length > 1

  // Invulnerable save and Feel No Pain are listed once for the unit, as each
  // distinct value across its models. Each model is buffed with its line's
  // names, so a model-only buff on a shared line is left out like elsewhere.
  const distinctValues = (stat: 'invulnerableSave' | 'feelNoPain') => {
    const results = entries.flatMap(({ names, models }) => models.map(model =>
      appliedEffects.length > 0
        ? buffModel(model, appliedEffects, names).stats[stat]
        : { value: model[stat], direction: null }))
    const seen = new Map<string, BuffDirection>()
    for (const { value, direction } of results) {
      if (value && value !== '-' && !seen.has(value)) seen.set(value, direction)
    }
    return Array.from(seen, ([value, direction]) => ({ value, direction }))
  }
  const extraStats = [
    { label: 'Inv. Save', values: distinctValues('invulnerableSave') },
    { label: 'FNP', values: distinctValues('feelNoPain') }
  ].filter(({ values }) => values.length > 0)
  const directionColor = (direction: BuffDirection) => {
    if (direction === 'up') return 'text-buff-up'
    if (direction === 'down') return 'text-buff-down'
    return 'text-text'
  }

  return (
    <div>
      <div className="space-y-0.5">
        {entries.map(({ names, m }) => {
          // Compact line: only unconditional changes, as a recolored value.
          // A model-only buff on a shared line is conditional, so it is left out.
          const buffed = appliedEffects.length > 0 ? buffModel(m, appliedEffects, names) : null
          return (
            <div key={names.join(',')} className="text-xs leading-relaxed">
              {showNames && (
                <span className="font-semibold text-text">{names.join(' / ')}{'  '}</span>
              )}
              <span className="text-sm/3">
                {([
                  ['M', 'movement'], ['T', 'toughness'], ['Sv', 'save'],
                  ['W', 'wounds'], ['Ld', 'leadership'], ['OC', 'objectiveControl'],
                ] as const).map(([label, stat], i) => {
                  const result = buffed?.stats[stat]
                  const color = directionColor(result?.direction ?? null)
                  return (
                    <span key={label}>
                      {i > 0 && ' '}
                      <span className="text-text/40">{label} </span>
                      <span className={`${color} font-medium`}>{result?.value ?? m[stat]}</span>
                    </span>
                  )
                })}
              </span>
            </div>
          )
        })}
      </div>
      {extraStats.length > 0 && (
        <div className="mt-0.5 text-xs leading-relaxed">
          {extraStats.map(({ label, values }, statIndex) => (
            <span key={label} className={statIndex > 0 ? 'ml-2' : ''}>
              <span className="text-text/40">{label} </span>
              {values.map(({ value, direction }, valueIndex) => (
                <span key={value}>
                  {valueIndex > 0 && <span className="text-text/40"> / </span>}
                  <span className={`${directionColor(direction)} font-medium`}>{value}</span>
                </span>
              ))}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export function UnitView({ roster, unitImages, onImagesChange, attachments = {}, attachmentRoles = {}, abilityNotes = {}, abilityPhases = {}, commonAbilitiesByUnit = {} }: UnitViewProps) {
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null)
  const [keywordColors, setKeywordColors] = useState<Record<string, number>>(loadKeywordColors)
  // Null outside Play mode's buff provider: stats then show unbuffed.
  const activeBuffs = useBuffs()?.activeBuffs ?? []
  // Activations are stored against the host (bodyguard) unit id, so an
  // attached leader takes its host's buffs. A stale attachment to a unit no
  // longer in the roster leaves it standalone, as in buildTargetUnits.
  const effectsFor = (unitId: string) => {
    const hostId = attachments[unitId]
    const hasHost = hostId !== undefined && roster.units.some(unit => unit.id === hostId)
    return appliedEffectsForUnit(activeBuffs, hasHost ? hostId : unitId)
  }

  // Assign a palette slot to a keyword name (globally, by normalized name).
  const setKeywordColor = (name: string, slot: number) => {
    setKeywordColors(prev => {
      const next = { ...prev }
      if (slot > 0) next[normalizeKeyword(name)] = slot
      else delete next[normalizeKeyword(name)]
      saveKeywordColors(next)
      return next
    })
  }

  // List scroll position captured when opening a unit; null when there is
  // nothing to restore (initial mount, or already restored).
  const listScrollYRef = useRef<number | null>(null)

  const selectUnit = (id: string) => {
    listScrollYRef.current = window.scrollY
    window.history.pushState({ unitDetail: id }, '')
    setSelectedUnitId(id)
  }

  // Layout effect so the jump happens before paint: otherwise the detail
  // would flash at the list's scroll depth, and the list at the detail's.
  useLayoutEffect(() => {
    if (selectedUnitId) {
      window.scrollTo(0, 0)
    } else if (listScrollYRef.current !== null) {
      window.scrollTo(0, listScrollYRef.current)
      listScrollYRef.current = null
    }
  }, [selectedUnitId])

  const closeUnit = () => setSelectedUnitId(null)

  useEffect(() => {
    if (!selectedUnitId) return
    const handlePopState = () => setSelectedUnitId(null)
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [selectedUnitId])

  // Build inverse map: hostUnitId → leader units attached to it
  const leadersByHost = new Map<string, Unit[]>()
  for (const unit of roster.units) {
    const hostId = attachments[unit.id]
    if (hostId) {
      // add leader unit to host
      const arr = leadersByHost.get(hostId) ?? []
      arr.push(unit)
      leadersByHost.set(hostId, arr)
    }
  }

  // Leaders with an assigned host are rendered inside the host card, not standalone
  const attachedLeaderIds = new Set(
    Object.entries(attachments)
      .filter(([, hostId]) => hostId)
      .map(([leaderId]) => leaderId)
  )

  const topLevelUnits = roster.units.filter(u => !attachedLeaderIds.has(u.id))

  const selectedUnit = selectedUnitId ? roster.units.find(u => u.id === selectedUnitId) : null
  const attachedLeadersForSelected = selectedUnit ? (leadersByHost.get(selectedUnit.id) ?? []) : []

  if (selectedUnit) {
    return (
      <UnitDetail
        unit={selectedUnit}
        attachedUnits={attachedLeadersForSelected}
        attachmentRoles={attachmentRoles}
        unitImages={unitImages}
        onImagesChange={onImagesChange}
        onBack={closeUnit}
        abilityNotes={abilityNotes}
        abilityPhases={abilityPhases}
        commonAbilitiesByUnit={commonAbilitiesByUnit}
        keywordColors={keywordColors}
        onKeywordColor={setKeywordColor}
        appliedEffects={effectsFor(selectedUnit.id)}
      />
    )
  }

  return (
    <div className="space-y-3 pb-20">
      {roster.units.length === 0 ? (
        <p className="text-text2 text-center py-12 text-sm">No units in roster</p>
      ) : (
        topLevelUnits.map(unit => {
          const attachedLeaders = leadersByHost.get(unit.id) ?? []
          const hasAttachments = attachedLeaders.length > 0

          if (hasAttachments) {
            // Outer wrapper groups host + leaders as separate cards
            return (
              <div key={unit.id} className="bg-surface2/30 rounded-2xl p-1.5 space-y-1.5">
                <UnitCard unit={unit} unitImages={unitImages} onSelect={selectUnit}
                  commonAbilities={commonAbilitiesByUnit[unit.id] ?? []}
                  keywordColors={keywordColors} onKeywordColor={setKeywordColor}
                  appliedEffects={effectsFor(unit.id)} />
                {attachedLeaders.map(leader => (
                  <UnitCard key={leader.id} unit={leader} unitImages={unitImages} onSelect={selectUnit}
                    commonAbilities={commonAbilitiesByUnit[leader.id] ?? []}
                    roleLabel={attachmentRoles[leader.id]}
                    keywordColors={keywordColors} onKeywordColor={setKeywordColor}
                    appliedEffects={effectsFor(leader.id)} />
                ))}
              </div>
            )
          }

          return (
            <UnitCard key={unit.id} unit={unit} unitImages={unitImages} onSelect={selectUnit}
              commonAbilities={commonAbilitiesByUnit[unit.id] ?? []}
              keywordColors={keywordColors} onKeywordColor={setKeywordColor}
              appliedEffects={effectsFor(unit.id)} />
          )
        })
      )}
    </div>
  )
}

function UnitCard({
  unit, unitImages, onSelect, commonAbilities = [], roleLabel, keywordColors, onKeywordColor,
  appliedEffects
}: {
  unit: Unit
  unitImages: Record<string, string>
  onSelect: (id: string) => void
  commonAbilities?: Ability[]
  // "Leading" / "Supporting" for a character attached via the roster file.
  roleLabel?: string
  keywordColors: Record<string, number>
  onKeywordColor: (name: string, slot: number) => void
  appliedEffects: AppliedEffect[]
}) {
  const imageUrl = unitImages[unit.id]
  const unitNameLower = unit.name.toLowerCase()
  const visibleKeywords = unit.keywords.filter(kw => {
    const n = kw.name.toLowerCase()
    return !REDUNDANT_KEYWORDS.has(n)
      && !REDUNDANT_KEYWORD_PREFIXES.some(p => n.startsWith(p))
      && n !== unitNameLower
  })

  return (
    <button
      onClick={() => onSelect(unit.id)}
      className="w-full bg-surface rounded-xl overflow-hidden flex items-stretch text-left focus:outline-none focus:ring-2 focus:ring-accent"
    >
      {/* Left: image */}
      <div className="w-24 flex-shrink-0 self-stretch min-h-[120px] relative">
        {imageUrl ? (
          <img src={imageUrl} alt={unit.name} className="absolute inset-0 w-full h-full object-cover" />
        ) : (
          <div className="absolute inset-0 bg-surface2 flex items-center justify-center">
            <User size={40} className="text-text2 opacity-40" />
          </div>
        )}
      </div>

      {/* Right: content */}
      <div className="flex-1 p-3 min-w-0">
        <div className="flex items-baseline gap-2 min-w-0">
          <h3 className="text-text2 font-bold text-lg leading-tight truncate">{unit.name}</h3>
          {roleLabel && (
            <span className="flex-shrink-0 text-[10px] font-semibold uppercase tracking-wider text-accent bg-surface2 px-1.5 py-0.5 rounded">
              {roleLabel}
            </span>
          )}
        </div>
        <div className="mt-1.5">
          <UnitStatBlock unit={unit} appliedEffects={appliedEffects} />
        </div>
        {(visibleKeywords.length > 0 || commonAbilities.length > 0) && (
          <div className="flex flex-wrap gap-1 mt-2">
            {visibleKeywords.map(kw => (
              <KeywordPill
                key={kw.id}
                name={kw.name}
                slot={keywordColors[normalizeKeyword(kw.name)] ?? 0}
                onPick={slot => onKeywordColor(kw.name, slot)}
              />
            ))}
            {/* Common abilities (Feel No Pain, Stealth, …) shown as keyword-like
                pills for at-a-glance scanning. Outlined (not filled) so they
                stay visually distinct from actual unit keywords above. */}
            {commonAbilities.map(ability => (
              <span
                key={ability.id}
                className="text-xs border border-accent/40 text-accent px-2 py-0.5 rounded-full uppercase font-medium tracking-wide"
              >
                {ability.name}
              </span>
            ))}
          </div>
        )}
      </div>
    </button>
  )
}
