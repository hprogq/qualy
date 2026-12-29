import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { XIcon } from 'lucide-react'
import { noAutofill } from '@qualy/ui/autofill'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OPTIONS_MOST } from '../../../dictionaries/columns.ts'
import * as m from '#messages'

// What may be chosen in a column, each as a tag: typed one after another, and
// taken away one by one.

const styles = stylex.create({
  box: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    cursor: 'text',
  },
  framed: {
    boxSizing: 'border-box',
    minHeight: 42,
    maxHeight: 196,
    overflowY: 'auto',
    paddingBlock: 6,
    paddingInline: 8,
    borderRadius: tokens.radiusLg,
    backgroundColor: tokens.surface,
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus-within': `inset 0 0 0 1.5px ${tokens.foreground}`,
    },
  },
  tag: {
    display: 'inline-flex',
    maxWidth: '100%',
    height: 26,
    alignItems: 'center',
    gap: 2,
    paddingInlineStart: 9,
    borderRadius: 7,
    fontSize: 13.5,
    backgroundColor: tokens.surfaceMuted,
  },
  word: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  // the end of a tag without a key to take it away
  alone: { paddingInlineEnd: 9 },
  drop: {
    display: 'grid',
    width: 24,
    height: 26,
    flexShrink: 0,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 7,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  cross: { width: 12, height: 12 },
  input: {
    minWidth: 84,
    height: 26,
    flexGrow: 1,
    flexBasis: 84,
    paddingBlock: 0,
    paddingInline: 4,
    borderWidth: 0,
    font: 'inherit',
    fontSize: 14,
    color: tokens.foreground,
    backgroundColor: 'transparent',
    outline: 'none',
    '::placeholder': { color: tokens.mutedForeground },
  },
})

const PARTED = /[、，,；;|\n\t]/u

export function TagBox({
  label,
  options,
  framed = false,
  focused = false,
  onChange,
}: {
  readonly label: string
  readonly options: readonly string[]
  /** it is a field by itself, and not a cell of a table */
  readonly framed?: boolean
  /** the hand goes to it as it opens */
  readonly focused?: boolean
  /** missing where they are only read */
  readonly onChange?: ((options: readonly string[]) => void) | undefined
}) {
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const take = (words: string) => {
    const more = words
      .split(PARTED)
      .map((one) => one.trim().slice(0, 100))
      .filter((one) => one !== '')
    const next = [...new Set([...options, ...more])].slice(0, OPTIONS_MOST)
    if (next.length !== options.length) onChange?.(next)
    setText('')
  }
  return (
    <div
      role="group"
      aria-label={label}
      onPointerDown={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        input.current?.focus()
      }}
      {...stylex.props(styles.box, framed && styles.framed)}
    >
      {options.map((option) => (
        <span
          key={option}
          data-testid="option"
          title={option}
          {...stylex.props(styles.tag, onChange === undefined && styles.alone)}
        >
          <span {...stylex.props(styles.word)}>{option}</span>
          {onChange !== undefined && (
            <button
              type="button"
              aria-label={m.fields_dropOption({ name: option })}
              onClick={() => onChange(options.filter((one) => one !== option))}
              {...stylex.props(styles.drop)}
            >
              <XIcon aria-hidden {...stylex.props(styles.cross)} />
            </button>
          )}
        </span>
      ))}
      {onChange !== undefined && options.length < OPTIONS_MOST && (
        <input
          ref={input}
          autoFocus={focused}
          {...noAutofill}
          aria-label={m.fields_addOption()}
          placeholder={m.fields_addOption()}
          maxLength={400}
          value={text}
          onChange={(event) => {
            const words = event.target.value
            if (PARTED.test(words)) take(words)
            else setText(words)
          }}
          onBlur={() => text.trim() !== '' && take(text)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            // a space ends a word where a script has none in its words, and is one where it has
            const ends = event.key === ' ' && text.trim() !== '' && !/\p{Script=Latin}/u.test(text)
            if (event.key === 'Enter' || ends) {
              if (event.key === 'Enter' && text.trim() === '') return
              event.preventDefault()
              take(text)
            } else if (event.key === 'Backspace' && text === '' && options.length > 0) {
              onChange(options.slice(0, -1))
            }
          }}
          {...stylex.props(styles.input)}
        />
      )}
    </div>
  )
}
