import { useState, useEffect, useRef, useMemo } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type {
  Roster, Ability, Phase, Timing, Stratagem, TurnOwner, Plan, BuffDefinition
} from '../types/roster'
import { applyHeuristicsToAll } from '../lib/phaseHeuristics'
import { buildCommonAbilities } from '../lib/commonAbilities'
import { buildUnitAbilities } from '../lib/unitAbilityId'
import { resolveAttachments } from '../lib/attachments'
import { normalizeTiming } from '../lib/timing'
import { savePlan, loadPlan, loadUnitImages, saveUnitImages, migratePlanUnitAbilityIds } from '../lib/storage'
import { getCoreStratagems, getAvailableDetachments, getDetachmentStratagems } from '../lib/stratagemRegistry'
import { getStratagemFolderName } from '../lib/factionMapping'
import { detectDetachment } from '../lib/detection'
import { PlannerHeader } from './PlannerHeader'
import { CustomStratagemForm } from './CustomStratagemForm'
import { StratagemSection } from './StratagemSection'
import { ArmyAbilitiesSection } from './ArmyAbilitiesSection'
import { UnitAbilitiesSection } from './UnitAbilitiesSection'
import { CommonAbilitiesSection } from './CommonAbilitiesSection'
import { CustomStratagemsSection } from './CustomStratagemsSection'

interface PlannerProps {
  roster: Roster
  onPlayMode: () => void
  onBackToImport: () => void
  onRosterRenamed: (newName: string) => void
}

type PlannerSection = 'core' | 'detachment' | 'abilities'

const PLANNER_SECTION_LABELS: Record<PlannerSection, string> = {
  core: 'Core Stratagems',
  detachment: 'Detachment Stratagems',
  abilities: 'Abilities',
}

// Shape the planner's working state into a stored Plan. Module-level and pure
// so the load effect can seed a plan without depending on the component's
// `save` closure (which would re-run the effect on every render).
function buildPlan(rosterId: string, parts: {
  abilities: Ability[]
  custom: Ability[]
  core: Stratagem[]
  detachment: Stratagem[]
  att: Record<string, string>
}): Plan {
  return {
    rosterId,
    phasePlans: parts.abilities.map(a => ({
      abilityId: a.id,
      phases: a.phases || [],
      timing: (a.timing || '') as Timing,
      turnOwner: a.turnOwner,
      notes: a.notes || '',
      buffs: a.buffs
    })),
    customStratagems: parts.custom,
    corePhasePlans: parts.core.map(s => ({
      abilityId: s.id,
      phases: s.phases || [],
      timing: (s.timing || '') as Timing,
      notes: '',
      turnOwner: s.turnOwner,
      enabled: s.enabled,
      buffs: s.buffs
    })),
    detachmentPhasePlans: parts.detachment.map(s => ({
      abilityId: s.id,
      phases: s.phases || [],
      timing: (s.timing || '') as Timing,
      notes: '',
      turnOwner: s.turnOwner,
      buffs: s.buffs
    })),
    attachments: parts.att
  }
}

