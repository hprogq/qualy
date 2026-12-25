import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { selectKey } from '@qualy/i18n-contract'
import { points, useWhen } from '@qualy/plugin-assessment/client/round'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Pager } from '@qualy/ui/pager'
import { Skeleton } from '@qualy/ui/skeleton'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import {
  type ComparedRow,
  publicationApi,
  type PublicationDetail,
  type PublicationSince,
} from '../api.ts'
import { type LineColumn, LineTable } from '../LineTable.tsx'
import type { CheckKind } from './tabs.ts'
import { useCheckAll } from './use-check-all.ts'
import type { Checks } from './use-checks.ts'
import * as m from '#messages'

// One of the things to look over, line by line: which claims were left out,
// whose results are not the same as before or as they are now, who shares a
// place, which rules have changed since, and whether what is kept still comes
// out of the record of the round.

const styles = stylex.create({
  head: { display: 'flex', flexWrap: 'wrap', minHeight: 36, alignItems: 'center', gap: 12 },
  title: {
    margin: 0,
    minWidth: 0,
    flexGrow: 1,
    fontSize: 18,
    lineHeight: '26px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
  },
  facts: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 32,
    rowGap: 6,
    margin: 0,
    marginBlock: '6px 16px',
  },
  fact: { display: 'flex', alignItems: 'baseline', gap: 8 },
  factName: { fontSize: 13, color: tokens.mutedForeground },
  factSays: { margin: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  stale: { opacity: 0.55 },
  foot: { paddingBlockStart: 16 },
  strong: { fontWeight: 600 },
  name: { fontWeight: 500 },
  quiet: { color: tokens.mutedForeground },
  said: { color: tokens.surfaceMutedForeground },
  up: { fontWeight: 600, color: tokens.successForeground },
  moved: { fontWeight: 600 },
  step: { marginInlineStart: 8, fontSize: 12.5, fontWeight: 500 },
  stepUp: { color: tokens.successForeground },
  stepDown: { color: tokens.mutedForeground },
  item: { display: 'block', overflowWrap: 'anywhere' },
  itemSays: {
    display: 'inline-block',
    marginInlineStart: 10,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  rules: { margin: 0, marginBlockEnd: 18, padding: 0, listStyle: 'none' },
  rule: {
    display: 'flex',
    flexWrap: 'wrap',
    minHeight: 42,
    alignItems: 'center',
    columnGap: 14,
    paddingBlock: 9,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  // ---- nothing to say ----
  fine: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 16,
    paddingBlock: 92,
    paddingInline: 24,
    textAlign: 'center',
    color: tokens.surfaceMutedForeground,
  },
  finePhone: { paddingBlock: 64, paddingInline: 12 },
  ring: {
    display: 'grid',
    width: 60,
    height: 60,
    placeItems: 'center',
    borderWidth: 8,
    borderStyle: 'solid',
    borderColor: marks.settled,
    borderRadius: '50%',
    color: marks.settled,
  },
  ringNone: { borderColor: marks.ahead, color: marks.past },
  tick: { width: 26, height: 26 },
  words: { margin: 0, maxWidth: '34em' },
  // ---- on a phone ----
  card: {
    paddingBlock: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  cardLine: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 9 },
  cardEnd: {
    marginInlineStart: 'auto',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  cardSays: { fontSize: 14, lineHeight: '21px', color: tokens.surfaceMutedForeground },
  small: { fontSize: 13, color: tokens.mutedForeground },
})

const PAGE = 20

const signed = (from: string, to: string) => {
  const by = Math.round(Number(to) * 100) - Math.round(Number(from) * 100)
  return { by, says: `${by > 0 ? '+' : ''}${points(by / 100)}` }
}

const people = (count: number) => m.units_people({ count })

function Fine({
  children,
  none = false,
  compact,
}: {
  children: ReactNode
  none?: boolean
  compact: boolean
}) {
  return (
    <div {...stylex.props(styles.fine, compact && styles.finePhone)}>
      <span aria-hidden {...stylex.props(styles.ring, none && styles.ringNone)}>
        {!none && <CheckIcon strokeWidth={2.6} {...stylex.props(styles.tick)} />}
      </span>
      <p {...stylex.props(styles.words)}>{children}</p>
    </div>
  )
}

function Facts({ facts }: { facts: readonly (readonly [string, string])[] }) {
  return (
    <dl {...stylex.props(styles.facts)}>
      {facts.map(([name, says]) => (
        <div key={name} {...stylex.props(styles.fact)}>
          <dt {...stylex.props(styles.factName)}>{name}</dt>
          <dd {...stylex.props(styles.factSays)}>{says}</dd>
        </div>
      ))}
    </dl>
  )
}

/** a page of lines: a table of them at a desk, a card for each on a phone */
function Lines<Row>({
  label,
  asked,
  page,
  onPage,
  columns,
  rowKey,
  card,
  compact,
}: {
  label: string
  asked: {
    readonly data: { readonly items: readonly Row[]; readonly total: number } | undefined
    readonly isPending: boolean
    readonly isError: boolean
    readonly isFetching: boolean
    readonly isPlaceholderData: boolean
    readonly error: unknown
    readonly refetch: () => unknown
  }
  page: number
  onPage: (page: number) => void
  columns: readonly LineColumn<Row>[]
  rowKey: (row: Row, index: number) => string
  card: (row: Row) => ReactNode
  compact: boolean
}) {
  const failures = useLoadFailure()
  const { data } = asked
  return (
    <AsyncSection
      pending={asked.isPending}
      error={asked.isError && data === undefined ? failures.of(asked.error) : null}
      retrying={asked.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void asked.refetch()}
      skeleton={<Skeleton height={320} radius={10} />}
    >
      {data !== undefined && (
        <div
          aria-busy={asked.isPlaceholderData}
          {...stylex.props(asked.isPlaceholderData && styles.stale)}
        >
          {compact ? (
            <div role="list" aria-label={label}>
              {data.items.map((row, index) => (
                <div role="listitem" key={rowKey(row, index)} {...stylex.props(styles.card)}>
                  {card(row)}
                </div>
              ))}
            </div>
          ) : (
            <LineTable label={label} columns={columns} rows={data.items} rowKey={rowKey} />
          )}
          {data.total > PAGE && (
            <div {...stylex.props(styles.foot)}>
              <Pager
                page={page}
                pageSize={PAGE}
                total={data.total}
                label={m.pages_label()}
                touch={compact}
                onPage={onPage}
              />
            </div>
          )}
        </div>
      )}
    </AsyncSection>
  )
}

const cell = <Row,>(
  key: string,
  name: string,
  width: readonly [least: number, share?: number],
  of: (row: Row) => ReactNode,
  more: Partial<LineColumn<Row>> = {},
): LineColumn<Row> => ({ key, name, least: width[0], share: width[1], cell: of, ...more })

const Name = ({ children }: { children: ReactNode }) => (
  <span {...stylex.props(styles.name)}>{children}</span>
)
const Quiet = ({ children }: { children: ReactNode }) => (
  <span {...stylex.props(styles.quiet)}>{children}</span>
)

const STATUS: Readonly<Record<string, () => string>> = {
  in_review: m.claim_reviewing,
  needs_revision: m.claim_returned,
  draft: m.claim_draft,
}

function Uncounted({ publication, compact }: { publication: PublicationDetail; compact: boolean }) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const { moment } = useWhen()
  const [page, setPage] = useState(1)
  const asked = useQuery({
    ...query.listPublicationUncounted.queryOptions({
      params: { publicationId: publication.id },
      query: { page: String(page), limit: String(PAGE) },
    }),
    placeholderData: (previous) => previous,
  })
  type Row = NonNullable<typeof asked.data>['items'][number]
  const saved = ({ savedAt }: Row) => (savedAt === null ? '' : moment(Date.parse(savedAt)))
  return (
    <Lines<Row>
      label={m.check_uncounted()}
      asked={asked}
      page={page}
      onPage={setPage}
      rowKey={({ entryId }) => entryId}
      compact={compact}
      columns={[
        cell('name', m.results_name(), [76, 0.7], (row) => <Name>{row.displayName}</Name>),
        cell('unit', m.people_unit(), [96, 1], (row) => <Quiet>{row.unit}</Quiet>),
        cell('item', m.export_item(), [180, 1.8], (row) => row.itemTitle),
        cell('state', m.export_state(), [72], (row) => (
          <span {...stylex.props(styles.said)}>{STATUS[row.status]?.()}</span>
        )),
        cell('saved', m.check_savedAt(), [158], (row) => <Quiet>{saved(row)}</Quiet>),
      ]}
      card={(row) => (
        <>
          <div {...stylex.props(styles.cardLine)}>
            <Name>{row.displayName}</Name>
            <span {...stylex.props(styles.small)}>{row.unit}</span>
            <span {...stylex.props(styles.cardEnd)}>{STATUS[row.status]?.()}</span>
          </div>
          <div {...stylex.props(styles.cardSays)}>{row.itemTitle}</div>
          <div {...stylex.props(styles.small)}>{saved(row)}</div>
        </>
      )}
    />
  )
}

function Ties({ publication, compact }: { publication: PublicationDetail; compact: boolean }) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const listed = useList()
  const [page, setPage] = useState(1)
  const asked = useQuery({
    ...query.listPublicationTies.queryOptions({
      params: { publicationId: publication.id },
      query: { page: String(page), limit: String(PAGE) },
    }),
    placeholderData: (previous) => previous,
  })
  type Row = NonNullable<typeof asked.data>['items'][number]
  const who = (row: Row) =>
    listed(
      row.people.map(({ name, unit }) => (unit === null ? name : m.check_personOf({ name, unit }))),
    )
  return (
    <Lines<Row>
      label={m.check_ties()}
      asked={asked}
      page={page}
      onPage={setPage}
      rowKey={({ place }) => String(place)}
      compact={compact}
      columns={[
        cell('place', m.results_place(), [72], (row) => (
          <span {...stylex.props(styles.strong)}>{m.figure_people({ count: row.place })}</span>
        )),
        cell('total', m.results_total(), [80], (row) => points(row.total)),
        cell('many', m.check_people(), [64], (row) => (
          <Quiet>{m.figure_people({ count: row.people.length })}</Quiet>
        )),
        cell('who', m.check_who(), [180, 1], who, { wraps: true }),
      ]}
      card={(row) => (
        <>
          <div {...stylex.props(styles.cardLine)}>
            <Name>{m.ring_at({ place: row.place })}</Name>
            <span {...stylex.props(styles.small)}>{people(row.people.length)}</span>
            <span {...stylex.props(styles.cardEnd)}>{points(row.total)}</span>
          </div>
          <div {...stylex.props(styles.cardSays)}>{who(row)}</div>
        </>
      )}
    />
  )
}

