import { useId } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Alert, AlertDescription } from '@qualy/ui/alert'
import { Button } from '@qualy/ui/button'
import { Stepper } from '@qualy/ui/stepper'
import { Strip, stripWithMark } from '@qualy/ui/strip'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useWhen } from '@qualy/web-runtime/when'
import type { Deadline } from './use-deadline.ts'
import * as m from '#messages'

// Until when somebody has to answer (assessment-design §32.120 ①): every whole
// day the round allows, side by side while they fit and counted up and down
// where there are more, and the end of reviewing in place of the days it cuts
// off. The instant it comes to is said, and marked on the way to that end.

/** more of them would not stand side by side */
const SIDE_BY_SIDE = 7

const REVIEW_END = 'review-end'

const styles = stylex.create({
  root: { margin: 0, padding: 0, borderWidth: 0, minWidth: 0 },
  head: { display: 'flex', alignItems: 'baseline', gap: 12, fontSize: 14, lineHeight: '22px' },
  name: { fontWeight: 500 },
  at: { marginInlineStart: 'auto', fontWeight: 500, fontVariantNumeric: 'tabular-nums' },
  choices: { marginBlockStart: 7 },
  counted: {
    display: 'flex',
    marginBlockStart: 7,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 8,
  },
  range: { fontSize: 13, color: tokens.mutedForeground },
  toEnd: { marginInlineStart: 'auto' },
  chosen: { boxShadow: `inset 0 0 0 1.5px ${tokens.foreground}`, fontWeight: 600 },
  strip: { marginBlockStart: 12 },
  edges: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 12,
    marginBlockStart: 3,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  overdue: {
    margin: 0,
    marginBlockStart: 10,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
})

const DAY = 24 * 60 * 60 * 1000

export function DeadlineChoice({
  deadline,
  overdue,
  noTime,
}: {
  deadline: Deadline
  /** what becomes of the claim if nothing comes back in time */
  overdue: string
  /** why nobody can be asked any more, once too little is left of the reviewing */
  noTime: string
}) {
  const { day, moment } = useWhen()
  const name = useId()
  const { choices, within, at, now, rule, choose } = deadline
  if (within === null || at === null) {
    return (
      <Alert data-testid="deadline-none">
        <AlertDescription>{noTime}</AlertDescription>
      </Alert>
    )
  }
  const { days, reviewEnd } = choices
  const longest = now + days.at(-1)! * DAY
  // the strip runs to the end of reviewing where that is what cuts the days
  // short, and otherwise to the longest anybody can be given
  const end = reviewEnd ?? longest
  const chosen = within.kind === 'review-end' ? REVIEW_END : String(within.days)
  return (
    <fieldset
      aria-labelledby={name}
      data-testid="deadline"
      data-within={chosen}
      {...stylex.props(styles.root)}
    >
      <div {...stylex.props(styles.head)}>
        <span id={name} {...stylex.props(styles.name)}>
          {m.deadline_title()}
        </span>
        <span aria-live="polite" {...stylex.props(styles.at)}>
          {m.deadline_at({ at: moment(at) })}
        </span>
      </div>
      {days.length <= SIDE_BY_SIDE ? (
        <ToggleGroup
          aria-label={m.deadline_title()}
          fill
          value={chosen}
          xstyle={styles.choices}
          onValueChange={(next) =>
            choose(
              next === REVIEW_END ? { kind: 'review-end' } : { kind: 'days', days: Number(next) },
            )
          }
        >
          {days.map((count) => (
            <ToggleGroupItem key={count} value={String(count)}>
              {m.deadline_days({ count })}
            </ToggleGroupItem>
          ))}
          {reviewEnd !== null && (
            <ToggleGroupItem value={REVIEW_END}>{m.deadline_reviewEnd()}</ToggleGroupItem>
          )}
        </ToggleGroup>
      ) : (
        <div {...stylex.props(styles.counted)}>
          <Stepper
            framed
            value={within.kind === 'days' ? within.days : days.at(-1)!}
            min={days[0]!}
            max={days.at(-1)!}
            label={m.deadline_count()}
            unit={m.deadline_unit()}
            lessLabel={m.deadline_less()}
            moreLabel={m.deadline_more()}
            onChange={(count) => choose({ kind: 'days', days: count })}
          />
          <span {...stylex.props(styles.range)}>
            {m.deadline_range({ min: days[0]!, max: days.at(-1)! })}
          </span>
          {reviewEnd !== null && (
            <Button
              variant="outline"
              size="sm"
              aria-pressed={chosen === REVIEW_END}
              onClick={() => choose({ kind: 'review-end' })}
              className={
                stylex.props(styles.toEnd, chosen === REVIEW_END && styles.chosen).className
              }
            >
              {m.deadline_reviewEnd()}
            </Button>
          )}
        </div>
      )}
      <Strip pieces={stripWithMark(44, (at - now) / (end - now))} xstyle={styles.strip} />
      <div {...stylex.props(styles.edges)}>
        <span>{m.deadline_today({ day: day(now) })}</span>
        <span>
          {reviewEnd !== null || rule.until === end
            ? m.deadline_until({ at: moment(end) })
            : m.deadline_longest({ at: moment(end) })}
        </span>
      </div>
      <p {...stylex.props(styles.overdue)}>{overdue}</p>
    </fieldset>
  )
}
