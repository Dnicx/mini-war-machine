import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ConditionalNote } from '../lib/buffs'

// Balloon listing conditional buffs (each amount, condition and source)
// under a tapped value or keyword pill. See docs/buff-design.md (Display).

const BALLOON_WIDTH = 224
const VIEWPORT_MARGIN = 8

// Wraps a trigger and toggles the balloon on tap. The trigger is a button so
// the dotted underline reads as tappable.
export function BuffBalloonTrigger({ notes, className, children }: {
  notes: ConditionalNote[]
  className?: string
  children: React.ReactNode
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [anchor, setAnchor] = useState<DOMRect | null>(null)

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={e => {
          // Cards around the tile may react to clicks (collapse, open unit).
          e.stopPropagation()
          setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect())
        }}
        className={className}
      >
        {children}
      </button>
      {anchor && (
        <BuffBalloon
          notes={notes}
          anchor={anchor}
          triggerRef={triggerRef}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  )
}

function BuffBalloon({ notes, anchor, triggerRef, onClose }: {
  notes: ConditionalNote[]
  anchor: DOMRect
  triggerRef: React.RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const balloonRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handlePointer = (e: PointerEvent) => {
      const target = e.target as Node
      // The trigger toggles itself; closing here too would reopen it at once.
      if (balloonRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      onClose()
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    // Position is fixed at open time, so any scroll would detach it.
    const handleScroll = () => onClose()
    document.addEventListener('pointerdown', handlePointer)
    document.addEventListener('keydown', handleKey)
    window.addEventListener('scroll', handleScroll, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointer)
      document.removeEventListener('keydown', handleKey)
      window.removeEventListener('scroll', handleScroll, true)
    }
  }, [onClose, triggerRef])

  // Centered on the trigger but kept inside the viewport; opens upwards when
  // the trigger sits low on the screen, so it is not hidden by the tab bar.
  const left = Math.min(
    Math.max(anchor.left + anchor.width / 2 - BALLOON_WIDTH / 2, VIEWPORT_MARGIN),
    window.innerWidth - BALLOON_WIDTH - VIEWPORT_MARGIN
  )
  const opensUp = anchor.bottom > window.innerHeight * 0.6
  const style: React.CSSProperties = opensUp
    ? { left, bottom: window.innerHeight - anchor.top + 6, width: BALLOON_WIDTH }
    : { left, top: anchor.bottom + 6, width: BALLOON_WIDTH }

  return createPortal(
    <div
      ref={balloonRef}
      style={style}
      className="fixed z-[60] p-2 rounded-lg bg-surface border border-buff-cond/60
        shadow-lg text-left text-xs space-y-1.5"
    >
      {notes.map((note, index) => (
        <div key={index}>
          <span className="font-semibold text-buff-cond">{note.text}</span>
          <span className="text-text">: {note.condition}</span>
          <span className="block text-text2">{note.source}</span>
        </div>
      ))}
    </div>,
    document.body
  )
}
