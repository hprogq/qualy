import type { ReactNode } from 'react'
import type { QuestionBasisContext } from '@qualy/plugin-assessment/surfaces'
import { useBringing } from '@qualy/ui/brought-ahead'
import { useGoesBy } from './goes-by.ts'
import { pageAhead } from './setup/layers.ts'
import * as m from '#messages'

/** how much a question goes by, in a line; of its notes alone, only how many */
export function Count({
  context,
  of,
  none,
}: {
  context: QuestionBasisContext
  of?: 'notes' | undefined
  none: ReactNode
}) {
  const { value } = useGoesBy(context)
  // it stands beside the way to the page all of it is set on
  useBringing(...pageAhead)
  if (value === undefined) return null
  const { clauses, dictionaries, points } = value
  if (of === 'notes') return points.length === 0 ? none : points.length
  const each = [
    clauses.length > 0 && m.count_clauses({ count: clauses.length }),
    dictionaries.length > 0 && m.count_dictionaries({ count: dictionaries.length }),
    points.length > 0 && m.count_points({ count: points.length }),
  ].filter((words) => words !== false)
  return each.length === 0 ? none : each.join(m.reading_and())
}
