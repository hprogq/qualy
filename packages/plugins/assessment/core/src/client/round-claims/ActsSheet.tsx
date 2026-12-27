import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { HistoryIcon } from 'lucide-react'
import { useLoadFailure, useApi, useRunApi } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioLine, FolioSheet } from '@qualy/ui/folio'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { orderOf } from '@qualy/table'
import { titleOf } from '../claims/words.ts'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { DataTable } from '@qualy/web-table/data-table'
import { isNarrowed } from '@qualy/web-table/place'
import { inParts } from '../claims/field-columns.ts'
import { FieldsMenu, UnitsMenu } from '@qualy/web-table/table-menus'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import { useTablePlace } from '@qualy/web-table/use-place'
import { ClaimsHead } from './ClaimsHead.tsx'
import type { Deed } from './deeds.ts'
import { ListFoot } from '@qualy/web-table/list-foot'
import { ACT_SPANS, type ActSpan, roundActsRead } from './reads.ts'
import type { ClaimsGo } from './use-claims-go.ts'
import { useActsTable } from './use-acts-table.tsx'
import { usePicks } from '@qualy/web-table/use-picks'
import type { RoundClaims } from './use-round-claims.ts'
import { WaitingClaims } from '@qualy/web-table/waiting'
import { assessmentApi } from '../api.ts'
import * as m from '#messages'

// Everything reviewers did in the round, whoever did it (§32.123 ③): one
// table, narrowed by who, when and what it came to.

const styles = stylex.create({
  body: { overflowX: 'auto' },
  fill: { flexGrow: 1 },
})

const EVER = 'ever'
const SPAN_WORD: Readonly<Record<ActSpan, () => string>> = {
  today: () => m.records_today(),
  three: () => m.records_threeDays(),
  week: () => m.records_sevenDays(),
}

/** how far back the record goes */
export function SpanKeys({
  work,
  go,
  touch = false,
}: {
  work: RoundClaims
  go: ClaimsGo
  touch?: boolean
}) {
  return (
    <ToggleGroup
      size={touch ? 'touch' : 'sm'}
      fill={touch}
      aria-label={m.queue_when()}
      value={work.place.span ?? EVER}
      onValueChange={(next) => go.update({ when: next === EVER ? '' : next, page: '' })}
    >
      <ToggleGroupItem value={EVER}>{m.queue_ever()}</ToggleGroupItem>
      {ACT_SPANS.map((span) => (
        <ToggleGroupItem key={span} value={span}>
          {SPAN_WORD[span]()}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

export function ActsSheet({
  work,
  go,
  onOpen,
  onDeed,
}: {
  work: RoundClaims
  go: ClaimsGo
  onOpen: (entryId: string, among?: readonly string[]) => void
  onDeed: (deed: Deed) => void
}) {
  const { place, acts } = work
  const failures = useLoadFailure()
  const moves = useTablePlace()
  const words = useColumnWords()
  const page = acts.data
  const rows = page?.items ?? []
  const open = (entryId: string) => onOpen(entryId, [...new Set(rows.map((row) => row.entryId))])
  const table = useActsTable({
    work,
    page,
    table: place.table,
    words,
    onOpen: (act) => open(act.entryId),
  })
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const asked = roundActsRead(work.batch.id, place, work.since)
  const { picks, picked, drop, rest } = usePicks(rows, {
    list: {
      total: page?.total ?? 0,
      read: (at) =>
        run(api.assessment.listRoundActs({ ...asked, query: { ...asked.query, ...at } })),
    },
    keyOf: (row) => row.id,
    nameOf: (row) => `${row.by?.name ?? m.records_nobody()} ${titleOf(row.name, row.itemTitle)}`,
    scope: [
      place.people.join(),
      place.span,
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
        { column: 'done', down: true },
      ),
    [place.table.sort, table.all],
  )
  const narrowed = isNarrowed(place.table) || place.people.length > 0 || place.span !== null
  const total = page?.total ?? 0
  const clear = () => go.update({ q: '', f: '', unit: '', who: '', when: '', page: '' })
  return (
    <FolioSheet label={m.records_acts()}>
      <ClaimsHead
        work={work}
        go={go}
        moves={moves}
        words={words}
        title={m.records_acts()}
        path={[]}
        barLabel={m.records_byVerdict()}
        parts={table.parts}
        chosen={table.verdictsChosen}
        onToggle={(verdict) => moves.toggle('verdict', verdict)}
        narrowed={narrowed && page !== undefined ? total : null}
        onClear={clear}
        onExport={
          page === undefined
            ? undefined
            : () => onDeed({ kind: 'export', picked: picked.map((row) => row.id) })
        }
      />
      <FolioLine
        tail={
          page !== undefined && (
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
          )
        }
      >
        <SpanKeys work={work} go={go} />
      </FolioLine>
      <FolioBody xstyle={styles.body} data-testid="claims-body">
        <AsyncSection
          pending={acts.isPending && !acts.isError}
          error={acts.isError && page === undefined ? failures.of(acts.error) : null}
          retrying={acts.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void acts.refetch()}
          xstyle={styles.fill}
          skeleton={<WaitingClaims columns={table.columns} />}
        >
          {page === undefined ? null : total === 0 && !narrowed ? (
            <NothingHere
              state="none"
              icon={HistoryIcon}
              title={m.records_noActsYet()}
              says={m.records_noActsSays()}
            />
          ) : (
            <>
              <DataTable
                table="claim-acts"
                label={m.records_acts()}
                columns={table.columns}
                facts={page.facts}
                people={page.people}
                order={order}
                moves={moves}
                words={words}
                rows={rows}
                rowKey={(row) => row.id}
                cell={table.cell}
                stale={acts.isPlaceholderData}
                onOpen={(row) => open(row.entryId)}
                onHide={(column) =>
                  moves.show(
                    table.shown.filter((key) => key !== column.key),
                    [column.key],
                  )
                }
                picks={picks}
              />
              {total === 0 && (
                <NothingHere
                  state="narrowed"
                  title={m.records_noActMatch()}
                  says={m.queue_noMatchSays()}
                  onClear={clear}
                />
              )}
            </>
          )}
        </AsyncSection>
      </FolioBody>
      {page !== undefined && (
        <ListFoot
          page={page.page}
          total={total}
          moves={moves}
          label={m.records_actPages()}
          shown={m.queue_shown}
          picked={picked.length === 0 ? null : m.records_picked({ count: picked.length })}
          rest={rest}
          onDrop={drop}
        >
          <Button
            variant="outline"
            size="sm"
            onClick={() => onDeed({ kind: 'export', picked: picked.map((row) => row.id) })}
          >
            {m.records_export()}
          </Button>
        </ListFoot>
      )}
    </FolioSheet>
  )
}