// Build the planner's starting state from the saved plan, or seed it from
// heuristics when there is none. Runs once per mount: App keys Planner by
// roster.id, so a different roster always remounts. Kept pure; the caller
// persists a seeded plan in an effect.
function loadPlannerState(
  roster: Roster,
  factionFolder: string | undefined,
  matchedDetachments: string[]
): { isSeeded: boolean; parts: Parameters<typeof buildPlan>[1] } {
  const loadedPlan = loadPlan(roster.id)
  // Translate pre-shared-id unit-ability plan entries so existing plans keep
  // their phases/timing/notes instead of resetting.
  const savedPlan = loadedPlan ? migratePlanUnitAbilityIds(loadedPlan, roster) : null


  // Same-name units share a datasheet, so their abilities collapse onto one
  // shared-id entry (buildUnitAbilities). One planner card, one saved plan
  // entry, and editing it updates every copy. The roster/unit view stay
  // separate.
  const allAbilitiesList = [...roster.armyAbilities, ...buildUnitAbilities(roster.units)]

  // Common abilities are deduped across units and already heuristic-applied;
  // append them so plan overrides/save treat them like any other ability.
  const commonAbilities = buildCommonAbilities(roster).map(g => g.ability)
  const withHeuristics = [...applyHeuristicsToAll(allAbilitiesList), ...commonAbilities]
  const coreStrats = getCoreStratagems()

  const detachmentStrats: Stratagem[] = factionFolder
    ? matchedDetachments.flatMap(det => getDetachmentStratagems(factionFolder, det))
    : []

  if (savedPlan && savedPlan.rosterId === roster.id) {
      const withOverrides = withHeuristics.map(ability => {
      const saved = savedPlan.phasePlans.find(p => p.abilityId === ability.id)
      if (saved) {
        return {
          ...ability,
          phases: saved.phases,
          timing: normalizeTiming(saved.timing),
          turnOwner: saved.turnOwner,
          notes: saved.notes,
          buffs: saved.buffs
        }
      }
      // Ability new since the plan was saved (e.g. a unit added by an
      // in-place update): seed from heuristics like the no-plan branch.
      return {
        ...ability,
        phases: ability.autoDetectedPhases,
        timing: ability.autoDetectedTiming
      }
    })

    const coreOverrides = coreStrats.map(strat => {
      const saved = savedPlan.corePhasePlans?.find(p => p.abilityId === strat.id)
      if (saved) {
        return {
          ...strat,
          phases: saved.phases,
          timing: normalizeTiming(saved.timing),
          turnOwner: saved.turnOwner,
          enabled: saved.enabled ?? true,
          buffs: saved.buffs
        }
      }
      return strat
    })

    const detachmentOverrides = detachmentStrats.map(strat => {
      const saved = savedPlan.detachmentPhasePlans?.find(p => p.abilityId === strat.id)
      if (saved) {
        return {
          ...strat,
          phases: saved.phases,
          timing: normalizeTiming(saved.timing),
          turnOwner: saved.turnOwner,
          buffs: saved.buffs
        }
      }
      return strat
    })
    return {
      isSeeded: false,
      parts: {
        abilities: withOverrides,
        custom: savedPlan.customStratagems || [],
        core: coreOverrides,
        detachment: detachmentOverrides,
        att: savedPlan.attachments ?? {}
      }
    }
  } else {
    const seededAbilities = withHeuristics.map(ability => ({
      ...ability,
      phases: ability.autoDetectedPhases,
      timing: ability.autoDetectedTiming
    }))
    const seededCore = coreStrats.map(s => ({
      ...s,
      phases: s.autoDetectedPhases,
      timing: s.autoDetectedTiming
    }))
    const seededDetachment = detachmentStrats.map(s => ({
      ...s,
      phases: s.autoDetectedPhases,
      timing: s.autoDetectedTiming
    }))
    return {
      isSeeded: true,
      parts: {
        abilities: seededAbilities,
        custom: [],
        core: seededCore,
        detachment: seededDetachment,
        att: {}
      }
    }
  }
}

