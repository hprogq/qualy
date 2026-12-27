import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useLoadFailure, useApi, useRunApi } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioLine, FolioSheet, FolioTabs } from '@qualy/ui/folio'
import { Tabs } from '@qualy/ui/tabs'
import { orderOf } from '@qualy/table'
import { pathOf } from '../claims/model.ts'
import { titleOf } from '../claims/words.ts'
import { DataTable } from '@qualy/web-table/data-table'
import { isNarrowed } from '@qualy/web-table/place'
import { inParts } from '../claims/field-columns.ts'
import { FieldsMenu, UnitsMenu } from '@qualy/web-table/table-menus'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import { useTablePlace } from '@qualy/web-table/use-place'
import { FieldsOutline } from './ClaimsOutline.tsx'
import { ChecksPanel } from './ChecksPanel.tsx'
import { ClaimsHead } from './ClaimsHead.tsx'
import { type Deed, deedOn, reopenable, returnable } from './deeds.ts'
import { BasisKeys, FieldsPanel } from './FieldsPanel.tsx'
import { ListFoot, PickedKey } from '@qualy/web-table/list-foot'
import { NoClaims } from './NoClaims.tsx'
import { kindsToCheck, toCheckOn } from './to-check.ts'
import { useClaimsTable } from './use-claims-table.tsx'
import type { ClaimsGo } from './use-claims-go.ts'
import { usePicks } from '@qualy/web-table/use-picks'
import type { RoundClaims } from './use-round-claims.ts'
import { claimsRead, type ClaimTab } from './reads.ts'
import { WaitingClaims } from '@qualy/web-table/waiting'
import { assessmentApi } from '../api.ts'
import * as m from '#messages'

// The claims of one question, or of all of them: one by one, what each field
// holds over all of them, and what is worth another look.

const styles = stylex.create({
  // the table's own first column keeps the sheet's margin, so it may go by under it
  body: { overflowX: 'auto' },
  fill: { flexGrow: 1 },
  tabs: { flexShrink: 0 },
})

const TAB_WORD: Readonly<Record<ClaimTab, () => string>> = {
  records: () => m.records_records(),
  fields: () => m.records_fields(),
  checks: () => m.records_checks(),
}

