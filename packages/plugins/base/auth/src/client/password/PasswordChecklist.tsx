import * as stylex from '@stylexjs/stylex'
import { CheckIcon, CircleIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { lengthOf, type CheckState, type PasswordChecks } from './checks.ts'
import * as m from '#messages'

// What a new password is held to, as a list under the field: the same list
// on every form that sets a password. What it says comes from checks.ts.

const styles = stylex.create({
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 5,
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
  rule: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    fontSize: 13,
    color: tokens.mutedForeground,
    transitionProperty: 'color',
    transitionDuration: '200ms',
  },
  met: { color: tokens.foreground },
  bad: { color: tokens.danger },
  mark: { position: 'relative', display: 'inline-flex', flexShrink: 0, width: 14, height: 14 },
  tick: {
    position: 'absolute',
    inset: 0,
    opacity: 0,
    transform: 'scale(0.4)',
    transitionProperty: 'opacity, transform',
    transitionDuration: { default: '260ms', '@media (prefers-reduced-motion: reduce)': '0s' },
    // past its size and back, as a tick that is put there is
    transitionTimingFunction: 'cubic-bezier(0.34, 1.7, 0.5, 1)',
  },
  ticked: { opacity: 1, transform: 'scale(1)' },
  advice: { margin: 0, paddingInlineStart: 21, fontSize: 12.5, color: tokens.mutedForeground },
})

/** the checks as a list, each ticked when it holds and red once a save was refused on it */
export function PasswordChecklist({
  checks,
  password,
  min,
  refused,
}: {
  checks: PasswordChecks
  password: string
  min: number
  /** a save was pressed and refused: what does not hold now says so in red */
  refused: boolean
}) {
  const left = min - lengthOf(password)
  return (
    <ul data-testid="password-checklist" {...stylex.props(styles.list)}>
      <Rule check="length" state={checks.length} refused={refused}>
        {checks.length === 'met' || password === ''
          ? m.reset_length({ min })
          : m.reset_lengthShort({ min, left: Math.max(left, 0) })}
      </Rule>
      <Rule check="impersonal" state={checks.impersonal} refused={refused}>
        {m.password_impersonal()}
      </Rule>
      <Rule check="unguessable" state={checks.unguessable} refused={refused}>
        {m.password_unguessable()}
      </Rule>
      {checks.unguessable === 'unmet' && password !== '' && (
        <li {...stylex.props(styles.advice)}>{m.password_advice()}</li>
      )}
    </ul>
  )
}

function Rule({
  check,
  state,
  refused,
  children,
}: {
  check: string
  state: CheckState
  refused: boolean
  children: string
}) {
  const met = state === 'met'
  const bad = refused && state === 'unmet'
  return (
    <li
      data-testid="password-rule"
      data-check={check}
      data-state={state}
      data-refused={bad}
      {...stylex.props(styles.rule, met && styles.met, bad && styles.bad)}
    >
      <span aria-hidden {...stylex.props(styles.mark)}>
        <CircleIcon size={14} strokeWidth={2} />
        <span {...stylex.props(styles.tick, met && styles.ticked)}>
          <CheckIcon size={14} strokeWidth={2.6} />
        </span>
      </span>
      {children}
    </li>
  )
}
