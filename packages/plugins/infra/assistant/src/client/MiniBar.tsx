import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronUpIcon, CircleAlertIcon } from 'lucide-react'
import { Spinner } from '@qualy/ui/spinner'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { updateAssistant } from '@qualy/web-runtime'
import * as m from '#messages'
import { shared } from './shared.styles.ts'

const BAR_BOTTOM = 88
const s = stylex.create({
  // It floats over the page, which keeps all its room: high enough to clear
  // the keys a page keeps at its foot, and moved up or down with a drag when
  // it still covers something.
  bar: {
    position: 'fixed',
    bottom: `calc(${BAR_BOTTOM}px + env(safe-area-inset-bottom))`,
    left: '50%',
    width: 'min(420px, calc(100vw - 32px))',
    touchAction: 'none',
    userSelect: 'none',
    zIndex: 109,
    minHeight: 52,
    paddingLeft: 16,
    paddingRight: 8,
    borderRadius: 14,
    boxShadow: t.elevation3,
    backgroundColor: t.surfaceElevated,
    color: t.foreground,
    borderWidth: 1,
    borderColor: t.border,
    borderStyle: 'solid',
    fontSize: 15,
    textAlign: 'start',
    cursor: 'pointer',
  },
  answer: {
    borderRadius: 10,
    color: t.primaryForeground,
    backgroundColor: t.primary,
    paddingInline: 16,
    paddingBlock: 9,
  },
})

// What the conversation is doing, afloat over whatever page the reader went
// to. A tap opens the conversation; a drag moves the bar up or down, for a
// page whose own keys sit where it floats, and the place is kept for the visit.
export function MiniBar({
  activity,
  progress,
}: {
  activity: string
  progress: string | undefined
}) {
  const waiting = activity === 'waiting'
  const place = 'assistant-bar-offset'
  const [offset, setOffset] = useState(() => {
    try {
      return Number(sessionStorage.getItem(place)) || 0
    } catch {
      return 0
    }
  })
  const drag = useRef<{ y: number; from: number; moved: boolean } | null>(null)
  const within = (n: number) =>
    Math.round(Math.max(-(window.innerHeight - BAR_BOTTOM - 52 - 16), Math.min(BAR_BOTTOM - 12, n)))
  return (
    <button
      data-testid="assistant-bar"
      data-state={activity}
      type="button"
      style={{ transform: `translate(-50%, ${offset}px)` }}
      {...stylex.props(shared.row, s.bar, waiting && shared.amber)}
      onPointerDown={(e) => {
        drag.current = { y: e.clientY, from: offset, moved: false }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        if (Math.abs(e.clientY - d.y) > 6) d.moved = true
        if (d.moved) setOffset(within(d.from + e.clientY - d.y))
      }}
      onPointerUp={() => {
        try {
          sessionStorage.setItem(place, String(offset))
        } catch {}
      }}
      onClick={() => {
        const moved = drag.current?.moved
        drag.current = null
        if (!moved) updateAssistant({ open: true })
      }}
    >
      {waiting ? (
        <span {...stylex.props(shared.dot)} />
      ) : activity === 'running' ? (
        <Spinner />
      ) : activity === 'interrupted' ? (
        <CircleAlertIcon size={17} {...stylex.props(shared.stepFailed)} />
      ) : (
        <CheckIcon size={17} {...stylex.props(shared.success)} />
      )}
      <span {...stylex.props(shared.grow, shared.clip)}>{progress}</span>
      {waiting ? <span {...stylex.props(s.answer)}>{m.look()}</span> : <ChevronUpIcon size={18} />}
    </button>
  )
}
