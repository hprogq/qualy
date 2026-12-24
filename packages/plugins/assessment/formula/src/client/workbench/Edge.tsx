import * as stylex from '@stylexjs/stylex'
import { useRef, useState } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { WorkbenchSizes } from './workbench-sizes.ts'

/** how far one arrow key moves an edge */
const KEY_STEP = 16

const styles = stylex.create({
  edgeX: { position: 'relative', gridColumnStart: '2', gridRowStart: '1', width: 0, zIndex: 3 },
  edgeY: {
    position: 'relative',
    gridColumnStart: '1',
    gridColumnEnd: '4',
    gridRowStart: '2',
    height: 0,
    zIndex: 3,
  },
  // The hit area straddles the rule it moves; the rule lights up under the
  // pointer, under the keyboard and while it is being dragged.
  handle: {
    position: 'absolute',
    borderWidth: 0,
    padding: 0,
    outlineStyle: 'none',
    backgroundColor: 'transparent',
    touchAction: 'none',
    transitionProperty: 'background-color',
    transitionDuration: '120ms',
  },
  handleX: {
    top: 0,
    bottom: 0,
    left: -4,
    width: 9,
    cursor: 'col-resize',
    backgroundImage: {
      default: 'none',
      ':hover': `linear-gradient(to right, transparent 3px, ${tokens.focusRing} 3px, ${tokens.focusRing} 6px, transparent 6px)`,
      ':focus-visible': `linear-gradient(to right, transparent 3px, ${tokens.focusRing} 3px, ${tokens.focusRing} 6px, transparent 6px)`,
      '[data-dragging]': `linear-gradient(to right, transparent 3px, ${tokens.focusRing} 3px, ${tokens.focusRing} 6px, transparent 6px)`,
    },
  },
  handleY: {
    left: 0,
    right: 0,
    top: -4,
    height: 9,
    cursor: 'row-resize',
    backgroundImage: {
      default: 'none',
      ':hover': `linear-gradient(to bottom, transparent 3px, ${tokens.focusRing} 3px, ${tokens.focusRing} 6px, transparent 6px)`,
      ':focus-visible': `linear-gradient(to bottom, transparent 3px, ${tokens.focusRing} 3px, ${tokens.focusRing} 6px, transparent 6px)`,
      '[data-dragging]': `linear-gradient(to bottom, transparent 3px, ${tokens.focusRing} 3px, ${tokens.focusRing} 6px, transparent 6px)`,
    },
  },
})

/**
 * A draggable edge between two regions. It sizes the region AFTER it - the
 * column to its right, the panel below - so moving it toward that region
 * makes the region smaller. Arrow keys move it a step at a time, and a
 * double press puts the region back to its default size.
 */
export function Edge({
  name,
  axis,
  label,
  value,
  fallback,
  limits,
  onResize,
}: {
  /** which size the edge moves, for a test to find it by */
  readonly name: keyof WorkbenchSizes
  readonly axis: 'x' | 'y'
  readonly label: string
  readonly value: number
  readonly fallback: number
  /** measured when a drag starts, since the room around it may have changed */
  readonly limits: () => { readonly min: number; readonly max: number }
  readonly onResize: (value: number, settle: boolean) => void
}) {
  const [dragging, setDragging] = useState(false)
  const origin = useRef<{ pointer: number; value: number; min: number; max: number } | null>(null)
  const clamp = (next: number, min: number, max: number) => Math.min(Math.max(next, min), max)
  const at = (event: { clientX: number; clientY: number }) =>
    axis === 'x' ? event.clientX : event.clientY

  const settleKey = (delta: number) => {
    const { min, max } = limits()
    onResize(clamp(value + delta, min, Math.max(min, max)), true)
  }

  return (
    <div {...stylex.props(axis === 'x' ? styles.edgeX : styles.edgeY)}>
      <div
        role="separator"
        tabIndex={0}
        aria-label={label}
        aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
        aria-valuenow={value}
        data-testid="workbench-edge"
        data-size={name}
        data-dragging={dragging ? true : undefined}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          const { min, max } = limits()
          origin.current = { pointer: at(event), value, min, max: Math.max(min, max) }
          try {
            event.currentTarget.setPointerCapture(event.pointerId)
          } catch {
            // a pointer the browser no longer tracks still drags while it moves over the edge
          }
          setDragging(true)
          document.body.style.cursor = axis === 'x' ? 'col-resize' : 'row-resize'
          document.body.style.userSelect = 'none'
        }}
        onPointerMove={(event) => {
          const start = origin.current
          if (start === null) return
          onResize(clamp(start.value - (at(event) - start.pointer), start.min, start.max), false)
        }}
        onPointerUp={(event) => {
          const start = origin.current
          if (start === null) return
          origin.current = null
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId)
          setDragging(false)
          document.body.style.cursor = ''
          document.body.style.userSelect = ''
          onResize(clamp(start.value - (at(event) - start.pointer), start.min, start.max), true)
        }}
        onDoubleClick={() => onResize(fallback, true)}
        onKeyDown={(event) => {
          const grow = axis === 'x' ? 'ArrowLeft' : 'ArrowUp'
          const shrink = axis === 'x' ? 'ArrowRight' : 'ArrowDown'
          if (event.key === grow) settleKey(KEY_STEP)
          else if (event.key === shrink) settleKey(-KEY_STEP)
          else return
          event.preventDefault()
        }}
        {...stylex.props(styles.handle, axis === 'x' ? styles.handleX : styles.handleY)}
      />
    </div>
  )
}
