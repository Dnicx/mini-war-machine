import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useCarouselDrag } from '../hooks/useCarouselDrag'
import type { CarouselSide } from '../hooks/useCarouselDrag'
import {
  Swords, ChevronDown, ChevronUp, Users, Scroll, Flag, User, Crosshair, X
} from 'lucide-react'
import { appIcon } from '../config/icons'
import { cardStyles } from '../styles/components'
import type {
  Roster, Phase, Timing, Ability, GameState, Stratagem, TurnOwner, ActiveBuff, BuffDefinition,
  BuffOption
} from '../types/roster'
import {
  loadPlan, saveGameState, loadGameState, loadUnitImages, saveUnitImages, migratePlanUnitAbilityIds,
  loadActiveBuffs, saveActiveBuffs
} from '../lib/storage'
import { applyHeuristicsToAll } from '../lib/phaseHeuristics'
import { buildCommonAbilities, commonAbilityId, commonAbilityUnitId } from '../lib/commonAbilities'
import { buildUnitAbilities, unitAbilityId } from '../lib/unitAbilityId'
import { resolveAttachments } from '../lib/attachments'
import { TIMINGS, TIMING_LABELS, normalizeTiming } from '../lib/timing'
import { effectiveTurnOwner } from '../lib/turnOwnerHeuristics'
import {
  getCoreStratagems, getAvailableDetachments, getDetachmentStratagems
} from '../lib/stratagemRegistry'
import { getStratagemFolderName } from '../lib/factionMapping'
import { detectDetachment } from '../lib/detection'
import { PlayAbilityCard } from './PlayAbilityCard'
import { UnitView } from './UnitView'
import { StratagemsView } from './StratagemsView'
import { PHASE_ICONS } from '../lib/phaseIcons'
import {
  buildFocusUnits, buildTargetUnits, rosterTerms, abilityMatchesFocus
} from '../lib/unitFocus'
import { BuffContext, type BuffContextValue } from '../lib/buffContext'
import { createActiveBuff } from '../lib/buffs'
import { resolveBuffTarget } from '../lib/buffTarget'
import { BuffActivationSheet } from './BuffActivationSheet'
import { ActiveBuffsBar } from './ActiveBuffsBar'
import { UnitFocusSheet } from './UnitFocusSheet'

const BackIcon = appIcon('back')

interface PlayDashboardProps {
  roster: Roster
  onBackToPlanner: () => void
}

// A player's turn walks these phases in order. 'Start of Battle Round' is
// treated as part of each turn — the app does not track battle rounds, so
// whichever player actually starts the round plays through that section
// and the other player simply advances past it. 'Start of Game' is not in
// the sequence: it is shown in a collapsible reference panel instead.
const TURN_PHASES: Phase[] = [
  'Start of Battle Round', 'Command', 'Movement', 'Shooting', 'Charge', 'Fight'
]

const PHASE_STRIP: { phase: Phase; label: string }[] = [
  { phase: 'Start of Battle Round', label: 'Round' },
  { phase: 'Command', label: 'Cmd' },
  { phase: 'Movement', label: 'Move' },
  { phase: 'Shooting', label: 'Shoot' },
  { phase: 'Charge', label: 'Charge' },
  { phase: 'Fight', label: 'Fight' }
]

// One position in the game: turns simply alternate, with each turn walking
// TURN_PHASES from Start of Battle Round through Fight.
interface GameStep {
  phase: Phase
  turnOwner: TurnOwner
}

const otherPlayer = (owner: TurnOwner): TurnOwner =>
  owner === 'yours' ? 'opponent' : 'yours'

function nextStep(state: GameState): GameStep {
  const { currentPhase, turnOwner } = state
  const idx = TURN_PHASES.indexOf(currentPhase)
  // -1: stale 'Start of Game' persisted from before it left the sequence
  if (idx === -1) return { phase: 'Start of Battle Round', turnOwner }
  if (idx === TURN_PHASES.length - 1) {
    return { phase: 'Start of Battle Round', turnOwner: otherPlayer(turnOwner) }
  }
  return { phase: TURN_PHASES[idx + 1], turnOwner }
}

function prevStep(state: GameState): GameStep {
  const { currentPhase, turnOwner } = state
  const idx = TURN_PHASES.indexOf(currentPhase)
  if (idx <= 0) return { phase: 'Fight', turnOwner: otherPlayer(turnOwner) }
  return { phase: TURN_PHASES[idx - 1], turnOwner }
}

interface PlayState {
  attachments: Record<string, string>
  roles: Record<string, string>
  abilities: Ability[]
  commonByUnit: Record<string, Ability[]>
  custom: Ability[]
  core: Stratagem[]
  detachment: Stratagem[]
}

