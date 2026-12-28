'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { FileSpreadsheetIcon, UploadIcon } from 'lucide-react'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioHead, FolioKey, HandLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PeopleViewContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure, usePageQueryState } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { ListFoot } from '@qualy/web-table/list-foot'
import { type PlainColumn, PlainTable } from '@qualy/web-table/plain-table'
import { WaitingPlain } from '@qualy/web-table/waiting'
import { useWalk } from '@qualy/web-table/use-walk'
import { directoryApi } from '../api.ts'
import { ImportWindow } from '../window/ImportWindow.tsx'
import { recordsRead, ROWS } from './reads.ts'
import { RecordPanel } from './RecordPanel.tsx'
import * as m from '#messages'

// What was brought in, a file to a line, as a list of the page of people. A
// line opens what the file came to beside it.

export type ImportRecord = ApiResult<
  typeof directoryApi,
  'directory',
  'listUserImports'
>['items'][number]

/** everybody it made is gone again */
export const isTakenBack = ({ standing, createdUserCount }: ImportRecord): boolean =>
  createdUserCount > 0 && standing.living === 0

const styles = stylex.create({
  name: { fontWeight: 600 },
  cut: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  under: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  soft: { color: tokens.surfaceMutedForeground },
  quiet: { color: tokens.mutedForeground },
})

export default function RecordsView({
  context: { page: title, title: name, contentsLabel },
}: {
  context: PeopleViewContext
}) {
  const query = useApiQuery(directoryApi)
  const queries = useQueryClient()
  const failures = useLoadFailure()
  const when = useWhen()
  const [page, setPage] = usePageQueryState('page')
  const [openId, setOpenId] = usePageQueryState('import')
  const [importing, setImporting] = useState(false)
  const at = Number.isInteger(Number(page)) && Number(page) > 1 ? Number(page) : 1
  const read = useQuery({
    ...query.directory.listUserImports.queryOptions(recordsRead(at)),
    placeholderData: (before) => before,
  })
  const rows = read.data?.items ?? []
  const total = read.data?.total ?? 0
  const { place, forget } = useWalk({
    openId: openId === '' ? null : openId,
    walked: {
      ids: rows.map(({ id }) => id),
      paged: { page: read.data?.page ?? at, size: ROWS, total, settled: !read.isPlaceholderData },
    },
    onOpen: setOpenId,
    onTurn: (to) => setPage(to === 1 ? '' : String(to)),
  })
  const columns: readonly PlainColumn[] = [
    { key: 'file', name: m.record_file(), waits: 'two' },
    { key: 'users', name: m.rec_users(), width: 104, figure: true },
    { key: 'units', name: m.rec_units(), width: 104, figure: true },
    { key: 'who', name: m.record_by(), width: 128 },
    { key: 'at', name: m.rec_at(), width: 176 },
    { key: 'state', name: m.record_columnStanding(), width: 96 },
  ]
  return (
    <>
      <FolioHead
        ruled
        page={title}
        title={name}
        contentsLabel={contentsLabel}
        keys={
          <FolioKey
            data-testid="import-open"
            icon={UploadIcon}
            label={m.win_title()}
            onClick={() => setImporting(true)}
          />
        }
      />
      <FolioBody data-testid="import-records">
        <AsyncSection
          pending={read.isPending}
          error={read.isError && read.data === undefined ? failures.of(read.error) : null}
          retrying={read.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void read.refetch()}
          skeleton={<WaitingPlain columns={columns} width={860} />}
        >
          {total === 0 ? (
            <Nothing fills icon={FileSpreadsheetIcon} title={m.rec_none()} says={m.rec_noneSays()}>
              <Button onClick={() => setImporting(true)}>
                <UploadIcon aria-hidden />
                {m.win_title()}
              </Button>
            </Nothing>
          ) : (
            <>
              <AtWidth from={768}>
                <PlainTable
                  label={name}
                  width={860}
                  rows={rows}
                  rowKey={({ id }) => id}
                  stale={read.isPlaceholderData}
                  onOpen={({ id }) => setOpenId(id)}
                  columns={columns}
                  cell={(row, column) => {
                    switch (column) {
                      case 'file':
                        return (
                          <>
                            <span title={row.filename} {...stylex.props(styles.cut, styles.name)}>
                              {row.filename}
                            </span>
                            <span {...stylex.props(styles.cut, styles.under)}>
                              {m.rec_fileUnder({
                                type: row.userTypeName ?? m.rec_typeGone(),
                                unit: row.anchorPath,
                              })}
                            </span>
                          </>
                        )
                      case 'users':
                        return m.many({ count: row.createdUserCount })
                      case 'units':
                        return m.many({ count: row.createdNodeCount })
                      case 'who':
                        return (
                          <span {...stylex.props(styles.cut, styles.soft)}>{row.actorName}</span>
                        )
                      case 'at':
                        return (
                          <span {...stylex.props(styles.soft)}>
                            {when.moment(Date.parse(row.createdAt))}
                          </span>
                        )
                      default:
                        return (
                          <span {...stylex.props(isTakenBack(row) ? styles.quiet : styles.soft)}>
                            {isTakenBack(row) ? m.record_reversed() : m.rec_stands()}
                          </span>
                        )
                    }
                  }}
                />
              </AtWidth>
              <AtWidth below={768}>
                {rows.map((row) => (
                  <HandLine
                    key={row.id}
                    data-row={row.id}
                    name={row.filename}
                    under={m.rec_line({ users: row.createdUserCount, units: row.createdNodeCount })}
                    end={
                      isTakenBack(row) ? m.record_reversed() : when.day(Date.parse(row.createdAt))
                    }
                    onOpen={() => setOpenId(row.id)}
                  />
                ))}
              </AtWidth>
            </>
          )}
        </AsyncSection>
      </FolioBody>
      <ListFoot
        page={read.data?.page ?? at}
        size={ROWS}
        total={total}
        moves={{
          go: ({ page: next }) => setPage(next === undefined || next === 1 ? '' : String(next)),
        }}
        label={name}
        shown={m.rec_shown}
        picked={null}
        onDrop={() => {}}
      />
      <RecordPanel
        importId={openId === '' ? null : openId}
        place={place}
        onClose={() => {
          forget()
          setOpenId('')
        }}
        // the people and the units it made are told all over the page
        onChanged={() => queries.invalidateQueries()}
      />
      <ImportWindow
        open={importing}
        unitId={null}
        onDone={(importId) => {
          setImporting(false)
          setOpenId(importId)
          void queries.invalidateQueries()
        }}
        onClose={() => setImporting(false)}
      />
    </>
  )
}
