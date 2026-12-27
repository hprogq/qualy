import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PlusIcon } from 'lucide-react'
import { exampleName } from '../draft/content.ts'
import { ExampleMark } from '../examples/ExampleMark.tsx'
import type { GridRow } from '../examples/ExampleRow.tsx'
import { amountOf } from '../language/use-outcomes.ts'
import { amountWords } from '../words/amount-words.ts'
import * as m from '#messages'

// Examples in the hand, a line to each: what became of it, what it is called
// and what it comes to. A line opens the example whole; one that needs a hand
// has the keys for it right under it.

const styles = stylex.create({
  list: { minHeight: 0, flexGrow: 1, margin: 0, padding: 0, overflowY: 'auto', listStyle: 'none' },
  line: {
    position: 'relative',
    display: 'grid',
    minHeight: 52,
    boxSizing: 'border-box',
    gridTemplateColumns: '20px minmax(0, 1fr) auto',
    alignItems: 'center',
    columnGap: 12,
    paddingBlock: 10,
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  head: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 10 },
  // the whole line is pressed; what stands on it has keys of its own over that
  name: {
    minWidth: 0,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    font: 'inherit',
    fontWeight: 500,
    textAlign: 'start',
    color: 'inherit',
    outline: 'none',
    '::after': {
      content: '""',
      position: 'absolute',
      inset: 0,
      boxShadow: 'var(--ring)',
    },
    '--ring': { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  unnamed: { fontWeight: 400, color: tokens.mutedForeground },
  gone: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  amount: { fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
  words: { fontSize: 14, fontWeight: 400, color: tokens.mutedForeground },
  bad: { color: tokens.danger },
  was: {
    marginInlineEnd: 7,
    fontWeight: 400,
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
  },
  under: {
    position: 'relative',
    zIndex: 1,
    display: 'flex',
    gridColumn: '2 / -1',
    alignItems: 'center',
    gap: 8,
    marginBlockStart: 8,
    fontSize: 15,
    color: tokens.mutedForeground,
  },
  add: {
    display: 'flex',
    width: '100%',
    minHeight: { default: 52, [breakpoints.phone]: 52 },
    alignItems: 'center',
    gap: 12,
    paddingBlock: 0,
    paddingInline: 16,
    borderWidth: 0,
    backgroundColor: { default: 'transparent', ':active': tokens.surfaceInset },
    font: 'inherit',
    color: tokens.mutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
})

export interface PhoneRow extends Omit<GridRow, 'acts' | 'writable'> {
  /** what can be done about it at once, under its line */
  readonly under?: ReactNode
}

export function PhoneExamples({
  rows,
  onOpen,
  onAdd,
}: {
  readonly rows: readonly PhoneRow[]
  readonly onOpen: (key: string) => void
  readonly onAdd?: (() => void) | undefined
}) {
  return (
    <ul data-testid="formula-examples" {...stylex.props(styles.list)}>
      {rows.map(({ key, example, index, tried, gone = false, was, aside, under }) => {
        const verdict = gone ? 'gone' : (tried?.verdict ?? 'not-run')
        const outcome = tried?.outcome ?? null
        const came = amountOf(outcome)
        const repriced =
          !gone && was !== undefined && was !== null && was.expected !== example.expected
        return (
          <li
            key={key}
            data-testid="formula-example"
            data-verdict={verdict}
            {...stylex.props(styles.line)}
          >
            <ExampleMark verdict={verdict} />
            <span {...stylex.props(styles.head)}>
              <button
                type="button"
                onClick={() => onOpen(key)}
                {...stylex.props(
                  styles.name,
                  example.name.trim() === '' && styles.unnamed,
                  gone && styles.gone,
                )}
              >
                {exampleName(example, index)}
              </button>
              {aside}
            </span>
            <span
              {...stylex.props(
                styles.amount,
                came === undefined && styles.words,
                verdict === 'failed' && styles.bad,
              )}
            >
              {repriced && <s {...stylex.props(styles.was)}>{amountWords(was.expected)}</s>}
              {gone
                ? null
                : came !== undefined
                  ? amountWords(came)
                  : outcome?.outcome === 'refused'
                    ? m.examples_refused()
                    : outcome?.outcome === 'failed'
                      ? m.examples_broke()
                      : null}
            </span>
            {under !== undefined && <span {...stylex.props(styles.under)}>{under}</span>}
          </li>
        )
      })}
      {onAdd !== undefined && (
        <li>
          <button
            type="button"
            data-testid="formula-example-add"
            onClick={onAdd}
            {...stylex.props(styles.add)}
          >
            <PlusIcon size={20} strokeWidth={1.7} aria-hidden />
            {m.editor_addTest()}
          </button>
        </li>
      )}
    </ul>
  )
}
