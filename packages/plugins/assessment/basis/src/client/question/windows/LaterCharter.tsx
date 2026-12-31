import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import { clauseName, clausesNamed } from '../../charter/clause-names.ts'
import { ClauseDiffers } from '../../kit/ClauseDiffers.tsx'
import type { CitedCharter } from '../cited.ts'
import type { BoundClause } from '../use-bound.ts'
import { useDescribed } from '../use-described.ts'
import { Editions } from './Editions.tsx'
import { windowStyles } from './window-styles.ts'
import * as m from '#messages'

// A later edition of a charter a question goes by: what it says otherwise in
// the clauses the question goes by, and one decision for all of them. Whoever
// does not take it now is told of it as before.

const styles = stylex.create({
  room: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingBlock: { default: '20px 30px', [breakpoints.phone]: '16px 28px' },
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  title: { margin: 0, fontSize: 15, lineHeight: '24px', fontWeight: 600 },
  clause: {
    marginBlockStart: 14,
    paddingBlockStart: { default: 14, ':first-of-type': 0 },
    borderBlockStartWidth: { default: 1, ':first-of-type': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  name: { margin: 0, fontSize: 14, lineHeight: '24px', fontWeight: 500 },
  topic: { marginInlineStart: 10, fontWeight: 400, color: tokens.mutedForeground },
  two: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 48,
    rowGap: 10,
    marginBlockStart: 4,
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: '27px',
    color: tokens.surfaceMutedForeground,
  },
  gone: { color: tokens.mutedForeground },
  same: { margin: 0, marginBlockStart: 18, fontSize: 13.5, color: tokens.mutedForeground },
})

export function LaterCharter({
  open,
  batchId,
  assisted,
  charter: { id, title, edition, later, clauses },
  held,
  onTake,
  onClose,
}: {
  /** false while it goes away */
  open: boolean
  batchId: string
  /** claims are held against what the question goes by, and will be anew */
  assisted: boolean
  charter: CitedCharter & { readonly later: NonNullable<CitedCharter['later']> }
  /** everything the question goes by */
  held: readonly BoundClause[]
  onTake: (clauses: readonly BoundClause[]) => void
  onClose: () => void
}) {
  const described = useDescribed(batchId)
  const changed = clauses.filter((clause) => clause.later !== null && clause.later.how !== 'same')
  const same = clauses.filter((clause) => !changed.includes(clause))
  const take = () =>
    described.clauses(
      held.flatMap((clause) => {
        if (clause.charterId !== id || clause.later === null) return [clause.id]
        // one that is not in the later edition goes with it
        return clause.later.now === null ? [] : [clause.later.now.id]
      }),
      (next) => {
        const whole = new Set(held.flatMap((one) => (one.open ? [one.charterId] : [])))
        onTake(next.map((clause) => ({ ...clause, open: whole.has(clause.charterId) })))
        onClose()
      },
    )
  return (
    <WorkWindow
      open={open}
      fits
      testId="later-charter"
      width="57.5rem"
      title={m.later_charter()}
      about={<span {...stylex.props(windowStyles.about)}>{m.titled({ title })}</span>}
      onClose={onClose}
    >
      <Editions was={edition} now={later} />
      <WorkBody
        first={null}
        second={{
          name: m.basis_clauses(),
          body: (
            <div tabIndex={0} {...stylex.props(styles.room)}>
              <h3 {...stylex.props(styles.title)}>{m.later_changed({ count: changed.length })}</h3>
              {changed.map((clause) => {
                const now = clause.later?.now ?? null
                return (
                  <section
                    key={clause.id}
                    data-testid="later-clause"
                    {...stylex.props(styles.clause)}
                  >
                    <h4 {...stylex.props(styles.name)}>
                      {clauseName(clause)}
                      {clause.topic !== '' && (
                        <span {...stylex.props(styles.topic)}>{clause.topic}</span>
                      )}
                    </h4>
                    <div {...stylex.props(styles.two)}>
                      <div>
                        <ClauseDiffers side="was" was={clause.body} now={now?.body ?? ''} />
                      </div>
                      <div>
                        {now === null ? (
                          <span {...stylex.props(styles.gone)}>{m.later_gone()}</span>
                        ) : (
                          <ClauseDiffers side="now" was={clause.body} now={now.body} />
                        )}
                      </div>
                    </div>
                  </section>
                )
              })}
              {same.length > 0 && (
                <p {...stylex.props(styles.same)}>
                  {m.later_same({ count: same.length, clauses: clausesNamed(same) })}
                </p>
              )}
            </div>
          ),
        }}
        foot={{
          says: assisted ? m.update_recheck() : null,
          ready: false,
          leave: m.later_keep(),
          key: m.later_take(),
          disabled: described.asking,
          onAct: take,
        }}
        onClose={onClose}
      />
    </WorkWindow>
  )
}
