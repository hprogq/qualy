'use client'
import type { QuestionMakingContext } from '@qualy/plugin-assessment/surfaces'
import { useBegin } from '@qualy/plugin-assistant/client/ask'
import * as m from '#messages'
import { ITEMS } from '../items.ts'

// The assistant among the ways to make a round's questions: it opens on what
// there is to draft them from, the clauses of a charter or the rules as text.
export default function DraftItems({ context: { draw } }: { context: QuestionMakingContext }) {
  const begin = useBegin(ITEMS)
  if (!begin) return null
  return draw({
    action: m.entry_items(),
    title: m.entry_itemsTitle(),
    hint: m.entry_itemsHint(),
    run: begin,
  })
}
