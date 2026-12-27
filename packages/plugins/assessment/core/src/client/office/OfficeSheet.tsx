import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useLoadFailure, useApi, useRunApi } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioLine, FolioSheet, FolioTabs } from '@qualy/ui/folio'
import { Tabs } from '@qualy/ui/tabs'
import { orderOf } from '@qualy/table'
import { titleOf } from '../claims/words.ts'
import { DataTable } from '@qualy/web-table/data-table'
import { ListFoot, PickedKey } from '@qualy/web-table/list-foot'
import { isNarrowed } from '@qualy/web-table/place'
import { inParts } from '../claims/field-columns.ts'
import { FieldsMenu, UnitsMenu } from '@qualy/web-table/table-menus'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import { usePicks } from '@qualy/web-table/use-picks'
import { useTablePlace } from '@qualy/web-table/use-place'
import { ActsPanel } from './ActsPanel.tsx'
import { type OfficeDeed, revocable, subjectOf } from './deeds.ts'
import { NoRecords } from './NoRecords.tsx'
import { OfficeHead } from './OfficeHead.tsx'
import { type OfficeTab, recordsRead } from './reads.ts'
import { RevokedPanel } from './RevokedPanel.tsx'
import { sheetTitle, tabsOf } from './head-words.ts'
import { UnrecordedPanel } from './UnrecordedPanel.tsx'
import type { OfficeGo } from './use-office-go.ts'
import type { Office } from './use-office.ts'
import { useRecordsTable } from './use-records-table.tsx'
import { WaitingClaims } from '@qualy/web-table/waiting'
import { assessmentApi } from '../api.ts'
import * as m from '#messages'

// What the office recorded on one question, or on all of them: the records,
// whoever has none yet, and what was taken back; and in place of them each
// time it did something.

const styles = stylex.create({
  // the table's own first column keeps the sheet's margin, so it may go by under it
  body: { overflowX: 'auto' },
  fill: { flexGrow: 1 },
  tabs: { flexShrink: 0 },
})

