import type { Ability, Phase, Timing } from '../types/roster'
import { detectTurnOwner } from './turnOwnerHeuristics'

const PHASE_PATTERNS: Record<Phase, RegExp[]> = {
  'Start of Game': [/start of (the )?game/i, 
    /before the battle/i, 
    /pre-battle/i, 
    /deployment/i, 
    /model can be attached/i,
    /capacity of/i,
    // Reworded roster text (list builder legal change)
    /beginning of (the )?battle(?! round)/i,
    /army building/i,
    /capacity \d+/i
  ],

  'Start of Battle Round': [/start of (the )?(battle )?round/i,
    /start of (your )?turn/i,
    /beginning of (the )?(battle )?round/i,
    /opening of (the )?(battle )?round/i
  ],
  
  Command: [/any phase/i, 
    /command/i, 
    /command phase/i, 
    /Objective Control/i, 
    /battle shock/i
  ],
  
  Movement: [/any phase/i, 
    /movement/i, 
    // /move/i, 
    /advance/i, 
    /movement phase/i, 
    /during the movement phase/i,
    /capacity of/i,
    /capacity \d+/i
  ],
  
  Shooting: [/any phase/i, 
    /shooting/i, 
    /shoot/i, 
    /an attack/i, 
    /fire/i, 
    // /shooting phase/i, 
    // /during the shooting phase/i, 
    // /in shooting phase/i, 
    // /enemy shooting/i, 
    // /opponent shooting/i, 
    /ranged attack/i, 
    /attacks characteristics/i, 
    /(?<!melee) weapons/i, // "weapons" not preceded by "melee"
    /Feel No Pain/i,
    /destroyed/i,
    /grenades/i,
    /Lone Operative/i,
    /incoming attacks?/i,
    /any attack/i,
  ],
  
  Charge: [/any phase/i, 
    /charge/i, 
    /charge phase/i, 
    /during the charge phase/i
  ],
  
  Fight: [/any phase/i, 
    /fight/i, 
    /combat/i, 
    /melee/i, 
    /fight phase/i, 
    /during the fight phase/i, 
    /in fight phase/i, 
    /melee phase/i, 
    /an attack/i, 
    /attacks characteristics/i, 
    /(?<!ranged) weapons/i,  // "weapons" not preceded by "ranged"
    /Feel No Pain/i,
    /destroyed/i,
    /incoming attacks?/i,
    /any attack/i,
  ]
}

const TIMING_PATTERNS: Record<Timing, RegExp[]> = {
  // Key order is detection precedence: before/afterExecution wording contains
  // dice-roll terms and generic "before"/"after", so it must be checked ahead
  // of both 'execution' and the beforeTarget/afterTargeted patterns.
  beforeExecution: [/before .*(hit|wound|save|damage) roll/i,
    /before (making|rolling)/i,
    // Lookahead: "selected to shoot ... has finished resolving its attacks"
    // (e.g. Hazardous) is an after-attacks trigger, not a before one.
    /selected to (shoot|fight)(?!.*finished resolving)/i
  ],

  afterExecution: [/after .*(hit|wound|save|damage) roll/i,
    /after (making|resolving)/i,
    /attacks? (is|are|have been) resolved/i,
    /finished resolving/i
  ],

  execution: [/hit roll/i,
    /wound roll/i,
    /save roll/i,
    /damage roll/i,
    /re-?roll/i
  ],

  start: [/start of/i, 
    /beginning of/i, 
    /at the start/i
  ],
  
  beforeTarget: [/before/i, 
    /when selecting/i, 
    /when choosing/i
  ],
  
  afterTargeted: [/after/i, 
    /when targeted/i, 
    /when hit/i
  ],
  
  end: [/end of/i, 
    /at the end/i
  ]
}

const ONCE_PER_BATTLE = [/once per battle/i, 
  /one use only/i,
  /1\s?[×x] per battle(?! round)/i]
const ONCE_PER_ROUND = [/once per battle round/i, 
  /once per turn/i]

const ROLL_PATTERN = /(hit|wound|damage|save) rolls?/i
const MELEE_PATTERN = /melee/i
const RANGED_PATTERN = /ranged/i

// A dice-roll mention means the ability matters whenever attacks are made.
// Narrow to one phase only when the text names just melee or just ranged
// attacks; otherwise (both or neither named) suggest Shooting and Fight.
function detectRollPhases(description: string): Phase[] {
  if (!ROLL_PATTERN.test(description)) return []
  const mentionsMelee = MELEE_PATTERN.test(description)
  const mentionsRanged = RANGED_PATTERN.test(description)
  if (mentionsMelee && !mentionsRanged) return ['Fight']
  if (mentionsRanged && !mentionsMelee) return ['Shooting']
  return ['Shooting', 'Fight']
}

export function detectPhases(description: string): Phase[] {
  const detectedPhases: Phase[] = []
  for (const [phase, patterns] of Object.entries(PHASE_PATTERNS)) {
    for (const pattern of patterns) {
      if (pattern.test(description)) {
        detectedPhases.push(phase as Phase)
        break // Only add each phase once
      }
    }
  }
  const rollPhases = detectRollPhases(description)
  // Re-filter by PHASE_PATTERNS key order so output order stays consistent.
  return (Object.keys(PHASE_PATTERNS) as Phase[]).filter(
    phase => detectedPhases.includes(phase) || rollPhases.includes(phase)
  )
}

export function detectTiming(description: string): Timing | undefined {
  for (const [timing, patterns] of Object.entries(TIMING_PATTERNS)) {
    for (const pattern of patterns) {
      if (pattern.test(description)) {
        return timing as Timing
      }
    }
  }
  return undefined
}

export function detectOncePerBattle(description: string): boolean {
  return ONCE_PER_BATTLE.some(pattern => pattern.test(description))
}

export function detectOncePerRound(description: string): boolean {
  return ONCE_PER_ROUND.some(pattern => pattern.test(description))
}

// timingSource: text to detect timing from. Stratagems pass their `when`
// trigger so timing is not skewed by keywords in effect/restrictions text.
// Defaults to the full description for regular abilities.
export function applyHeuristics(ability: Ability, timingSource?: string): Ability {
  const phases = detectPhases(timingSource ?? ability.description)
  const timing = detectTiming(timingSource ?? ability.description)
  const autoDetectedTurnOwner = detectTurnOwner(ability.description, ability.name)
  const oncePerBattle = detectOncePerBattle(ability.description)
  const oncePerRound = detectOncePerRound(ability.description)

  // Hard-coded check for Invulnerable Save - always suggest Shooting and Fight phases
  let finalPhases = phases
  if (ability.name === 'Invulnerable Save') {
    const invulnPhases: Phase[] = ['Shooting', 'Fight']
    // Merge with detected phases, avoiding duplicates
    finalPhases = [...new Set([...phases, ...invulnPhases])]
  }

  console.log(`[Phase Detection] "${ability.name}":`, {
    phases: finalPhases.length > 0 ? finalPhases : 'None',
    timing: timing,
    autoDetectedTurnOwner,
    oncePerBattle,
    oncePerRound
  })

  return {
    ...ability,
    autoDetectedPhases: finalPhases,
    autoDetectedTiming: timing ?? 'start',
    autoDetectedTurnOwner,
    oncePerBattle,
    oncePerBattleRound: oncePerRound
  }
}

export function applyHeuristicsToAll(abilities: Ability[]): Ability[] {
  return abilities.map(ability => applyHeuristics(ability))
}
