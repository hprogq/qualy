import { useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Column } from '../../../dictionaries/columns.ts'
import * as m from '#messages'

const styles = stylex.create({
  form: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12, padding: 8 },
  title: { margin: 0, fontSize: 14, lineHeight: '20px', fontWeight: 600 },
  options: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(68px, 1fr))',
    gap: 8,
    maxHeight: 220,
    overflowY: 'auto',
    // the ring of one at the edge is not cut off by it
    margin: -2,
    padding: 2,
  },
  option: {
    minWidth: 0,
    height: 34,
    paddingBlock: 0,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: tokens.radiusLg,
    fontSize: 14,
    fontWeight: 500,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.foreground,
    backgroundColor: { default: tokens.surface, ':hover': tokens.hoverSurface },
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    outline: { default: 'none', ':focus-visible': `2px solid ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  on: { boxShadow: `inset 0 0 0 1.5px ${tokens.foreground}` },
  keys: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
})

/** one word for several cells: chosen where there is a choice, and typed where there is none */
export function FillForm({
  title,
  column,
  onTry,
  onFill,
  onClose,
}: {
  readonly title: string
  /** what the cells are for; missing where they are of several columns */
  readonly column: Column | null
  /** shows in the list what it would come to; null for nothing */
  readonly onTry: (word: string | null) => void
  readonly onFill: (word: string) => void
  readonly onClose: () => void
}) {
  const [word, setWord] = useState('')
  const choices =
    column?.kind === 'flag'
      ? [['true', m.rows_yes()] as const, ['false', m.rows_no()] as const]
      : column?.kind === 'choice' && (column.options ?? []).length > 0
        ? column.options!.map((option) => [option, option] as const)
        : null
  const look = (next: string) => {
    setWord(next)
    onTry(next.trim() === '' ? null : next.trim())
  }
  // nothing is shown any more once it is shut, whichever way that was
  const latest = useRef(onTry)
  latest.current = onTry
  useEffect(() => () => latest.current(null), [])
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (word.trim() !== '') onFill(word.trim())
      }}
      {...stylex.props(styles.form)}
    >
      <h3 {...stylex.props(styles.title)}>{title}</h3>
      {choices === null ? (
        <Input
          data-autofocus
          aria-label={title}
          placeholder={m.rows_fillPlaceholder()}
          maxLength={2_000}
          value={word}
          onChange={(event) => look(event.target.value)}
        />
      ) : (
        <div role="radiogroup" aria-label={title} {...stylex.props(styles.options)}>
          {choices.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={word === value}
              title={label}
              onClick={() => look(value)}
              {...stylex.props(styles.option, word === value && styles.on)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div {...stylex.props(styles.keys)}>
        <Button type="button" variant="outline" onClick={onClose}>
          {m.common_cancel()}
        </Button>
        <Button type="submit" disabled={word.trim() === ''} data-testid="fill">
          {m.rows_fill()}
        </Button>
      </div>
    </form>
  )
}
