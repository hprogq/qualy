import * as stylex from '@stylexjs/stylex'
import { AsyncSection } from '@qualy/ui/admin'
import { liveStateOf } from '@qualy/ui/live-mark'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { formatPlatformFailure as formatError, isApiErrorCode } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import type { ApiResult } from '@qualy/web-runtime/api'
import { assessmentApi } from '../../api.ts'
import { StandingNotice } from '../../entry/workspace/StandingNotice.tsx'
import { useBatchLive } from '../../live.ts'
import { ResultLedger } from '../ResultLedger.tsx'
import { ResultUnavailable } from '../ResultUnavailable.tsx'

const styles = stylex.create({
  // The account keeps its own reading measure - its outline, the gap and
  // the ledger at their widest, 1076, inside this padding - and a window
  // wider than that stands it in the middle of the room beside the column,
  // rather than against the column with all that is left over on the far
  // side. Whatever stands in for it while it loads keeps the same measure.
  ledger: {
    display: 'flex',
    width: '100%',
    maxWidth: 1132,
    marginInline: 'auto',
    flexDirection: 'column',
    gap: 12,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    paddingTop: { default: 24, [breakpoints.phone]: 16 },
    paddingBottom: 32,
  },
  // the account's own shape: the total band with its bar, then a line per
  // score group - which is what lands a moment later
  skBand: {
    display: 'flex',
    alignItems: 'center',
    gap: 20,
    borderRadius: tokens.radiusLg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    paddingInline: 20,
    paddingBlock: 18,
  },
  skTotal: { display: 'flex', flexShrink: 0, flexDirection: 'column', gap: 8 },
  skBars: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 10 },
  skGroups: { display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 16 },
  skGroupRow: {
    display: 'grid',
    alignItems: 'center',
    gap: 12,
    gridTemplateColumns: 'minmax(0, 1fr) 4rem',
  },
  skBone: { height: 13, borderRadius: 4 },
})

/** one read of the account, as the query says it stands */
interface AccountRead<T> {
  readonly data: T | undefined
  readonly error: unknown
  readonly isPending: boolean
  readonly isFetching: boolean
  readonly refetch: () => unknown
}

/** what somebody's claims came to: the ledger, or why there is none */
export function AccountScore({
  result,
  items,
  entries,
  claimsOpen,
  waiting,
  closed,
  line,
  onFollow,
  onItem,
}: {
  result: AccountRead<ApiResult<typeof assessmentApi, 'assessment', 'getParticipantResult'>>
  items: AccountRead<ApiResult<typeof assessmentApi, 'assessment', 'listItems'>>
  entries: AccountRead<ApiResult<typeof assessmentApi, 'assessment', 'listParticipantEntries'>>
  /** undefined while it is not known whether this reader opens the claims */
  claimsOpen: boolean | undefined
  /** the person themselves are still on their way */
  waiting: boolean
  /** why the account does not move any more; null while it does */
  closed: 'archived' | 'excluded' | null
  line: ReturnType<typeof useBatchLive>
  onFollow: (entryId: string, itemId: string | null) => void
  onItem: (itemId: string) => void
}) {
  const claims = entries.data?.entries ?? []
  // The arithmetic behind the account is out of reach, and nothing was read
  // before it went: no figure on this half would be true, so the ledger is
  // not drawn at all - only why, and asking again where asking can help.
  const unreadable =
    result.data === undefined &&
    result.error !== null &&
    (isApiErrorCode(result.error, 'ASSESSMENT_SCORING_UNAVAILABLE') ||
      isApiErrorCode(result.error, 'ASSESSMENT_SCORING_ACCOUNT_TOO_LARGE'))
  // a reader who opens no claims is not waiting for any
  const claimsPending = claimsOpen !== false && entries.isPending
  return (
    <div {...stylex.props(styles.ledger)}>
      {unreadable ? (
        <ResultUnavailable
          error={result.error}
          retrying={result.isFetching}
          onRetry={() => void result.refetch()}
        />
      ) : (
        <AsyncSection
          pending={result.isPending || items.isPending || claimsPending || waiting}
          // a read that failed with nothing to show; one that failed
          // later keeps what it showed, and the account says it may
          // be behind
          error={
            [result, items, entries]
              .map((read) =>
                read.data === undefined && read.error !== null ? formatError(read.error) : null,
              )
              .find((said) => said !== null) ?? null
          }
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => {
            void result.refetch()
            void items.refetch()
            if (claimsOpen === true) void entries.refetch()
          }}
          skeleton={<ScoreSkeleton />}
        >
          {result.data !== undefined && (
            <>
              {result.error !== null && (
                <StandingNotice
                  error={result.error}
                  stale
                  retrying={result.isFetching}
                  onRetry={() => void result.refetch()}
                />
              )}
              <ResultLedger
                result={result.data}
                items={items.data?.items ?? []}
                entries={claims.map((one) => one.entry)}
                // somebody else's account, read by whoever runs the round
                reader="staff"
                // an archived round, or somebody taken off it, no longer moves
                closed={closed}
                // kept current while the line is open, by the rule the
                // claims half and the owner's own pages keep; a total
                // already said to be behind is not also live
                stream={result.error === null ? liveStateOf(line) : null}
                align="start"
                // a number leads back to the filing it came from, on
                // the question it was filed under; this is the reason
                // the two halves are one page
                {...(claimsOpen === true
                  ? {
                      onEntryOpen: (id: string) =>
                        onFollow(
                          id,
                          claims.find((one) => one.entry.id === id)?.entry.itemId ?? null,
                        ),
                      onItemOpen: onItem,
                    }
                  : {})}
              />
            </>
          )}
        </AsyncSection>
      )}
    </div>
  )
}

function ScoreSkeleton() {
  return (
    <div>
      <div {...stylex.props(styles.skBand)}>
        <span {...stylex.props(styles.skTotal)}>
          <Skeleton className={stylex.props(styles.skBone).className} width={64} />
          <Skeleton height={34} width={96} radius={6} />
        </span>
        <span {...stylex.props(styles.skBars)}>
          <Skeleton height={12} radius={9999} />
          <Skeleton className={stylex.props(styles.skBone).className} width="60%" />
        </span>
      </div>
      <div {...stylex.props(styles.skGroups)}>
        {['52%', '38%', '61%', '44%'].map((width, index) => (
          <div key={index} {...stylex.props(styles.skGroupRow)}>
            <Skeleton className={stylex.props(styles.skBone).className} width={width} />
            <Skeleton className={stylex.props(styles.skBone).className} />
          </div>
        ))}
      </div>
    </div>
  )
}
