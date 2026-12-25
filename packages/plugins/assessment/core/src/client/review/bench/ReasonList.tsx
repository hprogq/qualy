import { useEffect } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// The reasons on offer, one to be picked: a line each, and a number for the
// first nine that picks it from the keyboard while nothing is being written.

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
  onChange,
}: {
  reasons: readonly OfferedReason[]
  /** the identity of the one picked; empty while none is */
  value: string
  onChange: (next: string) => void
}) {
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || writing(event.target)) return
      const reason = /^[1-9]$/.test(event.key) ? reasons[Number(event.key) - 1] : undefined
      if (reason === undefined) return
      event.preventDefault()
      onChange(reason.id)
    }
    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [reasons, onChange])
  if (reasons.length === 0) return null
  return (
    <fieldset {...stylex.props(styles.set)}>
      <legend {...stylex.props(styles.name)}>{m.bench_reason()}</legend>
      <div {...stylex.props(styles.list)}>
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
                checked={on}
                onChange={() => onChange(reason.id)}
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
