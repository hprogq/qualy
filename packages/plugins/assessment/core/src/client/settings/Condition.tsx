import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// One thing to be true before a round is ended, and whether it is.
//
// Drawn by this plugin for its own conditions and by whichever plugin adds
// one of its own (`assessment/ending-advice`), so that they read as one list.

const styles = stylex.create({
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    minHeight: { default: 48, [breakpoints.phone]: 58 },
    paddingBlock: 4,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  mark: { width: 20, height: 20, flexShrink: 0 },
  words: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
    columnGap: 16,
  },
  name: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 9,
    fontWeight: { default: 400, [breakpoints.phone]: 500 },
  },
  advice: {
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 12,
    lineHeight: '19px',
    fontWeight: 400,
    color: tokens.mutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  says: {
    minWidth: 0,
    marginInlineStart: { default: 'auto', [breakpoints.phone]: 0 },
    textAlign: { default: 'end', [breakpoints.phone]: 'start' },
    overflowWrap: 'anywhere',
  },
  met: { color: tokens.mutedForeground },
  due: { color: tokens.warningForeground },
})

export type ConditionState =
  | 'met'
  /** the round cannot be ended before it is */
  | 'unmet'
  /** worth doing first, and in nobody's way */
  | 'advised'

const LOOK = {
  met: {
    d: 'M7.3 10.2l1.9 1.9 3.6-4',
    fill: marks.settled,
    edge: marks.settled,
    ink: tokens.surface,
  },
  unmet: { d: '', fill: 'transparent', edge: tokens.mutedForeground, ink: 'transparent' },
  advised: {
    d: 'M10 6.5v4.2M10 13.3h.01',
    fill: 'transparent',
    edge: marks.due,
    ink: tokens.warningForeground,
  },
} as const satisfies Record<ConditionState, unknown>

export function Condition({
  name,
  state,
  children,
}: {
  name: string
  state: ConditionState
  /** how it stands now, and the way to what is left of it */
  children: ReactNode
}) {
  const { d, fill, edge, ink } = LOOK[state]
  return (
    <li data-condition={state} {...stylex.props(styles.row)}>
      <svg
        role="img"
        aria-label={state === 'met' ? m.settings_endMet() : m.settings_endUnmet()}
        viewBox="0 0 20 20"
        {...stylex.props(styles.mark)}
      >
        <circle cx="10" cy="10" r="8" fill={fill} stroke={edge} strokeWidth="1.6" />
        <path
          d={d}
          fill="none"
          stroke={ink}
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span {...stylex.props(styles.words)}>
        <span {...stylex.props(styles.name)}>
          {name}
          {state === 'advised' && (
            <span {...stylex.props(styles.advice)}>{m.settings_endAdvised()}</span>
          )}
        </span>
        <span
          {...stylex.props(
            styles.says,
            state === 'met' && styles.met,
            state === 'advised' && styles.due,
          )}
        >
          {children}
        </span>
      </span>
    </li>
  )
}
