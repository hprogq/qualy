import * as stylex from '@stylexjs/stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { useLocale } from '@qualy/web-i18n'
import { CheckIcon } from 'lucide-react'
import { writtenIn } from '../examples/edits.ts'
import { ExampleGrid, type GridRow } from '../examples/ExampleGrid.tsx'
import type { ParameterMark } from '../parameters/ParameterLines.tsx'
import { choiceOf, decided, shownOf, written, type Decision } from './candidate-review.ts'
import { asDraft, rowOf } from './review-row.tsx'
import type { CandidateReview } from './use-candidate-review.ts'
import * as m from '#messages'

// The examples a proposal leaves, one line to each: what it does with an
// example stands after its name, and at the end of the line whether that is
// taken, left, or written by the author themselves - in the line itself.

const styles = stylex.create({
  choice: { display: 'inline-flex', alignItems: 'center', gap: 4 },
  tick: { color: marks.settled },
})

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
