import type { ComponentProps, Ref } from 'react'
import * as stylex from '@stylexjs/stylex'
import { noAutofill } from '../lib/autofill.ts'
import { tokens } from '../theme/tokens.stylex.ts'

// Words that are written where they are read: as large as they are read
// there, and always as tall as they are long, so nothing of them is ever out
// of sight in a box of its own.
//
// The field lies over a copy of what is in it, and the copy is what takes the
// room: how tall it is is known in the html already, and nothing has to be
// measured as somebody types.

const styles = stylex.create({
  seat: { display: 'grid', minWidth: 0 },
  both: {
    gridArea: '1 / 1',
    boxSizing: 'border-box',
    minWidth: 0,
    width: '100%',
    margin: 0,
    padding: 0,
    borderWidth: 0,
    font: 'inherit',
    letterSpacing: 'inherit',
    textAlign: 'start',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    wordBreak: 'normal',
  },
  copy: { visibility: 'hidden', pointerEvents: 'none' },
  field: {
    display: 'block',
    height: '100%',
    overflow: 'hidden',
    resize: 'none',
    appearance: 'none',
    borderRadius: 0,
    outline: 'none',
    color: 'inherit',
    backgroundColor: 'transparent',
    '::placeholder': { opacity: 1, color: tokens.mutedForeground },
  },
})

export function Written({
  value,
  onChange,
  placeholder,
  single = false,
  xstyle,
  ref,
  ...rest
}: Omit<
  ComponentProps<'textarea'>,
  'value' | 'onChange' | 'className' | 'style' | 'rows' | 'ref'
> & {
  readonly value: string
  readonly onChange: (value: string) => void
  /** one paragraph, however long: Enter begins no new one */
  readonly single?: boolean
  /** the letters and the margins, which the field and its copy have in common */
  readonly xstyle?: stylex.StyleXStyles
  readonly ref?: Ref<HTMLTextAreaElement>
}) {
  const shown = value === '' ? (placeholder ?? '') : value
  return (
    <span {...stylex.props(styles.seat)}>
      <span aria-hidden {...stylex.props(styles.both, xstyle, styles.copy)}>
        {/* a line that was only just begun is a line as well */}
        {`${shown}\u200b`}
      </span>
      <textarea
        ref={ref}
        rows={1}
        value={value}
        placeholder={placeholder}
        onChange={(event) => {
          const { value: next } = event.currentTarget
          onChange(single ? next.replaceAll(/\s*\n\s*/g, ' ') : next)
        }}
        {...noAutofill}
        {...rest}
        {...stylex.props(styles.both, xstyle, styles.field)}
      />
    </span>
  )
}
