import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { CheckIcon, MinusIcon, XIcon } from 'lucide-react'
import type { Verdict } from '../language/use-outcomes.ts'
import * as m from '#messages'

// What became of an example, as a mark before its name: a tick, a cross, or a
// dot where it is not to be said yet.

const styles = stylex.create({
  seat: { display: 'grid', width: 16, height: 20, flexShrink: 0, placeItems: 'center' },
  passed: { color: marks.settled },
  failed: { color: tokens.danger },
  gone: { color: tokens.mutedForeground },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: marks.past },
  due: { backgroundColor: marks.due },
})

const WORDS: Readonly<Record<Verdict | 'gone', () => string>> = {
  passed: m.editor_resultPassed,
  failed: m.report_failed,
  unexpected: m.examples_noExpectation,
  fix: m.examples_needsFix,
  working: m.editor_running,
  'not-run': m.examples_notRun,
  gone: m.review_removes,
}

export function ExampleMark({
  verdict,
  detail,
}: {
  readonly verdict: Verdict | 'gone'
  /** what there is to say beyond the mark */
  readonly detail?: string | null | undefined
}) {
  const words = WORDS[verdict]()
  return (
    <span
      role="img"
      aria-label={words}
      data-hint={detail ?? words}
      data-testid="formula-example-mark"
      data-verdict={verdict}
      {...stylex.props(styles.seat)}
    >
      {verdict === 'passed' ? (
        <CheckIcon size={16} strokeWidth={2.6} aria-hidden {...stylex.props(styles.passed)} />
      ) : verdict === 'failed' ? (
        <XIcon size={16} strokeWidth={2.6} aria-hidden {...stylex.props(styles.failed)} />
      ) : verdict === 'gone' ? (
        <MinusIcon size={15} strokeWidth={2.4} aria-hidden {...stylex.props(styles.gone)} />
      ) : (
        <span
          aria-hidden
          {...stylex.props(
            styles.dot,
            (verdict === 'fix' || verdict === 'unexpected') && styles.due,
          )}
        />
      )}
    </span>
  )
}
