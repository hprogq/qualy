import { useEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiQuery, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { Chip, ChipGroup } from '@qualy/ui/chip'
import { SearchSelect } from '@qualy/ui/search-select'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { Bone, waveAt, Words } from '@qualy/ui/outline'
import type { ActivityAbout } from '../../entry/activity-kinds.ts'
import { assessmentApi } from '../api.ts'
import { byDay, useDayName } from '../batch/days.ts'
import { useNow } from '../batch/use-now.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { useClockZone } from '@qualy/web-runtime/when'
import { ActMark } from '../claims/ActMark.tsx'
import { actOf, addedTo } from '../claims/activity.ts'
import { ClaimName } from '../claims/ClaimName.tsx'
import { useClaimHand } from '../claims/own/hand.ts'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import { KIND_WORD, KINDS, type LogQuery, oneOf, since, WITHIN, WITHIN_WORD } from './log-query.ts'
import * as m from '#messages'

// Everything that was done to somebody's claims in the round, and everything
// they did, by the day: narrowed by what kind of thing it was, by question,
// and by how long ago.

const styles = stylex.create({
  tools: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    paddingBlockEnd: { default: 18, [breakpoints.phone]: 10 },
  },
  menu: { width: { default: 196, [breakpoints.phone]: 'calc(50% - 5px)' } },
  menuShort: { width: { default: 132, [breakpoints.phone]: 'calc(50% - 5px)' } },
  field: { height: { default: null, [breakpoints.phone]: 44 } },
  day: { marginBlockStart: { default: 22, ':first-child': 18 } },
  dayName: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 9,
    margin: 0,
    marginBlockEnd: 2,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    fontWeight: 600,
  },
  aside: { fontWeight: 400, color: tokens.mutedForeground },
  row: {
    boxSizing: 'border-box',
    display: 'grid',
    width: 'calc(100% + 24px)',
    minHeight: 46,
    marginInline: -12,
    gridTemplateColumns: {
      default: '46px 18px 102px minmax(0, 1fr) minmax(0, 1.15fr)',
      [breakpoints.phone]: '18px minmax(0, 1fr) auto',
    },
    alignItems: { default: 'center', [breakpoints.phone]: 'start' },
    columnGap: { default: 14, [breakpoints.phone]: 12 },
    paddingBlock: { default: 6, [breakpoints.phone]: 9 },
    paddingInline: 12,
    borderRadius: 9,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  at: {
    gridColumnStart: { default: 1, [breakpoints.phone]: 3 },
    gridRowStart: 1,
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  mark: {
    gridColumnStart: { default: 2, [breakpoints.phone]: 1 },
    gridRowStart: 1,
    marginBlockStart: { default: 0, [breakpoints.phone]: 2 },
  },
  what: {
    gridColumnStart: { default: 3, [breakpoints.phone]: 2 },
    gridRowStart: 1,
    fontWeight: 500,
  },
  claim: {
    display: 'block',
    minWidth: 0,
    gridColumnStart: { default: 4, [breakpoints.phone]: 2 },
    gridRowStart: { default: 1, [breakpoints.phone]: 2 },
  },
  question: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: { default: 12.5, [breakpoints.phone]: 13 },
    lineHeight: '17px',
    color: tokens.mutedForeground,
  },
  says: {
    minWidth: 0,
    gridColumnStart: { default: 5, [breakpoints.phone]: 2 },
    gridColumnEnd: { default: 'auto', [breakpoints.phone]: 'span 2' },
    gridRowStart: { default: 1, [breakpoints.phone]: 3 },
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
    overflow: 'hidden',
    fontSize: { default: 13.5, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
    textWrap: 'var(--q-tidy-wrap)',
  },
  none: { margin: 0, paddingBlock: 64, textAlign: 'center', color: tokens.mutedForeground },
  more: { paddingBlockStart: 20, textAlign: 'center' },
  still: { cursor: 'default', backgroundColor: 'transparent' },
  waits: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
})

export function LogTools({ own, asked }: { own: OwnClaims; asked: LogQuery }) {
  const questions = [
    ...new Map(own.claims.map((claim) => [claim.item.id, claim.item.title])).entries(),
  ]
  const kinds = KINDS.map((kind) => [kind, KIND_WORD[kind]()] as const)
  return (
    <div {...stylex.props(styles.tools)}>
      <AtWidth from={768}>
        <ToggleGroup
          aria-label={m.mine_logKind()}
          value={asked.kind}
          onValueChange={(next) => asked.setKind(oneOf(KINDS, next, 'all'))}
        >
          {kinds.map(([kind, word]) => (
            <ToggleGroupItem key={kind} value={kind}>
              {word}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </AtWidth>
      <AtWidth below={768}>
        <ChipGroup value={asked.kind} onChange={(next) => asked.setKind(oneOf(KINDS, next, 'all'))}>
          {kinds.map(([kind, word]) => (
            <Chip key={kind} value={kind}>
              {word}
            </Chip>
          ))}
        </ChipGroup>
      </AtWidth>
      <div {...stylex.props(styles.menu)}>
        <SearchSelect
          id="log-item"
          aria-label={m.mine_logItem()}
          value={asked.item === '' ? 'all' : asked.item}
          placeholder={m.mine_logItem()}
          noMatches={m.mine_noItem()}
          options={[
            { value: 'all', label: m.mine_logAnyItem() },
            ...questions.map(([value, label]) => ({ value, label })),
          ]}
          onValueChange={(next) => asked.setItem(next === 'all' ? '' : next)}
          xstyle={styles.field}
        />
      </div>
      <div {...stylex.props(styles.menuShort)}>
        <SearchSelect
          id="log-within"
          aria-label={m.mine_logWhen()}
          value={asked.within}
          placeholder={m.mine_logWhen()}
          noMatches={m.mine_logEver()}
          options={WITHIN.map((value) => ({ value, label: WITHIN_WORD[value]() }))}
          onValueChange={(next) => asked.setWithin(oneOf(WITHIN, next, 'all'))}
          xstyle={styles.field}
        />
      </div>
    </div>
  )
}

export function LogPanel({
  own,
  asked,
  onRows,
}: {
  own: OwnClaims
  asked: LogQuery
  /** the claims the rows are about, each once, in the order they are first met */
  onRows: (ids: readonly string[]) => void
}) {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const failures = useLoadFailure()
  const listed = useList()
  const zone = useClockZone()
  const now = useNow()
  const when = useWhen()
  const dayName = useDayName()
  const hand = useClaimHand()
  const params = { batchId: own.batch.id }
  const about: ActivityAbout | undefined = asked.kind === 'all' ? undefined : asked.kind
  const from = since(asked.within, now, zone)
  const filter = {
    perspective: 'participant' as const,
    ...(about === undefined ? {} : { about }),
    ...(asked.item === '' ? {} : { itemId: asked.item }),
    ...(from === undefined ? {} : { since: from }),
  }
  const log = useInfiniteQuery({
    // the pages of a list are kept apart from a single page of it
    queryKey: [...query.assessment.listMyActivity.key({ params, query: filter }), 'pages'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listMyActivity({
          params,
          query: { ...filter, ...(pageParam === null ? {} : { cursor: pageParam }) },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: (previous) => previous,
  })
  const rows = log.data?.pages.flatMap(({ items }) => items) ?? []
  // a claim's latest result is how it came to count for what it does
  const latest = new Map<string, string>()
  for (const row of rows)
    if (
      !latest.has(row.entryId) &&
      (row.kind === 'review-approved' || row.kind === 'entry-recorded')
    )
      latest.set(row.entryId, row.id)
  const days = byDay(rows, (row) => Date.parse(row.at), zone)
  const ids = [...new Set(rows.map((row) => row.entryId))].join()
  useTold(ids, onRows)
  return (
    <AsyncSection
      pending={log.isPending}
      error={log.isError && rows.length === 0 ? failures.of(log.error) : null}
      retrying={log.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void log.refetch()}
      skeleton={<DaysWait />}
    >
      {rows.length === 0 && (
        <p data-testid="log-none" {...stylex.props(styles.none)}>
          {(asked.kind === 'all' && asked.item === '' && asked.within === 'all'
            ? m.mine_logEmpty
            : m.mine_logNone)()}
        </p>
      )}
      {days.map((day) => (
        <section key={day.key} data-day={day.key} {...stylex.props(styles.day)}>
          <h3 {...stylex.props(styles.dayName)}>
            {dayName(day.at).name}
            <span {...stylex.props(styles.aside)}>{dayName(day.at).aside}</span>
          </h3>
          {day.rows.map((row) => {
            const { mark, what } = actOf(row)
            const claim = own.byId.get(row.entryId)
            const says = addedTo(row, {
              listed,
              moment: when.moment,
              worth: latest.get(row.entryId) === row.id ? claim?.worth : null,
            })
            return (
              <button
                key={row.id}
                type="button"
                data-kind={row.kind}
                data-claim={row.entryId}
                onClick={() => hand.open(row.entryId)}
                {...stylex.props(styles.row)}
              >
                <time dateTime={row.at} {...stylex.props(styles.at)}>
                  {when.time(Date.parse(row.at))}
                </time>
                <span {...stylex.props(styles.mark)}>
                  <ActMark mark={mark} />
                </span>
                <span {...stylex.props(styles.what)}>{what}</span>
                <span {...stylex.props(styles.claim)}>
                  <ClaimName name={row.name} question={row.itemTitle} />
                  {row.name.length > 0 && (
                    <span {...stylex.props(styles.question)}>{row.itemTitle}</span>
                  )}
                </span>
                {says !== null && <span {...stylex.props(styles.says)}>{says}</span>}
              </button>
            )
          })}
        </section>
      ))}
      {log.hasNextPage && (
        <div {...stylex.props(styles.more)}>
          <Button
            variant="outline"
            disabled={log.isFetchingNextPage}
            onClick={() => void log.fetchNextPage()}
          >
            {m.mine_logMore()}
          </Button>
        </div>
      )}
    </AsyncSection>
  )
}

/** tells whoever holds the page which claims are on it, whenever that changes */
function useTold(ids: string, tell: (ids: readonly string[]) => void) {
  const told = useRef(tell)
  told.current = tell
  useEffect(() => {
    told.current(ids === '' ? [] : ids.split(','))
  }, [ids])
}

/** the same before it is here: a few days of a few things each */
function DaysWait() {
  return (
    <div aria-hidden {...stylex.props(styles.waits)}>
      {[2, 1, 4].map((many, day) => (
        <div key={day} {...stylex.props(styles.day)}>
          <div {...stylex.props(styles.dayName)}>
            <Words w={108} xstyle={waveAt(day * 2)} />
          </div>
          {Array.from({ length: many }, (_, at) => (
            <div key={at} {...stylex.props(styles.row, styles.still, waveAt(day * 2 + at))}>
              <span {...stylex.props(styles.at)}>
                <Words w={34} />
              </span>
              <span {...stylex.props(styles.mark)}>
                <Bone w={18} h={18} round />
              </span>
              <span {...stylex.props(styles.what)}>
                <Words w={62} />
              </span>
              <span {...stylex.props(styles.claim)}>
                <Words w={[156, 124, 172][(day + at) % 3]!} />
                <Words w={72} h={8} xstyle={styles.question} />
              </span>
              <span {...stylex.props(styles.says)}>
                <Words w={[188, 96, 144][(day + at) % 3]!} h={9} />
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
