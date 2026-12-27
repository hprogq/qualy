import * as stylex from '@stylexjs/stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { CheckIcon } from 'lucide-react'
import type { ProposedExample } from '../../surfaces.ts'
import type { DraftExample } from '../draft/content.ts'
import { writtenIn } from '../examples/edits.ts'
import { ExampleGrid, type GridRow } from '../examples/ExampleGrid.tsx'
import type { ParameterMark } from '../parameters/ParameterLines.tsx'
import {
  choiceOf,
  decided,
  shownOf,
  written,
  type Decision,
  type ReviewRow,
} from './candidate-review.ts'
import type { CandidateReview } from './use-candidate-review.ts'
import * as m from '#messages'

// The examples a proposal leaves, one line to each: what it does with an
// example stands after its name, and at the end of the line whether that is
// taken, left, or written by the author themselves - in the line itself.

const styles = stylex.create({
  did: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: { default: 12.5, [breakpoints.phone]: 14 },
    lineHeight: '18px',
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  piece: { width: 8, height: 8, flexShrink: 0, borderRadius: 2 },
  change: { backgroundColor: tokens.foreground },
  remove: { backgroundColor: marks.past },
  add: { backgroundColor: marks.settled },
  choice: { display: 'inline-flex', alignItems: 'center', gap: 4 },
  tick: { color: marks.settled },
})

const KINDS = {
  change: m.review_parameterChanged,
  remove: m.review_parameterRemoved,
  add: m.review_parameterAdded,
} as const

/** what the proposal does with an example */
export function DidMark({ kind }: { readonly kind: Exclude<ReviewRow['kind'], 'keep'> }) {
  return (
    <span data-testid="formula-review-kind" data-kind={kind} {...stylex.props(styles.did)}>
      <span aria-hidden {...stylex.props(styles.piece, styles[kind])} />
      {KINDS[kind]()}
    </span>
  )
}

const DECISIONS: readonly (readonly [Decision, () => string])[] = [
  ['accepted', m.review_take],
  ['rejected', m.review_leave],
  ['custom', m.review_custom],
]

export function DecisionKeys({
  name,
  decision,
  locked,
  wide = false,
  onDecide,
}: {
  /** which example it is about */
  readonly name: string
  readonly decision: Decision
  readonly locked: boolean
  readonly wide?: boolean
  readonly onDecide: (decision: Decision) => void
}) {
  return (
    <ToggleGroup
      size={wide ? 'touch' : 'line'}
      fill={wide}
      disabled={locked}
      aria-label={m.review_choiceOf({ name })}
      value={decision}
      onValueChange={(next) => onDecide(next as Decision)}
    >
      {DECISIONS.map(([value, words]) => (
        <ToggleGroupItem key={value} value={value}>
          <span {...stylex.props(styles.choice)}>
            {value === 'accepted' && decision === 'accepted' && (
              <CheckIcon
                size={wide ? 15 : 13}
                strokeWidth={3}
                aria-hidden
                {...stylex.props(styles.tick)}
              />
            )}
            {words()}
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

const asDraft = (key: string, example: ProposedExample): DraftExample => ({ key, ...example })

/** one row as the table draws it; what is taken away still says what it was */
export const rowOf = (
  review: CandidateReview,
  row: ReviewRow,
  index: number,
): Omit<GridRow, 'acts'> => {
  const decision = choiceOf(row, review.choices)
  const shown = shownOf(row, review.choices)
  return {
    key: row.key,
    index,
    example: asDraft(row.key, (shown ?? row.before ?? row.after)!),
    tried: review.tried.get(row.key),
    gone: shown === null,
    was: row.kind === 'change' && decision !== 'rejected' ? row.before : null,
    writable: decision === 'custom',
    ...(row.kind === 'keep' ? {} : { aside: <DidMark kind={row.kind} /> }),
  }
}

export function ReviewTable({
  table,
  review,
  marked,
  lit,
  locked,
}: {
  readonly table: string
  readonly review: CandidateReview
  readonly marked: ReadonlyMap<string, ParameterMark>
  readonly lit: string | null
  /** it is being saved, and nothing of it changes any more */
  readonly locked: boolean
}) {
  const locale = useLocale()
  const { rows, choices, onChoices, proposal } = review
  return (
    <ExampleGrid
      table={table}
      parameters={proposal.formula.parameters}
      marked={marked}
      lit={lit}
      actsWidth={198}
      rows={rows.map((row, index): GridRow => {
        const decision = choiceOf(row, choices)
        const drawn = rowOf(review, row, index)
        return {
          ...drawn,
          writable: drawn.writable && !locked,
          acts:
            decision === null ? null : (
              <DecisionKeys
                name={drawn.example.name}
                decision={decision}
                locked={locked}
                onDecide={(next) => onChoices((now) => decided(now, row, next))}
              />
            ),
        }
      })}
      editing={{
        onWrite: (key, column, text) =>
          onChoices((now) => {
            const row = rows.find((one) => one.key === key)
            const from = row === undefined ? null : shownOf(row, now)
            if (from === null) return now
            const { key: _key, ...next } = writtenIn(asDraft(key, from), column, text, locale)
            return written(now, key, next)
          }),
      }}
    />
  )
}
