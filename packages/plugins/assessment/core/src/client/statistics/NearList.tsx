import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { XIcon } from 'lucide-react'
import { PageLink, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Pager } from '@qualy/ui/pager'
import { Sheet, SheetContent, SheetTitle } from '@qualy/ui/sheet'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { amountOf } from '../../statistics/figures.ts'
import { assessmentApi } from '../api.ts'
import { apart, score } from './format.ts'
import { quotaRead } from './reads.ts'
import type { StatisticsAt } from './use-place.ts'
import * as m from '#messages'

// Who stands close to the line, over the page: the highest first, with the
// line itself drawn between the last who reaches it and the first who does
// not. For somebody who opens accounts each name leads to theirs.

const styles = stylex.create({
  panel: {
    display: 'flex',
    width: { default: 'min(520px, 100%)', [breakpoints.phone]: '100%' },
    maxWidth: 'none',
    flexBasis: { default: 'min(520px, 100%)', [breakpoints.phone]: '100%' },
    flexDirection: 'column',
    gap: 0,
    padding: 0,
  },
  head: {
    flexShrink: 0,
    paddingBlock: '18px 14px',
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  named: { display: 'flex', alignItems: 'center' },
  title: {
    margin: 0,
    fontSize: 20,
    lineHeight: '28px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  shut: { marginInlineStart: 'auto', marginInlineEnd: -8 },
  glyph: { width: 17, height: 17 },
  says: { margin: 0, marginBlockStart: 2, fontSize: 13, color: tokens.mutedForeground },
  body: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingBlockEnd: 24,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
  },
  row: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) 92px 92px',
      [breakpoints.phone]: 'minmax(0, 1fr) 72px 72px',
    },
    alignItems: 'center',
    columnGap: 14,
  },
  heads: {
    position: 'sticky',
    top: 0,
    paddingBlock: '12px 8px',
    fontSize: 13,
    color: tokens.mutedForeground,
    backgroundColor: tokens.background,
  },
  list: { margin: 0, padding: 0, listStyle: 'none' },
  person: {
    minHeight: { default: 42, [breakpoints.phone]: 54 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  // the line stands under the last who reaches it
  last: { borderBlockEndWidth: 1.5, borderBlockEndColor: tokens.foreground },
  who: {
    display: 'flex',
    minWidth: 0,
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
    alignItems: { default: 'baseline', [breakpoints.phone]: 'flex-start' },
    columnGap: 10,
  },
  name: { flexShrink: 0, fontWeight: 500 },
  link: {
    color: tokens.foreground,
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 4,
  },
  unit: {
    minWidth: 0,
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  end: { textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
  total: { fontWeight: 500 },
  under: { color: tokens.mutedForeground },
  foot: {
    display: 'flex',
    flexShrink: 0,
    paddingBlock: 10,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  bones: { display: 'flex', flexDirection: 'column', gap: 12, paddingBlock: 14 },
})

export function NearList({
  open,
  batchId,
  at,
  opens,
  onClose,
}: {
  open: boolean
  batchId: string
  at: StatisticsAt
  /** the reader opens accounts in the round */
  opens: boolean
  onClose: () => void
}) {
  const query = useApiQuery(assessmentApi).assessment
  const failures = useLoadFailure()
  const [page, setPage] = useState(1)
  const read = quotaRead(batchId, at)
  const near = useQuery({
    ...query.listPeopleNearLine.queryOptions({
      ...read,
      query: { ...read.query, within: amountOf(at.within), page: String(page) },
    }),
    enabled: open,
    placeholderData: (before) => before,
  })
  const { data } = near
  const cut = data?.cut ?? null
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        restfulFocus
        data-testid="near-list"
        xstyle={styles.panel}
      >
        <header {...stylex.props(styles.head)}>
          <div {...stylex.props(styles.named)}>
            <SheetTitle className={stylex.props(styles.title).className}>
              {m.statistics_nearTitle()}
            </SheetTitle>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={commonMessages.action_close()}
              onClick={onClose}
              className={stylex.props(styles.shut).className}
            >
              <XIcon aria-hidden {...stylex.props(styles.glyph)} />
            </Button>
          </div>
          {data !== undefined && cut !== null && (
            <p {...stylex.props(styles.says)}>
              {m.statistics_nearSays({
                cut: score(cut),
                within: score(at.within),
                count: data.total,
              })}
            </p>
          )}
        </header>
        <div {...stylex.props(styles.body)}>
          <AsyncSection
            pending={near.isPending && !near.isError}
            error={near.isError && data === undefined ? failures.of(near.error) : null}
            retrying={near.isFetching}
            headingLevel={3}
            loadingLabel={commonMessages.state_loading()}
            retryLabel={commonMessages.action_retry()}
            onRetry={() => void near.refetch()}
            skeleton={
              <div {...stylex.props(styles.bones)}>
                {Array.from({ length: 10 }, (_, index) => (
                  <Skeleton key={index} height={28} radius={6} />
                ))}
              </div>
            }
          >
            {data !== undefined && cut !== null && (
              <>
                <div aria-hidden {...stylex.props(styles.row, styles.heads)}>
                  <span>{m.statistics_person()}</span>
                  <span {...stylex.props(styles.end)}>{m.statistics_total()}</span>
                  <span {...stylex.props(styles.end)}>{m.statistics_fromLine()}</span>
                </div>
                <ul aria-label={m.statistics_nearTitle()} {...stylex.props(styles.list)}>
                  {data.items.map(({ participantId, name, unitName, total }, index) => {
                    const next = data.items[index + 1]
                    return (
                      <li
                        key={participantId}
                        {...stylex.props(
                          styles.row,
                          styles.person,
                          total >= cut && next !== undefined && next.total < cut && styles.last,
                        )}
                      >
                        <span {...stylex.props(styles.who)}>
                          {opens ? (
                            <PageLink
                              page="assessment/batch-results"
                              params={{ batchId }}
                              search={{ participant: participantId }}
                              {...stylex.props(styles.name, styles.link)}
                            >
                              {name}
                            </PageLink>
                          ) : (
                            <span {...stylex.props(styles.name)}>{name}</span>
                          )}
                          {unitName !== null && (
                            <span title={unitName} {...stylex.props(styles.unit)}>
                              {unitName}
                            </span>
                          )}
                        </span>
                        <span {...stylex.props(styles.end, styles.total)}>{score(total)}</span>
                        <span {...stylex.props(styles.end, total < cut && styles.under)}>
                          {apart(total - cut)}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </AsyncSection>
        </div>
        {data !== undefined && data.total > data.pageSize && (
          <footer {...stylex.props(styles.foot)}>
            <Pager
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              label={m.statistics_nearTitle()}
              summary={m.statistics_peopleMany({ count: data.total })}
              onPage={setPage}
            />
          </footer>
        )}
      </SheetContent>
    </Sheet>
  )
}
