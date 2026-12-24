import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useInfiniteQuery } from '@tanstack/react-query'
import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { useBatchZone } from '@qualy/plugin-assessment/client/round'
import { useApi, useApiQuery, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Card, CardFoot } from '@qualy/ui/screen'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import {
  publicationApi,
  type PublicationDetail,
  type PublicationEvent,
  type PublicationStage,
  type PublicationTiming,
} from '../api.ts'
import { checkWords, othersWords, ranksWords, useMoment } from '../words.ts'

// Who decided what about the publication, and what it was before.

const styles = stylex.create({
  row: {
    display: 'grid',
    gridTemplateColumns: {
      default: '10.5rem minmax(0, 1fr)',
      '@media (max-width: 767.98px)': 'minmax(0, 1fr)',
    },
    columnGap: 16,
    rowGap: 4,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    paddingInline: 16,
    paddingBlock: 13,
    fontSize: 13.5,
    lineHeight: 1.6,
  },
  when: { fontSize: 13, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  said: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 6 },
  line: { display: 'flex', flexWrap: 'wrap', columnGap: 10 },
  act: { fontWeight: 500 },
  who: { color: tokens.mutedForeground },
  changes: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    margin: 0,
    columnGap: 14,
    rowGap: 4,
    fontSize: 13,
  },
  what: { color: tokens.mutedForeground },
  // notes are kept line by line as they were written
  how: { margin: 0, minWidth: 0, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' },
  before: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  arrow: { marginInline: 6, color: tokens.mutedForeground },
  detail: { color: tokens.surfaceMutedForeground },
})

const PAGE = '20'

export function Events({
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
  const locale = useLocale()
  const zone = useBatchZone()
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
  const rows = events.data?.pages.flatMap(({ items }) => items) ?? []
  return (
    <AsyncSection
      pending={events.isPending}
      error={events.isError && rows.length === 0 ? failures.of(events.error) : null}
      framed
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void events.refetch()}
      skeleton={<Skeleton height={240} radius={10} />}
    >
      <Card data-testid="publication-events">
        {rows.map((event) => (
          <div
            key={event.id}
            data-testid="publication-event"
            data-kind={event.kind}
            {...stylex.props(styles.row)}
          >
            <time dateTime={event.occurredAt} {...stylex.props(styles.when)}>
              {formatDateTime(new Date(event.occurredAt), locale, 'event-time', zone)}
            </time>
            <div {...stylex.props(styles.said)}>
              <div {...stylex.props(styles.line)}>
                <span {...stylex.props(styles.act)}>{m.event_kind({ kind: event.kind })}</span>
                <span {...stylex.props(styles.who)}>{event.actorName ?? m.event_nobody()}</span>
              </div>
              <Said event={event} publication={publication} stages={stages} />
            </div>
          </div>
        ))}
        {events.hasNextPage && (
          <CardFoot>
            <Button
              variant="ghost"
              size="sm"
              disabled={events.isFetchingNextPage}
              onClick={() => void events.fetchNextPage()}
            >
              {m.event_more()}
            </Button>
          </CardFoot>
        )}
      </Card>
    </AsyncSection>
  )
}

function Said({
  event,
  publication,
  stages,
}: {
  event: PublicationEvent
  publication: PublicationDetail
  stages: readonly PublicationStage[]
}) {
  const exact = useMoment()
  const { round } = publication
  const timing = (value: PublicationTiming): string => {
    if (value.kind === 'stage') {
      const stage =
        stages.find(({ id }) => id === value.stageId) ??
        (publication.stage?.id === value.stageId ? publication.stage : undefined)
      return stage === undefined ? m.set_timingStage() : m.event_stage({ stage: stage.name })
    }
    return m.event_times({
      opens: value.opensAt === null ? m.set_opensNow() : exact(value.opensAt),
      closes: value.closesAt === null ? m.set_closesNever() : exact(value.closesAt),
    })
  }
  if (event.asOf !== null) {
    return <span {...stylex.props(styles.detail)}>{m.event_asOf({ at: exact(event.asOf) })}</span>
  }
  if (event.reason !== null) {
    return <span {...stylex.props(styles.detail)}>{m.event_reason({ reason: event.reason })}</span>
  }
  if (event.check !== null) {
    return <span {...stylex.props(styles.detail)}>{checkWords(event.check)}</span>
  }
  const { name, notes, audience, timing: times } = event.changes
  const lines: { what: string; from: ReactNode; to: ReactNode }[] = []
  if (name !== undefined) lines.push({ what: m.set_name(), ...name })
  if (notes !== undefined) {
    lines.push({
      what: m.set_notes(),
      from: notes.from === '' ? m.event_empty() : notes.from,
      to: notes.to === '' ? m.event_empty() : notes.to,
    })
  }
  if (times !== undefined) {
    lines.push({ what: m.fact_window(), from: timing(times.from), to: timing(times.to) })
  }
  if (audience !== undefined) {
    const { from, to } = audience
    const others = [othersWords(from, round), othersWords(to, round)] as const
    const ranks = [ranksWords(from, round), ranksWords(to, round)] as const
    if (others[0] !== others[1]) {
      lines.push({ what: m.fact_others(), from: others[0], to: others[1] })
    }
    if (ranks[0] !== ranks[1]) lines.push({ what: m.fact_ranks(), from: ranks[0], to: ranks[1] })
    const titles = (ids: readonly string[]) =>
      ids
        .flatMap((id) => round.items.find((item) => item.id === id)?.title ?? [])
        .join(commonMessages.list_separator())
    if (titles(from.items) !== titles(to.items)) {
      lines.push({ what: m.set_items(), from: titles(from.items), to: titles(to.items) })
    }
    const groups = (ids: readonly string[]) =>
      ids
        .flatMap((id) => round.groups.find((group) => group.id === id)?.name ?? [])
        .join(commonMessages.list_separator())
    if (groups(from.ties) !== groups(to.ties)) {
      lines.push({
        what: m.set_ties(),
        from: groups(from.ties) || m.event_empty(),
        to: groups(to.ties) || m.event_empty(),
      })
    }
  }
  if (lines.length === 0) return null
  return (
    <dl {...stylex.props(styles.changes)}>
      {lines.map(({ what, from, to }) => (
        <div key={what} style={{ display: 'contents' }}>
          <dt {...stylex.props(styles.what)}>{what}</dt>
          <dd {...stylex.props(styles.how)}>
            <span {...stylex.props(styles.before)}>{from}</span>
            <span aria-hidden {...stylex.props(styles.arrow)}>
              →
            </span>
            <span>{to}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}
