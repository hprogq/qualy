import * as stylex from '@stylexjs/stylex'
import { UserMinusIcon } from 'lucide-react'
import { useLoadFailure, useApi, useRunApi } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody } from '@qualy/ui/folio'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { ListFoot } from '@qualy/web-table/list-foot'
import { type PlainColumn, PlainTable } from '@qualy/web-table/plain-table'
import { usePicks } from '@qualy/web-table/use-picks'
import type { RosterDeed } from './deeds.ts'
import { NamedPerson } from '@qualy/web-table/named-person'
import { removedRead, ROSTER_ROWS } from './reads.ts'
import type { RosterGo } from './use-roster-go.ts'
import type { Roster } from './use-roster.ts'
import { removedChosen } from './chosen.ts'
import { WaitingPlain } from '@qualy/web-table/waiting'
import { assessmentApi } from '../api.ts'
import * as m from '#messages'

// Whoever was taken off the roster: when, by whom and why, and the way back.

const styles = stylex.create({
  body: { overflowX: 'auto' },
  fill: { flexGrow: 1 },
  under: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  quiet: { color: tokens.mutedForeground },
  acts: { display: 'flex', justifyContent: 'flex-end' },
  list: { display: 'flex', flexDirection: 'column', paddingInline: layout.pageGutter },
  one: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    paddingBlock: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 15,
    lineHeight: '23px',
  },
  main: { minWidth: 0, flexGrow: 1 },
  back: { height: 44, flexShrink: 0 },
})

function Nobody({ work, onClear }: { work: Roster; onClear: () => void }) {
  const { place } = work
  const sought = place.table.search.trim() !== '' || place.table.unitId !== null
  return (
    <NothingHere
      state={sought ? 'narrowed' : 'none'}
      title={sought ? m.people_noRemovedMatch() : m.people_noRemoved()}
      says={sought ? m.queue_noMatchSays() : m.people_noRemovedSays()}
      icon={UserMinusIcon}
      onClear={onClear}
    />
  )
}

export function RemovedPanel({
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
  const { removed, place, may, begun } = work
  const failures = useLoadFailure()
  const when = useWhen()
  const page = removed.data
  const rows = page?.items ?? []
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const asked = removedRead(work.batch.id, place)
  const { picks, picked, drop, rest } = usePicks(rows, {
    list: {
      total: page?.total ?? 0,
      read: (at) =>
        run(api.assessment.listRemovedParticipants({ ...asked, query: { ...asked.query, ...at } })),
    },
    keyOf: (row) => row.participantId,
    nameOf: (row) => row.name,
    scope: [place.table.search, place.table.unitId].join('\n'),
  })
  const columns: readonly PlainColumn[] = [
    { key: 'who', name: m.records_participant(), width: 236 },
    { key: 'unit', name: m.records_unit(), width: 168 },
    { key: 'why', name: m.people_removedWhy() },
    { key: 'at', name: m.people_removedAt(), width: 150 },
    ...(begun ? [{ key: 'filed', name: m.people_filed(), width: 84 }] : []),
    ...(may ? [{ key: 'acts', name: m.people_acts(), width: 132, spoken: true }] : []),
  ]
  return (
    <>
      <FolioBody xstyle={styles.body} data-testid="removed-body">
        <AsyncSection
          pending={removed.isPending && !removed.isError}
          error={removed.isError && page === undefined ? failures.of(removed.error) : null}
          retrying={removed.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void removed.refetch()}
          skeleton={<WaitingPlain columns={columns} boxes />}
          xstyle={styles.fill}
        >
          {page === undefined ? null : page.total === 0 ? (
            <Nobody work={work} onClear={go.clear} />
          ) : (
            <PlainTable
              label={m.people_removed()}
              columns={columns}
              width={860}
              rows={rows}
              rowKey={(row) => row.participantId}
              picks={picks}
              stale={removed.isPlaceholderData}
              cell={(row, column) => {
                switch (column) {
                  case 'who':
                    return (
                      <NamedPerson
                        name={row.name}
                        number={row.businessNo}
                        sought={place.table.search}
                        onOpen={() => onOpen(row.participantId)}
                      />
                    )
                  case 'unit':
                    return row.unitName
                  case 'why':
                    return (
                      row.reason ?? (
                        <span {...stylex.props(styles.quiet)}>{m.people_noReason()}</span>
                      )
                    )
                  case 'at':
                    return (
                      <>
                        {when.moment(Date.parse(row.removedAt))}
                        <span {...stylex.props(styles.under)}>
                          {row.byName ?? m.records_nobody()}
                        </span>
                      </>
                    )
                  case 'filed':
                    return row.claims === 0 ? (
                      <span {...stylex.props(styles.quiet)}>{m.records_nothingYet()}</span>
                    ) : (
                      m.records_many({ count: row.claims })
                    )
                  default:
                    return (
                      <span {...stylex.props(styles.acts)}>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onDeed({ kind: 'readmit', chosen: removedChosen([row]) })}
                        >
                          {m.people_readmit()}
                        </Button>
                      </span>
                    )
                }
              }}
            />
          )}
        </AsyncSection>
      </FolioBody>
      {page !== undefined && (
        <ListFoot
          page={page.page}
          size={ROSTER_ROWS}
          total={page.total}
          moves={{
            go: ({ page: to }) =>
              go.update({ page: to === undefined || to === 1 ? '' : String(to) }),
          }}
          label={m.people_removedPages()}
          shown={m.people_shown}
          picked={picked.length === 0 ? null : m.people_picked({ count: picked.length })}
          rest={rest}
          onDrop={drop}
        >
          {may && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onDeed({ kind: 'readmit', chosen: removedChosen(picked) })}
            >
              {m.people_readmit()}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => onDeed({ kind: 'take', chosen: removedChosen(picked) })}
          >
            {m.records_export()}
          </Button>
        </ListFoot>
      )}
    </>
  )
}

/** the same in the hand, one under the other */
export function RemovedList({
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
  const { removed, may, place } = work
  const when = useWhen()
  const page = removed.data
  if (page === undefined) return null
  if (page.total === 0) return <Nobody work={work} onClear={go.clear} />
  return (
    <div data-testid="removed-list" {...stylex.props(styles.list)}>
      {page.items.map((row) => (
        <section key={row.participantId} data-row={row.participantId} {...stylex.props(styles.one)}>
          <div {...stylex.props(styles.main)}>
            <NamedPerson
              name={row.name}
              number={row.businessNo}
              sought={place.table.search}
              inline
              onOpen={() => onOpen(row.participantId)}
            />
            <span {...stylex.props(styles.under)}>
              {m.people_removedLine({
                at: when.moment(Date.parse(row.removedAt)),
                why: row.reason ?? m.people_noReason(),
              })}
            </span>
          </div>
          {may && (
            <Button
              variant="outline"
              onClick={() => onDeed({ kind: 'readmit', chosen: removedChosen([row]) })}
              className={stylex.props(styles.back).className}
            >
              {m.people_readmit()}
            </Button>
          )}
        </section>
      ))}
    </div>
  )
}