export function Planner({ roster, onPlayMode, onBackToImport, onRosterRenamed }: PlannerProps) {
  const factionFolder = useMemo(() => getStratagemFolderName(roster.faction), [roster.faction])
  const availableDetachments = useMemo(() => factionFolder ? getAvailableDetachments(factionFolder) : [], [factionFolder])
  // Registry folder names for each detachment in the roster (unmatched ones dropped)
  const matchedDetachments = useMemo(() => {
    const matched = roster.detachments
      .map(det => detectDetachment(det, availableDetachments))
      .filter((det): det is string => !!det)
    return [...new Set(matched)]
  }, [roster.detachments, availableDetachments])

  // Loaded once; useState (not useMemo) so it is never recomputed mid-life.
  const [initialState] = useState(
    () => loadPlannerState(roster, factionFolder, matchedDetachments)
  )
  const [allAbilities, setAllAbilities] = useState<Ability[]>(initialState.parts.abilities)
  const [customStratagems, setCustomStratagems] = useState<Ability[]>(initialState.parts.custom)
  const [coreStratagems, setCoreStratagems] = useState<Stratagem[]>(initialState.parts.core)
  const [detachmentStratagems, setDetachmentStratagems] = useState<Stratagem[]>(
    initialState.parts.detachment
  )
  const [currentEmptyIndex, setCurrentEmptyIndex] = useState(0)
  const abilityRefs = useRef<Record<string, HTMLDivElement>>({})
  const [collapsedUnits, setCollapsedUnits] = useState<Set<string>>(new Set())
  const [unitImages, setUnitImages] = useState<Record<string, string>>(() => loadUnitImages())
  const [attachments, setAttachments] = useState<Record<string, string>>(initialState.parts.att)
  const [activeSection, setActiveSection] = useState<PlannerSection>('core')
  const [isAbilitiesCollapsed, setIsAbilitiesCollapsed] = useState(false)
  const coreStratagemRef = useRef<HTMLDivElement>(null)
  const detachmentStratagemRef = useRef<HTMLDivElement>(null)
  const abilitiesRef = useRef<HTMLDivElement>(null)

  const handleImagesChange = (images: Record<string, string>) => {
    setUnitImages(images)
    saveUnitImages(images)
  }

  const { attachments: effectiveAttachments } = useMemo(
    () => resolveAttachments(roster, attachments),
    [roster, attachments]
  )

  useEffect(() => {
    const STICKY_OFFSET = 48
    const handleScroll = () => {
      let current: PlannerSection = 'core'
      const checks = [
        { ref: coreStratagemRef, section: 'core' as PlannerSection },
        { ref: detachmentStratagemRef, section: 'detachment' as PlannerSection },
        { ref: abilitiesRef, section: 'abilities' as PlannerSection },
      ]
      for (const { ref, section } of checks) {
        if (ref.current && ref.current.getBoundingClientRect().top <= STICKY_OFFSET) {
          current = section
        }
      }
      setActiveSection(current)
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  useEffect(() => {
    // Persist the seeded plan immediately. The play view only builds its
    // abilities when a plan exists, so without this a roster taken straight
    // to Play without touching the Planner comes up empty.
    if (initialState.isSeeded) savePlan(buildPlan(roster.id, initialState.parts), roster.id)
  }, [initialState, roster.id])

  const save = (
    overrides: {
      abilities?: Ability[]
      custom?: Ability[]
      core?: Stratagem[]
      detachment?: Stratagem[]
      att?: Record<string, string>
    } = {},
    debug = false
  ) => {
    savePlan(buildPlan(roster.id, {
      abilities: overrides.abilities ?? allAbilities,
      custom: overrides.custom ?? customStratagems,
      core: overrides.core ?? coreStratagems,
      detachment: overrides.detachment ?? detachmentStratagems,
      att: overrides.att ?? attachments
    }), roster.id, debug)
  }

  const handleDebugDump = () => save({}, true)

  const handlePhaseToggle = (abilityId: string, phase: Phase) => {
    const updated = allAbilities.map(a => {
      if (a.id !== abilityId) return a
      const currentPhases = a.phases || []
      const newPhases = currentPhases.includes(phase)
        ? currentPhases.filter(p => p !== phase)
        : [...currentPhases, phase]
      return { ...a, phases: newPhases.length > 0 ? newPhases : undefined }
    })
    setAllAbilities(updated)
    save({ abilities: updated })
  }

  const handleTimingChange = (abilityId: string, timing: Timing) => {
    const updated = allAbilities.map(a => a.id === abilityId ? { ...a, timing } : a)
    setAllAbilities(updated)
    save({ abilities: updated })
  }

  const handleTurnOwnerChange = (abilityId: string, turnOwner: TurnOwner) => {
    const updated = allAbilities.map(a => a.id === abilityId ? { ...a, turnOwner } : a)
    setAllAbilities(updated)
    save({ abilities: updated })
  }

  const handleNotesChange = (abilityId: string, notes: string) => {
    const updated = allAbilities.map(a => a.id === abilityId ? { ...a, notes } : a)
    setAllAbilities(updated)
    save({ abilities: updated })
  }

  const handleBuffsChange = (abilityId: string, buffs: BuffDefinition[] | undefined) => {
    const updated = allAbilities.map(a => a.id === abilityId ? { ...a, buffs } : a)
    setAllAbilities(updated)
    save({ abilities: updated })
  }

  const handleResetAbility = (abilityId: string) => {
    const updated = allAbilities.map(a => {
      if (a.id !== abilityId) return a
      return { ...a, phases: a.autoDetectedPhases, timing: a.autoDetectedTiming, turnOwner: a.autoDetectedTurnOwner }
    })
    setAllAbilities(updated)
    save({ abilities: updated })
  }

  const handleResetAll = () => {
    if (window.confirm('Are you sure you want to reset all phase selections to auto-detected values?')) {
      const updated = allAbilities.map(a => ({ ...a, phases: a.autoDetectedPhases, timing: a.autoDetectedTiming, turnOwner: a.autoDetectedTurnOwner }))
      setAllAbilities(updated)
      save({ abilities: updated })
    }
  }

  const handleDeleteStratagem = (id: string) => {
    const updated = customStratagems.filter(s => s.id !== id)
    setCustomStratagems(updated)
    save({ custom: updated })
  }

  // Custom stratagems have no auto-detection, so a single patch updater covers
  // every editable field (phase/timing/turn/CP/notes) instead of the granular
  // handlers used for auto-detected abilities.
  const handleUpdateStratagem = (id: string, patch: Partial<Ability>) => {
    const updated = customStratagems.map(s => s.id === id ? { ...s, ...patch } : s)
    setCustomStratagems(updated)
    save({ custom: updated })
  }

  const handleScrollToNextEmpty = () => {
    const abilitiesWithEmptyPhases = allAbilities.filter(a => !a.phases || a.phases.length === 0)
    if (abilitiesWithEmptyPhases.length === 0) return

    const nextIndex = (currentEmptyIndex + 1) % abilitiesWithEmptyPhases.length
    setCurrentEmptyIndex(nextIndex)

    const nextAbility = abilitiesWithEmptyPhases[nextIndex]
    if (nextAbility && abilityRefs.current[nextAbility.id]) {
      abilityRefs.current[nextAbility.id].scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }

  // Stratagem handlers
  const handleStratagemPhaseToggle = (stratagemId: string, phase: Phase, isCore: boolean) => {
    const source = isCore ? coreStratagems : detachmentStratagems
    const updated = source.map(s => {
      if (s.id !== stratagemId) return s
      const currentPhases = s.phases || []
      const newPhases = currentPhases.includes(phase)
        ? currentPhases.filter(p => p !== phase)
        : [...currentPhases, phase]
      return { ...s, phases: newPhases.length > 0 ? newPhases : undefined }
    })
    if (isCore) { setCoreStratagems(updated); save({ core: updated }) }
    else { setDetachmentStratagems(updated); save({ detachment: updated }) }
  }

  const handleStratagemTimingChange = (stratagemId: string, timing: Timing, isCore: boolean) => {
    const updated = (isCore ? coreStratagems : detachmentStratagems).map(s =>
      s.id === stratagemId ? { ...s, timing } : s
    )
    if (isCore) { setCoreStratagems(updated); save({ core: updated }) }
    else { setDetachmentStratagems(updated); save({ detachment: updated }) }
  }

  const handleStratagemTurnOwnerChange = (stratagemId: string, turnOwner: TurnOwner, isCore: boolean) => {
    const updated = (isCore ? coreStratagems : detachmentStratagems).map(s =>
      s.id === stratagemId ? { ...s, turnOwner } : s
    )
    if (isCore) { setCoreStratagems(updated); save({ core: updated }) }
    else { setDetachmentStratagems(updated); save({ detachment: updated }) }
  }

  const handleStratagemBuffsChange = (
    stratagemId: string, buffs: BuffDefinition[] | undefined, isCore: boolean
  ) => {
    const updated = (isCore ? coreStratagems : detachmentStratagems).map(s =>
      s.id === stratagemId ? { ...s, buffs } : s
    )
    if (isCore) { setCoreStratagems(updated); save({ core: updated }) }
    else { setDetachmentStratagems(updated); save({ detachment: updated }) }
  }

  const handleStratagemEnableToggle = (stratagemId: string, enabled: boolean) => {
    const updated = coreStratagems.map(s => s.id === stratagemId ? { ...s, enabled } : s)
    setCoreStratagems(updated)
    save({ core: updated })
  }

  const handleStratagemReset = (stratagemId: string, isCore: boolean) => {
    const updated = (isCore ? coreStratagems : detachmentStratagems).map(s => {
      if (s.id !== stratagemId) return s
      return { ...s, phases: s.autoDetectedPhases, timing: s.autoDetectedTiming, turnOwner: s.autoDetectedTurnOwner }
    })
    if (isCore) { setCoreStratagems(updated); save({ core: updated }) }
    else { setDetachmentStratagems(updated); save({ detachment: updated }) }
  }

  return (
    <div className="min-h-screen">
      <div className="max-w-4xl mx-auto p-4 pb-16">
        <PlannerHeader
          onBackToImport={onBackToImport}
          onResetAll={handleResetAll}
          onPlayMode={onPlayMode}
          rosterName={roster.name}
          onRosterRenamed={onRosterRenamed}
        />

        <div className="mb-6 bg-surface p-4 rounded-lg">
          <div className="flex items-center gap-2 mb-4">
            <button
              onClick={handleDebugDump}
              className="px-3 py-1 text-sm bg-surface2 text-text2 rounded hover:bg-surface2/80"
            >
              Export Debug JSON
            </button>
          </div>
          <CustomStratagemForm
            onAddStratagem={(name, description, cpCost) => {
              const newStratagem: Ability = { id: `custom-${Date.now()}`, name, description, cpCost }
              const updated = [...customStratagems, newStratagem]
              setCustomStratagems(updated)
              save({ custom: updated })
            }}
          />
        </div>

        {/* Detachments come straight from the imported roster (11th edition
            armies can contain several), so this is display-only */}
        {roster.detachments.length > 0 && (
          <div className="mb-6 bg-surface p-4 rounded-lg border-l-4 border-surface2">
            <h2 className="text-lg font-semibold text-text mb-3">
              {roster.detachments.length > 1 ? 'Detachments' : 'Detachment'}
            </h2>
            <ul className="space-y-1">
              {roster.detachments.map(det => (
                <li key={det} className="flex items-center gap-2 text-text">
                  {det}
                  {!detectDetachment(det, availableDetachments) && (
                    <span className="text-xs text-red-400">(no stratagem data found)</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Error message for no matching detachment */}
        {availableDetachments.length === 0 && factionFolder && (
          <div className="mb-6 bg-red-500/10 border border-red-500 p-4 rounded-lg">
            <h3 className="text-lg font-semibold text-red-100 mb-2">⚠️ No Matching Detachment Found</h3>
            <p className="text-red-100">
              No detachment stratagems found for faction "{roster.faction}" (folder: {factionFolder}).
              This could mean:
            </p>
            <ul className="list-disc list-inside text-red-100 mt-2 ml-4">
              <li>The faction name doesn't match any in the mapping</li>
              <li>The detachment folder structure doesn't exist</li>
              <li>The roster detachment field doesn't match available options</li>
            </ul>
            <p className="text-red-100 mt-3">
              Please check the faction mapping in <code>src/lib/factionMapping.ts</code> and ensure the 
              stratagem XML files exist in <code>src/stratagems/[faction]/</code>
            </p>
          </div>
        )}

        {/* Sticky Section Header */}
        <div className="sticky top-0 z-30 bg-background border-b border-surface2 -mx-4 px-4 mb-4">
          <div className="py-2">
            <span className="font-semibold text-text">{PLANNER_SECTION_LABELS[activeSection]}</span>
          </div>
        </div>

        <StratagemSection
          coreStratagems={coreStratagems}
          detachmentStratagems={detachmentStratagems}
          onToggleEnable={handleStratagemEnableToggle}
          onPhaseToggle={handleStratagemPhaseToggle}
          onTimingChange={handleStratagemTimingChange}
          onTurnOwnerChange={handleStratagemTurnOwnerChange}
          onReset={handleStratagemReset}
          onBuffsChange={handleStratagemBuffsChange}
          coreRef={coreStratagemRef}
          detachmentRef={detachmentStratagemRef}
        />

        <div>
          <button
            onClick={() => setIsAbilitiesCollapsed(prev => !prev)}
            className="flex items-center gap-2 text-lg font-semibold text-text mb-3 hover:text-accent transition-colors"
          >
            {isAbilitiesCollapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
            Abilities
          </button>
          {!isAbilitiesCollapsed && (
            <div ref={abilitiesRef}>
              <ArmyAbilitiesSection
                abilities={allAbilities.filter(a => !a.sourceUnit && !a.id.startsWith('common-'))}
                onPhaseToggle={handlePhaseToggle}
                onTimingChange={handleTimingChange}
                onTurnOwnerChange={handleTurnOwnerChange}
                onNotesChange={handleNotesChange}
                onBuffsChange={handleBuffsChange}
                onResetAbility={handleResetAbility}
                onAbilityRef={(id, node) => {
                  if (node) abilityRefs.current[id] = node
                }}
              />

              <CommonAbilitiesSection
                abilities={allAbilities.filter(a => a.id.startsWith('common-'))}
                onPhaseToggle={handlePhaseToggle}
                onTimingChange={handleTimingChange}
                onTurnOwnerChange={handleTurnOwnerChange}
                onNotesChange={handleNotesChange}
                onBuffsChange={handleBuffsChange}
                onResetAbility={handleResetAbility}
                onAbilityRef={(id, node) => {
                  if (node) abilityRefs.current[id] = node
                }}
              />

              <UnitAbilitiesSection
                // Same-name units share abilities (collapsed onto shared ids
                // above), so render one card per unique unit name.
                units={[...new Map(roster.units.map(u => [u.name, u])).values()].map(unit => ({
                  id: unit.id,
                  name: unit.name,
                  abilities: allAbilities.filter(a => a.sourceUnit === unit.name),
                  keywords: unit.keywords
                }))}
                collapsedUnits={collapsedUnits}
                onToggleCollapse={(unitId) => {
                  setCollapsedUnits(prev => {
                    const next = new Set(prev)
                    if (next.has(unitId)) {
                      next.delete(unitId)
                    } else {
                      next.add(unitId)
                    }
                    return next
                  })
                }}
                onPhaseToggle={handlePhaseToggle}
                onTimingChange={handleTimingChange}
                onTurnOwnerChange={handleTurnOwnerChange}
                onNotesChange={handleNotesChange}
                onBuffsChange={handleBuffsChange}
                onResetAbility={handleResetAbility}
                onAbilityRef={(id, node) => {
                  if (node) abilityRefs.current[id] = node
                }}
                unitImages={unitImages}
                onImagesChange={handleImagesChange}
                attachableUnits={roster.units.map(u => ({ id: u.id, name: u.name }))}
                // Merged for display so the dropdown shows the file's pairing;
                // `attachments` itself stays override-only, since save() writes
                // it straight back and would otherwise freeze the file's values
                // into the plan.
                attachments={effectiveAttachments}
                onAttachmentChange={(leaderId, hostId) => {
                  const updated = { ...attachments, [leaderId]: hostId }
                  setAttachments(updated)
                  save({ att: updated })
                }}
              />

              <CustomStratagemsSection
                customStratagems={customStratagems}
                onDeleteStratagem={handleDeleteStratagem}
                onUpdateStratagem={handleUpdateStratagem}
              />
            </div>
          )}
        </div>
      </div>
      <button
        onClick={handleScrollToNextEmpty}
        className="fixed bottom-6 right-6 px-6 py-3 bg-red-500/20 text-red-400 rounded-full hover:bg-red-500/30 flex items-center gap-2 shadow-lg border border-red-500/30 z-50"
      >
        Next Empty
      </button>
    </div>
  )
}

