import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, type LucideIcon, ScrollTextIcon, Table2Icon } from 'lucide-react'
import type { QuestionBasisContext } from '@qualy/plugin-assessment/surfaces'
import { Few } from '@qualy/ui/few'
import { Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { clausesNamed } from '../charter/clause-names.ts'
import { labelled } from '../kit/edition-name.ts'
import { Tag } from '../kit/Tag.tsx'
import { citedIn } from './cited.ts'
import { useGoesBy } from './goes-by.ts'
import { useReaders } from './use-readers.tsx'
import * as m from '#messages'

// What a question goes by, on its own page: the charters and the dictionaries
// a line each, and the points its reviewers keep in mind under them.

const styles = stylex.create({
  lines: {
    margin: 0,
    padding: 0,
    marginBlockStart: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    listStyle: 'none',
  },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: { default: 58, [breakpoints.phone]: 66 },
    alignItems: 'center',
    gap: 12,
    paddingBlock: 8,
    paddingInline: 2,
    borderWidth: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: { default: '21px', [breakpoints.phone]: '24px' },
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  glyph: { width: 16, height: 16, flexShrink: 0, color: tokens.mutedForeground },
  goes: { width: 15, height: 15 },
  words: { minWidth: 0, flexGrow: 1 },
  name: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
    textDecorationLine: {
      default: 'none',
      [stylex.when.ancestor(':hover')]: 'underline',
    },
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 28%, transparent)`,
    textUnderlineOffset: 4,
  },
  under: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
  },
  figure: {
    flexShrink: 0,
    fontSize: 13.5,
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  points: { marginBlockStart: { default: 24, ':first-child': 0 } },
  heading: {
    margin: 0,
    fontSize: { default: 13, [breakpoints.phone]: 15 },
    lineHeight: '20px',
    fontWeight: 600,
  },
  note: { marginInlineStart: 9, fontWeight: 400, color: tokens.surfaceMutedForeground },
  list: { margin: 0, marginBlockStart: 6, padding: 0, listStyle: 'none' },
  point: {
    display: 'grid',
    gridTemplateColumns: 'minmax(18px, max-content) minmax(0, 1fr)',
    columnGap: 8,
    paddingBlock: 5,
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: { default: '23px', [breakpoints.phone]: '26px' },
  },
  number: { fontSize: 13, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  says: { minWidth: 0, overflowWrap: 'anywhere', textWrap: 'var(--q-tidy-wrap)' },
})

interface Line {
  readonly key: string
  readonly icon: LucideIcon
  readonly name: string
  readonly under: string
  readonly newer: boolean
  readonly withdrawn: string | null
  readonly figure: string
  readonly onOpen: () => void
}

export function Summary({
  context,
  none,
}: {
  context: QuestionBasisContext
  /** what is said where there is nothing at all */
  none: React.ReactNode
}) {
  const { value, error, retry, retrying } = useGoesBy(context)
  const failure = useLoadFailure()
  const { read, windows } = useReaders(context.batchId, value?.clauses ?? [])
  if (value === undefined)
    return error === null ? (
      <Words w={220} />
    ) : (
      <LoadFailure size="section" failure={failure.of(error)} onRetry={retry} retrying={retrying} />
    )
  const { clauses, dictionaries, points } = value
  const lines: readonly Line[] = [
    ...citedIn(clauses).map((charter): Line => ({
      key: charter.id,
      icon: ScrollTextIcon,
      name: charter.title,
      under: clausesNamed(charter.clauses),
      newer: charter.later !== null && charter.changed > 0,
      withdrawn: charter.withdrawn ? m.charter_withdrawn() : null,
      figure: m.basis_clauseMany({ count: charter.clauses.length }),
      onOpen: () => read({ kind: 'charter', charterId: charter.id }),
    })),
    ...dictionaries.map((one): Line => ({
      key: one.id,
      icon: Table2Icon,
      name: one.name,
      under: m.basis_from({ unit: one.unit, edition: labelled(one) }),
      newer: one.later !== null,
      withdrawn: one.withdrawn ? m.dictionary_withdrawnDone() : null,
      figure: m.rows_many({ count: one.rows }),
      onOpen: () => read({ kind: 'dictionary', dictionary: one }),
    })),
  ]
  if (lines.length + points.length === 0) return none
  return (
    <>
      {lines.length > 0 && (
        <Few
          list={lines}
          most={5}
          slack={1}
          words={{
            all: (count) => m.basis_allOf({ count }),
            less: commonMessages.action_fold(),
          }}
        >
          {(shown) => (
            <ul data-testid="question-goes-by" {...stylex.props(styles.lines)}>
              {shown.map((line) => (
                <li key={line.key}>
                  <GoesByLine line={line} />
                </li>
              ))}
            </ul>
          )}
        </Few>
      )}
      {points.length > 0 && (
        <div {...stylex.props(styles.points)}>
          <h4 {...stylex.props(styles.heading)}>
            {m.points_title()}
            <span {...stylex.props(styles.note)}>
              {m.basis_pointsMany({ count: points.length })}
            </span>
          </h4>
          <Few
            list={points}
            most={4}
            words={{
              all: (count) => m.basis_allPoints({ count }),
              less: commonMessages.action_fold(),
            }}
          >
            {(shown) => (
              <ol data-testid="question-points" {...stylex.props(styles.list)}>
                {shown.map(({ key, text }, at) => (
                  <li key={key} {...stylex.props(styles.point)}>
                    <span aria-hidden {...stylex.props(styles.number)}>
                      {at + 1}
                    </span>
                    <span {...stylex.props(styles.says)}>{text}</span>
                  </li>
                ))}
              </ol>
            )}
          </Few>
        </div>
      )}
      {windows}
    </>
  )
}

function GoesByLine({
  line: { icon: Glyph, name, under, newer, withdrawn, figure, onOpen },
}: {
  line: Line
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onOpen}
      {...stylex.props(stylex.defaultMarker(), styles.line)}
    >
      <Glyph aria-hidden {...stylex.props(styles.glyph)} />
      <span {...stylex.props(styles.words)}>
        <span title={name} {...stylex.props(styles.name)}>
          {name}
        </span>
        <span {...stylex.props(styles.under)}>{under}</span>
      </span>
      {newer && <Tag tone="due">{m.basis_newer()}</Tag>}
      {withdrawn !== null && <Tag tone="due">{withdrawn}</Tag>}
      <span {...stylex.props(styles.figure)}>{figure}</span>
      <ChevronRightIcon aria-hidden {...stylex.props(styles.glyph, styles.goes)} />
    </button>
  )
}
