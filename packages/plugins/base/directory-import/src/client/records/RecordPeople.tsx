import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioBody, FolioNote, HandLine } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure, useObjectVisit } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { ListFoot } from '@qualy/web-table/list-foot'
import { PlainTable } from '@qualy/web-table/plain-table'
import { WaitingPlain } from '@qualy/web-table/waiting'
import { directoryApi } from '../api.ts'
import * as m from '#messages'

const ROWS = 50

type Row = ApiResult<typeof directoryApi, 'directory', 'listUserImportRows'>['items'][number]

const STANDING: Record<Row['standing'], () => string> = {
  active: m.record_standingActive,
  disabled: m.record_standingDisabled,
  deleted: m.record_standingDeleted,
  missing: m.record_standingMissing,
}

const styles = stylex.create({
  who: { display: 'flex', minWidth: 0, alignItems: 'baseline', gap: 9 },
  name: { flexShrink: 0, fontWeight: 600 },
  cut: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  quiet: { color: tokens.mutedForeground },
  soft: { color: tokens.surfaceMutedForeground },
})

/** the rows of the file, each with what it made and what has become of them */
export function RecordPeople({ importId, hidden }: { importId: string; hidden: number }) {
  const query = useApiQuery(directoryApi)
  const failures = useLoadFailure()
  const visit = useObjectVisit()
  const number = useTerm(authTerms.businessNumber)
  const [page, setPage] = useState(1)
  const read = useQuery({
    ...query.directory.listUserImportRows.queryOptions({
      params: { importId },
      query: { page: String(page), limit: String(ROWS) },
    }),
    placeholderData: (before) => before,
  })
  const rows = read.data?.items ?? []
  const total = read.data?.total ?? 0
  const open = ({ userId, standing }: Row) =>
    userId === null || standing === 'deleted' || standing === 'missing'
      ? undefined
      : visit({ type: 'auth.user', id: userId })
  const made = ({ disposition }: Row) =>
    disposition === 'created' ? m.record_created() : m.record_existing()
  const columns = [
    { key: 'row', name: m.record_columnRow(), width: 66, figure: true },
    { key: 'name', name: m.rec_person(), width: 220 },
    { key: 'unit', name: m.rec_unit() },
    { key: 'made', name: m.record_columnOutcome(), width: 92 },
    { key: 'now', name: m.record_columnStanding(), width: 96 },
  ]
  return (
    <>
      <FolioBody data-testid="import-people">
        {hidden > 0 && <FolioNote>{m.record_hiddenRows({ count: hidden })}</FolioNote>}
        <AsyncSection
          pending={read.isPending}
          error={read.isError && read.data === undefined ? failures.of(read.error) : null}
          retrying={read.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void read.refetch()}
          skeleton={<WaitingPlain columns={columns} width={700} />}
        >
          <AtWidth from={768}>
            <PlainTable
              label={m.rec_people()}
              width={700}
              rows={rows}
              rowKey={({ sourceRowNo }) => String(sourceRowNo)}
              stale={read.isPlaceholderData}
              onOpen={(row) => open(row)?.()}
              columns={columns}
              cell={(row, column) => {
                switch (column) {
                  case 'row':
                    return <span {...stylex.props(styles.quiet)}>{row.sourceRowNo}</span>
                  case 'name':
                    return (
                      <span {...stylex.props(styles.who)}>
                        <span {...stylex.props(styles.name)}>{row.displayName}</span>
                        <span title={number} {...stylex.props(styles.cut, styles.quiet)}>
                          {row.businessNo}
                        </span>
                      </span>
                    )
                  case 'unit':
                    return (
                      <span title={row.orgPath} {...stylex.props(styles.soft)}>
                        {row.orgPath.split(' / ').at(-1)}
                      </span>
                    )
                  case 'made':
                    return <span {...stylex.props(styles.soft)}>{made(row)}</span>
                  default:
                    return (
                      <span
                        {...stylex.props(row.standing === 'active' ? styles.soft : styles.quiet)}
                      >
                        {STANDING[row.standing]()}
                      </span>
                    )
                }
              }}
            />
          </AtWidth>
          <AtWidth below={768}>
            {rows.map((row) => (
              <HandLine
                key={row.sourceRowNo}
                name={row.displayName}
                beside={row.businessNo}
                under={row.orgPath.split(' / ').at(-1)}
                end={
                  <>
                    {made(row)}
                    <br />
                    {STANDING[row.standing]()}
                  </>
                }
                onOpen={open(row)}
              />
            ))}
          </AtWidth>
        </AsyncSection>
      </FolioBody>
      <ListFoot
        page={read.data?.page ?? page}
        size={ROWS}
        total={total}
        moves={{ go: ({ page: next }) => setPage(next ?? 1) }}
        label={m.rec_people()}
        shown={m.rec_peopleShown}
        picked={null}
        onDrop={() => {}}
      />
    </>
  )
}
