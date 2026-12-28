'use client'
import * as stylex from '@stylexjs/stylex'
import type { QuestionBasisContext } from '@qualy/plugin-assessment/surfaces'
import { useRoundCharters } from './use-bound.ts'
import { ClausesRow } from './ClausesRow.tsx'
import { DictionariesRow } from './DictionariesRow.tsx'
import { PointsRow } from './PointsRow.tsx'
import { rowStyles } from './row-styles.ts'
import * as m from '#messages'

/**
 * What a question is judged by besides the rule written into it: the clauses
 * it goes by, the lists names are looked up in, and its own review points.
 */
export default function QuestionBasis({ context }: { context: QuestionBasisContext }) {
  const { batchId, item, editable, row } = context
  const assisted = useRoundCharters(batchId, item !== null).data?.assisted === true
  if (item === null) {
    return row({
      label: m.basis_more(),
      children: <p {...stylex.props(rowStyles.quiet)}>{m.basis_saveFirst()}</p>,
    })
  }
  // one question's lists are nobody else's: nothing of one stands under another
  const given = { batchId, item, editable, assisted }
  return (
    <>
      {row({
        label: m.basis_clauses(),
        children: <ClausesRow key={item.id} {...given} />,
      })}
      {row({
        label: m.basis_dictionaries(),
        children: <DictionariesRow key={item.id} {...given} />,
      })}
      {row({
        label: m.points_title(),
        children: <PointsRow key={item.id} {...given} />,
      })}
    </>
  )
}
