import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { UsersIcon } from 'lucide-react'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioLine, FolioSheet, FolioTabs } from '@qualy/ui/folio'
import { Tabs } from '@qualy/ui/tabs'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { orderOf } from '@qualy/table'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { DataTable } from '@qualy/web-table/data-table'
import { ListFoot } from '@qualy/web-table/list-foot'
import { inParts } from '../claims/field-columns.ts'
import { FieldsMenu } from '@qualy/web-table/table-menus'
import { useColumnWords } from '@qualy/web-table/use-column-words'
import { useTablePlace } from '@qualy/web-table/use-place'
import { ChangesList } from './ChangesList.tsx'
import type { RosterDeed } from './deeds.ts'
import { MovedPanel } from './MovedPanel.tsx'
import { PickedActs } from './PickedActs.tsx'
import { isSought, ROSTER_ROWS, type RosterTab } from './reads.ts'
import { RemovedPanel } from './RemovedPanel.tsx'
import { RosterHead } from './RosterHead.tsx'
import { usePeoplePicks } from './use-people-picks.ts'
import { usePeopleTable } from './use-people-table.tsx'
import type { RosterGo } from './use-roster-go.ts'
import type { Roster } from './use-roster.ts'
import { deedOn } from './chosen.ts'
import { wholeName, unitOpen } from './units.ts'
import { tabsOf, useAsOf } from './head-words.ts'
import { WaitingClaims } from '@qualy/web-table/waiting'
import * as m from '#messages'

// The people of a unit, or everybody: who they are and how far each has got,
// whom the organization has elsewhere by now, and whoever was taken off.

const styles = stylex.create({
  // the table's own first column keeps the sheet's margin, so it may go by under it
  body: { overflowX: 'auto' },
  fill: { flexGrow: 1 },
  tabs: { flexShrink: 0 },
})

/** nobody at all, or nobody like that */
export function NoPeople({
  work,
  onClear,
  onAdd,
}: {
  work: Roster
  onClear: () => void
  onAdd: (() => void) | undefined
}) {
  const { place, contents } = work
  const numberName = useTerm(authTerms.businessNumber)
  if (isSought(place) || (contents.data?.people ?? 0) > 0)
    return (
      <NothingHere
        state="narrowed"
        title={isSought(place) ? m.roster_noMatch() : m.people_noneIn()}
        says={isSought(place) ? m.queue_noMatchSays() : m.people_noneInSays()}
        onClear={isSought(place) ? onClear : undefined}
      />
    )
  return (
    <NothingHere
      state="none"
      icon={UsersIcon}
      title={m.people_none()}
      says={onAdd === undefined ? m.people_noneRead() : m.people_noneSays({ number: numberName })}
    >
      {onAdd !== undefined && <Button onClick={onAdd}>{m.roster_addTitle()}</Button>}
    </NothingHere>
  )
}

export function RosterSheet({
  work,
  go,
  onOpen,
  onDeed,
}: {
  work: Roster
  go: RosterGo
  onOpen: (personId: string) => void
  onDeed: (deed: RosterDeed) => void
}) {
  const { place, people, may } = work
  const { tab } = place
  const page = people.data
  const failures = useLoadFailure()
  const moves = useTablePlace()
  const words = useColumnWords('people')
  const asOf = useAsOf(work)
  const table = usePeopleTable({ work, words, onOpen })
  const taking = usePeoplePicks(page, place)
  const { chosen } = taking
  const order = useMemo(
    () =>
      orderOf(
        place.table.sort === null
          ? undefined
          : `${place.table.sort.down ? '-' : ''}${place.table.sort.column}`,
        new Set(table.all.map(({ key }) => key)),
        { column: 'unit', down: false },
      ),
    [place.table.sort, table.all],
  )
  const title = tab === 'changes' ? m.people_changes() : (unitOpen(work)?.name ?? wholeName(work))
  const total = page?.total ?? 0
  const add = may
    ? (numbers: readonly string[] = []) => onDeed({ kind: 'add', numbers })
    : undefined
  return (
    <FolioSheet label={title}>
      <RosterHead
        work={work}
        go={go}
        moves={moves}
        words={words}
        parts={table.parts}
        chosen={tab === 'people' ? table.statesChosen : []}
        onOpen={onOpen}
        onExport={() =>
          onDeed({ kind: 'take', chosen: chosen === null ? null : deedOn(work, chosen) })
        }
        onAdd={add}
      />
      {tab === 'changes' ? (
        <FolioBody data-testid="roster-body">
          <ChangesList work={work} go={go} />
        </FolioBody>
      ) : (
        <>
          <Tabs
            value={tab}
            onValueChange={(next) => go.toTab(next as RosterTab)}
            xstyle={styles.tabs}
          >
            <FolioLine
              tail={
                tab === 'people' && page !== undefined ? (
                  <FieldsMenu
                    columns={inParts(table.all)}
                    shown={table.shown}
                    onShow={moves.show}
                  />
                ) : null
              }
            >
              <FolioTabs
                label={m.participantResults_tab()}
                chosen={tab}
                tabs={tabsOf(work).map(({ count, ...one }) => ({
                  ...one,
                  ...(count === undefined || count === 0 ? {} : { count }),
                }))}
              />
            </FolioLine>
          </Tabs>
          {tab === 'moved' ? (
            <MovedPanel work={work} go={go} onOpen={onOpen} onDeed={onDeed} />
          ) : tab === 'removed' ? (
            <RemovedPanel work={work} go={go} onOpen={onOpen} onDeed={onDeed} />
          ) : (
            <>
              <FolioBody xstyle={styles.body} data-testid="roster-body">
                <AsyncSection
                  pending={people.isPending && !people.isError}
                  error={people.isError && page === undefined ? failures.of(people.error) : null}
                  retrying={people.isFetching}
                  headingLevel={2}
                  loadingLabel={commonMessages.state_loading()}
                  retryLabel={commonMessages.action_retry()}
                  onRetry={() => void people.refetch()}
                  xstyle={styles.fill}
                  skeleton={<WaitingClaims columns={table.columns} />}
                >
                  {page !== undefined && (
                    <>
                      {(total > 0 || isSought(place)) && (
                        <DataTable
                          table="roster"
                          label={title}
                          columns={table.columns}
                          facts={page.facts}
                          people={total}
                          order={order}
                          moves={moves}
                          words={words}
                          rows={page.items}
                          rowKey={(row) => row.participantId}
                          cell={table.cell}
                          stale={people.isPlaceholderData}
                          onOpen={(row) => onOpen(row.participantId)}
                          onHide={(column) =>
                            moves.show(
                              table.shown.filter((key) => key !== column.key),
                              [column.key],
                            )
                          }
                          picks={taking.picks}
                        />
                      )}
                      {total === 0 && (
                        <NoPeople
                          work={work}
                          onClear={go.clear}
                          onAdd={add === undefined ? undefined : () => add()}
                        />
                      )}
                    </>
                  )}
                </AsyncSection>
              </FolioBody>
              {page !== undefined && (
                <ListFoot
                  page={page.page}
                  size={ROSTER_ROWS}
                  total={total}
                  moves={moves}
                  label={m.roster_pager()}
                  shown={m.people_shown}
                  picked={chosen === null ? null : m.people_picked({ count: chosen.many })}
                  onDrop={taking.drop}
                  note={asOf}
                >
                  {chosen !== null && (
                    <PickedActs work={work} taking={taking} chosen={chosen} onDeed={onDeed} />
                  )}
                </ListFoot>
              )}
            </>
          )}
        </>
      )}
    </FolioSheet>
  )
}
