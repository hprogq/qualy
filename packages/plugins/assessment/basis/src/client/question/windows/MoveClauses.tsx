import { useId, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { HandWaits } from '@qualy/ui/folio'
import { SearchSelect } from '@qualy/ui/search-select'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { wholeOf } from '../../../charters/tree.ts'
import { basisApi } from '../../api.ts'
import { clauseName } from '../../charter/clause-names.ts'
import { ClauseDiffers } from '../../kit/ClauseDiffers.tsx'
import { ClauseText } from '../../kit/ClauseText.tsx'
import { labelled } from '../../kit/edition-name.ts'
import type { CitedCharter } from '../cited.ts'
import { likeliest } from '../likeliest.ts'
import { type BoundClause, useRoundCharters } from '../use-bound.ts'
import { useDescribed } from '../use-described.ts'
import { windowStyles } from './window-styles.ts'
import * as m from '#messages'

// A question that goes over to another charter, next year's regulation most
// of all: beside each clause it goes by the one of the other that says the
// most of the same, for somebody to confirm, to choose another one, or to
// let go of it. What has no counterpart waits until they have said which.

const styles = stylex.create({
  room: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingBlock: '18px 26px',
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  pair: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 32,
    rowGap: 10,
    paddingBlock: 16,
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  heads: { paddingBlock: '0 16px' },
  small: {
    display: 'block',
    marginBlockEnd: 4,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  // as high as the field beside it, whose words it stands on a line with
  charter: {
    display: 'flex',
    minHeight: 38,
    alignItems: 'center',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
  past: { marginInlineStart: 10, fontWeight: 400, color: tokens.mutedForeground },
  topic: { marginInlineStart: 10, fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  words: {
    marginBlockStart: 8,
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: { default: '24px', [breakpoints.phone]: '27px' },
    color: tokens.surfaceMutedForeground,
  },
  short: {
    display: '-webkit-box',
    overflow: 'hidden',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 6,
  },
  // it waits for somebody
  due: { borderColor: marks.due, boxShadow: `0 0 0 1px ${marks.due}` },
  none: { margin: 0, paddingBlock: 28, color: tokens.mutedForeground },
})

/** a clause that is let go of rather than taken over */
const LET_GO = 'none'

export function MoveClauses({
  open,
  batchId,
  charter: from,
  held,
  onTake,
  onClose,
}: {
  /** false while it goes away */
  open: boolean
  batchId: string
  charter: CitedCharter
  /** everything the question goes by */
  held: readonly BoundClause[]
  onTake: (clauses: readonly BoundClause[]) => void
  onClose: () => void
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const names = useId()
  const described = useDescribed(batchId)
  const { data: round } = useRoundCharters(batchId)
  const others = (round?.charters ?? []).filter(({ id }) => id !== from.id)
  const [picked, setPicked] = useState<string | null>(null)
  const to = picked ?? likeliest(from, others) ?? ''
  /** what somebody has said of a clause; what nobody did is as it was found */
  const [said, setSaid] = useState<Readonly<Record<string, string>>>({})

  const found = useQuery({
    ...query.listClauseCounterparts.queryOptions({
      params: { batchId },
      query: { ids: from.clauses.map(({ id }) => id).join(','), to },
    }),
    enabled: to !== '',
  })
  const its = useQuery({
    ...query.listRoundCharterClauses.queryOptions({
      params: { batchId, charterId: to },
      query: {},
    }),
    enabled: to !== '',
  })
  /** its clauses, each with everything that stands under it */
  const clauses = useMemo(() => {
    const all = its.data?.clauses ?? []
    return all.flatMap((clause, at) =>
      clause.kind === 'clause' ? [{ ...clause, whole: wholeOf(all, at) }] : [],
    )
  }, [its.data])
  const known = new Map(clauses.map((clause) => [clause.id, clause]))
  const goesTo = (id: string): string =>
    said[`${to} ${id}`] ??
    found.data?.counterparts.find(({ clauseId }) => clauseId === id)?.counterpartId ??
    ''
  const waits = from.clauses.filter(({ id }) => goesTo(id) === '').length
  const read = found.data !== undefined && its.data !== undefined
  const lost = found.isError ? found : its.isError ? its : null
  const options = [
    ...clauses.map((clause) => ({
      value: clause.id,
      label: clauseName(clause),
      details: {
        title: clauseName(clause),
        description: [clause.topic, clause.whole.replaceAll('\n', ' ')]
          .filter((one) => one !== '')
          .join('\u3000')
          .slice(0, 90),
      },
      keywords: [clause.topic, clause.whole],
    })),
    { value: LET_GO, label: m.move_letGo() },
  ]
  const nameOf = ({ code, title }: { readonly code: string | null; readonly title: string }) =>
    [code, title].filter((one) => one !== null).join('\u3000')

  const take = () => {
    const next = held.flatMap(({ id, charterId }) => {
      if (charterId !== from.id) return [id]
      const over = goesTo(id)
      return over === LET_GO ? [] : [over]
    })
    described.clauses([...new Set(next)], (all) => {
      const whole = new Set(held.flatMap((one) => (one.open ? [one.charterId] : [])))
      onTake(all.map((clause) => ({ ...clause, open: whole.has(clause.charterId) })))
      onClose()
    })
  }

  return (
    <WorkWindow
      open={open}
      testId="move-clauses"
      width="57.5rem"
      title={m.move_title()}
      about={<span {...stylex.props(windowStyles.about)}>{m.titled({ title: from.title })}</span>}
      onClose={onClose}
    >
      <WorkBody
        first={null}
        second={{
          name: m.basis_clauses(),
          body: (
            <div {...stylex.props(styles.room)}>
              <div {...stylex.props(styles.pair, styles.heads)}>
                <div>
                  <span {...stylex.props(styles.small)}>{m.move_from()}</span>
                  <span {...stylex.props(styles.charter)}>
                    {nameOf(from)}
                    <span {...stylex.props(styles.past)}>
                      {from.withdrawn ? m.charter_withdrawn() : labelled(from.edition)}
                    </span>
                  </span>
                </div>
                <div>
                  <span {...stylex.props(styles.small)}>{m.move_to()}</span>
                  <SearchSelect
                    id={`${names}-to`}
                    aria-label={m.move_to()}
                    value={to}
                    placeholder={m.move_choose()}
                    noMatches={m.move_noCharter()}
                    options={others.map((one) => ({
                      value: one.id,
                      label: nameOf(one),
                      details: { title: nameOf(one), description: one.unit },
                    }))}
                    onValueChange={setPicked}
                  />
                </div>
              </div>
              {to === '' ? (
                <p {...stylex.props(styles.none)}>
                  {round !== undefined && others.length === 0
                    ? m.move_noOther()
                    : m.move_chooseFirst()}
                </p>
              ) : lost !== null && !read ? (
                <LoadFailure
                  size="section"
                  failure={failure.of(lost.error)}
                  onRetry={() => void lost.refetch()}
                  retrying={lost.isFetching}
                />
              ) : !read ? (
                <HandWaits rows={from.clauses.length} end={false} />
              ) : (
                from.clauses.map((clause) => {
                  const over = goesTo(clause.id)
                  const next = known.get(over)
                  const name = clauseName(clause)
                  return (
                    <div key={clause.id} data-testid="clause-pair" {...stylex.props(styles.pair)}>
                      <div>
                        <span {...stylex.props(styles.charter)}>
                          <span>
                            {name}
                            <span {...stylex.props(styles.topic)}>{clause.topic}</span>
                          </span>
                        </span>
                        <div {...stylex.props(styles.words, styles.short)}>
                          <ClauseText body={clause.body} />
                        </div>
                      </div>
                      <div>
                        <SearchSelect
                          id={`${names}-${clause.id}`}
                          aria-label={m.move_clause({ name })}
                          value={over}
                          placeholder={m.move_chooseClause()}
                          noMatches={m.move_noClause()}
                          options={options}
                          onValueChange={(value) =>
                            setSaid((before) => ({ ...before, [`${to} ${clause.id}`]: value }))
                          }
                          {...(over === '' ? { xstyle: styles.due } : {})}
                        />
                        {next !== undefined && (
                          <div {...stylex.props(styles.words, styles.short)}>
                            {next.whole === clause.body ? (
                              m.move_same()
                            ) : (
                              <ClauseDiffers side="now" was={clause.body} now={next.whole} />
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          ),
        }}
        foot={{
          says: read && waits > 0 ? m.move_waits({ count: waits }) : null,
          ready: false,
          key: m.move_go(),
          disabled: !read || waits > 0 || described.asking,
          onAct: take,
        }}
        onClose={onClose}
      />
    </WorkWindow>
  )
}
