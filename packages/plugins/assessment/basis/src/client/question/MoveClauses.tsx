import { type ReactNode, useId, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { HandWaits } from '@qualy/ui/folio'
import { SearchSelect } from '@qualy/ui/search-select'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { wholeOf } from '../../charters/tree.ts'
import { basisApi } from '../api.ts'
import { clauseName } from '../charter/clause-names.ts'
import { ClauseDiffers } from '../kit/ClauseDiffers.tsx'
import { ClauseText } from '../kit/ClauseText.tsx'
import { labelled } from '../kit/edition-name.ts'
import type { CitedCharter } from './cited.ts'
import type { Given } from './given.ts'
import { likeliest } from './likeliest.ts'
import { type BoundList, useBinding, useRoundCharters } from './use-bound.ts'
import { windowStyles } from './window-styles.ts'
import * as m from '#messages'

// A question that goes over to another charter, next year's regulation most
// of all: beside each clause it goes by the one of the other that says the
// most of the same, for somebody to confirm, to choose another one, or to
// let go of it. What has no counterpart waits until they have said which.

const styles = stylex.create({
  pair: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) 16px minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    alignItems: 'start',
    columnGap: 20,
    rowGap: 8,
    paddingBlock: 14,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '23px',
  },
  head: { paddingBlock: '0 16px', borderBlockEndWidth: 0 },
  arrow: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    marginBlockStart: 8,
    color: tokens.surfaceMutedForeground,
  },
  // beside the field, which has a name over it
  arrowHead: { marginBlockStart: 29 },
  name: { display: 'block', paddingBlock: '6px 3px', fontWeight: 600 },
  charter: { display: 'block', paddingBlock: 6, fontWeight: 600, overflowWrap: 'anywhere' },
  past: { marginInlineStart: 10, fontWeight: 400, color: tokens.surfaceMutedForeground },
  words: { color: tokens.surfaceMutedForeground },
  next: { marginBlockStart: 6 },
  short: {
    display: '-webkit-box',
    overflow: 'hidden',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 4,
  },
  // it waits for somebody
  due: { borderColor: marks.due, boxShadow: `0 0 0 1px ${marks.due}` },
  none: { margin: 0, paddingBlock: 22, color: tokens.surfaceMutedForeground },
})

/** a clause that is let go of rather than taken over */
const LET_GO = 'none'

const Pair = ({
  left,
  right,
  head = false,
}: {
  readonly left: ReactNode
  readonly right: ReactNode
  readonly head?: boolean
}) => (
  <div
    data-testid={head ? undefined : 'clause-pair'}
    {...stylex.props(styles.pair, head && styles.head)}
  >
    <div>{left}</div>
    <ArrowRightIcon
      size={16}
      aria-hidden
      {...stylex.props(styles.arrow, head && styles.arrowHead)}
    />
    <div>{right}</div>
  </div>
)

export function MoveClauses({
  batchId,
  item,
  charters,
  list,
  first,
  onClose,
}: Pick<Given, 'batchId' | 'item'> & {
  /** the charters the question goes by */
  readonly charters: readonly CitedCharter[]
  /** everything it goes by, which is written as a whole */
  readonly list: BoundList
  readonly first: string
  readonly onClose: () => void
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const names = useId()
  const [fromId, setFrom] = useState(first)
  const from = charters.find(({ id }) => id === fromId) ?? charters[0]!
  const { bind } = useBinding(batchId, item.id)
  const { data: round } = useRoundCharters(batchId)
  const others = (round?.charters ?? []).filter(({ id }) => id !== from.id)
  const [picked, setPicked] = useState<string | null>(null)
  const to = picked ?? likeliest(from, others) ?? ''
  /** what somebody has said of a clause; what nobody did is as it was found */
  const [said, setSaid] = useState<Readonly<Record<string, string>>>({})

  const found = useQuery({
    ...query.listClauseCounterparts.queryOptions({
      params: { batchId, itemId: item.id },
      query: { from: from.id, to },
    }),
    enabled: to !== '',
  })
  const its = useQuery({
    ...query.listRoundCharterClauses.queryOptions({ params: { batchId, charterId: to } }),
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
    { value: LET_GO, label: m.move_letGo() },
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
  ]
  const nameOf = ({ code, title }: { readonly code: string | null; readonly title: string }) =>
    [code, title].filter((one) => one !== null).join('\u3000')

  const go = () => {
    const next = list.clauses.flatMap(({ id, charterId }) => {
      if (charterId !== from.id) return [id]
      const over = goesTo(id)
      return over === LET_GO ? [] : [over]
    })
    bind.mutate({ token: list.token, clauseIds: [...new Set(next)] }, { onSuccess: onClose })
  }

  return (
    <FormDialog
      open
      size="wide"
      restfulFocus
      title={
        <>
          {m.move_title()}
          <span {...stylex.props(windowStyles.of)}>{item.title}</span>
        </>
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button
            disabled={!read || waits > 0 || bind.isPending}
            data-testid="move-clauses"
            onClick={go}
          >
            {m.move_go()}
          </Button>
        </>
      }
    >
      <div>
        <Pair
          head
          left={
            <>
              <span {...stylex.props(windowStyles.small)}>{m.move_from()}</span>
              {charters.length === 1 ? (
                <span title={from.title} {...stylex.props(styles.charter)}>
                  {nameOf(from)}
                  <span {...stylex.props(styles.past)}>
                    {from.withdrawn ? m.charter_withdrawn() : labelled(from.edition)}
                  </span>
                </span>
              ) : (
                <Select value={from.id} onValueChange={setFrom}>
                  <SelectTrigger aria-label={m.move_from()}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {charters.map((one) => (
                      <SelectItem key={one.id} value={one.id}>
                        {nameOf(one)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </>
          }
          right={
            <>
              <span {...stylex.props(windowStyles.small)}>{m.move_to()}</span>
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
            </>
          }
        />
        <div {...stylex.props(windowStyles.lines)}>
          {to === '' ? (
            <p {...stylex.props(styles.none)}>
              {round !== undefined && others.length === 0 ? m.move_noOther() : m.move_chooseFirst()}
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
                <Pair
                  key={clause.id}
                  left={
                    <>
                      <span {...stylex.props(styles.name)}>{name}</span>
                      <div {...stylex.props(styles.words, styles.short)}>
                        <ClauseText body={clause.body} />
                      </div>
                    </>
                  }
                  right={
                    <>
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
                        <div {...stylex.props(styles.words, styles.next, styles.short)}>
                          {next.whole === clause.body ? (
                            m.move_same()
                          ) : (
                            <ClauseDiffers brief alone was={clause.body} now={next.whole} />
                          )}
                        </div>
                      )}
                    </>
                  }
                />
              )
            })
          )}
        </div>
      </div>
    </FormDialog>
  )
}