function Step({ from, to }: { from: number | null; to: number | null }) {
  if (from === null || to === null || from === to) return null
  return (
    <span {...stylex.props(styles.step, to < from ? styles.stepUp : styles.stepDown)}>
      {to < from ? m.check_up({ count: from - to }) : m.check_down({ count: to - from })}
    </span>
  )
}

const KIND: Readonly<Record<string, () => string>> = {
  joined: m.check_joined,
  left: m.check_left,
  unscored: m.check_unscored,
}

/** whose results are not the same, beside the publication before it or the round now */
function Differences({
  publication,
  against,
  compact,
}: {
  publication: PublicationDetail
  against: 'previous' | 'now'
  compact: boolean
}) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const [page, setPage] = useState(1)
  const asked = useQuery({
    ...query.listPublicationDifferences.queryOptions({
      params: { publicationId: publication.id },
      query: { page: String(page), limit: String(PAGE), against },
    }),
    placeholderData: (previous) => previous,
  })
  const totals = ({ kind, from, to }: ComparedRow) =>
    kind === 'changed' && from !== null && to !== null
      ? m.news_fromTo({ from: points(from), to: points(to) })
      : `${KIND[kind]?.() ?? ''}${to === null ? '' : ` ${points(to)}`}`
  const change = ({ from, to }: ComparedRow) => {
    if (from === null || to === null) return null
    const { by, says } = signed(from, to)
    return <span {...stylex.props(by > 0 ? styles.up : styles.moved)}>{by === 0 ? '' : says}</span>
  }
  const places = ({ placeFrom, placeTo }: ComparedRow) =>
    placeFrom === null || placeTo === null ? null : (
      <>
        {m.news_fromTo({
          from: m.figure_people({ count: placeFrom }),
          to: m.figure_people({ count: placeTo }),
        })}
        <Step from={placeFrom} to={placeTo} />
      </>
    )
  const items = ({ items: moved }: ComparedRow) =>
    moved.map(({ title, from, to }, index) => (
      <span key={index} {...stylex.props(styles.item)}>
        {title}
        <span {...stylex.props(styles.itemSays)}>
          {m.news_fromTo({ from: points(from), to: points(to) })}
        </span>
      </span>
    ))
  return (
    <Lines<ComparedRow>
      label={against === 'now' ? m.check_since() : m.check_against()}
      asked={asked}
      page={page}
      onPage={setPage}
      rowKey={({ participantId }) => participantId}
      compact={compact}
      columns={[
        cell('name', m.results_name(), [72, 0.6], (row) => <Name>{row.displayName}</Name>),
        cell('unit', m.people_unit(), [88, 0.9], (row) => <Quiet>{row.unit}</Quiet>),
        cell('total', m.results_total(), [124], totals),
        cell('change', m.check_change(), [60], change),
        cell('place', m.results_place(), [142], places),
        cell('items', m.check_items(), [180, 1.6], items, { wraps: true }),
      ]}
      card={(row) => (
        <>
          <div {...stylex.props(styles.cardLine)}>
            <Name>{row.displayName}</Name>
            <span {...stylex.props(styles.small)}>{row.unit}</span>
            <span {...stylex.props(styles.cardEnd)}>{change(row)}</span>
          </div>
          <div {...stylex.props(styles.cardSays)}>{totals(row)}</div>
          <div {...stylex.props(styles.cardSays)}>{places(row)}</div>
          <div {...stylex.props(styles.cardSays)}>{items(row)}</div>
        </>
      )}
    />
  )
}

