import * as stylex from '@stylexjs/stylex'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiQuery, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { useWhen } from '../batch/when.ts'
import { changeLines, changeTitle } from './changes.ts'
import * as m from '#messages'

// Every change of the round's settings since it was made, latest first.

const styles = stylex.create({
  row: {
    display: 'grid',
    gridTemplateColumns: {
      default: '128px minmax(0, 1fr) minmax(72px, auto)',
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    columnGap: { default: 18, [breakpoints.phone]: 10 },
    paddingBlock: { default: 14, [breakpoints.phone]: 12 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '22px',
  },
  when: {
    gridColumnStart: { default: 1, [breakpoints.phone]: 2 },
    gridRowStart: 1,
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  said: {
    gridColumnStart: { default: 2, [breakpoints.phone]: 1 },
    gridColumnEnd: { default: 'auto', [breakpoints.phone]: 'span 1' },
    gridRowStart: 1,
    minWidth: 0,
  },
  what: { fontWeight: 600 },
  line: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 12,
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
  change: { display: 'inline-flex', flexWrap: 'wrap', columnGap: 7 },
  was: { color: tokens.mutedForeground },
  arrow: { color: tokens.mutedForeground },
  is: { color: tokens.foreground },
  who: {
    gridColumnStart: { default: 3, [breakpoints.phone]: 1 },
    gridColumnEnd: { default: 'auto', [breakpoints.phone]: 'span 2' },
    gridRowStart: { default: 1, [breakpoints.phone]: 2 },
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    textAlign: { default: 'end', [breakpoints.phone]: 'start' },
    color: tokens.mutedForeground,
  },
  more: { display: 'flex', justifyContent: 'center', paddingBlockStart: 14 },
  bones: { display: 'flex', flexDirection: 'column', gap: 26, paddingBlockStart: 14 },
})

export function ChangesPanel({ batchId }: { batchId: string }) {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const run = useRunApi()
  const failures = useLoadFailure()
  const locale = useLocale()
  const { moment } = useWhen()
  const params = { batchId }
  const changes = useInfiniteQuery({
    queryKey: query.assessment.listBatchChanges.key({ params, query: {} }),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      run(
        api.assessment.listBatchChanges({
          params,
          query: pageParam === null ? {} : { cursor: pageParam },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
  })
  const rows = changes.data?.pages.flatMap(({ items }) => items) ?? []
  return (
    <AsyncSection
      pending={changes.isPending}
      error={changes.isError && rows.length === 0 ? failures.of(changes.error) : null}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void changes.refetch()}
      skeleton={
        <div {...stylex.props(styles.bones)}>
          {[62, 48, 70, 40].map((wide) => (
            <Skeleton key={wide} height={16} width={`${wide}%`} />
          ))}
        </div>
      }
    >
      {rows.map((change) => (
        <div
          key={change.id}
          data-testid="settings-change"
          data-act={change.act}
          {...stylex.props(styles.row)}
        >
          <time dateTime={change.at} {...stylex.props(styles.when)}>
            {moment(Date.parse(change.at))}
          </time>
          <div {...stylex.props(styles.said)}>
            <span {...stylex.props(styles.what)}>{changeTitle(change)}</span>
            {changeLines(change, locale).map((line, at) => (
              <span key={at} {...stylex.props(styles.line)}>
                {line.name}
                {line.to !== undefined && (
                  <span {...stylex.props(styles.change)}>
                    {line.from !== undefined && (
                      <span {...stylex.props(styles.was)}>{line.from}</span>
                    )}
                    <span aria-hidden {...stylex.props(styles.arrow)}>
                      →
                    </span>
                    <span {...stylex.props(styles.is)}>{line.to}</span>
                  </span>
                )}
              </span>
            ))}
            {change.reason !== null && (
              <span {...stylex.props(styles.line)}>
                {m.settings_changeWhy({ reason: change.reason })}
              </span>
            )}
          </div>
          <span {...stylex.props(styles.who)}>{change.actorName ?? m.settings_changeNobody()}</span>
        </div>
      ))}
      {changes.hasNextPage && (
        <div {...stylex.props(styles.more)}>
          <Button
            variant="ghost"
            size="sm"
            disabled={changes.isFetchingNextPage}
            onClick={() => void changes.fetchNextPage()}
          >
            {m.settings_changeMore()}
          </Button>
        </div>
      )}
    </AsyncSection>
  )
}
