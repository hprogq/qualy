import { areaOf, type EditorArea, type EditorProblem } from './draft/problem.ts'
import { SectionCount } from './Rows.tsx'
import * as m from '#messages'

/**
 * How much of one part of the form is wrong, or - once a save has been tried
 * without it - still missing.
 */
export function PartCount({
  problems,
  area,
  attempted,
}: {
  problems: readonly EditorProblem[]
  area: EditorArea
  attempted: boolean
}) {
  const here = problems.filter((one) => areaOf(one) === area)
  const wrong = here.filter((one) => one.tone === 'error').length
  if (wrong > 0) {
    return <SectionCount tone="error">{m.items_blockFix({ count: wrong })}</SectionCount>
  }
  if (!attempted || here.length === 0) return null
  return <SectionCount tone="pending">{m.items_blockPending({ count: here.length })}</SectionCount>
}
