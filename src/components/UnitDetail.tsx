import { useState, useLayoutEffect, useRef, useEffect } from 'react'
import {
  ChevronLeft, ChevronDown, ChevronUp, Camera, HeartPulse, Swords, Shield, User, X
} from 'lucide-react'
import { useCarouselDrag } from '../hooks/useCarouselDrag'
import type { CarouselSide } from '../hooks/useCarouselDrag'
import type { Unit, Model, Ability, Phase, Rule } from '../types/roster'
import { StatTile } from './StatTile'
import { StatPill } from './StatPill'
import { PHASE_ICONS } from '../lib/phaseIcons'
import { BuffBalloonTrigger } from './BuffBalloon'
import {
  buffModel, buffWeapon, type AppliedEffect, type BuffedModel, type StatResult
} from '../lib/buffs'
import { PlayAbilityCard } from './PlayAbilityCard'
import { SafeMarkdownRenderer } from './SafeMarkdownRenderer'
import { KeywordPill } from './KeywordPill'
import { normalizeKeyword } from '../lib/storage'
import { findWeaponKeywordRule } from '../lib/commonAbilities'
import { unitAbilityId } from '../lib/unitAbilityId'
import { ImageCropModal } from './ImageCropModal'
import { readFileAsDataUrl } from '../lib/readFileAsDataUrl'

interface UnitDetailProps {
  unit: Unit
  attachedUnits?: Unit[]
  // leaderUnitId → "Leading" / "Supporting", from the roster file's
  // associations. Falls back to "Leader" for attachments made by hand.
  attachmentRoles?: Record<string, string>
  unitImages: Record<string, string>
  onImagesChange: (images: Record<string, string>) => void
  onBack: () => void
  // Ability notes keyed by ability id (from the saved plan). Roster abilities
  // don't carry notes, so they're merged in here for display.
  abilityNotes?: Record<string, string>
  // Ability phases keyed by ability id (from heuristics/plan). Roster abilities
  // don't carry phases, so they're merged in here for the phase icons.
  abilityPhases?: Record<string, Phase[]>
  // Common abilities expanded per unit (keyed by unit id). Already carry the
  // shared plan's notes, so they render directly.
  commonAbilitiesByUnit?: Record<string, Ability[]>
  // Keyword name (normalized) → palette slot, and setter. Shared with the
  // list view so a keyword's color is consistent everywhere.
  keywordColors?: Record<string, number>
  onKeywordColor?: (name: string, slot: number) => void
  // Effects of active buffs on this unit (Play mode); empty shows base stats.
  appliedEffects?: AppliedEffect[]
}

type MergedWeapon = {
  weapon: Unit['models'][0]['weapons'][0]
  count: number
  // model name -> how many of that model carry this weapon, to show attribution
  carriers: Map<string, number>
}

