import * as stylex from '@stylexjs/stylex'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useWhen } from '@qualy/web-runtime/when'
import { useApi, useApiQuery, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { waveAt, Words } from '@qualy/ui/outline'
import { publicationApi, type PublicationDetail, type PublicationStage } from '../api.ts'
import { type EventLine, useEventLines } from './use-event-lines.ts'
import * as m from '#messages'

// Who did what to a publication, and when it opened and closed by itself.

const styles = stylex.create({
  page: {
    paddingBlock: { default: '20px 40px', [breakpoints.phone]: '4px 24px' },
    paddingInline: { default: 36, [breakpoints.phone]: 16 },
  },
  head: {
    display: { default: 'grid', [breakpoints.phone]: 'none' },
    minHeight: 36,
    alignItems: 'center',
    borderBlockStyle: 'solid',
    borderBlockWidth: 1,
    borderBlockColor: tokens.border,
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  columns: {
    gridTemplateColumns: {
      default: '148px 124px minmax(0, 1fr) 120px',
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    columnGap: 20,
  },
  row: {
    display: 'grid',
    alignItems: 'start',
    rowGap: 3,
    paddingBlock: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  // what was done goes first on a phone, with when at the end of its line
  when: {
    order: { default: 0, [breakpoints.phone]: 2 },
    color: tokens.mutedForeground,
    fontSize: { default: 'inherit', [breakpoints.phone]: 13 },
    fontVariantNumeric: 'tabular-nums',
  },
  act: { order: { default: 1, [breakpoints.phone]: 1 }, fontWeight: 500 },
  lines: {
    display: 'flex',
    order: { default: 2, [breakpoints.phone]: 3 },
    gridColumn: { default: 'auto', [breakpoints.phone]: '1 / -1' },
    minWidth: 0,
    flexDirection: 'column',
    gap: 3,
  },
  line: { overflowWrap: 'anywhere' },
  what: { marginInlineEnd: 10, color: tokens.mutedForeground },
  who: {
    order: { default: 3, [breakpoints.phone]: 4 },
    gridColumn: { default: 'auto', [breakpoints.phone]: '1 / -1' },
    overflowWrap: 'anywhere',
    color: { default: 'inherit', [breakpoints.phone]: tokens.mutedForeground },
    fontSize: { default: 'inherit', [breakpoints.phone]: 13 },
  },
  foot: { display: 'flex', justifyContent: 'center', paddingBlockStart: 14 },
  waits: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
})

const PAGE = '20'

interface Row {
  readonly id: string
  readonly kind: string
  readonly at: number
  readonly act: string
  readonly lines: readonly EventLine[]
  readonly who: string
}

export function EventsTab({
  publication,
  stages,
}: {
  publication: PublicationDetail
  stages: readonly PublicationStage[]
}) {
  const api = useApi(publicationApi)
  const query = useApiQuery(publicationApi)
  const run = useRunApi()
  const failures = useLoadFailure()
  const { moment } = useWhen()
  const linesOf = useEventLines(publication, stages)
  const params = { publicationId: publication.id }
  const events = useInfiniteQuery({
    queryKey: [
      ...query.assessmentPublication.listPublicationEvents.key({ params, query: {} }),
      publication.revision,
    ],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      run(
        api.assessmentPublication.listPublicationEvents({
          params,
          query: { limit: PAGE, ...(pageParam === null ? {} : { cursor: pageParam }) },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
  })
  const read = events.data?.pages.flatMap(({ items }) => items) ?? []
  const { state, opensAt, closesAt, closedBy, timing, stage } = publication
  const along = timing.kind === 'stage' && stage !== null ? stage.name : null
  // nobody does these: it opens and closes when the time comes
  const own: readonly Row[] = [
    ...((state === 'open' || state === 'ended') && opensAt !== null
      ? [
          {
            id: 'opened',
            kind: 'opened',
            at: Date.parse(opensAt),
            act: m.event_opened(),
            lines:
              along === null ? [] : [{ what: null, says: m.event_openedAlong({ stage: along }) }],
            who: '',
          },
        ]
      : []),
    ...(state === 'ended' && closesAt !== null && closedBy !== 'hand'
      ? [
          {
            id: 'closed',
            kind: 'closed',
            at: Date.parse(closesAt),
            act: m.event_closed(),
            lines:
              closedBy === 'stage' && along !== null
                ? [{ what: null, says: m.event_closedAlong({ stage: along }) }]
                : closedBy === 'next'
                  ? [{ what: null, says: m.event_closedNext() }]
                  : [],
            who: '',
          },
        ]
      : []),
  ]
  const last = read.at(-1)
  const oldest = events.hasNextPage && last !== undefined ? Date.parse(last.occurredAt) : -Infinity
  const rows = [
    ...read.map((event): Row => ({
      id: event.id,
      kind: event.kind,
      at: Date.parse(event.occurredAt),
      act: m.event_kind({ kind: event.kind }),
      lines: linesOf(event),
      who: event.actorName ?? m.event_nobody(),
    })),
    // one from before what has been read stands where it belongs once that is read
    ...own.filter(({ at }) => at >= oldest),
  ].sort((a, b) => b.at - a.at)
  return (
    <div role="tabpanel" aria-label={m.tab_events()} {...stylex.props(styles.page)}>
      <AsyncSection
        pending={events.isPending}
        error={events.isError && read.length === 0 ? failures.of(events.error) : null}
        retrying={events.isFetching}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void events.refetch()}
        skeleton={<EventsWait />}
      >
        <div role="table" aria-label={m.tab_events()} data-testid="publication-events">
          <Heads />
          {rows.map(({ id, kind, at, act, lines, who }) => (
            <div
              key={id}
              role="row"
              data-testid="publication-event"
              data-kind={kind}
              {...stylex.props(styles.row, styles.columns)}
            >
              <span role="cell" {...stylex.props(styles.when)}>
                <time dateTime={new Date(at).toISOString()}>{moment(at)}</time>
              </span>
              <span role="cell" {...stylex.props(styles.act)}>
                {act}
              </span>
              <span role="cell" {...stylex.props(styles.lines)}>
                {lines.map(({ what, says }, index) => (
                  <span key={index} {...stylex.props(styles.line)}>
                    {what !== null && <span {...stylex.props(styles.what)}>{what}</span>}
                    {says}
                  </span>
                ))}
              </span>
              <span role="cell" {...stylex.props(styles.who)}>
                {who}
              </span>
            </div>
          ))}
        </div>
        {events.hasNextPage && (
          <div {...stylex.props(styles.foot)}>
            <Button
              variant="outline"
              size="sm"
              disabled={events.isFetchingNextPage}
              onClick={() => void events.fetchNextPage()}
            >
              {m.event_more()}
            </Button>
          </div>
        )}
      </AsyncSection>
    </div>
  )
}

function Heads() {
  return (
    <div role="row" {...stylex.props(styles.head, styles.columns)}>
      {[m.event_when(), m.event_act(), m.event_what(), m.event_who()].map((name) => (
        <span key={name} role="columnheader">
          {name}
        </span>
      ))}
    </div>
  )
}

/** a few of them before they are here */
function EventsWait() {
  return (
    <>
      <Heads />
      <div aria-hidden {...stylex.props(styles.waits)}>
        {[0, 1, 2, 3, 4].map((at) => (
          <div key={at} {...stylex.props(styles.row, styles.columns, waveAt(at))}>
            <span {...stylex.props(styles.when)}>
              <Words w={112} />
            </span>
            <span {...stylex.props(styles.act)}>
              <Words w={56} />
            </span>
            <span {...stylex.props(styles.lines)}>
              <Words w={[232, 168, 204][at % 3]!} />
            </span>
            <span {...stylex.props(styles.who)}>
              <Words w={40} />
            </span>
          </div>
        ))}
      </div>
    </>
  )
}

/** the same for the whole page on its way */
export function EventsOutline() {
  return (
    <div {...stylex.props(styles.page)}>
      <EventsWait />
    </div>
  )
}
