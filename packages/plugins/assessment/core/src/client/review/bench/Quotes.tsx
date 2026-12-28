import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Hints } from './hints.ts'
import { SUBJECT, toneOf } from './hints.ts'
import { Sparkle } from './HintMarks.tsx'
import type { BenchRow } from './rows.ts'
import * as m from '#messages'

// What the material says instead, a press away from the words a reviewer
// writes: the sentence is put among theirs, to be changed like any of them.

export interface Quote {
  readonly key: string
  readonly name: string
  readonly says: string
}

/** a sentence for each field where the material says something else */
export const quotesOf = (hints: Hints | null, rows: readonly BenchRow[]): readonly Quote[] =>
  hints === null
    ? []
    : [{ key: SUBJECT, name: m.queue_person() }, ...rows].flatMap(({ key, name }): Quote[] => {
        const hint = hints.field(key)
        if (hint === undefined || toneOf(hint.says) !== 'odd') return []
        const says = hint.found === null ? hint.note : m.bench_quoted({ name, words: hint.found })
        return says === null ? [] : [{ key, name, says }]
      })

const styles = stylex.create({
  list: { display: 'flex', flexWrap: 'wrap', gap: 6, marginBlockStart: 8 },
  one: {
    display: 'inline-flex',
    boxSizing: 'border-box',
    maxWidth: '100%',
    minHeight: { default: 28, [breakpoints.phone]: 40 },
    alignItems: 'center',
    gap: 5,
    paddingInline: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 28%, transparent)`,
      ':hover': `color-mix(in oklab, ${tokens.foreground} 50%, transparent)`,
    },
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  name: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
})

export function Quotes({
  quotes,
  value,
  most,
  onChange,
}: {
  quotes: readonly Quote[]
  /** what is written by now: a sentence that is in it is offered no more */
  value: string
  most: number
  onChange: (next: string) => void
}) {
  const put = (says: string) => (value.trim() === '' ? says : `${value.trimEnd()}\n${says}`)
  const offered = quotes.filter(
    ({ says }) => !value.includes(says) && [...put(says)].length <= most,
  )
  if (offered.length === 0) return null
  return (
    <div data-testid="quotes" {...stylex.props(styles.list)}>
      {offered.map(({ key, name, says }) => (
        <button
          key={key}
          type="button"
          title={says}
          onClick={() => onChange(put(says))}
          {...stylex.props(styles.one)}
        >
          <Sparkle />
          <span {...stylex.props(styles.name)}>{m.bench_quote({ name })}</span>
        </button>
      ))}
    </div>
  )
}