function UnitWeaponsBlock({ units, appliedEffects }: {
  units: Unit[]
  appliedEffects: AppliedEffect[]
}) {
  // Weapon keywords carry no description; the text lives in datasheet rules on
  // the unit and its models (leaders merge in via `units`). Gather them once so
  // each keyword can resolve its describing rule.
  const rules = units.flatMap(u => [...u.rules, ...u.models.flatMap(m => m.rules)])
  const [activeRule, setActiveRule] = useState<Rule | null>(null)

  const mergedMap = new Map<string, MergedWeapon>()

  // Merge weapons across the host unit and any attached leaders so identical
  // weapons (same name AND same stats) share one row under a single
  // Ranged/Melee section, while carriers records which models hold them.
  for (const unit of units) {
    for (const model of unit.models) {
      for (const weapon of model.weapons) {
        const key = [
          weapon.name,
          weapon.range,
          weapon.attacks,
          weapon.bs,
          weapon.s,
          weapon.ap,
          weapon.damage,
          weapon.keywords.join(','),
        ].join('|')
        // The parsed weapon count already covers the whole model group; rosters
        // stored before that field existed fall back to the model count.
        const weaponCount = weapon.count ?? model.count
        const existing = mergedMap.get(key)
        if (existing) {
          existing.count += weaponCount
          existing.carriers.set(model.name, (existing.carriers.get(model.name) ?? 0) + weaponCount)
        } else {
          mergedMap.set(key, {
            weapon,
            count: weaponCount,
            carriers: new Map([[model.name, weaponCount]]),
          })
        }
      }
    }
  }

  const all = Array.from(mergedMap.values())
  const ranged = all.filter(({ weapon }) => weapon.range.toLowerCase() !== 'melee')
  const melee = all.filter(({ weapon }) => weapon.range.toLowerCase() === 'melee')

  if (all.length === 0) return null

  // Skip the carriers line when there is only one model type — attribution is obvious.
  const multiModel = units.reduce((total, unit) => total + unit.models.length, 0) > 1

  // granted: added by an active buff, shown in the buff-up color.
  const renderKeyword = (kw: string, granted = false) => {
    const rule = findWeaponKeywordRule(kw, rules)
    // Keywords with a matching rule are tappable (accent). Ones without
    // a description render muted and inert.
    if (rule) {
      return (
        <button
          key={kw}
          onClick={() => setActiveRule(rule)}
          className={`text-xs px-2 py-0.5 rounded-full hover:bg-surface2/60 ${
            granted ? 'bg-buff-up/20 text-buff-up' : 'bg-surface2 text-accent'
          }`}
        >
          {kw}
        </button>
      )
    }
    return (
      <span
        key={kw}
        className={`text-xs px-2 py-0.5 rounded-full ${
          granted ? 'bg-buff-up/20 text-buff-up' : 'bg-surface2 text-text2/50'
        }`}
      >
        {kw}
      </span>
    )
  }

  const renderWeapon = ({ weapon, count, carriers }: MergedWeapon, i: number) => {
    const buffed = appliedEffects.length > 0
      ? buffWeapon(weapon, Array.from(carriers.keys()), appliedEffects)
      : null
    const hasKeywords = weapon.keywords.length > 0 || (buffed !== null
      && (buffed.grantedKeywords.length > 0 || buffed.conditionalKeywords.length > 0))
    return (
      <div key={i} className="bg-surface rounded-lg p-3">
        <div className="flex items-baseline gap-2 mb-2">
          <p className="text-text text-sm font-semibold">{weapon.name}</p>
          <span className="text-xs font-semibold text-accent">×{count}</span>
        </div>
        {multiModel && (
          <p className="text-xs text-text2 mb-2">
            {Array.from(carriers, ([name, n]) => `${name} ×${n}`).join(', ')}
          </p>
        )}
        <div className="grid grid-cols-3 gap-2 mb-2">
          <StatTile label="Range" value={weapon.range} buff={buffed?.stats.range} />
          <StatTile label="A" value={weapon.attacks} buff={buffed?.stats.attacks} />
          <StatTile label="BS/WS" value={weapon.bs} buff={buffed?.stats.bs} roll={buffed?.hit} />
          <StatTile label="S" value={weapon.s} buff={buffed?.stats.s} roll={buffed?.wound} />
          <StatTile label="AP" value={weapon.ap} buff={buffed?.stats.ap} />
          <StatTile
            label="D" value={weapon.damage} buff={buffed?.stats.damage} roll={buffed?.damage}
          />
        </div>
        {hasKeywords && (
          <div className="flex flex-wrap gap-1">
            {weapon.keywords.map(kw => renderKeyword(kw))}
            {buffed?.grantedKeywords.map(kw => renderKeyword(kw, true))}
            {buffed?.conditionalKeywords.map((note, index) => (
              // Dashed: only granted under a condition; tap shows which.
              <BuffBalloonTrigger
                key={`conditional-${index}`}
                notes={[note]}
                className="text-xs border border-dashed border-buff-cond text-buff-cond px-2
                  py-0.5 rounded-full"
              >
                {note.text}
              </BuffBalloonTrigger>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {ranged.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-text2 uppercase tracking-wider">Ranged</p>
          {ranged.map(renderWeapon)}
        </div>
      )}
      {melee.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-text2 uppercase tracking-wider">Melee</p>
          {melee.map(renderWeapon)}
        </div>
      )}
      {activeRule && (
        <KeywordRuleModal rule={activeRule} onClose={() => setActiveRule(null)} />
      )}
    </div>
  )
}

// Centered modal showing a weapon keyword's describing rule (name + text).
// Dismisses on backdrop click, the close button, and Escape.
function KeywordRuleModal({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="bg-surface border border-surface2 rounded-lg shadow-lg
          max-w-md w-full max-h-[80vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-surface2">
          <h3 className="flex-1 text-sm font-semibold text-text">{rule.name}</h3>
          <button
            onClick={onClose}
            className="p-1 text-text2 hover:text-accent"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-4">
          <SafeMarkdownRenderer
            content={rule.description}
            className="text-text2 text-sm whitespace-pre-wrap"
          />
        </div>
      </div>
    </div>
  )
}

function WeaponsSubView({ unit, attachedUnits, appliedEffects }: {
  unit: Unit
  attachedUnits?: Unit[]
  appliedEffects: AppliedEffect[]
}) {
  const hasHostWeapons = unit.models.some(m => m.weapons.length > 0)
  const hasAnyWeapons = hasHostWeapons || attachedUnits?.some(u => u.models.some(m => m.weapons.length > 0))

  if (!hasAnyWeapons) {
    return <p className="text-text2 text-sm italic">No weapons</p>
  }

  return (
    <UnitWeaponsBlock units={[unit, ...(attachedUnits ?? [])]} appliedEffects={appliedEffects} />
  )
}

function ModelBlock({ model, buffed, showName, collapsedModels, onToggleModel }: {
  model: Model
  buffed: BuffedModel | null
  showName: boolean
  collapsedModels: Set<string>
  onToggleModel: (id: string) => void
}) {
  return (
    <div>
      {showName && (
        <button
          onClick={() => onToggleModel(model.id)}
          className="flex items-center gap-2 mb-3 text-sm font-semibold text-text hover:text-accent transition-colors"
        >
          {collapsedModels.has(model.id) ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          {model.name}
          <span className="text-text2 text-xs font-normal">×{model.count}</span>
        </button>
      )}
      {!collapsedModels.has(model.id) && (
        <div className="grid grid-cols-3 gap-2">
          <StatTile
            label="M" value={model.movement} buff={buffed?.stats.movement} roll={buffed?.advance}
          />
          <StatTile label="T" value={model.toughness} buff={buffed?.stats.toughness} />
          <StatTile label="W" value={model.wounds} buff={buffed?.stats.wounds} />
          <StatTile label="SV" value={model.save} buff={buffed?.stats.save} />
          <StatTile label="LD" value={model.leadership} buff={buffed?.stats.leadership} />
          <StatTile
            label="OC" value={model.objectiveControl} buff={buffed?.stats.objectiveControl}
          />
        </div>
      )}
      {!collapsedModels.has(model.id) && <ModelPills model={model} buffed={buffed} />}
    </div>
  )
}

const unbuffed = (value: string): StatResult =>
  ({ base: value, value, direction: null, conditionals: [] })
const hasValue = (value: string) => value !== '' && value !== '-' && value !== '—'

// Pills under the tiles, in fixed slots so each stays in one place across
// units: invulnerable save left, Charge middle, Feel No Pain right. A slot is
// shown only when there is a value or a buff for it.
function ModelPills({ model, buffed }: { model: Model, buffed: BuffedModel | null }) {
  const invulnerable = buffed?.stats.invulnerableSave ?? unbuffed(model.invulnerableSave)
  const feelNoPain = buffed?.stats.feelNoPain ?? unbuffed(model.feelNoPain)
  const charge = buffed?.charge
  const showInvulnerable = hasValue(invulnerable.value) || invulnerable.conditionals.length > 0
  const showFeelNoPain = hasValue(feelNoPain.value) || feelNoPain.conditionals.length > 0
  const showCharge = charge !== undefined && (charge.modifier !== 0 || charge.reroll !== null
    || charge.conditionals.length > 0)
  if (!showInvulnerable && !showFeelNoPain && !showCharge) return null

  return (
    <div className="grid grid-cols-3 gap-2 mt-2">
      {showInvulnerable
        ? <StatPill icon={Shield} label="Invulnerable save" buff={invulnerable} />
        : <div />}
      {showCharge
        ? <StatPill icon={PHASE_ICONS.Charge} label="Charge" roll={charge} />
        : <div />}
      {showFeelNoPain
        ? <StatPill icon={HeartPulse} label="Feel No Pain" buff={feelNoPain} />
        : <div />}
    </div>
  )
}

// Merge models whose stat lines are identical (e.g. a sergeant sharing the
// troops' profile) so they render as one block. Only applied to the host
// unit's own models — attached leader units are listed separately and kept
// distinct even when their stats happen to match.
function mergeIdenticalModels(models: Model[]): Model[] {
  const merged = new Map<string, Model>()
  for (const model of models) {
    const key = [
      model.movement,
      model.toughness,
      model.wounds,
      model.save,
      model.invulnerableSave,
      model.feelNoPain,
      model.leadership,
      model.objectiveControl,
    ].join('|')
    const existing = merged.get(key)
    if (existing) {
      existing.count += model.count
      if (!existing.name.split(', ').includes(model.name)) existing.name += `, ${model.name}`
      // Composite id keeps the collapse toggle stable for the merged block.
      existing.id += `|${model.id}`
    } else {
      merged.set(key, { ...model })
    }
  }
  return Array.from(merged.values())
}

function ModelsSubView({
  unit, attachedUnits, attachmentRoles = {}, collapsedModels, onToggleModel, appliedEffects
}: {
  unit: Unit
  attachedUnits?: Unit[]
  attachmentRoles?: Record<string, string>
  collapsedModels: Set<string>
  onToggleModel: (id: string) => void
  appliedEffects: AppliedEffect[]
}) {
  const hostModels = mergeIdenticalModels(unit.models)
  const multiModel = hostModels.length > 1
  // modelNames: a merged block's name joins its models' names with ", "
  // (see mergeIdenticalModels); model-only buffs need them separately.
  const buff = (model: Model, modelNames: string[]) =>
    appliedEffects.length > 0 ? buffModel(model, appliedEffects, modelNames) : null

  return (
    <div className="space-y-4">
      {hostModels.map((model: Model) => (
        <ModelBlock
          key={model.id}
          model={model}
          buffed={buff(model, model.name.split(', '))}
          showName={multiModel}
          collapsedModels={collapsedModels}
          onToggleModel={onToggleModel}
        />
      ))}
      {attachedUnits?.map(leader => (
        <div key={leader.id} className="pt-4 border-t border-surface2/50">
          <p className="text-xs font-semibold text-accent uppercase tracking-wider mb-3">
            {attachmentRoles[leader.id] ?? 'Leader'}: {leader.name}
          </p>
          {leader.models.map(model => (
            <ModelBlock
              key={model.id}
              model={model}
              buffed={buff(model, [model.name])}
              showName={leader.models.length > 1}
              collapsedModels={collapsedModels}
              onToggleModel={onToggleModel}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

export function UnitDetail({
  unit, attachedUnits, attachmentRoles = {}, unitImages, onImagesChange, onBack,
  abilityNotes = {}, abilityPhases = {}, commonAbilitiesByUnit = {}, keywordColors = {},
  onKeywordColor, appliedEffects = []
}: UnitDetailProps) {
  const [activeContent, setActiveContent] = useState<'models' | 'weapons' | 'abilities'>('models')
  const [collapsedModels, setCollapsedModels] = useState<Set<string>>(new Set())
  const imageInputRef = useRef<HTMLInputElement>(null)
  // Uncropped data URL of the picked file; non-null while the crop modal is open.
  const [cropSource, setCropSource] = useState<string | null>(null)

  const contentTabs = ['models', 'weapons', 'abilities'] as const
  const activeIndex = contentTabs.indexOf(activeContent)

  // The pane sliding in during a drag or programmatic slide. Rendered
  // offset by ±100% inside the track; null when the carousel is at rest.
  // topOffset pushes the incoming pane down so its own top aligns with the
  // content-view top during the slide (see contentTopOffset).
  const [incomingTab, setIncomingTab] =
    useState<{ tab: typeof contentTabs[number]; side: CarouselSide; topOffset: number } | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const stickyHeaderRef = useRef<HTMLDivElement | null>(null)

  // Tabs do not wrap around: past the first/last tab there is no pane, so
  // onDragSide returns false and the hook dampens the drag instead.
  const adjacentTab = (side: CarouselSide) =>
    contentTabs[activeIndex + (side === 'right' ? 1 : -1)] ?? null

  // Give every tab pane at least enough height for the non-sticky content
  // above the header to scroll fully off, so a short tab reaches the same
  // rest position as a tall one. Without this, a short pane can't scroll far
  // enough to pin the sticky header and scrollToContentTop has nowhere to
  // land. Run as a layout effect so the height is applied before
  // scrollToContentTop's microtask measures the page.
  useLayoutEffect(() => {
    const applyMinHeight = () => {
      const track = trackRef.current
      if (!track) return
      const stickyHeight = stickyHeaderRef.current?.offsetHeight ?? 0
      track.style.minHeight = `${window.innerHeight - stickyHeight}px`
    }
    applyMinHeight()
    window.addEventListener('resize', applyMinHeight)
    return () => window.removeEventListener('resize', applyMinHeight)
  }, [activeContent, unit])

  // After a committed swipe, scroll back to the top of the tab content but
  // no further: scrolling to the very page top would pull the non-sticky
  // content above the sticky header back into view. Deferred to a microtask
  // so the incoming pane is measured after the React flush, not the
  // outgoing pane.
  const scrollToContentTop = () => {
    queueMicrotask(() => {
      const track = trackRef.current
      if (!track) return
      const stickyHeight = stickyHeaderRef.current?.offsetHeight ?? 0
      const contentTop =
        window.scrollY + track.getBoundingClientRect().top - stickyHeight
      // Browser clamps to the max scroll; the min-height above guarantees
      // contentTop is reachable, so the sticky header always ends up pinned.
      if (window.scrollY > contentTop) window.scrollTo(0, contentTop)
    })
  }

  // How far down to place the incoming pane so its own top sits at the
  // content-view top (just under the sticky header) during the slide. Equals
  // the current scroll depth past the pin: 0 at rest, D when scrolled down by
  // D. Clamped so an un-pinned page keeps 0, matching the outgoing pane's top.
  // Without this the incoming pane slides in at the outgoing pane's scroll
  // depth and snaps to top only after commit.
  const contentTopOffset = () => {
    const track = trackRef.current
    if (!track) return 0
    const stickyHeight = stickyHeaderRef.current?.offsetHeight ?? 0
    return Math.max(0, stickyHeight - track.getBoundingClientRect().top)
  }

  const { handlers: swipeHandlers, slide } = useCarouselDrag(trackRef, {
    onDragSide: (side) => {
      const tab = adjacentTab(side)
      setIncomingTab(tab ? { tab, side, topOffset: contentTopOffset() } : null)
      return tab !== null
    },
    onSettle: (committed) => {
      if (committed && incomingTab) {
        setActiveContent(incomingTab.tab)
        scrollToContentTop()
      }
      setIncomingTab(null)
    }
  })

  // Tab buttons reuse the same track animation as finger drags.
  const selectTab = (tab: typeof contentTabs[number]) => {
    if (incomingTab || tab === activeContent) return
    const side: CarouselSide = contentTabs.indexOf(tab) > activeIndex ? 'right' : 'left'
    setIncomingTab({ tab, side, topOffset: contentTopOffset() })
    slide(side)
  }

  const toggleModel = (id: string) => {
    setCollapsedModels(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleImageClick = () => imageInputRef.current?.click()

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      setCropSource(await readFileAsDataUrl(file))
    } catch {
      alert('Failed to process image.')
    }
    e.target.value = ''
  }

  const imageUrl = unitImages[unit.id]

  const renderPane = (tab: typeof contentTabs[number]) => {
    if (tab === 'models') {
      return (
        <ModelsSubView
          unit={unit}
          attachedUnits={attachedUnits}
          attachmentRoles={attachmentRoles}
          collapsedModels={collapsedModels}
          onToggleModel={toggleModel}
          appliedEffects={appliedEffects}
        />
      )
    }
    if (tab === 'weapons') {
      return (
        <WeaponsSubView
          unit={unit} attachedUnits={attachedUnits} appliedEffects={appliedEffects}
        />
      )
    }
    const unitCommon = commonAbilitiesByUnit[unit.id] ?? []
    const hasHostAbilities = unit.abilities.length > 0 || unitCommon.length > 0
    const hasLeaderAbilities = attachedUnits?.some(
      leader => leader.abilities.length > 0 || (commonAbilitiesByUnit[leader.id]?.length ?? 0) > 0
    )
    return (
      <div className="space-y-2">
        {!hasHostAbilities && !hasLeaderAbilities ? (
          <p className="text-text2 text-sm text-center py-8">No abilities defined for this unit</p>
        ) : (
          <>
            {unit.abilities.map(ability => {
              // Plan notes/phases are keyed by the shared unit-ability id, not
              // the raw per-unit ability id, so same-name units resolve them.
              const planId = unitAbilityId(unit.name, ability.name)
              return (
                <PlayAbilityCard
                  key={ability.id}
                  ability={{ ...ability, notes: abilityNotes[planId], phases: abilityPhases[planId] }}
                  unitId={unit.id}
                />
              )
            })}
            {/* Common abilities already carry the shared plan's notes. */}
            {unitCommon.map(ability => (
              <PlayAbilityCard
                key={ability.id}
                ability={ability}
                unitId={unit.id}
              />
            ))}
            {attachedUnits?.map(leader => (
              <div key={leader.id} className="pt-4 border-t border-surface2/50">
                <p className="text-xs font-semibold text-accent uppercase tracking-wider mb-2">
                  {attachmentRoles[leader.id] ?? 'Leader'}: {leader.name}
                </p>
                {leader.abilities.map(ability => {
                  const planId = unitAbilityId(leader.name, ability.name)
                  return (
                    <PlayAbilityCard
                      key={ability.id}
                      ability={{ ...ability, notes: abilityNotes[planId], phases: abilityPhases[planId] }}
                      unitId={leader.id}
                    />
                  )
                })}
                {(commonAbilitiesByUnit[leader.id] ?? []).map(ability => (
                  <PlayAbilityCard
                    key={ability.id}
                    ability={ability}
                    unitId={leader.id}
                  />
                ))}
              </div>
            ))}
          </>
        )}
      </div>
    )
  }

  return (
    <div
      // Fill the viewport so swipes on empty space below short content still register
      className="min-h-screen"
      style={{ touchAction: 'pan-y' }}
      {...swipeHandlers}
    >
      {/* Sticky floating header */}
      <div ref={stickyHeaderRef} className="sticky top-0 z-20 bg-background pt-1 pb-2">
        {/* Row 1: back arrow + image + unit name */}
        <div className="flex items-center gap-3 mb-2">
          <button
            onClick={onBack}
            className="p-1 text-text2 hover:text-accent flex-shrink-0 transition-colors"
            aria-label="Back to unit list"
          >
            <ChevronLeft size={24} />
          </button>

          <div className="relative cursor-pointer flex-shrink-0" onClick={handleImageClick}>
            {imageUrl ? (
              <img src={imageUrl} alt={unit.name} className="w-12 h-auto rounded-lg" />
            ) : (
              <div className="w-12 h-12 rounded-lg bg-surface2 flex items-center justify-center">
                <User size={20} className="text-text2 opacity-50" />
              </div>
            )}
            <div className="absolute bottom-0 right-0 bg-background/80 rounded-full p-0.5">
              <Camera size={10} className="text-text2" />
            </div>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImageChange}
            />
          </div>
          {cropSource && (
            <ImageCropModal
              source={cropSource}
              onSave={dataUrl => {
                onImagesChange({ ...unitImages, [unit.id]: dataUrl })
                setCropSource(null)
              }}
              onClose={() => setCropSource(null)}
            />
          )}

          <h2 className="text-lg font-bold text-text flex-1 min-w-0 leading-tight">{unit.name}</h2>
        </div>

        {/* Row 2: keywords */}
        {unit.keywords.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-2">
            {unit.keywords.map(kw => (
              <KeywordPill
                key={kw.id}
                name={kw.name}
                slot={keywordColors[normalizeKeyword(kw.name)] ?? 0}
                onPick={slot => onKeywordColor?.(kw.name, slot)}
              />
            ))}
          </div>
        )}

        {/* Row 3: nav tabs */}
        <div className="flex gap-2">
          <button
            onClick={() => selectTab('models')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-medium transition-colors ${
              activeContent === 'models' ? 'bg-accent text-white' : 'bg-surface2 text-text'
            }`}
          >
            <User size={14} />
            Models
          </button>
          <button
            onClick={() => selectTab('weapons')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-medium transition-colors ${
              activeContent === 'weapons' ? 'bg-accent text-white' : 'bg-surface2 text-text'
            }`}
          >
            <Swords size={14} />
            Weapons
          </button>
          <button
            onClick={() => selectTab('abilities')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-medium transition-colors ${
              activeContent === 'abilities' ? 'bg-accent text-white' : 'bg-surface2 text-text'
            }`}
          >
            <Shield size={14} />
            Abilities
          </button>
        </div>
      </div>

      {/* Draggable content area. The track's translateX follows the finger
          (written by useCarouselDrag); the incoming pane sits offset by
          ±100% so it slides in as the track moves. */}
      <div className="pt-3 pb-20 overflow-hidden">
        {/* select-none: long-pressing selectable ability text makes Android
            hijack the touch (touchcancel), killing the swipe. */}
        <div ref={trackRef} className="select-none" style={{ position: 'relative' }}>
          {incomingTab && (
            <div
              style={{
                position: 'absolute', top: incomingTab.topOffset, left: 0, right: 0,
                transform: incomingTab.side === 'right'
                  ? 'translateX(100%)' : 'translateX(-100%)'
              }}
            >
              {renderPane(incomingTab.tab)}
            </div>
          )}
          {renderPane(activeContent)}
        </div>
      </div>
    </div>
  )
}
