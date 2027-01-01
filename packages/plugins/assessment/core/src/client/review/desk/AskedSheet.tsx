import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PaperclipIcon } from 'lucide-react'
import { PageLink, useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioFoot, FolioHead, FolioSheet } from '@qualy/ui/folio'
import { Pager } from '@qualy/ui/pager'
import { Strip, type StripPiece } from '@qualy/ui/strip'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OutlineRows } from '@qualy/ui/outline'
import { useList } from '@qualy/web-i18n'
import { useNow } from '../../batch/use-now.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { ClaimName } from '../../claims/ClaimName.tsx'
import { ClaimRing } from '../../claims/ClaimRing.tsx'
import { spanWord } from '../../claims/words.ts'
import { useTablePlace } from '@qualy/web-table/use-place'
import { FindField } from './FindField.tsx'
import { NothingHere } from './NothingHere.tsx'
import { ROWS } from './reads.ts'
import type { AskedDto, ReviewDesk } from './use-desk.ts'
import { useReviewWindow } from './window.ts'
import * as m from '#messages'

// What the reader has asked for and not been given, the soonest to run out
// first: whose it is, what was asked, and how long they still have.

const DAY = 86_400_000

const styles = stylex.create({
  legend: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
    marginBlockStart: 14,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
  },
  legendMark: { width: 7, height: 13, borderRadius: 1.5, backgroundColor: marks.due },
  strip: { marginBlockStart: 8 },
  ends: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 12,
    marginBlockStart: 4,
    marginBlockEnd: 16,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  row: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 78,
    alignItems: 'center',
    columnGap: 16,
    rowGap: 6,
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    paddingBlock: 12,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  who: { flexGrow: 0, flexShrink: 0, flexBasis: 132, minWidth: 0 },
  what: {
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    flexShrink: 1,
    flexBasis: { default: 220, [breakpoints.phone]: '40%' },
    minWidth: 0,
  },
  asks: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 220, [breakpoints.phone]: '100%' },
    minWidth: 0,
  },
  till: { flexShrink: 0, marginInlineStart: 'auto', textAlign: 'end' },
  main: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 600,
    color: 'inherit',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 4,
    outline: 'none',
    borderRadius: 4,
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  words: { display: 'block', textWrap: 'var(--q-tidy-wrap)', overflowWrap: 'anywhere' },
  small: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  soon: { color: tokens.warningForeground },
  take: { flexShrink: 0, marginInlineEnd: { default: -8, [breakpoints.phone]: 0 } },
  fill: { flexGrow: 1 },
})

/** where each deadline falls between now and the end of judging */
const deadlines = (
  asks: readonly AskedDto[],
  now: number,
  ends: number,
  pieces: number,
): readonly StripPiece[] => {
  const seats = new Set(
    asks.flatMap(({ dueAt }) =>
      dueAt === null
        ? []
        : [
            Math.min(
              pieces - 1,
              Math.max(0, Math.round(((Date.parse(dueAt) - now) / (ends - now)) * (pieces - 1))),
            ),
          ],
    ),
  )
  return Array.from({ length: pieces }, (_, at) =>
    seats.has(at) ? { tone: 'due', tall: true } : { tone: 'ahead' },
  )
}

export function DeadlineStrip({ work, pieces = 84 }: { work: ReviewDesk; pieces?: number }) {
  const now = useNow()
  const when = useWhen()
  const window = useReviewWindow(work.batch.id)
  const asks = work.asked.data?.items ?? []
  const last = Math.max(
    0,
    ...asks.flatMap(({ dueAt }) => (dueAt === null ? [] : [Date.parse(dueAt)])),
  )
  const closes = window.kind === 'closes' ? window.at : null
  const ends = Math.max(closes ?? 0, last)
  // a round that set no deadlines has none to draw
  if (last === 0 || ends <= now) return null
  return (
    <>
      <div {...stylex.props(styles.legend)}>
        <span aria-hidden {...stylex.props(styles.legendMark)} />
        {m.queue_askedDeadlines()}
      </div>
      <Strip pieces={deadlines(asks, now, ends, pieces)} xstyle={styles.strip} />
      <div {...stylex.props(styles.ends)}>
        <span>{m.deadline_today({ day: when.day(now) })}</span>
        <span>
          {closes === ends ? m.queue_judgingEnds({ at: when.until(ends) }) : when.until(ends)}
        </span>
      </div>
    </>
  )
}