// Build the dashboard's plan-derived state once per mount: App keys
// PlayDashboard by roster.id, so a different roster always remounts. Without a
// saved plan only the file's own attachments are filled; ability lists stay
// empty (the Planner seeds a plan on first open).
function loadPlayState(roster: Roster): PlayState {
  // Load plan and get abilities
  const loadedPlan = loadPlan(roster.id)
  // Translate pre-shared-id unit-ability plan entries (see storage.ts).
  const plan = loadedPlan ? migratePlanUnitAbilityIds(loadedPlan, roster) : null

  // Outside the `if (plan)` below: the file's own attachments must show even
  // for a roster with no saved plan (e.g. a reload straight onto /play).
  const resolved = resolveAttachments(roster, plan?.attachments)
  const state: PlayState = {
    attachments: resolved.attachments,
    roles: resolved.roles,
    abilities: [],
    commonByUnit: {},
    custom: [],
    core: [],
    detachment: []
  }

  if (plan) {
    // Collapse same-name units' abilities onto one shared-id entry so they
    // resolve the single saved plan entry and the phase view shows them once.
    // Same builder (and id scheme) the Planner saves under.
    const abilities: Ability[] = [...roster.armyAbilities, ...buildUnitAbilities(roster.units)]

    // Apply heuristics to get auto-detected phases
    const withHeuristics = applyHeuristicsToAll(abilities)

    // Apply plan overrides
    const withOverrides = withHeuristics.map(ability => {
      const planEntry = plan.phasePlans.find(p => p.abilityId === ability.id)
      if (planEntry) {
        return {
          ...ability,
          phases: planEntry.phases,
          timing: normalizeTiming(planEntry.timing),
          // Without this, the turn owner picked in the Planner is ignored and
          // the filter falls back to the auto-detected default ('either').
          turnOwner: planEntry.turnOwner,
          notes: planEntry.notes,
          buffs: planEntry.buffs
        }
      }
      // If no plan entry, use auto-detected phases as default
      return {
        ...ability,
        phases: ability.autoDetectedPhases
      }
    })

    // Expand each shared common ability into a per-unit copy so it appears
    // separately under every owning unit. The shared plan (keyed by the
    // `common-<name>` id) drives phases/timing/turn; the per-unit rule
    // supplies the description shown in each card.
    const commonExpanded: Ability[] = []
    const commonByUnit: Record<string, Ability[]> = {}
    buildCommonAbilities(roster).forEach(({ ability, unitIds }) => {
      const planEntry = plan.phasePlans.find(p => p.abilityId === ability.id)
      const shared: Partial<Ability> = planEntry
        ? {
            phases: planEntry.phases,
            timing: normalizeTiming(planEntry.timing),
            turnOwner: planEntry.turnOwner,
            notes: planEntry.notes,
            buffs: planEntry.buffs
          }
        : { phases: ability.autoDetectedPhases }
      // Resolve by id so every same-name unit that carries the ability gets
      // its own expanded copy (find-by-name would only match the first).
      unitIds.forEach(unitId => {
        const unit = roster.units.find(u => u.id === unitId)
        if (!unit) return
        const rule = unit.rules.find(r => commonAbilityId(r.name) === ability.id)
        const expanded: Ability = {
          ...ability,
          ...shared,
          id: commonAbilityUnitId(unit.id, ability.name),
          sourceUnit: unit.name,
          // Restore this unit's full name+description ("Deadly Demise D6")
          // while phases/timing come from the shared base card.
          name: rule?.name ?? ability.name,
          description: rule?.description ?? ability.description
        }
        commonExpanded.push(expanded)
        ;(commonByUnit[unit.id] ??= []).push(expanded)
      })
    })

    state.abilities = [...withOverrides, ...commonExpanded]
    state.commonByUnit = commonByUnit
    state.custom = plan.customStratagems || []

    // Load core stratagems
    const coreStrats = getCoreStratagems()
    const coreOverrides = coreStrats.map(strat => {
      const saved = plan.corePhasePlans?.find(p => p.abilityId === strat.id)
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
    state.core = coreOverrides

    // Load stratagems for every detachment in the roster
    const factionFolder = getStratagemFolderName(roster.faction)
    if (factionFolder) {
      const available = getAvailableDetachments(factionFolder)
      const matched = [...new Set(
        roster.detachments
          .map(det => detectDetachment(det, available))
          .filter((det): det is string => !!det)
      )]
      const detachmentStrats = matched.flatMap(det =>
        getDetachmentStratagems(factionFolder, det)
      )
      const detachmentOverrides = detachmentStrats.map(strat => {
        const saved = plan.detachmentPhasePlans?.find(p => p.abilityId === strat.id)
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
      state.detachment = detachmentOverrides
    }
  }
  return state
}

export function PlayDashboard({ roster, onBackToPlanner }: PlayDashboardProps) {
  const [gameState, setGameState] = useState<GameState>(() => loadGameState() ?? {
    battleRound: 1,
    turnOwner: 'yours',
    currentPhase: 'Start of Battle Round',
    currentTiming: 'start',
    yourScore: 0,
    opponentScore: 0,
    yourCP: 5,
    opponentCP: 5,
    usedAbilities: {}
  })

  // Loaded once; useState (not useMemo) so it is never recomputed mid-life.
  // Play only reads these, so they are plain values rather than separate state.
  const [playState] = useState(() => loadPlayState(roster))
  const {
    abilities: allAbilities,
    custom: customStratagems,
    core: coreStratagems,
    detachment: detachmentStratagems,
    attachments,
    // leaderUnitId → "Leading" / "Supporting", from the roster file's associations.
    roles: attachmentRoles,
    // Common abilities expanded per unit (keyed by unit id) for the unit view.
    commonByUnit: commonAbilitiesByUnit
  } = playState
  const [collapsedUnits, setCollapsedUnits] = useState<Set<string>>(new Set())
  // Lifted out of PhaseContent: during the slide animation two PhaseContent
  // copies mount (exiting + entering), so local state there would reset and
  // collapsed timing sections would visibly re-expand mid-animation.
  const [collapsedTimings, setCollapsedTimings] = useState<Set<Timing>>(new Set())
  const [activeTab, setActiveTab] = useState<'phase' | 'unit' | 'stratagems'>('phase')
  const [unitImages, setUnitImages] = useState<Record<string, string>>(() => loadUnitImages())
  // The pane sliding in during a drag or programmatic slide. Rendered
  // offset by ±100% inside the track; null when the carousel is at rest.
  // topOffset pushes the incoming pane down so its own top aligns with the
  // content-view top during the slide (see contentTopOffset).
  const [incoming, setIncoming] =
    useState<{ step: GameStep; side: CarouselSide; topOffset: number } | null>(null)
  const [activeTiming, setActiveTiming] = useState<Timing>('start')
  // 'Start of Game' reference panel, collapsed by default: needed rarely,
  // so it stays out of the phase sequence entirely.
  const [showStartOfGame, setShowStartOfGame] = useState(false)
  // Unit focus filter for the phase view. Component state on purpose: it
  // persists across phases and turns, and resets when leaving Play mode.
  const [focusedUnitKey, setFocusedUnitKey] = useState<string | null>(null)
  const [showFocusSheet, setShowFocusSheet] = useState(false)
  // Buffs in play this game; persisted per roster (see storage).
  const [activeBuffs, setActiveBuffs] = useState<ActiveBuff[]>(() => loadActiveBuffs(roster.id))
  // Ability whose ⚡ opened the activation sheet; null when closed.
  const [activation, setActivation] =
    useState<{ ability: Ability, fromUnitId?: string } | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const stickyHeaderRef = useRef<HTMLDivElement | null>(null)
  const pageRef = useRef<HTMLDivElement | null>(null)

  const updateGameState = (updates: Partial<GameState>) => {
    const newState = { ...gameState, ...updates }
    setGameState(newState)
    saveGameState(newState)
  }

  const toggleUnit = (unitName: string) => {
    setCollapsedUnits(prev => {
      const next = new Set(prev)
      if (next.has(unitName)) next.delete(unitName)
      else next.add(unitName)
      return next
    })
  }

  const toggleTiming = (timing: Timing) => {
    setCollapsedTimings(prev => {
      const next = new Set(prev)
      if (next.has(timing)) next.delete(timing)
      else next.add(timing)
      return next
    })
  }

  const commitStep = (step: GameStep) => {
    setActiveTiming('start')
    updateGameState({
      currentPhase: step.phase,
      turnOwner: step.turnOwner,
      currentTiming: 'start'
    })
  }

  // Give every phase pane at least enough height for its non-sticky preamble
  // (Back button, game-state header, score/CP) to scroll fully off, so short
  // phases reach the same rest position as tall ones. Without this, a short
  // pane can't scroll far enough to pin the sticky bar and scrollToContentTop
  // has nowhere to land. Run as a layout effect so the height is applied
  // before scrollToContentTop's microtask measures the page.
  useLayoutEffect(() => {
    if (activeTab !== 'phase') return
    const applyMinHeight = () => {
      const track = trackRef.current
      if (!track) return
      const stickyHeight = stickyHeaderRef.current?.offsetHeight ?? 0
      track.style.minHeight = `${window.innerHeight - stickyHeight}px`
    }
    applyMinHeight()
    window.addEventListener('resize', applyMinHeight)
    return () => window.removeEventListener('resize', applyMinHeight)
  }, [activeTab, gameState.currentPhase, gameState.turnOwner])

  // Publish the sticky header's height as a CSS variable so unit photos can
  // stick just below it. A ResizeObserver (not state) tracks height changes
  // such as wrapping or font scaling without re-rendering the dashboard.
  useLayoutEffect(() => {
    if (activeTab !== 'phase') return
    const header = stickyHeaderRef.current
    const page = pageRef.current
    if (!header || !page) return
    const observer = new ResizeObserver(() => {
      page.style.setProperty('--sticky-header-height', `${header.offsetHeight}px`)
    })
    observer.observe(header)
    return () => observer.disconnect()
  }, [activeTab])

  // After a committed swipe, scroll back to the top of the phase content but
  // no further: scrolling to the very page top would pull the non-sticky
  // headers above the sticky bar back into view. Deferred to a microtask so
  // the incoming pane (and its sticky header height) is measured after the
  // React flush, not the outgoing pane.
  const scrollToContentTop = () => {
    queueMicrotask(() => {
      const track = trackRef.current
      if (!track) return
      const stickyHeight = stickyHeaderRef.current?.offsetHeight ?? 0
      const contentTop =
        window.scrollY + track.getBoundingClientRect().top - stickyHeight
      // Browser clamps to the max scroll; the min-height above guarantees
      // contentTop is reachable, so the sticky bar always ends up pinned.
      if (window.scrollY > contentTop) window.scrollTo(0, contentTop)
    })
  }

  // How far down to place the incoming pane so its own top sits at the
  // content-view top (just under the sticky bar) during the slide. Equals the
  // current scroll depth past the pin: 0 at rest, D when scrolled down by D.
  // Clamped so an un-pinned page (not scrolled past the preamble) keeps 0,
  // matching the outgoing pane's top. Without this the incoming pane slides in
  // at the outgoing pane's scroll depth and snaps to top only after commit.
  const contentTopOffset = () => {
    const track = trackRef.current
    if (!track) return 0
    const stickyHeight = stickyHeaderRef.current?.offsetHeight ?? 0
    return Math.max(0, stickyHeight - track.getBoundingClientRect().top)
  }

  const { handlers: swipeHandlers, slide } = useCarouselDrag(trackRef, {
    onDragSide: (side) => {
      const step = side === 'right' ? nextStep(gameState) : prevStep(gameState)
      setIncoming({ step, side, topOffset: contentTopOffset() })
    },
    onSettle: (committed) => {
      if (committed && incoming) {
        commitStep(incoming.step)
        scrollToContentTop()
      }
      setIncoming(null)
    }
  })

  // Programmatic navigation (phase strip taps) reuses the same track
  // animation as finger drags so all phase changes feel identical.
  // Compare the full step: re-tapping the current phase lands on the other
  // player's copy of that phase — same phase name, different step.
  const goToStep = (step: GameStep, side: CarouselSide) => {
    if (incoming) return
    if (
      step.phase === gameState.currentPhase &&
      step.turnOwner === gameState.turnOwner
    ) return
    setIncoming({ step, side, topOffset: contentTopOffset() })
    slide(side)
  }

  // Strip taps jump within the current turn: the owner is kept.
  // Tapping the current phase again toggles the turn owner instead, staying
  // on the same phase — this replaced the removed "Next Turn" button.
  const jumpToPhase = (phase: Phase) => {
    if (phase === gameState.currentPhase) {
      goToStep({ phase, turnOwner: otherPlayer(gameState.turnOwner) }, 'right')
      return
    }
    const side: CarouselSide =
      TURN_PHASES.indexOf(phase) > TURN_PHASES.indexOf(gameState.currentPhase)
        ? 'right' : 'left'
    goToStep({ phase, turnOwner: gameState.turnOwner }, side)
  }


  const focusUnits = buildFocusUnits(roster, attachments)
  // Undefined when nothing is focused: no filter.
  const focusedUnit = focusUnits.find(focusUnit => focusUnit.key === focusedUnitKey)
  const armyTerms = rosterTerms(roster)

  // --- Buffs ---
  const targetUnits = buildTargetUnits(roster, attachments)
  // Buff definitions by plan id. Phase view cards already carry `buffs`, but
  // unit detail cards are raw roster abilities with per-unit ids.
  const buffsById = new Map<string, BuffDefinition[]>()
  for (const item of [...allAbilities, ...customStratagems, ...coreStratagems,
    ...detachmentStratagems]) {
    if (item.buffs?.length) buffsById.set(item.id, item.buffs)
  }
  const buffsFor = (ability: Ability): BuffDefinition[] =>
    ability.buffs
    ?? buffsById.get(ability.id)
    ?? (ability.sourceUnit
      ? buffsById.get(unitAbilityId(ability.sourceUnit, ability.name))
      : undefined)
    ?? []

  const updateActiveBuffs = (next: ActiveBuff[]) => {
    setActiveBuffs(next)
    saveActiveBuffs(roster.id, next)
  }
  const addActiveBuff = (
    ability: Ability, buff: BuffDefinition, option: BuffOption, unitIds: string[]
  ) => {
    // Newest first, matching the active buffs panel.
    updateActiveBuffs([createActiveBuff(ability, buff, option, unitIds), ...activeBuffs])
  }
  const activateBuff = (ability: Ability, fromUnitId?: string) => {
    const buffs = buffsFor(ability)
    // No choice to make: apply without opening the sheet.
    if (buffs.length === 1 && buffs[0].options.length === 1) {
      const resolution = resolveBuffTarget(buffs[0], ability, targetUnits, armyTerms, fromUnitId)
      if (resolution.kind === 'apply') {
        addActiveBuff(ability, buffs[0], buffs[0].options[0], resolution.unitIds)
        return
      }
    }
    setActivation({ ability, fromUnitId })
  }
  const buffContextValue: BuffContextValue = {
    activeBuffs,
    buffsFor,
    activate: activateBuff,
    removeActiveBuff: id => updateActiveBuffs(activeBuffs.filter(item => item.id !== id))
  }
  const rosterUnitNames = new Set(roster.units.map(unit => unit.name))

  const getActiveAbilities = (phase: Phase, turnOwner: TurnOwner, applyFocus = true) => {
    // Filter core stratagems (only enabled ones)
    const enabledCoreStrats = coreStratagems.filter(s => s.enabled !== false)

    // Combine all abilities and stratagems
    const allItems = [...allAbilities, ...customStratagems, ...enabledCoreStrats, ...detachmentStratagems]

    const focusedItems = applyFocus && focusedUnit
      ? allItems.filter(ability =>
        abilityMatchesFocus(ability, focusedUnit, armyTerms, rosterUnitNames))
      : allItems

    return focusedItems.filter(ability => {
      const abilityPhases = ability.phases || ability.autoDetectedPhases || []

      // Show if phase matches (any of the selected phases)
      // If no phases are set, show in all phases (fallback)
      const phaseMatch = abilityPhases.length === 0 || abilityPhases.includes(phase)

      // In the Fight phase both players alternate melee attacks, so show
      // abilities/stratagems regardless of whose turn it currently is.
      if (phase === 'Fight') return phaseMatch

      // Abilities and stratagems resolve turn owner the same way
      const owner = effectiveTurnOwner(ability)
      return phaseMatch && (owner === 'either' || owner === turnOwner)
    })
  }

  const getAbilitiesByTiming = (phase: Phase, turnOwner: TurnOwner) => {
    const abilities = getActiveAbilities(phase, turnOwner)
    const byTiming: Record<Timing, Record<string, Ability[]>> = {
      start: {},
      beforeTarget: {},
      afterTargeted: {},
      beforeExecution: {},
      execution: {},
      afterExecution: {},
      end: {}
    }

    abilities.forEach(ability => {
      const timing = ability.timing || ability.autoDetectedTiming
      // For stratagems, use "Stratagems" as the source unit. Discriminate on
      // 'cpCost' (required on Stratagem, absent on Ability) — unit abilities
      // can also carry a turnOwner key now that plan overrides restore it.
      const sourceUnit = 'cpCost' in ability ? 'Stratagems' : (ability.sourceUnit || 'Army Abilities')

      // Guard against unknown timing values (e.g. stale persisted data) so an
      // unrecognized key falls through to the "show in all sections" branch.
      if (timing && byTiming[timing]) {
        if (!byTiming[timing][sourceUnit]) {
          byTiming[timing][sourceUnit] = []
        }
        // Deduplicate by name within the unit
        const existing = byTiming[timing][sourceUnit].find(a => a.name === ability.name)
        if (!existing) {
          byTiming[timing][sourceUnit].push(ability)
        }
      } else {
        // If no timing specified, show in all sections
        Object.keys(byTiming).forEach(t => {
          if (!byTiming[t as Timing][sourceUnit]) {
            byTiming[t as Timing][sourceUnit] = []
          }
          // Deduplicate by name within the unit
          const existing = byTiming[t as Timing][sourceUnit].find(a => a.name === ability.name)
          if (!existing) {
            byTiming[t as Timing][sourceUnit].push(ability)
          }
        })
      }
    })

    return byTiming
  }

  const activeAbilities = getActiveAbilities(gameState.currentPhase, gameState.turnOwner)
  const abilitiesByTiming = getAbilitiesByTiming(gameState.currentPhase, gameState.turnOwner)
  // Reference panel is about the player's own pre-game setup, so it always
  // filters as "your" abilities regardless of whose turn it is.
  // Not focus-filtered: it is a pre-game reference, not a per-unit view.
  const startOfGameAbilities = getActiveAbilities('Start of Game', 'yours', false)

  // The phase view groups abilities by unit *name* while photos are keyed by
  // unit id, so resolve a name to one photo here. Same-name units share a
  // datasheet (see buildUnitAbilities), so any one of their photos stands for
  // the group. Every roster unit name gets an entry -- '' when no photo is set
  // yet -- which lets the phase view tell a real unit apart from the synthetic
  // "Stratagems" / "Army Abilities" groups, which have no entry.
  const unitImagesByName = useMemo(() => {
    const byName: Record<string, string> = {}
    roster.units.forEach(unit => {
      // Keep the first photo found; stays '' until a same-name unit has one.
      if (byName[unit.name]) return
      byName[unit.name] = unitImages[unit.id] || ''
    })
    return byName
  }, [roster.units, unitImages])

  const handleImagesChange = (images: Record<string, string>) => {
    setUnitImages(images)
    saveUnitImages(images)
  }

  // Kept as a value (not returned directly) so the buff provider and sheet
  // can wrap it without re-indenting the whole view.
  const page = (
    <div
      ref={pageRef}
      // Extra bottom room while the active buffs bar sits above the tab bar.
      className={`max-w-4xl mx-auto px-2 sm:px-4 pt-4 ${
        activeBuffs.length > 0 ? 'pb-24' : 'pb-16'
      }`}
      style={{ touchAction: 'pan-y' }}
      {...(activeTab === 'phase' ? swipeHandlers : {})}
    >
      {/* Header — always visible */}
      <div className="flex items-center justify-between mb-4">
        <button
          onClick={onBackToPlanner}
          className={cardStyles.button.icon}
        >
          <BackIcon size={18} />
          Back to Planner
        </button>
        <h1 className="text-xl font-bold text-accent">Play Mode</h1>
        <div className="w-20" />
      </div>

      {/* Phase View content — hidden in Unit View */}
      {activeTab === 'phase' && (
        <>
          {/* Start of Game: phase-level reference sitting above the strip.
              Not part of the sticky section — it scrolls away, since it is
              rarely needed once the game is underway. */}
          <div className="mb-2">
            <button
              onClick={() => setShowStartOfGame(v => !v)}
              className="w-full flex items-center justify-between px-3 py-2 rounded
                bg-surface2 text-text text-sm font-medium hover:bg-surface2/80"
            >
              <span className="flex items-center gap-2">
                <Flag className="text-accent" size={16} />
                Start of Game
              </span>
              {showStartOfGame ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {showStartOfGame && (
              <div className="bg-surface3 rounded-lg p-3 mt-2 space-y-2">
                {startOfGameAbilities.length === 0 ? (
                  <p className="text-text2 text-center py-2">No abilities for this phase</p>
                ) : (
                  startOfGameAbilities.map(ability => (
                    <PlayAbilityCard key={ability.id} ability={ability} />
                  ))
                )}
              </div>
            )}
          </div>

          {/* Sticky control section: phase strip and the
              phase/timing header stay visible while scrolling abilities. */}
          <div ref={stickyHeaderRef} className="sticky top-0 z-30 bg-background border-b border-surface2 -mx-2 px-2 sm:-mx-4 sm:px-4 mb-4 pt-2">
            {/* Phase strip: the per-turn loop, all segments visible at once
                so no horizontal scrolling is needed on narrow screens. Taps
                jump within the current turn; re-tapping the active phase
                toggles the turn owner. */}
            <div className="flex gap-1 mb-2">
              {PHASE_STRIP.map(({ phase, label }) => {
                const PhaseIcon = PHASE_ICONS[phase]
                return <button
                  key={phase}
                  onClick={() => jumpToPhase(phase)}
                  className={`flex-1 flex flex-col items-center gap-0.5 py-2 rounded text-xs ${
                    gameState.currentPhase === phase
                      ? 'bg-accent text-white'
                      : 'bg-surface2 text-text2 hover:bg-surface2/80'
                  }`}
                >
                  
                  <PhaseIcon size={16} />
                  {label}
                </button>
              })}
            </div>

            <div className="flex items-center gap-2 py-2 border-t border-surface2">
              <span className="font-semibold text-text">{gameState.currentPhase}</span>
              <span className={`text-xs px-2 py-0.5 rounded-full ${
                gameState.turnOwner === 'yours' ? 'bg-accent/20 text-accent' : 'bg-surface2 text-text2'
              }`}>
                {gameState.turnOwner === 'yours' ? 'Your Turn' : "Opponent's Turn"}
              </span>
              {focusedUnit ? (
                <span className="ml-auto flex items-center min-w-0 text-xs rounded-full
                  bg-accent/20 text-accent">
                  <button
                    onClick={() => setShowFocusSheet(true)}
                    className="flex items-center gap-1 min-w-0 pl-2 py-0.5"
                  >
                    <Crosshair size={14} className="shrink-0" />
                    <span className="truncate">{focusedUnit.key}</span>
                  </button>
                  <button
                    onClick={() => setFocusedUnitKey(null)}
                    className="px-1.5 py-0.5"
                    aria-label="Clear unit focus"
                  >
                    <X size={14} />
                  </button>
                </span>
              ) : (
                <button
                  onClick={() => setShowFocusSheet(true)}
                  className="ml-auto flex items-center gap-1 text-xs px-2 py-0.5 rounded-full
                    bg-surface2 text-text2 hover:bg-surface2/80"
                >
                  <Crosshair size={14} />
                  Focus
                </button>
              )}
            </div>
            {/* Always render this row so the sticky bar keeps a constant
                height across phases: a swipe into/out of Start of Battle Round
                (which has no timing) must not resize the header. Phases without
                timing reserve the same height via a non-breaking space. */}
            <div className="py-1 border-t border-surface2 text-xs text-text2">
              {gameState.currentPhase !== 'Start of Game' &&
               gameState.currentPhase !== 'Start of Battle Round'
                ? TIMING_LABELS[activeTiming]
                : ' '}
            </div>
          </div>

          {/* Draggable phase content area. The track's translateX follows
              the finger (written by useCarouselDrag); the incoming pane sits
              offset by ±100% so it slides in as the track moves. */}
          {/* 'clip', not 'hidden': hidden would make this wrapper the scroll
              container for sticky descendants, so unit photos would never
              stick. clip clips the same way without creating one. */}
          <div style={{ overflow: 'clip' }}>
            {/* select-none: long-pressing selectable ability text makes
                Android hijack the touch (touchcancel), killing the swipe. */}
            <div ref={trackRef} className="select-none" style={{ position: 'relative' }}>
              {incoming && (() => {
                // The step's own turn owner: sliding past Fight previews the
                // other player's Command phase, not the current owner's.
                const incomingAbilities = getActiveAbilities(incoming.step.phase, incoming.step.turnOwner)
                const incomingByTiming = getAbilitiesByTiming(incoming.step.phase, incoming.step.turnOwner)
                return (
                  <div
                    style={{
                      position: 'absolute', top: incoming.topOffset, left: 0, right: 0,
                      transform: incoming.side === 'right'
                        ? 'translateX(100%)' : 'translateX(-100%)'
                    }}
                  >
                    <PhaseContent
                      phase={incoming.step.phase}
                      turnOwner={incoming.step.turnOwner}
                      activeAbilities={incomingAbilities}
                      abilitiesByTiming={incomingByTiming}
                      collapsedUnits={collapsedUnits}
                      onToggleUnit={toggleUnit}
                      collapsedTimings={collapsedTimings}
                      onToggleTiming={toggleTiming}
                      unitImagesByName={unitImagesByName}
                    />
                  </div>
                )
              })()}
              <PhaseContent
                phase={gameState.currentPhase}
                turnOwner={gameState.turnOwner}
                activeAbilities={activeAbilities}
                abilitiesByTiming={abilitiesByTiming}
                collapsedUnits={collapsedUnits}
                onToggleUnit={toggleUnit}
                collapsedTimings={collapsedTimings}
                onToggleTiming={toggleTiming}
                onTimingChange={setActiveTiming}
                unitImagesByName={unitImagesByName}
              />
            </div>
          </div>
        </>
      )}

      {activeTab === 'phase' && showFocusSheet && (
        <UnitFocusSheet
          focusUnits={focusUnits}
          unitImages={unitImages}
          focusedKey={focusedUnit?.key ?? null}
          onSelect={key => {
            setFocusedUnitKey(key)
            setShowFocusSheet(false)
          }}
          onClose={() => setShowFocusSheet(false)}
        />
      )}

      {/* Stratagems View content */}
      {activeTab === 'stratagems' && (
        <StratagemsView
          coreStratagems={coreStratagems.filter(s => s.enabled !== false)}
          detachmentStratagems={detachmentStratagems}
        />
      )}

      {/* Unit View content */}
      {activeTab === 'unit' && (
        <UnitView
          roster={roster}
          unitImages={unitImages}
          onImagesChange={handleImagesChange}
          attachments={attachments}
          attachmentRoles={attachmentRoles}
          commonAbilitiesByUnit={commonAbilitiesByUnit}
          // Notes live in the saved plan, not on roster abilities; pass them
          // so the unit detail can show the same notes as the phase view.
          abilityNotes={Object.fromEntries(
            allAbilities.filter(a => a.notes).map(a => [a.id, a.notes as string])
          )}
          // Phases come from heuristics/plan, not raw roster abilities; pass
          // them so the unit detail cards show the same phase icons.
          abilityPhases={Object.fromEntries(
            allAbilities
              .filter(a => (a.phases ?? a.autoDetectedPhases ?? []).length > 0)
              .map(a => [a.id, a.phases ?? a.autoDetectedPhases ?? []])
          )}
        />
      )}

      {/* Bottom tab bar, with the active buffs bar stacked on top of it */}
      <div className="fixed bottom-0 left-0 right-0 z-40 flex flex-col">
        <ActiveBuffsBar
          activeBuffs={activeBuffs}
          targetUnits={targetUnits}
          unitImages={unitImages}
          onRemove={buffContextValue.removeActiveBuff}
        />
        <div className="bg-surface border-t border-surface2 flex">
          <button
            onClick={() => setActiveTab('phase')}
            className={`flex-1 flex flex-col items-center py-3 gap-1 text-xs transition-colors ${
              activeTab === 'phase' ? 'text-accent' : 'text-text2'
            }`}
          >
            <Swords size={20} />
            Phase View
          </button>
          <button
            onClick={() => setActiveTab('stratagems')}
            className={`flex-1 flex flex-col items-center py-3 gap-1 text-xs transition-colors ${
              activeTab === 'stratagems' ? 'text-accent' : 'text-text2'
            }`}
          >
            <Scroll size={20} />
            Stratagems
          </button>
          <button
            onClick={() => setActiveTab('unit')}
            className={`flex-1 flex flex-col items-center py-3 gap-1 text-xs transition-colors ${
              activeTab === 'unit' ? 'text-accent' : 'text-text2'
            }`}
          >
            <Users size={20} />
            Unit View
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <BuffContext.Provider value={buffContextValue}>
      {page}
      {activation && (
        <BuffActivationSheet
          ability={activation.ability}
          buffs={buffsFor(activation.ability)}
          fromUnitId={activation.fromUnitId}
          targetUnits={targetUnits}
          armyTerms={armyTerms}
          unitImages={unitImages}
          onActivate={(buff, option, unitIds) => {
            addActiveBuff(activation.ability, buff, option, unitIds)
            setActivation(null)
          }}
          onClose={() => setActivation(null)}
        />
      )}
    </BuffContext.Provider>
  )
}

interface PhaseContentProps {
  phase: Phase
  turnOwner: TurnOwner
  activeAbilities: Ability[]
  abilitiesByTiming: Record<Timing, Record<string, Ability[]>>
  collapsedUnits: Set<string>
  onToggleUnit: (unitName: string) => void
  collapsedTimings: Set<Timing>
  onToggleTiming: (timing: Timing) => void
  onTimingChange?: (timing: Timing) => void
  unitImagesByName: Record<string, string>
}

function PhaseContent({
  phase, turnOwner, activeAbilities, abilitiesByTiming,
  collapsedUnits, onToggleUnit, collapsedTimings, onToggleTiming, onTimingChange,
  unitImagesByName
}: PhaseContentProps) {
  const timingRefs = useRef<(HTMLDivElement | null)[]>([])

  useEffect(() => {
    if (!onTimingChange || phase === 'Start of Game' || phase === 'Start of Battle Round') return

    const handleScroll = () => {
      // Covers the sticky control section (phase strip + advance buttons
      // + phase/timing header rows), measured at ~177px on mobile
      const STICKY_OFFSET = 180
      let current: Timing = TIMINGS[0]
      TIMINGS.forEach((timing, idx) => {
        const el = timingRefs.current[idx]
        if (el && el.getBoundingClientRect().top <= STICKY_OFFSET) {
          current = timing
        }
      })
      onTimingChange(current)
    }

    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [onTimingChange, turnOwner, phase])

  return (
    <>
      {phase !== 'Start of Game' && phase !== 'Start of Battle Round' ? (
        <div className="space-y-4">
          {TIMINGS.map((timing, idx) => {
            // Hide timing sections that have no abilities in this phase
            if (Object.keys(abilitiesByTiming[timing]).length === 0) return null
            return (
            <div key={timing} ref={el => { timingRefs.current[idx] = el }} className="bg-surface3 p-2 sm:p-4 rounded-lg">
              <button
                onClick={() => onToggleTiming(timing)}
                className="flex items-center gap-2 font-semibold text-text mb-3 hover:text-accent transition-colors w-full text-left"
              >
                {collapsedTimings.has(timing) ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                {TIMING_LABELS[timing]}
              </button>
              {!collapsedTimings.has(timing) && (
                <div className="space-y-4">
                  {Object.entries(abilitiesByTiming[timing]).map(([unitName, abilities]) => (
                    <CollapsibleUnitSection
                      key={unitName}
                      unitName={unitName}
                      abilities={abilities}
                      isCollapsed={collapsedUnits.has(unitName)}
                      onToggle={() => onToggleUnit(unitName)}
                      unitImage={unitImagesByName[unitName]}
                    />
                  ))}
                </div>
              )}
            </div>
            )
          })}
        </div>
      ) : (
        <div className="bg-surface3 p-2 sm:p-4 rounded-lg">
          <div className="flex items-center gap-2 mb-3">
            <Swords className="text-accent" size={20} />
            <h3 className="font-semibold text-text">
              {turnOwner === 'yours' ? 'Active Abilities' : 'Opponent Phase'}
            </h3>
          </div>
          <div className="space-y-2">
            {activeAbilities.length === 0 ? (
              <p className="text-text2 text-center py-4">No abilities for this phase</p>
            ) : (
              activeAbilities.map(ability => (
                <PlayAbilityCard
                  key={ability.id}
                  ability={ability}
                />
              ))
            )}
          </div>
        </div>
      )}
    </>
  )
}

interface CollapsibleUnitSectionProps {
  unitName: string
  abilities: Ability[]
  isCollapsed: boolean
  onToggle: () => void
  // Resolved photo: a data URL, '' for a roster unit with no photo yet, or
  // undefined when this group is not a roster unit at all.
  unitImage?: string
}

// Stack below the sticky phase header (set by PlayDashboard) and the sticky
// unit name row (set by CollapsibleUnitSection; its pb-2 gives the 8px gap).
const stickyPhotoStyle = {
  top: 'calc(var(--sticky-header-height, 0px) + var(--unit-name-height, 0px))'
}
const stickyUnitNameStyle = { top: 'var(--sticky-header-height, 0px)' }

function CollapsibleUnitSection({
  unitName, abilities, isCollapsed, onToggle, unitImage
}: CollapsibleUnitSectionProps) {
  const abilityCards = abilities.map(ability => (
    <PlayAbilityCard
      key={ability.id}
      ability={ability}
      stickyTitle
    />
  ))
  // The synthetic "Stratagems" / "Army Abilities" groups are not units, so they
  // keep the original indented full-width list. A real unit gets a photo
  // column; one with no photo yet still gets the placeholder, so ability cards
  // line up at the same width across every unit section in the phase.
  const hasImageColumn = unitImage !== undefined

  // Publish the unit name row's height so the photo and ability titles stick
  // just below it. Observed (not assumed) because long unit names can wrap.
  const sectionRef = useRef<HTMLDivElement | null>(null)
  const unitNameRowRef = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const section = sectionRef.current
    const row = unitNameRowRef.current
    if (!section || !row) return
    const observer = new ResizeObserver(() => {
      section.style.setProperty('--unit-name-height', `${row.offsetHeight}px`)
    })
    observer.observe(row)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={sectionRef}>
      {/* Sticky unit name: bg-surface3 matches the phase card so ability text
          sliding under it is hidden; pb-2 (not mb-2) keeps that gap opaque. */}
      <div
        ref={unitNameRowRef}
        className="sticky z-20 bg-surface3 pb-2"
        style={stickyUnitNameStyle}
      >
        <button
          onClick={onToggle}
          className="flex items-center gap-2 text-sm font-semibold text-accent hover:text-accent/80 transition-colors"
        >
          {isCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          {unitName}
        </button>
      </div>
      {!isCollapsed && (
        hasImageColumn ? (
          // The photo column replaces the old ml-6 indent, leaving as much
          // width as possible for the (now narrower) ability cards. h-auto
          // keeps the cropped aspect ratio; items-start stops flex from
          // stretching the photo down a tall ability stack.
          // Sticky keeps the photo in view under the unit name while
          // scrolling this unit's abilities; it leaves with the unit's row.
          <div className="flex items-start gap-2">
            {unitImage ? (
              <img
                src={unitImage}
                alt={unitName}
                className="w-16 h-auto rounded-lg flex-shrink-0 sticky"
                style={stickyPhotoStyle}
              />
            ) : (
              <div
                className="w-16 h-16 rounded-lg bg-surface2 flex items-center
                justify-center flex-shrink-0 sticky"
                style={stickyPhotoStyle}
              >
                <User size={24} className="text-text2 opacity-50" />
              </div>
            )}
            <div className="flex-1 min-w-0 space-y-2">{abilityCards}</div>
          </div>
        ) : (
          <div className="space-y-2 ml-6">{abilityCards}</div>
        )
      )}
    </div>
  )
}
