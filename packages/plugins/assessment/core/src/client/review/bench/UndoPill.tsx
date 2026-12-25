import { useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Kbd } from '@qualy/ui/kbd'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { StagedDecision } from '../useDeferredDecision.ts'
import { DECIDED_WORD } from './decided.ts'
import * as m from '#messages'

// A decision that has not gone out yet, and the seconds left to take it back:
// a tick goes out with each of them.

const SECONDS = 5

const styles = stylex.create({
  pill: {
    display: 'flex',
    boxSizing: 'border-box',
    maxWidth: '100%',
    height: 46,
    alignItems: 'center',
    gap: 11,
    paddingInlineStart: 14,
    paddingInlineEnd: 7,
    borderRadius: 12,
    boxShadow: tokens.elevation3,
    fontSize: 14,
    whiteSpace: 'nowrap',
    color: tokens.primaryForeground,
    backgroundColor: tokens.primary,
  },
  ring: { width: 18, height: 18, flexShrink: 0 },
  tick: {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 3.1,
    transitionProperty: { default: 'opacity', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '150ms',
  },
  out: { opacity: 0.26 },
  says: { flexShrink: 0, fontWeight: 500 },
  who: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', opacity: 0.74 },
  key: {
    height: { default: 32, [breakpoints.phone]: 36 },
    flexShrink: 0,
    gap: 8,
    marginInlineStart: 4,
    color: 'inherit',
    backgroundColor: {
      default: 'color-mix(in oklab, currentColor 14%, transparent)',
      ':hover': 'color-mix(in oklab, currentColor 22%, transparent)',
    },
  },
  cap: { display: { default: 'inline-flex', [breakpoints.phone]: 'none' } },
})

export function UndoPill({
  staged,
  deadline,
  onUndo,
}: {
  staged: StagedDecision
  /** when it goes out */
  deadline: number
  onUndo: () => void
}) {
  const rest = () => Math.max(0, Math.min(SECONDS, Math.ceil((deadline - Date.now()) / 1000)))
  const [left, setLeft] = useState(rest)
  useEffect(() => {
    const tick = setInterval(() => setLeft(rest()), 200)
    return () => clearInterval(tick)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline])
  const decision = staged.kind === 'supplement' ? 'supplement' : staged.decision
  return (
    <div
      role="status"
      data-testid="decision-staged"
      data-decision={decision}
      {...stylex.props(styles.pill)}
    >
      <svg
        role="img"
        aria-label={m.review_undoPending({ seconds: left })}
        viewBox="0 0 20 20"
        {...stylex.props(styles.ring)}
      >
        {Array.from({ length: SECONDS }, (_, index) => (
          <circle
            key={index}
            cx="10"
            cy="10"
            r="7.9"
            strokeDasharray="7.6 49.64"
            transform={`rotate(${String(index * 72 - 85)} 10 10)`}
            {...stylex.props(styles.tick, index >= left && styles.out)}
          />
        ))}
      </svg>
      <span {...stylex.props(styles.says)}>{DECIDED_WORD[decision]()}</span>
      <span {...stylex.props(styles.who)}>{staged.participantName}</span>
      <Button variant="ghost" onClick={onUndo} className={stylex.props(styles.key).className}>
        {m.review_undo()}
        <Kbd xstyle={styles.cap}>⌘ Z</Kbd>
      </Button>
    </div>
  )
}
