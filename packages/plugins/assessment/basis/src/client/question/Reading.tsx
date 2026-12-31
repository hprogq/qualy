import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, ScrollTextIcon, Table2Icon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { QuestionBasisContext } from '@qualy/plugin-assessment/surfaces'
import { Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { clauseName } from '../charter/clause-names.ts'
import { citedIn } from './cited.ts'
import { useGoesBy } from './goes-by.ts'
import { useReaders } from './use-readers.tsx'
import * as m from '#messages'

// What a question goes by as whoever files or judges a claim to it reads it:
// each named as it is at the bench, and a press away from all of its words.

/** as many clauses of a charter as are named before the rest are only counted */
const NAMED = 5

const styles = stylex.create({
  list: {
    margin: 0,
    marginBlockStart: { default: 8, ':first-child': 0 },
    padding: 0,
    listStyle: 'none',
  },
  press: {
    display: 'flex',
    boxSizing: 'border-box',
    width: 'calc(100% + 20px)',
    marginInline: -10,
    alignItems: 'center',
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 9,
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: '21px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  line: { minHeight: { default: 36, [breakpoints.phone]: 46 }, gap: 11 },
  clause: {
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    gap: 10,
    paddingInlineStart: 36,
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
  },
  glyph: { width: 15, height: 15, flexShrink: 0, color: tokens.surfaceMutedForeground },
  goes: { width: 14, height: 14, color: tokens.mutedForeground },
  name: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 600,
  },
  figure: { flexShrink: 0, fontSize: 13, color: tokens.surfaceMutedForeground },
  number: {
    maxWidth: '55%',
    flexShrink: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  topic: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  rest: { color: tokens.surfaceMutedForeground },
})

export function Reading({
  context,
  part,
  none,
}: {
  context: QuestionBasisContext
  part: (part: { readonly name: string; readonly children: ReactNode }) => ReactNode
  /** what is said where there is nothing at all */
  none: ReactNode
}) {
  const { value, error, retry, retrying } = useGoesBy(context)
  const failure = useLoadFailure()
  const { read, windows } = useReaders(context.batchId, value?.clauses ?? [])
  if (value === undefined)
    return part({
      name: m.reading_title(),
      children:
        error === null ? (
          <Words w={200} />
        ) : (
          <LoadFailure
            size="section"
            failure={failure.of(error)}
            onRetry={retry}
            retrying={retrying}
          />
        ),
    })
  const { clauses, dictionaries } = value
  if (clauses.length + dictionaries.length === 0) return none
  return (
    <>
      {clauses.length > 0 &&
        part({
          name: m.reading_title(),
          children: citedIn(clauses).map(({ id: charterId, title, clauses: own }) => (
            <ul key={charterId} {...stylex.props(styles.list)}>
              <li>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => read({ kind: 'charter', charterId })}
                  {...stylex.props(styles.press, styles.line)}
                >
                  <ScrollTextIcon aria-hidden {...stylex.props(styles.glyph)} />
                  <span title={title} {...stylex.props(styles.name)}>
                    {title}
                  </span>
                  <span {...stylex.props(styles.figure)}>
                    {m.basis_clauseMany({ count: own.length })}
                  </span>
                  <ChevronRightIcon aria-hidden {...stylex.props(styles.glyph, styles.goes)} />
                </button>
              </li>
              {own.slice(0, NAMED).map((clause) => (
                <li key={clause.id}>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => read({ kind: 'charter', charterId, clauseId: clause.id })}
                    {...stylex.props(styles.press, styles.clause)}
                  >
                    <span {...stylex.props(styles.number)}>{clauseName(clause)}</span>
                    <span {...stylex.props(styles.topic)}>{clause.topic || clause.body}</span>
                    <ChevronRightIcon aria-hidden {...stylex.props(styles.glyph, styles.goes)} />
                  </button>
                </li>
              ))}
              {own.length > NAMED && (
                <li>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => read({ kind: 'charter', charterId, clauseId: own[NAMED]!.id })}
                    {...stylex.props(styles.press, styles.clause, styles.rest)}
                  >
                    {m.basis_restClauses({ count: own.length - NAMED })}
                  </button>
                </li>
              )}
            </ul>
          )),
        })}
      {dictionaries.length > 0 &&
        part({
          name: m.basis_dictionaries(),
          children: (
            <ul {...stylex.props(styles.list)}>
              {dictionaries.map((one) => (
                <li key={one.id}>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => read({ kind: 'dictionary', dictionary: one })}
                    {...stylex.props(styles.press, styles.line)}
                  >
                    <Table2Icon aria-hidden {...stylex.props(styles.glyph)} />
                    <span title={one.name} {...stylex.props(styles.name)}>
                      {one.name}
                    </span>
                    <span {...stylex.props(styles.figure)}>{m.rows_many({ count: one.rows })}</span>
                    <ChevronRightIcon aria-hidden {...stylex.props(styles.glyph, styles.goes)} />
                  </button>
                </li>
              ))}
            </ul>
          ),
        })}
      {windows}
    </>
  )
}
