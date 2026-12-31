import * as stylex from '@stylexjs/stylex'
import { SigmaIcon, Table2Icon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { UiSlot, useUiCollection } from '@qualy/web-runtime'
import { calculatorAuthoringOptions, calculatorSummarySlot } from '../../../surfaces.ts'
import type { ItemDto } from '../../entry/model.ts'
import { calculatorOf, eachWords, methodOf } from './words.ts'
import * as m from '#messages'

// How a question is scored, on one line: an amount, from which to which a
// table goes, or the name of the rule another plugin keeps.

const styles = stylex.create({
  line: {
    display: 'block',
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  glyph: {
    display: 'inline-block',
    width: 13,
    height: 13,
    marginInlineEnd: 7,
    verticalAlign: '-2px',
    color: tokens.mutedForeground,
  },
})

export function ScoredBy({ batchId, item }: { batchId: string; item: ItemDto }) {
  const offered = useUiCollection(calculatorAuthoringOptions)
  const calculator = calculatorOf(item)
  const method = methodOf(item)
  if (method !== 'other' || calculator === null) {
    return (
      <span {...stylex.props(styles.line)}>
        {method === 'table' && <Table2Icon aria-hidden {...stylex.props(styles.glyph)} />}
        {eachWords(item) ?? m.paper_unfinished()}
      </span>
    )
  }
  // a rule whose plugin is gone goes by the name it was chosen under, if by any
  const called =
    offered.find(({ ref }) => ref === calculator.ref)?.label ?? m.items_structureEachByRule()
  return (
    <span {...stylex.props(styles.line)}>
      <SigmaIcon aria-hidden {...stylex.props(styles.glyph)} />
      <UiSlot
        token={calculatorSummarySlot}
        context={{ batchId, itemId: item.id, calculator, as: 'name' }}
        fallback={called}
      />
    </span>
  )
}