function Rules({ rules }: { rules: PublicationSince['rules'] }) {
  return (
    <ul {...stylex.props(styles.rules)}>
      {rules.map(({ kind, name, from, to }, index) => (
        <li key={index} {...stylex.props(styles.rule)}>
          <Name>{name}</Name>
          <span {...stylex.props(styles.said)}>{m.rule_changed({ kind: selectKey(kind) })}</span>
          {(kind === 'group-limited' || kind === 'item-moved' || kind === 'group-moved') && (
            <span {...stylex.props(styles.quiet)}>
              {m.news_fromTo({ from: from ?? m.rule_none(), to: to ?? m.rule_none() })}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

type Disagreeing = ApiResult<
  typeof publicationApi,
  'assessmentPublication',
  'checkPublication'
>['people'][number]

export function CheckDetail({
  publication,
  kind,
  checks,
  onRules,
  compact,
}: {
  publication: PublicationDetail
  kind: CheckKind
  checks: Checks
  /** to where it is said what tells people of one total apart */
  onRules: () => void
  compact: boolean
}) {
  const { moment } = useWhen()
  const number = useTerm(authTerms.businessNumber)
  const check = useCheckAll(publication.id)
  const { data } = checks.read
  const since = checks.since.data
  const held = checks.checks.find((one) => one.kind === kind)
  if (data === undefined || held === undefined) return null
  const at = moment(Date.parse(publication.asOf))
  const waiting = <Skeleton height={320} radius={10} />
  const moved = ({ people: many, up, down }: { people: number; up: number; down: number }) => [
    [m.check_moved(), people(many)] as const,
    [m.check_upward(), people(up)] as const,
    [m.check_downward(), people(down)] as const,
  ]
  const failed = !checks.since.isFetching && since === undefined && (
    <Fine none compact={compact}>
      {m.check_unknown()}
    </Fine>
  )
  const body: Record<CheckKind, () => ReactNode> = {
    uncounted: () => {
      const { reviewing, unsent } = data.uncounted
      return reviewing + unsent === 0 ? (
        <Fine compact={compact}>{m.check_uncountedFine()}</Fine>
      ) : (
        <>
          <Facts
            facts={[
              [m.claim_reviewing(), m.check_claims({ count: reviewing })],
              [m.claim_draft(), m.check_claims({ count: unsent })],
            ]}
          />
          <Uncounted publication={publication} compact={compact} />
        </>
      )
    },
    since: () =>
      since === undefined ? (
        failed || waiting
      ) : since.people === 0 ? (
        <Fine compact={compact}>{m.check_sinceFine({ at })}</Fine>
      ) : (
        <>
          <Facts facts={moved(since)} />
          <Differences publication={publication} against="now" compact={compact} />
        </>
      ),
    previous: () =>
      data.previous === null ? null : (
        <>
          <Facts facts={moved(data.previous)} />
          {data.previous.rules.length > 0 && <Rules rules={data.previous.rules} />}
          {data.previous.people === 0 ? (
            <Fine compact={compact}>{m.check_sameResults()}</Fine>
          ) : (
            <Differences publication={publication} against="previous" compact={compact} />
          )}
        </>
      ),
    ties: () =>
      data.ties.people === 0 ? (
        <Fine compact={compact}>{m.check_tiesFine()}</Fine>
      ) : (
        <>
          <Facts
            facts={[
              [m.check_tied(), people(data.ties.people)],
              [m.own_group(), m.check_groups({ count: data.ties.groups })],
            ]}
          />
          <Ties publication={publication} compact={compact} />
        </>
      ),
    rules: () =>
      since === undefined ? (
        failed || waiting
      ) : since.rules.length === 0 ? (
        <Fine compact={compact}>{m.check_rulesFine()}</Fine>
      ) : (
        <Rules rules={since.rules} />
      ),
    whole: () => {
      const found = check.data
      if (found !== undefined && !(found.intact && found.frame && found.differences === 0))
        return (
          <>
            <Facts
              facts={[
                [m.whole_kept(), found.intact ? m.check_same() : m.whole_notKept()],
                [m.check_rules(), found.frame ? m.check_same() : m.whole_notSame()],
                [m.whole_people(), people(found.differences)],
              ]}
            />
            <LineTable<Disagreeing>
              label={m.check_whole()}
              rows={found.people}
              rowKey={({ participantId }) => participantId}
              columns={[
                cell<Disagreeing>('name', m.results_name(), [80, 1], (row) => (
                  <Name>{row.displayName}</Name>
                )),
                cell<Disagreeing>('number', number, [96, 1], (row) => (
                  <Quiet>{row.businessNo}</Quiet>
                )),
                cell<Disagreeing>('was', m.whole_published(), [110], (row) =>
                  row.from === null ? '' : points(row.from),
                ),
                cell<Disagreeing>('is', m.whole_again(), [110], (row) =>
                  row.to === null ? '' : points(row.to),
                ),
              ]}
            />
          </>
        )
      return data.checked === null ? (
        <Fine none compact={compact}>
          {m.whole_never()}
        </Fine>
      ) : data.checked.fine ? (
        <Fine compact={compact}>{m.whole_fine({ count: publication.people })}</Fine>
      ) : (
        <Fine none compact={compact}>
          {m.whole_wrong()}
        </Fine>
      )
    },
  }
  return (
    <section aria-label={held.name}>
      <div {...stylex.props(styles.head)}>
        <h2 {...stylex.props(styles.title)}>{held.name}</h2>
        {kind === 'ties' && data.ties.people > 0 && publication.state !== 'ended' && (
          <Button variant="outline" onClick={onRules}>
            {m.check_toTies()}
          </Button>
        )}
        {kind === 'whole' && (
          <Button
            variant="outline"
            data-testid="publication-check"
            disabled={check.isPending}
            onClick={() => check.mutate()}
          >
            {check.isPending
              ? m.check_checking()
              : data.checked === null
                ? m.act_check()
                : m.check_again()}
          </Button>
        )}
      </div>
      {body[kind]()}
    </section>
  )
}
