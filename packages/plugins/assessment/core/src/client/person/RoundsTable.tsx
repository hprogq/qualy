import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { HandLine } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { usePageHref, usePageNavigate } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useWhen } from '@qualy/web-runtime/when'
import { PlainTable } from '@qualy/web-table/plain-table'
import { WaitingPlain } from '@qualy/web-table/waiting'
import type { assessmentApi } from '../api.ts'
import { StatusBadge } from '../batch/StatusBadge.tsx'
import { membershipWords } from './membership-words.ts'
import * as m from '#messages'

// The rounds one person takes part in, a line to each, the latest first: as a
// side of them where they are administered, and under their own account.

export type Membership = ApiResult<
  typeof assessmentApi,
  'assessment',
  'listMyBatches'
>['items'][number]

const styles = stylex.create({
  round: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 10 },
  name: { fontWeight: 600 },
  cut: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  soft: { color: tokens.surfaceMutedForeground },
  bad: { color: tokens.warningForeground },
})

const columnsOf = (phases: boolean) => [
  { key: 'round', name: m.person_batchColumn() },
  ...(phases ? [{ key: 'phase', name: m.person_phaseColumn(), width: 170 }] : []),
  { key: 'unit', name: m.person_anchorColumn(), width: 190 },
  { key: 'state', name: m.person_membershipColumn(), width: 92 },
  { key: 'at', name: m.person_includedColumn(), width: 156 },
]

/** with the phase of each, there is a column more */
const leastOf = (phases: boolean) => (phases ? 800 : 640)

export function RoundsOutline({ phases = false }: { phases?: boolean }) {
  return <WaitingPlain columns={columnsOf(phases)} width={leastOf(phases)} />
}

/** the day they joined, on the calendar of the round they joined */
function JoinedOn({ at, zone }: { at: string; zone: string }) {
  return useWhen(zone).day(Date.parse(at))
}

export function RoundsTable({
  rows,
  phases = false,
  stale = false,
}: {
  rows: readonly Membership[]
  /** there is room for the phase each of them is in */
  phases?: boolean
  /** they are of the page before, while the next is on its way */
  stale?: boolean
}) {
  const navigate = usePageNavigate()
  // a line leads into the round only for a reader who may open rounds
  const reachable = usePageHref('assessment/batch', { params: { batchId: '0' } }) !== undefined
  const open = ({ batch }: Membership) =>
    navigate('assessment/batch', { params: { batchId: batch.id } })
  const unit = ({ membership }: Membership) => membership.anchorNodeName ?? m.person_anchorGone()
  return (
    <>
      <AtWidth from={768}>
        <PlainTable
          label={m.person_batchesTab()}
          width={leastOf(phases)}
          rows={rows}
          rowKey={({ batch }) => batch.id}
          stale={stale}
          onOpen={reachable ? open : undefined}
          columns={columnsOf(phases)}
          cell={(row, column) => {
            const { batch, membership } = row
            switch (column) {
              case 'round':
                return (
                  <span {...stylex.props(styles.round)}>
                    <span title={batch.name} {...stylex.props(styles.cut, styles.name)}>
                      {batch.name}
                    </span>
                    <StatusBadge status={batch.status} currentPhaseId={batch.currentPhaseId} />
                  </span>
                )
              case 'phase':
                return <span {...stylex.props(styles.soft)}>{batch.currentPhaseName}</span>
              case 'unit':
                return <span {...stylex.props(styles.soft)}>{unit(row)}</span>
              case 'state':
                return (
                  <span
                    {...stylex.props(membership.status === 'excluded' ? styles.bad : styles.soft)}
                  >
                    {membershipWords(membership.status)}
                  </span>
                )
              default:
                return (
                  <span {...stylex.props(styles.soft)}>
                    <JoinedOn at={membership.includedAt} zone={batch.timezone} />
                  </span>
                )
            }
          }}
        />
      </AtWidth>
      <AtWidth below={768}>
        {rows.map((row) => (
          <HandLine
            key={row.batch.id}
            data-row={row.batch.id}
            name={row.batch.name}
            under={(phases ? row.batch.currentPhaseName : null) ?? unit(row)}
            end={
              row.membership.status === 'excluded' ? (
                membershipWords(row.membership.status)
              ) : (
                <StatusBadge status={row.batch.status} currentPhaseId={row.batch.currentPhaseId} />
              )
            }
            onOpen={reachable ? () => open(row) : undefined}
          />
        ))}
      </AtWidth>
    </>
  )
}