export function ClaimsSheet({
  work,
  go,
  onOpen,
  onDeed,
}: {
  work: RoundClaims
  go: ClaimsGo
  /** opens a claim; `among` are the ones it was opened from, where that is not the list */
  onOpen: (entryId: string, among?: readonly string[]) => void
  onDeed: (deed: Deed) => void
}) {
  const { place, tab, item, page, groups } = work
  const failures = useLoadFailure()
  const moves = useTablePlace()
  const words = useColumnWords()
  const reading = tab === 'fields' ? work.fields : work.claims
  const table = useClaimsTable({ work, page, table: place.table, words, onOpen })
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const asked = claimsRead(work.batch.id, place)
  const { picks, picked, drop, rest } = usePicks(work.claims.data?.items ?? [], {
    list: {
      total: work.claims.data?.total ?? 0,
      read: (at) => run(api.assessment.listClaims({ ...asked, query: { ...asked.query, ...at } })),
    },
    keyOf: (row) => row.entryId,
    nameOf: (row) => `${row.participantName} ${titleOf(row.name, row.itemTitle)}`,
    scope: [
      place.itemId,
      place.people.join(),
      place.table.search,
      JSON.stringify(place.table.filter),
      place.table.unitId,
    ].join('\n'),
  })
  const order = useMemo(
    () =>
      orderOf(
        place.table.sort === null
          ? undefined
          : `${place.table.sort.down ? '-' : ''}${place.table.sort.column}`,
        new Set(table.all.map(({ key }) => key)),
        { column: 'filed', down: true },
      ),
    [place.table.sort, table.all],
  )
  const narrowed = isNarrowed(place.table) || place.people.length > 0
  const total = page?.total ?? 0
  const title = item?.title ?? (place.itemId === null ? m.records_all() : m.queue_question())
  const toCheck =
    place.itemId === null
      ? kindsToCheck(work.findings.data).length
      : (toCheckOn(work.findings.data).get(place.itemId) ?? 0)
  const clear = () => go.update({ q: '', f: '', unit: '', who: '', page: '' })
  return (
    <FolioSheet label={title}>
      <ClaimsHead
        work={work}
        go={go}
        moves={moves}
        words={words}
        title={title}
        path={item === undefined ? [] : pathOf(item, groups)}
        barLabel={m.records_byState()}
        parts={table.parts}
        // what is worth another look is of all the claims, however the list is narrowed
        chosen={tab === 'checks' ? [] : table.statesChosen}
        onToggle={(state) =>
          tab === 'checks'
            ? go.update({ tab: '', f: JSON.stringify({ state: [state] }), page: '' })
            : moves.toggle('state', state)
        }
        narrowed={narrowed && tab !== 'checks' && page !== undefined ? total : null}
        onClear={clear}
        onExport={
          page === undefined
            ? undefined
            : () => onDeed({ kind: 'export', picked: picked.map((row) => row.entryId) })
        }
      />
      <Tabs value={tab} onValueChange={(next) => go.toTab(next as ClaimTab)} xstyle={styles.tabs}>
        <FolioLine
          tail={
            tab === 'fields' ? (
              <BasisKeys work={work} go={go} />
            ) : tab === 'records' && page !== undefined ? (
              <>
                <UnitsMenu
                  units={page.units}
                  chosen={place.table.unitId}
                  all={page.units.reduce((sum, unit) => sum + unit.many, 0)}
                  words={words}
                  onChoose={(unitId) => moves.go({ unitId })}
                />
                <FieldsMenu columns={inParts(table.all)} shown={table.shown} onShow={moves.show} />
              </>
            ) : null
          }
        >
          <FolioTabs
            label={title}
            chosen={tab}
            tabs={work.tabs.map((value) => ({
              value,
              name: TAB_WORD[value](),
              ...(value === 'checks' ? { count: toCheck, due: true } : {}),
            }))}
          />
        </FolioLine>
      </Tabs>
      {tab === 'checks' ? (
        <ChecksPanel work={work} go={go} onOpen={onOpen} onDeed={onDeed} />
      ) : (
        <>
          <FolioBody
            inset={tab === 'fields'}
            xstyle={tab === 'fields' ? null : styles.body}
            data-testid="claims-body"
          >
            <AsyncSection
              pending={reading.isPending && !reading.isError}
              error={reading.isError && page === undefined ? failures.of(reading.error) : null}
              retrying={reading.isFetching}
              headingLevel={2}
              loadingLabel={commonMessages.state_loading()}
              retryLabel={commonMessages.action_retry()}
              onRetry={() => void reading.refetch()}
              xstyle={styles.fill}
              skeleton={
                tab === 'fields' ? <FieldsOutline /> : <WaitingClaims columns={table.columns} />
              }
            >
              {page === undefined ? null : total === 0 && !isNarrowed(place.table) ? (
                <NoClaims work={work} go={go} />
              ) : tab === 'fields' ? (
                <FieldsPanel work={work} go={go} words={words} columns={table.all} />
              ) : (
                <>
                  <DataTable
                    table="claims"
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
                    stale={reading.isPlaceholderData}
                    onOpen={(row) => onOpen(row.entryId)}
                    onHide={(column) =>
                      moves.show(
                        table.shown.filter((key) => key !== column.key),
                        [column.key],
                      )
                    }
                    picks={picks}
                  />
                  {total === 0 && <NoClaims work={work} go={go} onClear={clear} />}
                </>
              )}
            </AsyncSection>
          </FolioBody>
          {tab === 'records' && page !== undefined && (
            <ListFoot
              page={page.page}
              total={total}
              moves={moves}
              label={m.records_pages()}
              shown={m.queue_shown}
              picked={picked.length === 0 ? null : m.records_picked({ count: picked.length })}
              rest={rest}
              onDrop={drop}
            >
              <PickedKey
                name={m.staff_returnEntry()}
                many={returnable(picked).length}
                onPress={() => onDeed(deedOn('return', picked))}
              />
              <PickedKey
                name={m.staff_reopenTitle()}
                many={reopenable(picked).length}
                onPress={() => onDeed(deedOn('reopen', picked))}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => onDeed({ kind: 'export', picked: picked.map((row) => row.entryId) })}
              >
                {m.records_export()}
              </Button>
            </ListFoot>
          )}
        </>
      )}
    </FolioSheet>
  )
}
