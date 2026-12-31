import { worthOf } from '../../../../scoring/worth.ts'
import { amountOf, trimAmount, unitsOf } from '../../../entry/model.ts'
import type { Draft } from '../../editor/draft/shape.ts'
import { foldingOf, maxEntriesOf } from '../../editor/draft/writing.ts'
import { calculatorOf } from '../../editor/reads.ts'
import type { TreeGroup } from '../../paper.ts'
import { groupNameOf } from '../../paper/words.ts'
import { countedEntries } from '../../structure.ts'
import * as m from '#messages'

/**
 * The most a question can give one person, and how that comes about: only
 * where it can be read off the way it is scored, which a rule of another
 * plugin does not say, and only where something bounds how often it counts.
 */
export const ceilingOf = (
  draft: Draft,
  group: TreeGroup | undefined,
): { readonly most: string; readonly how: string } | null => {
  if (draft.mode === 'automatic') return null
  const worth = worthOf(calculatorOf(draft))
  const folding = foldingOf(draft)
  const most = maxEntriesOf(draft)
  const counted = countedEntries(folding, Number.isInteger(most) ? most : null)
  if (worth === null || counted === null) return null
  const units = unitsOf(worth.most) * counted
  // what only takes points away gives nobody any
  if (units <= 0) return null
  const each = (worth.least === worth.most ? m.setup_each : m.setup_eachUpTo)({
    amount: trimAmount(worth.most),
  })
  const how =
    folding.rule === 'max'
      ? m.setup_ceilingBest({ each })
      : folding.rule === 'top-n'
        ? m.setup_ceilingTop({ each, count: counted })
        : m.setup_ceilingAll({ each, count: counted })
  const cap = group?.cap ?? null
  return {
    most: trimAmount(amountOf(units)),
    how:
      cap !== null && group !== undefined && units > unitsOf(cap)
        ? m.setup_ceilingHeld({ how, group: groupNameOf(group.name), cap: trimAmount(cap) })
        : how,
  }
}
