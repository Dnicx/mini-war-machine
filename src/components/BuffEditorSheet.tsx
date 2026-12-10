import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Plus, Trash2, X } from 'lucide-react'
import { appIcon } from '../config/icons'
import type {
  Ability, BuffDefinition, BuffEffect, BuffOption, BuffRoll, BuffTarget, BuffUnitStat,
  BuffWeaponScope, BuffWeaponStat
} from '../types/roster'
import { KEEP_BETTER_STATS, ROLL_LABELS, STAT_LABELS, summarizeBuff } from '../lib/buffs'

const BuffIcon = appIcon('buff')

// Planner UI for an ability's buffs: a compact row on each card (BuffRow)
// that opens a bottom-sheet editor (BuffEditorSheet). See docs/buff-design.md.

const newId = () => `buff-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

// Stratagems target a picked unit, unit abilities their own unit, and army
// or detachment rules every unit. The user can change it per buff.
function defaultTarget(ability: Ability): BuffTarget {
  if ('cpCost' in ability && ability.cpCost) return 'pick'
  if (ability.sourceUnit || ability.id.startsWith('common-')) return 'self'
  return 'army'
}

const newEffect = (): BuffEffect =>
  ({ kind: 'roll', roll: 'hit', amount: 1, scope: { weapons: 'all' } })

const newOption = (): BuffOption => ({ id: newId(), name: '', effects: [newEffect()] })

const newBuff = (ability: Ability): BuffDefinition =>
  ({ id: newId(), name: '', target: defaultTarget(ability), options: [newOption()] })

interface BuffRowProps {
  ability: Ability
  onChange: (buffs: BuffDefinition[] | undefined) => void
}

// Sits under an ability's notes in the Planner.
export function BuffRow({ ability, onChange }: BuffRowProps) {
  const [isEditing, setIsEditing] = useState(false)
  const buffs = ability.buffs ?? []

  return (
    <>
      <button
        type="button"
        onClick={() => setIsEditing(true)}
        className="w-full mt-2 flex items-start gap-2 px-3 py-1.5 rounded bg-surface2/60 text-left
          text-sm hover:bg-surface2"
      >
        {buffs.length === 0 ? (
          <span className="flex items-center gap-1 text-text2"><Plus size={14} /> Add buff</span>
        ) : (
          <span className="flex-1 min-w-0 space-y-0.5">
            {buffs.map(buff => (
              <span key={buff.id} className="flex items-start gap-1 text-text">
                <BuffIcon size={14} className="text-accent flex-shrink-0 mt-0.5" />
                <span className="min-w-0 break-words">
                  {buff.name && <span className="font-semibold">{buff.name}: </span>}
                  {summarizeBuff(buff)}
                </span>
              </span>
            ))}
          </span>
        )}
      </button>
      {isEditing && (
        <BuffEditorSheet
          ability={ability}
          onSave={next => {
            onChange(next.length > 0 ? next : undefined)
            setIsEditing(false)
          }}
          onClose={() => setIsEditing(false)}
        />
      )}
    </>
  )
}

const inputClass = 'px-2 py-1 bg-surface2 border border-surface2 rounded text-text text-sm ' +
  'focus:outline-none focus:border-accent min-w-0'
const labelClass = 'text-xs text-text2'

const UNIT_STATS: BuffUnitStat[] = [
  'movement', 'toughness', 'save', 'invulnerableSave', 'feelNoPain', 'wounds', 'leadership',
  'objectiveControl'
]
const WEAPON_STATS: BuffWeaponStat[] = ['range', 'attacks', 'bs', 's', 'ap', 'damage']
const ROLLS: BuffRoll[] = ['hit', 'wound', 'damage', 'advance', 'charge']
const isWeaponRoll = (roll: BuffRoll) => roll === 'hit' || roll === 'wound' || roll === 'damage'

const KIND_LABELS: Record<BuffEffect['kind'], string> = {
  unitStat: 'Unit characteristic',
  weaponStat: 'Weapon characteristic',
  roll: 'Roll modifier',
  reroll: 'Re-roll',
  keyword: 'Weapon keyword'
}

const TARGET_LABELS: Record<BuffTarget, string> = {
  self: 'This unit',
  pick: 'Pick units',
  army: 'Army'
}

// Keyword lists are edited as raw comma-separated text. Entries are kept
// untrimmed so typing "Melta, " does not eat the space; matching trims them.
const toList = (text: string): string[] | undefined => (text.trim() ? text.split(',') : undefined)
const fromList = (list: string[] | undefined) => (list ?? []).join(',')

// Switching kind keeps the shared fields (condition, model only, scope)
// and fills the new kind's required fields with defaults.
function changeKind(effect: BuffEffect, kind: BuffEffect['kind']): BuffEffect {
  const shared = { condition: effect.condition, modelOnly: effect.modelOnly }
  const scope = ('scope' in effect && effect.scope) || { weapons: 'all' as const }
  switch (kind) {
    case 'unitStat':
      return { ...shared, kind, stat: 'movement', change: 'improve', amount: 1 }
    case 'weaponStat':
      return { ...shared, kind, stat: 's', change: 'improve', amount: 1, scope }
    case 'roll':
      return { ...shared, kind, roll: 'hit', amount: 1, scope }
    case 'reroll':
      return { ...shared, kind, roll: 'hit', scope }
    case 'keyword':
      return { ...shared, kind, keyword: '', scope }
  }
}

function ScopeEditor({ scope, onChange }: {
  scope: BuffWeaponScope
  onChange: (scope: BuffWeaponScope) => void
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Weapons</span>
        <select
          value={scope.weapons}
          onChange={e =>
            onChange({ ...scope, weapons: e.target.value as BuffWeaponScope['weapons'] })}
          className={inputClass}
        >
          <option value="all">All</option>
          <option value="ranged">Ranged</option>
          <option value="melee">Melee</option>
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>With any of</span>
        <input
          value={fromList(scope.withKeywords)}
          onChange={e => onChange({ ...scope, withKeywords: toList(e.target.value) })}
          placeholder="Melta, Torrent"
          className={inputClass}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className={labelClass}>Without</span>
        <input
          value={fromList(scope.withoutKeywords)}
          onChange={e => onChange({ ...scope, withoutKeywords: toList(e.target.value) })}
          placeholder="Hazardous"
          className={inputClass}
        />
      </label>
    </div>
  )
}

function EffectEditor({ effect, onChange, onRemove }: {
  effect: BuffEffect
  onChange: (effect: BuffEffect) => void
  onRemove?: () => void
}) {
  // Invulnerable save / Feel No Pain keep the better value, so "Set to" reads
  // as the rules word it.
  const setLabel = (effect.kind === 'unitStat' || effect.kind === 'weaponStat')
    && KEEP_BETTER_STATS.has(effect.stat) ? 'Gain' : 'Set to'
  const statChange = (effect.kind === 'unitStat' || effect.kind === 'weaponStat') && (
    <>
      <select
        value={effect.change}
        onChange={e => {
          const change = e.target.value as 'improve' | 'worsen' | 'set'
          onChange({ ...effect, change, amount: change === 'set' ? undefined : effect.amount ?? 1 })
        }}
        className={inputClass}
      >
        <option value="improve">Improve by</option>
        <option value="worsen">Worsen by</option>
        <option value="set">{setLabel}</option>
      </select>
      {effect.change === 'set' ? (
        <input
          value={effect.setTo ?? ''}
          onChange={e => onChange({ ...effect, setTo: e.target.value })}
          placeholder="e.g. 10, 4+"
          className={`${inputClass} w-20`}
        />
      ) : (
        <input
          type="number"
          min={1}
          value={effect.amount ?? 1}
          onChange={e => onChange({ ...effect, amount: Math.max(1, Number(e.target.value) || 1) })}
          className={`${inputClass} w-16`}
        />
      )}
    </>
  )

  const showScope = effect.kind === 'weaponStat' || effect.kind === 'keyword'
    || ((effect.kind === 'roll' || effect.kind === 'reroll') && isWeaponRoll(effect.roll))

  return (
    <div className="p-2 rounded bg-surface3/60 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={effect.kind}
          onChange={e => onChange(changeKind(effect, e.target.value as BuffEffect['kind']))}
          className={inputClass}
        >
          {Object.entries(KIND_LABELS).map(([kind, label]) => (
            <option key={kind} value={kind}>{label}</option>
          ))}
        </select>

        {effect.kind === 'unitStat' && (
          <select
            value={effect.stat}
            onChange={e => onChange({ ...effect, stat: e.target.value as BuffUnitStat })}
            className={inputClass}
          >
            {UNIT_STATS.map(stat => <option key={stat} value={stat}>{STAT_LABELS[stat]}</option>)}
          </select>
        )}
        {effect.kind === 'weaponStat' && (
          <select
            value={effect.stat}
            onChange={e => onChange({ ...effect, stat: e.target.value as BuffWeaponStat })}
            className={inputClass}
          >
            {WEAPON_STATS.map(stat => <option key={stat} value={stat}>{STAT_LABELS[stat]}</option>)}
          </select>
        )}
        {statChange}

        {(effect.kind === 'roll' || effect.kind === 'reroll') && (
          <select
            value={effect.roll}
            onChange={e => onChange({ ...effect, roll: e.target.value as BuffRoll })}
            className={inputClass}
          >
            {ROLLS.map(roll => <option key={roll} value={roll}>{ROLL_LABELS[roll]}</option>)}
          </select>
        )}
        {effect.kind === 'roll' && (
          <select
            value={effect.amount}
            onChange={e => onChange({ ...effect, amount: Number(e.target.value) as 1 | -1 })}
            className={inputClass}
          >
            <option value={1}>+1</option>
            <option value={-1}>−1</option>
          </select>
        )}
        {effect.kind === 'reroll' && (
          <input
            value={effect.only ?? ''}
            onChange={e => onChange({ ...effect, only: e.target.value || undefined })}
            placeholder="all (or e.g. 1s)"
            className={`${inputClass} w-28`}
          />
        )}
        {effect.kind === 'keyword' && (
          <input
            value={effect.keyword}
            onChange={e => onChange({ ...effect, keyword: e.target.value })}
            placeholder="e.g. Lethal Hits"
            className={`${inputClass} flex-1`}
          />
        )}

        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="ml-auto p-1 text-text2 hover:text-accent"
            aria-label="Remove effect"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {showScope && 'scope' in effect && (
        <ScopeEditor
          scope={effect.scope ?? { weapons: 'all' }}
          onChange={scope => onChange({ ...effect, scope })}
        />
      )}

      <div className="flex items-center gap-3">
        <input
          value={effect.condition ?? ''}
          onChange={e => onChange({ ...effect, condition: e.target.value || undefined })}
          placeholder="Condition (optional), e.g. target within 9″"
          className={`${inputClass} flex-1`}
        />
        <label className="flex items-center gap-1 text-xs text-text whitespace-nowrap">
          <input
            type="checkbox"
            checked={effect.modelOnly ?? false}
            onChange={e => onChange({ ...effect, modelOnly: e.target.checked || undefined })}
            className="accent-accent"
          />
          Model only
        </label>
      </div>
    </div>
  )
}

function OptionEditor({ option, showName, onChange, onRemove }: {
  option: BuffOption
  showName: boolean
  onChange: (option: BuffOption) => void
  onRemove?: () => void
}) {
  const updateEffect = (index: number, effect: BuffEffect) =>
    onChange({ ...option, effects: option.effects.map((e, i) => (i === index ? effect : e)) })
  const removeEffect = (index: number) =>
    onChange({ ...option, effects: option.effects.filter((_, i) => i !== index) })

  return (
    <div className={showName ? 'p-2 rounded border border-surface2 space-y-2' : 'space-y-2'}>
      {showName && (
        <div className="flex items-center gap-2">
          <input
            value={option.name}
            onChange={e => onChange({ ...option, name: e.target.value })}
            placeholder="Option name, e.g. Devastator Doctrine"
            className={`${inputClass} flex-1`}
          />
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="p-1 text-text2 hover:text-accent"
              aria-label="Remove option"
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
      )}
      {option.effects.map((effect, index) => (
        <EffectEditor
          key={index}
          effect={effect}
          onChange={next => updateEffect(index, next)}
          onRemove={option.effects.length > 1 ? () => removeEffect(index) : undefined}
        />
      ))}
      <button
        type="button"
        onClick={() => onChange({ ...option, effects: [...option.effects, newEffect()] })}
        className="flex items-center gap-1 text-xs text-accent"
      >
        <Plus size={14} /> Add effect
      </button>
    </div>
  )
}

function BuffEditor({ buff, showName, onChange, onRemove }: {
  buff: BuffDefinition
  showName: boolean
  onChange: (buff: BuffDefinition) => void
  onRemove: () => void
}) {
  const isPickOne = buff.options.length > 1
  const updateOption = (index: number, option: BuffOption) =>
    onChange({ ...buff, options: buff.options.map((o, i) => (i === index ? option : o)) })
  const removeOption = (index: number) =>
    onChange({ ...buff, options: buff.options.filter((_, i) => i !== index) })

  return (
    <div className="p-3 rounded-lg bg-surface2/40 space-y-3">
      <div className="flex items-center gap-2">
        {showName ? (
          <input
            value={buff.name}
            onChange={e => onChange({ ...buff, name: e.target.value })}
            placeholder="Buff name, e.g. +1 Attacks after kill"
            className={`${inputClass} flex-1`}
          />
        ) : <span className="flex-1" />}
        <button
          type="button"
          onClick={onRemove}
          className="flex items-center gap-1 text-xs text-text2 hover:text-accent"
        >
          <Trash2 size={14} /> Remove buff
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Target</span>
          <select
            value={buff.target}
            onChange={e => onChange({ ...buff, target: e.target.value as BuffTarget })}
            className={inputClass}
          >
            {Object.entries(TARGET_LABELS).map(([target, label]) => (
              <option key={target} value={target}>{label}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={labelClass}>Eligible units with any of</span>
          <input
            value={fromList(buff.unitKeywords)}
            onChange={e => onChange({ ...buff, unitKeywords: toList(e.target.value) })}
            placeholder="all units, or e.g. Dreadnought"
            className={inputClass}
          />
        </label>
      </div>

      {isPickOne && <p className="text-xs text-text2">Pick one option when activating:</p>}
      {buff.options.map((option, index) => (
        <OptionEditor
          key={option.id}
          option={option}
          showName={isPickOne}
          onChange={next => updateOption(index, next)}
          onRemove={isPickOne ? () => removeOption(index) : undefined}
        />
      ))}
      <button
        type="button"
        onClick={() => onChange({ ...buff, options: [...buff.options, newOption()] })}
        className="flex items-center gap-1 text-xs text-accent"
      >
        <Plus size={14} /> {isPickOne ? 'Add option' : 'Make pick-one (add option)'}
      </button>
    </div>
  )
}

interface BuffEditorSheetProps {
  ability: Ability
  onSave: (buffs: BuffDefinition[]) => void
  onClose: () => void
}

// Edits a draft; nothing is saved until Save, so Cancel discards changes.
export function BuffEditorSheet({ ability, onSave, onClose }: BuffEditorSheetProps) {
  const [draft, setDraft] = useState<BuffDefinition[]>(
    () => ability.buffs && ability.buffs.length > 0 ? ability.buffs : [newBuff(ability)]
  )

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  const updateBuff = (index: number, buff: BuffDefinition) =>
    setDraft(draft.map((b, i) => (i === index ? buff : b)))

  // Portal to <body>: rendered inside the card, the sheet would sit under
  // the Planner's fixed "Next Empty" button (same z-index, later in the DOM).
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end bg-black/60" onClick={onClose}>
      <div
        className="bg-surface border-t border-surface2 rounded-t-2xl w-full max-h-[85vh]
          flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-surface2">
          <h3 className="flex-1 min-w-0 text-sm font-semibold text-text truncate">
            Buffs · {ability.name}
          </h3>
          <button onClick={onClose} className="p-1 text-text2 hover:text-accent" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto p-3 space-y-3">
          {draft.map((buff, index) => (
            <BuffEditor
              key={buff.id}
              buff={buff}
              // Names only matter to tell several buffs apart.
              showName={draft.length > 1}
              onChange={next => updateBuff(index, next)}
              onRemove={() => setDraft(draft.filter((_, i) => i !== index))}
            />
          ))}
          <button
            type="button"
            onClick={() => setDraft([...draft, newBuff(ability)])}
            className="flex items-center gap-1 text-sm text-accent"
          >
            <Plus size={16} /> Add another buff (activated separately)
          </button>
        </div>

        <div className="flex gap-2 px-4 py-3 border-t border-surface2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2 rounded bg-surface2 text-text text-sm"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSave(draft)}
            className="flex-1 py-2 rounded bg-accent text-white text-sm font-semibold"
          >
            Save
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