export function AskedRows({
  work,
  onTakeBack,
}: {
  work: ReviewDesk
  onTakeBack: (ask: AskedDto) => void
}) {
  const now = useNow()
  const when = useWhen()
  const listed = useList()
  return (work.asked.data?.items ?? []).map((ask) => {
    const due = ask.dueAt === null ? null : Date.parse(ask.dueAt)
    const wanted = (kind: 'text' | 'file') =>
      ask.wants.filter((want) => want.kind === kind).map((want) => want.label)
    const wants = [
      wanted('file').length > 0 && m.queue_wantFiles({ what: listed(wanted('file')) }),
      wanted('text').length > 0 && m.queue_wantWords({ what: listed(wanted('text')) }),
    ].filter((one) => one !== false)
    return (
      <div key={ask.requestId} data-testid="asked-row" {...stylex.props(styles.row)}>
        <ClaimRing state="todo" course={null} size={24} />
        <span {...stylex.props(styles.who)}>
          <PageLink
            page="assessment/review-instance"
            params={{ batchId: work.batch.id, instanceId: ask.instanceId }}
            {...stylex.props(styles.main)}
          >
            {ask.participantName}
          </PageLink>
          <span {...stylex.props(styles.small)}>{ask.unitName}</span>
        </span>
        <span {...stylex.props(styles.what)}>
          <ClaimName name={ask.name} question={ask.itemTitle} />
          <span {...stylex.props(styles.small)}>{ask.itemTitle}</span>
        </span>
        <span {...stylex.props(styles.asks)}>
          <span {...stylex.props(styles.words)}>{ask.instructions}</span>
          {wants.map((want) => (
            <span key={want} {...stylex.props(styles.small)}>
              {want}
            </span>
          ))}
        </span>
        <span {...stylex.props(styles.till)}>
          {due === null ? (
            <>
              <span {...stylex.props(styles.main)}>
                {m.queue_waitedFor({ span: spanWord(now - Date.parse(ask.requestedAt)) })}
              </span>
              <span {...stylex.props(styles.small)}>
                {m.queue_askedAt({ at: when.moment(Date.parse(ask.requestedAt)) })}
              </span>
            </>
          ) : (
            <>
              <span {...stylex.props(styles.main, due - now < DAY && styles.soon)}>
                {due <= now ? m.queue_overdue() : m.queue_left({ span: spanWord(due - now) })}
              </span>
              <span {...stylex.props(styles.small)}>{m.deadline_at({ at: when.until(due) })}</span>
            </>
          )}
        </span>
        <Button
          variant="ghost"
          onClick={() => onTakeBack(ask)}
          className={stylex.props(styles.take).className}
        >
          {m.queue_takeBack()}
        </Button>
      </div>
    )
  })
}

export function AskedList({
  work,
  onTakeBack,
}: {
  work: ReviewDesk
  onTakeBack: (ask: AskedDto) => void
}) {
  const failures = useLoadFailure()
  const { asked, place } = work
  const sought = place.table.search.trim() !== ''
  return (
    <AsyncSection
      pending={asked.isPending && !asked.isError}
      error={asked.isError && asked.data === undefined ? failures.of(asked.error) : null}
      retrying={asked.isFetching}
      headingLevel={2}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void asked.refetch()}
      xstyle={styles.fill}
      skeleton={<OutlineRows lead="ring" />}
    >
      <AskedRows work={work} onTakeBack={onTakeBack} />
      {asked.data?.items.length === 0 && (
        <NothingHere
          state={sought ? 'narrowed' : 'none'}
          icon={PaperclipIcon}
          title={(sought ? m.queue_noMatch : m.queue_askedNone)()}
          says={(sought ? m.queue_noMatchFind : m.queue_askedNoneSays)()}
        />
      )}
    </AsyncSection>
  )
}

export function AskedPages({ work }: { work: ReviewDesk }): ReactNode {
  const moves = useTablePlace()
  const page = work.asked.data
  if (page === undefined || page.total <= ROWS) return null
  return (
    <FolioFoot label={m.queue_askedPages()}>
      <Pager
        page={page.page}
        pageSize={ROWS}
        total={page.total}
        label={m.queue_askedPages()}
        summary={m.queue_shown({
          from: (page.page - 1) * ROWS + 1,
          to: Math.min(page.total, page.page * ROWS),
          total: page.total,
        })}
        onPage={(next) => moves.go({ page: next })}
      />
    </FolioFoot>
  )
}

export function AskedSheet({
  work,
  onTakeBack,
}: {
  work: ReviewDesk
  onTakeBack: (ask: AskedDto) => void
}) {
  const moves = useTablePlace()
  return (
    <FolioSheet label={m.queue_asked()}>
      <FolioHead
        page={m.review_tab()}
        title={m.queue_asked()}
        contentsLabel={m.queue_contents()}
        ruled
        tools={
          <FindField
            label={m.queue_findAsked()}
            placeholder={m.queue_findHint()}
            sought={work.place.table.search}
            onSeek={(search) => moves.go({ search })}
          />
        }
      >
        <DeadlineStrip work={work} />
      </FolioHead>
      <FolioBody data-testid="desk-body">
        <AskedList work={work} onTakeBack={onTakeBack} />
      </FolioBody>
      <AskedPages work={work} />
    </FolioSheet>
  )
}
