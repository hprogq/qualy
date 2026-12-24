import * as stylex from '@stylexjs/stylex'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@qualy/ui/button'
import { Kbd } from '@qualy/ui/kbd'
import { CountdownRing } from '@qualy/ui/reveal'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { DECISION_LABEL, type SessionEntry } from './sitting.ts'
import type { StagedDecision } from './useDeferredDecision.ts'

// A decision that has not gone out yet, and the seconds left to take it back.

const styles = stylex.create({
  undoPill: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    borderRadius: `calc(${tokens.radiusLg} + 4px)`,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.background,
    paddingInline: 14,
    paddingBlock: 10,
    boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)',
  },
  undoSentence: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
    fontSize: 14,
    whiteSpace: 'nowrap',
  },
  undoName: {
    fontWeight: 600,
  },
  undoClock: {
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
})

/** the five seconds a decision can still be taken back */
export function UndoPill({
  staged,
  deadline,
  onUndo,
}: {
  staged: StagedDecision
  deadline: number
  onUndo: () => void
}) {
  const [left, setLeft] = useState(() => Math.ceil((deadline - Date.now()) / 1000))
  const started = useRef(Math.max(0, (deadline - Date.now()) / 1000))
  useEffect(() => {
    const tick = setInterval(
      () => setLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000))),
      200,
    )
    return () => clearInterval(tick)
  }, [deadline])
  return (
    <div
      // the decision is staged and can still be taken back: a fact, said
      // once here rather than read out of the sentence beside the clock
      data-testid="decision-staged"
      data-decision={staged.kind === 'supplement' ? 'supplement' : staged.decision}
      {...stylex.props(styles.undoPill)}
    >
      <CountdownRing seconds={5} remaining={started.current}>
        {left}
      </CountdownRing>
      <p {...stylex.props(styles.undoSentence)}>
        <span {...stylex.props(styles.undoName)}>{staged.participantName}</span>
        {(staged.kind === 'supplement'
          ? DECISION_LABEL.supplement
          : (DECISION_LABEL[staged.decision as SessionEntry['decision']] ?? m.review_approve))()}
      </p>
      <p {...stylex.props(styles.undoClock)}>{m.review_undoPending({ seconds: left })}</p>
      <Button variant="outline" size="sm" onClick={onUndo}>
        {m.review_undo()}
        <Kbd>⌘Z</Kbd>
      </Button>
    </div>
  )
}
