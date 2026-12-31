import type { ReactNode } from 'react'
import type { QuestionBasisContext, QuestionChange } from '@qualy/plugin-assessment/surfaces'
import { PART } from '../../question/words.ts'
import { useSavedGoesBy } from './goes-by.ts'
import { basisChanges } from './basis-changes.ts'

export function Changes({
  context,
  was,
  now,
  draw,
}: {
  context: QuestionBasisContext
  /** null for the question as it is saved */
  was: Readonly<Record<string, unknown>> | null
  now: Readonly<Record<string, unknown>>
  draw: (changes: readonly QuestionChange[]) => ReactNode
}) {
  // what nobody changed is as it was, whatever is known of it
  if (was === null) return PART in now ? <Since {...{ context, draw }} now={now[PART]} /> : draw([])
  return draw(basisChanges(was[PART], now[PART]))
}

/** what is otherwise on the page than it is saved */
function Since({
  context,
  now,
  draw,
}: {
  context: QuestionBasisContext
  now: unknown
  draw: (changes: readonly QuestionChange[]) => ReactNode
}) {
  const { value } = useSavedGoesBy(context)
  return value === undefined ? null : draw(basisChanges(value, now))
}
