import { type KeyboardEvent, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { MinusIcon, PlusIcon } from 'lucide-react'

import { noAutofill } from '../lib/autofill.ts'
import { breakpoints } from '../theme/breakpoints.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'
import { Button } from './button.tsx'

// A small whole number, changed one at a time or typed.
//
// The keys hold their place while the number between them changes, and one
// that would go too far stands there disabled. What is typed counts as soon
// as it is a number in range; anything else is put back when the field is
// left, because a number out of range is a slip here and not an answer to
// refuse.

const styles = stylex.create({
  group: { display: 'inline-flex', flexShrink: 0, alignItems: 'center', gap: 4 },
  key: {
    width: { default: 32, [breakpoints.phone]: 44 },
    height: { default: 32, [breakpoints.phone]: 44 },
    borderRadius: tokens.radiusMd,
  },
  glyph: { width: 14, height: 14 },
  said: {
    display: 'inline-flex',
    minWidth: 58,
    height: { default: 32, [breakpoints.phone]: 44 },
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: tokens.radiusMd,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: {
      default: 'transparent',
      ':hover': tokens.border,
      ':focus-within': tokens.border,
    },
    boxShadow: {
      default: 'none',
      ':focus-within': `0 0 0 2px ${tokens.focusRing}`,
    },
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  framed: { borderColor: tokens.border },
  still: {
    borderColor: { default: 'transparent', ':hover': 'transparent' },
    color: tokens.mutedForeground,
  },
  field: {
    width: '3ch',
    padding: 0,
    borderWidth: 0,
    outline: 'none',
    backgroundColor: 'transparent',
    color: 'inherit',
    // the platform's sixteen pixels, below which a phone zooms the page in
    fontSize: { default: 'inherit', [breakpoints.phone]: 16 },
    fontFamily: 'inherit',
    fontWeight: 'inherit',
    lineHeight: 'inherit',
    textAlign: 'end',
    fontVariantNumeric: 'inherit',
  },
  // as wide as what is in it, so that the number and its unit stand in the middle
  wide: (characters: number) => ({ width: `${characters}ch` }),
})

export function Stepper({
  value,
  min,
  max,
  onChange,
  label,
  unit,
  lessLabel,
  moreLabel,
  framed = false,
  disabled = false,
}: {
  value: number
  min: number
  max: number
  onChange: (next: number) => void
  /** what is counted, for a reader who cannot see where the number stands */
  label: string
  /** the word after the number */
  unit?: string
  lessLabel: string
  moreLabel: string
  /** draw the field's edge at rest, where nothing beside it says it can be typed in */
  framed?: boolean
  disabled?: boolean
}) {
  const [typed, setTyped] = useState<string | null>(null)
  const within = (next: number) => Math.min(max, Math.max(min, next))
  const step = (by: number) => {
    setTyped(null)
    const next = within(value + by)
    if (next !== value) onChange(next)
  }
  const type = (text: string) => {
    const digits = text.replaceAll(/\D/g, '').slice(0, String(max).length)
    setTyped(digits)
    const next = Number(digits)
    if (digits !== '' && next >= min && next <= max && next !== value) onChange(next)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    step(event.key === 'ArrowUp' ? 1 : -1)
  }
  const shown = typed ?? String(value)
  return (
    <span role="group" aria-label={label} data-slot="stepper" {...stylex.props(styles.group)}>
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={lessLabel}
        disabled={disabled || value <= min}
        onClick={() => step(-1)}
        className={stylex.props(styles.key).className}
      >
        <MinusIcon aria-hidden {...stylex.props(styles.glyph)} />
      </Button>
      <label {...stylex.props(styles.said, framed && styles.framed, disabled && styles.still)}>
        <input
          type="text"
          inputMode="numeric"
          {...noAutofill}
          role="spinbutton"
          aria-label={label}
          aria-valuenow={value}
          aria-valuemin={min}
          aria-valuemax={max}
          {...(unit === undefined ? {} : { 'aria-valuetext': `${value} ${unit}` })}
          disabled={disabled}
          value={shown}
          onChange={(event) => type(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={() => setTyped(null)}
          onKeyDown={onKey}
          {...stylex.props(styles.field, styles.wide(Math.max(1, shown.length)))}
        />
        {unit}
      </label>
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={moreLabel}
        disabled={disabled || value >= max}
        onClick={() => step(1)}
        className={stylex.props(styles.key).className}
      >
        <PlusIcon aria-hidden {...stylex.props(styles.glyph)} />
      </Button>
    </span>
  )
}
