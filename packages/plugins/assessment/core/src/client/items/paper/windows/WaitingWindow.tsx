import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowUpRightIcon } from 'lucide-react'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { PageLink, useApiQuery, useLoadFailure, usePageAvailable } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Pager } from '@qualy/ui/pager'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { UnitPath } from '@qualy/ui/unit-path'
import { assessmentApi } from '../../../api.ts'
import type { ReviewGap } from '../../../batch/admin-alert-reads.ts'
import type { PaperWork } from '../use-paper.ts'
import * as m from '#messages'

// Where claims are out for review and nobody is there to look at them: the
// unit, whom it lacks, why whoever there is cannot do it, and how many wait.

const styles = stylex.create({
  rows: { margin: 0, padding: 0, listStyle: 'none' },
  row: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(8rem, 1.2fr) minmax(0, 1fr) auto',
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    alignItems: 'center',
    columnGap: 16,
    rowGap: 2,
    minHeight: 46,
    paddingBlock: 9,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '21px',
  },
  unit: { display: 'flex', minWidth: 0, flexDirection: 'column' },
  nowhere: { color: tokens.mutedForeground },
  why: { fontSize: 13, color: tokens.mutedForeground },
  roles: {
    minWidth: 0,
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
    gridColumn: { default: null, [breakpoints.phone]: '1 / -1' },
    gridRow: { default: null, [breakpoints.phone]: 2 },
  },
  count: { textAlign: 'end', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  glyph: { width: 15, height: 15 },
})

/** where a unit stands, without the root every unit has in common */
const placeOf = (gap: ReviewGap): readonly string[] => {
  const path = gap.unitPath ?? []
  return path.length > 1
    ? path.slice(1)
    : path.length === 1
      ? path
      : gap.nodeName === null
        ? []
        : [gap.nodeName]
}

export function WaitingWindow({
  open,
  work,
  onClose,
}: {
  open: boolean
  work: PaperWork
  onClose: () => void
}) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const listed = useList()
  const mayAppoint = usePageAvailable('assessment/batch-access')
  const [page, setPage] = useState(1)
  const { batchId, alerts } = work
  const further = useQuery({
    ...query.assessment.reviewAlerts.queryOptions({
      params: { batchId },
      query: { groupPage: String(page) },
    }),
    enabled: open && page > 1,
  })
  const read = page === 1 ? alerts : further.data
  const { groupTotal = 0, pageSize = 20, waiting = 0, units = 0 } = alerts?.blocked ?? {}
  return (
    <FormDialog
      open={open}
      size="large"
      title={m.items_stuckSummary({ waiting, units })}
      description={m.items_stuckHint()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_close()}
          </Button>
          {mayAppoint && (
            <Button asChild>
              <PageLink
                page="assessment/batch-access"
                params={{ batchId }}
                search={{ tab: 'duties', state: 'vacant' }}
                target="_blank"
                rel="noreferrer"
              >
                {m.paper_toAccess()}
                <ArrowUpRightIcon aria-hidden {...stylex.props(styles.glyph)} />
              </PageLink>
            </Button>
          )}
        </>
      }
    >
      <AsyncSection
        pending={page > 1 && further.isPending}
        error={page > 1 && further.data === undefined ? failures.subject(further) : null}
        retrying={further.isFetching}
        onRetry={() => void further.refetch()}
        retryLabel={commonMessages.action_retry()}
        loadingLabel={commonMessages.state_loading()}
      >
        <ul {...stylex.props(styles.rows)}>
          {(read?.groups ?? []).map((gap) => {
            const place = placeOf(gap)
            return (
              <li
                key={`${gap.nodeId ?? ''}:${gap.roleNames.join()}:${gap.reason}`}
                data-testid="waiting-unit"
                {...stylex.props(styles.row)}
              >
                <span {...stylex.props(styles.unit)}>
                  {place.length === 0 ? (
                    <span {...stylex.props(styles.nowhere)}>{m.items_stuckNowhere()}</span>
                  ) : (
                    <UnitPath steps={place} emphasis="last" />
                  )}
                  {gap.reason !== 'no-assignee' && (
                    <span {...stylex.props(styles.why)}>
                      {(gap.reason === 'panel-seat-unfilled'
                        ? m.items_stuckSeat
                        : m.items_stuckConflict)()}
                    </span>
                  )}
                </span>
                <span {...stylex.props(styles.roles)}>{listed(gap.roleNames)}</span>
                <span {...stylex.props(styles.count)}>
                  {m.items_stuckCount({ count: gap.waiting })}
                </span>
              </li>
            )
          })}
        </ul>
      </AsyncSection>
      {groupTotal > pageSize && (
        <Pager
          compact
          label={m.items_stuckShow()}
          page={page}
          pageSize={pageSize}
          total={groupTotal}
          disabled={further.isFetching}
          onPage={setPage}
        />
      )}
    </FormDialog>
  )
}
