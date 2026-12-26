import { type Ref, useEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// The reasons on offer, one to be picked: a line each, and a number for the
// first nine that picks it from the keyboard while nothing is being written.
// The arrows go through them one by one, and Enter is done with the choice.

export interface OfferedReason {
  readonly id: string
  readonly label: string
}

const styles = stylex.create({
  set: { margin: 0, padding: 0, borderWidth: 0, minWidth: 0 },
  name: { padding: 0, fontWeight: 500 },
  list: {
    marginBlockStart: 7,
    padding: 3,
    borderRadius: 10,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  one: {
    display: 'flex',
    minHeight: { default: 34, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 10,
    paddingBlock: 3,
    paddingInline: 9,
    borderRadius: 7,
    lineHeight: '20px',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: {
      default: 'none',
      ':has(input:focus-visible)': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
    cursor: 'pointer',
  },
  on: { fontWeight: 600, backgroundColor: tokens.surfaceMuted },
  input: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    pointerEvents: 'none',
  },
  dot: {
    display: 'grid',
    boxSizing: 'border-box',
    width: 14,
    height: 14,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 7,
    borderWidth: 1.5,
    borderStyle: 'solid',
    borderColor: tokens.mutedForeground,
  },
  dotOn: { borderColor: tokens.foreground },
  inner: { width: 6, height: 6, borderRadius: 3, backgroundColor: tokens.foreground },
  label: { minWidth: 0, flexGrow: 1 },
  digit: {
    display: { default: 'inline', [breakpoints.phone]: 'none' },
    flexShrink: 0,
    fontSize: 12,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
})

/** a digit is a digit while something is being written */
const writing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  target.closest('input:not([type="radio"]):not([type="checkbox"]), textarea') !== null

export function ReasonList({
  reasons,
  value,
  listRef,
  onChange,
  onPicked,
}: {
  reasons: readonly OfferedReason[]
  /** the identity of the one picked; empty while none is */
  value: string
  listRef?: Ref<HTMLFieldSetElement>
  onChange: (next: string) => void
  /** it was picked to stay: by a press or its digit, rather than on the way past it */
  onPicked: () => void
}) {
  const passing = useRef(false)
  const own = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || writing(event.target)) return
      const reason = /^[1-9]$/.test(event.key) ? reasons[Number(event.key) - 1] : undefined
      if (reason !== undefined) {
        event.preventDefault()
        onChange(reason.id)
        onPicked()
        return
      }
      // the window has the keyboard and none of its reasons yet: the arrows begin with them
      const step = event.key === 'ArrowDown' ? 0 : event.key === 'ArrowUp' ? -1 : null
      if (step === null || event.target !== own.current?.closest('[role="dialog"]')) return
      event.preventDefault()
      const lines = [...(own.current?.querySelectorAll('input') ?? [])]
      const next = lines.find((line) => line.checked) ?? lines.at(step)
      if (next === undefined) return
      next.focus()
      onChange(next.value)
    }
    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [reasons, onChange, onPicked])
  if (reasons.length === 0) return null
  return (
    <fieldset ref={listRef} {...stylex.props(styles.set)}>
      <legend {...stylex.props(styles.name)}>{m.bench_reason()}</legend>
      <div ref={own} {...stylex.props(styles.list)}>
        {reasons.map((reason, index) => {
          const on = reason.id === value
          return (
            <label
              key={reason.id}
              data-reason={reason.id}
              {...stylex.props(styles.one, on && styles.on)}
            >
              <input
                type="radio"
                name="bench-reason"
                value={reason.id}
                checked={on}
                onKeyDown={(event) => {
                  passing.current = event.key.startsWith('Arrow')
                  if (event.key !== 'Enter' || event.metaKey || event.ctrlKey) return
                  event.preventDefault()
                  onChange(reason.id)
                  onPicked()
                }}
                onChange={() => {
                  onChange(reason.id)
                  if (!passing.current) onPicked()
                  passing.current = false
                }}
                {...stylex.props(styles.input)}
              />
              <span aria-hidden {...stylex.props(styles.dot, on && styles.dotOn)}>
                {on && <span {...stylex.props(styles.inner)} />}
              </span>
              <span {...stylex.props(styles.label)}>{reason.label}</span>
              {index < 9 && (
                <span aria-hidden {...stylex.props(styles.digit)}>
                  {index + 1}
                </span>
              )}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