export function OfficeSheet({
  work,
  go,
  onOpen,
  onDeed,
}: {
  work: Office
  go: OfficeGo
  /** opens a record; `among` are the ones it was opened from, where that is not the list */
  onOpen: (entryId: string, among?: readonly string[]) => void
  onDeed: (deed: OfficeDeed) => void
}) {
  const { place, page, records } = work
  const { tab, table: at } = place
  const failures = useLoadFailure()
  const moves = useTablePlace()
  const words = useColumnWords()
  const table = useRecordsTable({ work, words, onOpen })
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const asked = recordsRead(work.batch.id, place)
  const { picks, picked, drop, rest } = usePicks(page?.items ?? [], {
    list: {
      total: page?.total ?? 0,
      read: (at) =>
        run(api.assessment.listOfficeRecords({ ...asked, query: { ...asked.query, ...at } })),
    },
    keyOf: (row) => row.entryId,
    nameOf: (row) => `${row.participantName} ${titleOf(row.name, row.itemTitle)}`,
    scope: [place.itemId, place.act, at.search, JSON.stringify(at.filter), at.unitId].join('\n'),
  })
  const order = useMemo(
    () =>
      orderOf(
        at.sort === null ? undefined : `${at.sort.down ? '-' : ''}${at.sort.column}`,
        new Set(table.all.map(({ key }) => key)),
        { column: 'recorded', down: true },
      ),
    [at.sort, table.all],
  )
  const title = sheetTitle(work)
  const total = page?.total ?? 0
  const narrowed = isNarrowed(at) || place.act !== null
  const off = revocable(picked)
  const take = () => onDeed({ kind: 'take', picked: picked.map((row) => row.entryId) })
  if (place.view === 'acts')
    return (
      <FolioSheet label={title}>
        <OfficeHead
          work={work}
          go={go}
          moves={moves}
          words={words}
          parts={[]}
          chosen={[]}
          onToggle={() => {}}
          narrowed={null}
          onExport={undefined}
          onDeed={onDeed}
        />
        <FolioBody data-testid="office-body">
          <ActsPanel work={work} go={go} onOpen={onOpen} onDeed={onDeed} />
        </FolioBody>
      </FolioSheet>
    )
  const units =
    tab === 'open'
      ? work.unrecorded.data?.units
      : tab === 'revoked'
        ? work.revoked.data?.units
        : page?.units
  return (
    <FolioSheet label={title}>
      <OfficeHead
        work={work}
        go={go}
        moves={moves}
        words={words}
        parts={table.parts}
        chosen={tab === 'records' ? table.statesChosen : []}
        onToggle={(state) =>
          tab === 'records'
            ? moves.toggle('state', state)
            : go.update({ tab: '', f: JSON.stringify({ state: [state] }), page: '' })
        }
        narrowed={narrowed && tab === 'records' && page !== undefined ? total : null}
        onExport={page === undefined ? undefined : take}
        onDeed={onDeed}
      />
      <Tabs value={tab} onValueChange={(next) => go.toTab(next as OfficeTab)} xstyle={styles.tabs}>
        <FolioLine
          tail={
            <>
              {units !== undefined && (
                <UnitsMenu
                  units={units}
                  chosen={at.unitId}
                  all={units.reduce((sum, unit) => sum + unit.many, 0)}
                  words={words}
                  onChoose={(unitId) => moves.go({ unitId })}
                />
              )}
              {tab === 'records' && page !== undefined && (
                <FieldsMenu columns={inParts(table.all)} shown={table.shown} onShow={moves.show} />
              )}
            </>
          }
        >
          <FolioTabs label={title} chosen={tab} tabs={tabsOf(work)} />
        </FolioLine>
      </Tabs>
      {tab === 'open' ? (
        <UnrecordedPanel work={work} moves={moves} onClear={go.clear} onDeed={onDeed} />
      ) : tab === 'revoked' ? (
        <RevokedPanel work={work} moves={moves} onOpen={onOpen} onClear={go.clear} />
      ) : (
        <>
          <FolioBody xstyle={styles.body} data-testid="office-body">
            <AsyncSection
              pending={records.isPending && !records.isError}
              error={records.isError && page === undefined ? failures.of(records.error) : null}
              retrying={records.isFetching}
              headingLevel={2}
              loadingLabel={commonMessages.state_loading()}
              retryLabel={commonMessages.action_retry()}
              onRetry={() => void records.refetch()}
              xstyle={styles.fill}
              skeleton={<WaitingClaims columns={table.columns} />}
            >
              {page === undefined ? null : total === 0 && !narrowed ? (
                <NoRecords work={work} />
              ) : (
                <>
                  <DataTable
                    table="office"
                    label={title}
                    columns={table.columns}
                    facts={page.facts}
                    people={page.people}
                    order={order}
                    moves={moves}
                    words={words}
                    rows={page.items}
                    rowKey={(row) => row.entryId}
                    cell={table.cell}
                    stale={records.isPlaceholderData}
                    onOpen={(row) => onOpen(row.entryId)}
                    onHide={(column) =>
                      moves.show(
                        table.shown.filter((key) => key !== column.key),
                        [column.key],
                      )
                    }
                    picks={picks}
                  />
                  {total === 0 && <NoRecords work={work} onClear={go.clear} />}
                </>
              )}
            </AsyncSection>
          </FolioBody>
          {page !== undefined && (
            <ListFoot
              page={page.page}
              total={total}
              moves={moves}
              label={m.office_pages()}
              shown={m.queue_shown}
              picked={picked.length === 0 ? null : m.records_picked({ count: picked.length })}
              rest={rest}
              onDrop={drop}
            >
              {work.may && (
                <PickedKey
                  name={m.office_revoke()}
                  many={off.length}
                  onPress={() =>
                    onDeed({
                      kind: 'revoke',
                      on: off.map(subjectOf),
                      others: picked.length - off.length,
                    })
                  }
                />
              )}
              <Button variant="outline" size="sm" onClick={take}>
                {m.records_export()}
              </Button>
            </ListFoot>
          )}
        </>
      )}
    </FolioSheet>
  )
}
