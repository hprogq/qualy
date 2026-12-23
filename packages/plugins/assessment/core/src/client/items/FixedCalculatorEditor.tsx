'use client'
import { useId } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Input } from '@qualy/ui/input'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { FIXED_REF } from '../../scoring/configuration.ts'
import type { CalculatorEditorContext } from '../../surfaces.ts'
import * as m from '#messages'

// The built-in arithmetic's own editor, filling the same seat every other
// calculator fills. It renders for its own reference and nothing for the
// others, so a question that is scored by something else simply does not
// show it - and the chooser beside it needs no case for who is selected.
//
// One figure, so it is one line: whose amount it is, then the amount. It
// stands in the row that chose it, never under a heading of its own.

const styles = stylex.create({
  line: { display: 'inline-flex', alignItems: 'center', gap: 8 },
  label: { fontSize: 13, color: tokens.mutedForeground, whiteSpace: 'nowrap' },
  amount: { width: 104, height: 34 },
  figure: { fontVariantNumeric: 'tabular-nums' },
  unitTail: { fontSize: 12, color: tokens.mutedForeground, whiteSpace: 'nowrap' },
})

export default function FixedCalculatorEditor({ context }: { context: CalculatorEditorContext }) {
  const id = useId()
  if (context.calculator.ref !== FIXED_REF) return null
  const value = String((context.calculator.config as { value?: unknown } | null)?.value ?? '')
  return (
    <span {...stylex.props(styles.line)}>
      <label htmlFor={id} {...stylex.props(styles.label)}>
        {(context.amountPer === 'item' ? m.items_grantedValue : m.items_fixedValue)()}
      </label>
      <Input
        id={id}
        wrapperXstyle={styles.amount}
        {...stylex.props(styles.figure)}
        disabled={context.disabled}
        inputMode="decimal"
        value={value}
        onChange={(event) =>
          context.onChange({ ref: FIXED_REF, config: { value: event.target.value } })
        }
        tail={<span {...stylex.props(styles.unitTail)}>{m.items_fixedValueUnit()}</span>}
      />
    </span>
  )
}
