import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useSettled } from '@qualy/ui/use-settled'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import type { ScoreTable } from '../../../scoring/score-table.ts'
import { PendingMark, ProblemLine } from '../editor/Rows.tsx'
import { problemWords } from '../editor/words.ts'
import { isBlank, tidy } from './edits.ts'
import { tableProblems } from './scoring.ts'
import * as m from '#messages'

const styles = stylex.create({
  standing: {
    minWidth: 0,
    marginInlineStart: 'auto',
    paddingInline: 14,
    fontSize: 12,
    textWrap: 'pretty',
  },
  hint: { color: tokens.mutedForeground },
})

/**
 * What a table still wants, a beat after the typing stops; how to begin one
 * nobody has begun, and nothing at all of one that is finished.
 */
export function Standing({ paper }: { paper: ScoreTable }) {
  const settled = useSettled(paper)
  const table = useMemo(() => tidy(settled), [settled])
  if (isBlank(table)) {
    return <span {...stylex.props(styles.standing, styles.hint)}>{m.items_tablePasteHint()}</span>
  }
  const problems = tableProblems(table)
  if (problems.length === 0) return null
  const wrong = problems.filter((one) => one.tone === 'error')
  const words = (wrong.length > 0 ? wrong : problems)
    .map(problemWords)
    .join(m.items_listSeparator())
  return (
    <span {...stylex.props(styles.standing)} data-testid="score-table-standing">
      {wrong.length > 0 ? (
        <ProblemLine testId="score-table-problem">{words}</ProblemLine>
      ) : (
        <PendingMark testId="score-table-pending">{words}</PendingMark>
      )}
    </span>
  )
}
