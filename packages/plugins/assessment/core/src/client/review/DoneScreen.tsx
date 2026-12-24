import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { DoneMark, Stagger } from '@qualy/ui/reveal'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { usePageNavigate } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { type RunScope, writeRunScope } from './model.ts'
import { useReviewQueueQuery } from './queue.ts'
import type { SessionEntry } from './sitting.ts'

// The end of a sitting: what it settled, and how it went.

const styles = stylex.create({
  keysSpacer: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  doneScreen: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    alignItems: 'center',
    justifyContent: 'center',
    overflowY: 'auto',
    padding: 24,
  },
  doneStack: {
    display: 'flex',
    width: '100%',
    maxWidth: '36rem',
    flexDirection: 'column',
    gap: 20,
  },
  doneHead: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
  },
  doneMark: {
    width: 48,
    height: 48,
    flexShrink: 0,
  },
  doneTitle: {
    fontSize: 20,
    fontWeight: 600,
    letterSpacing: '-0.025em',
  },
  doneStats: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: 24,
    borderBlockWidth: 1,
    borderBlockStyle: 'solid',
    borderBlockColor: tokens.border,
    paddingBlock: 16,
  },
  doneActions: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
  },
  doneLeft: {
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  doneStat: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  },
  doneStatLabel: {
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  doneStatValue: {
    fontSize: 18,
    lineHeight: 1,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
})

/** the run is over: what was decided, and where to go next (1g) */
export function DoneScreen({
  batchId,
  onBack,
  log,
  startedAt,
  exclude,
  filters,
}: {
  batchId: string
  /** back to the queue as it was left */
  onBack: () => void
  log: readonly SessionEntry[]
  startedAt: number
  exclude: readonly string[]
  filters: RunScope['filters'] | undefined
}) {
  const navigate = usePageNavigate()
  const nextQueue = useQuery({
    ...useReviewQueueQuery(batchId, {
      ...filters,
      view: 'item',
      groupOrder: 'largest',
      limit: '1',
      exclude,
    }),
    refetchInterval: 30_000,
  })
  const confirmed = log.filter((entry) => entry.status === 'sent')
  const unconfirmed = log.filter((entry) => entry.status === 'waiting').length
  const counts = {
    approve: confirmed.filter((entry) => entry.decision === 'approve').length,
    reject: confirmed.filter((entry) => entry.decision === 'reject').length,
    escalate: confirmed.filter((entry) => entry.decision === 'escalate').length,
  }
  const spent = Math.max(0, Math.round((Date.now() - startedAt) / 1000))
  const spentLabel = `${Math.floor(spent / 60)}:${String(spent % 60).padStart(2, '0')}`
  const next = nextQueue.data?.groups[0] ?? null

  return (
    <div
      // the run is finished, and this many were handled in it
      data-testid="run-done"
      data-handled={String(confirmed.length)}
      data-unconfirmed={String(unconfirmed)}
      {...stylex.props(styles.doneScreen)}
    >
      <Stagger className={stylex.props(styles.doneStack).className} step={0.08}>
        <div {...stylex.props(styles.doneHead)}>
          <DoneMark className={stylex.props(styles.doneMark).className} />
          <h2 {...stylex.props(styles.doneTitle)}>
            {unconfirmed > 0
              ? m.review_doneUnconfirmed({ count: unconfirmed })
              : confirmed.length > 0
                ? m.review_doneTitle({ count: confirmed.length })
                : m.review_doneNone()}
          </h2>
        </div>
        <div {...stylex.props(styles.doneStats)}>
          <DoneStat label={m.review_approve()} value={counts.approve} />
          <DoneStat label={m.review_reject()} value={counts.reject} />
          <DoneStat label={m.review_escalate()} value={counts.escalate} />
          <span {...stylex.props(styles.keysSpacer)} />
          <DoneStat label={m.review_doneSpent()} value={spentLabel} />
        </div>
        <div {...stylex.props(styles.doneActions)}>
          {next !== null && (
            <Button
              data-testid="review-next-run"
              onClick={() =>
                navigate('assessment/review-instance', {
                  params: { batchId, instanceId: next.firstInstanceId },
                  search: { run: writeRunScope({ kind: 'item', itemId: next.key, filters }) },
                })
              }
            >
              {m.review_doneNext({ title: next.name, count: next.count })}
            </Button>
          )}
          <Button variant="outline" onClick={onBack}>
            {m.review_doneBack()}
          </Button>
          <span {...stylex.props(styles.keysSpacer)} />
          <p
            data-testid="review-done-left"
            data-count={nextQueue.data?.filteredTotal}
            {...stylex.props(styles.doneLeft)}
          >
            {m.review_doneLeft({ count: nextQueue.data?.filteredTotal ?? 0 })}
          </p>
        </div>
      </Stagger>
    </div>
  )
}

function DoneStat({ label, value }: { label: string; value: number | string }) {
  return (
    <span {...stylex.props(styles.doneStat)}>
      <span {...stylex.props(styles.doneStatLabel)}>{label}</span>
      <span {...stylex.props(styles.doneStatValue)}>{value}</span>
    </span>
  )
}
