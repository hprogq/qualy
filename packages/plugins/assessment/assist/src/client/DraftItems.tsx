'use client'
import type { QuestionMakingContext } from '@qualy/plugin-assessment/surfaces'
import { useAsk } from '@qualy/plugin-assistant/client/ask'
import * as m from '#messages'
import { BATCH, ITEMS } from '../items.ts'

// The assistant among the ways to make a round's questions: it opens with the
// round pointed at and the first words written, for the rules to follow.
export default function DraftItems({
  context: { batch, draw },
}: {
  context: QuestionMakingContext
}) {
  const ask = useAsk(ITEMS)
  if (!ask) return null
  return draw({
    action: m.entry_items(),
    title: m.entry_itemsTitle(),
    hint: m.entry_itemsHint(),
    run: () => ask(m.entry_itemsWords(), [{ type: BATCH, ...batch }]),
  })
}
