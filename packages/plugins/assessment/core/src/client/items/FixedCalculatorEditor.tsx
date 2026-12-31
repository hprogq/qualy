'use client'
import * as stylex from '@stylexjs/stylex'
import { noAutofill } from '@qualy/ui/autofill'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { FIXED_REF } from '../../scoring/configuration.ts'
import type { CalculatorEditorContext } from '../../surfaces.ts'
import * as m from '#messages'

// The built-in arithmetic's own editor, filling the same seat every other
// calculator fills. It renders for its own reference and nothing for the
// others, so a question that is scored by something else simply does not
// show it - and the page around it needs no case for who is selected.
//
// It is one figure, so it stands as large as what the question is about.

const styles = stylex.create({
  line: { display: 'inline-flex', alignItems: 'baseline', gap: 12, marginBlockStart: 8 },
  box: {
    boxSizing: 'border-box',
    width: 200,
    height: 64,
    padding: 0,
    borderWidth: 0,
    borderBlockEndWidth: 1,
    borderStyle: 'solid',
    borderRadius: 0,
    borderColor: {
      default: tokens.border,
      ':hover': `color-mix(in oklab, ${tokens.foreground} 40%, transparent)`,
      ':focus': tokens.foreground,
    },
    outline: 'none',
    boxShadow: { default: 'none', ':focus': `0 1px 0 ${tokens.foreground}` },
    fontFamily: 'inherit',
    fontSize: 44,
    fontWeight: 600,
    letterSpacing: '-0.03em',
    fontVariantNumeric: 'tabular-nums',
    color: 'inherit',
    backgroundColor: 'transparent',
    '::placeholder': { color: tokens.mutedForeground, opacity: 0.55 },
  },
  unit: { fontSize: 16, color: tokens.mutedForeground },
})

/** an amount as it is typed: a sign, digits, and four places after the point */
const TYPED = /^-?\d*\.?\d{0,4}$/

export default function FixedCalculatorEditor({ context }: { context: CalculatorEditorContext }) {
  if (context.calculator.ref !== FIXED_REF) return null
  const value = String((context.calculator.config as { value?: unknown } | null)?.value ?? '')
  const name = (context.amountPer === 'item' ? m.items_grantedValue : m.items_fixedValue)()
  return context.part({
    name,
    owes: context.owes,
    children: (
      <label {...stylex.props(styles.line)}>
        <input
          type="text"
          inputMode="decimal"
          {...noAutofill}
          data-testid="fixed-amount"
          aria-label={name}
          aria-invalid={context.owes !== undefined || undefined}
          disabled={context.disabled}
          placeholder="0"
          value={value}
          onFocus={(event) => event.currentTarget.select()}
          onChange={({ target }) =>
            TYPED.test(target.value) &&
            context.onChange({ ref: FIXED_REF, config: { value: target.value } })
          }
          {...stylex.props(styles.box)}
        />
        <span {...stylex.props(styles.unit)}>{m.items_fixedValueUnit()}</span>
      </label>
    ),
  })
}
