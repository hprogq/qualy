import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { useLoadFailure, useApi, useRunApi } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody } from '@qualy/ui/folio'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { ListFoot, PickedKey } from '@qualy/web-table/list-foot'
import { type PlainColumn, PlainTable } from '@qualy/web-table/plain-table'
import { usePicks } from '@qualy/web-table/use-picks'
import type { RosterDeed } from './deeds.ts'
import { KIND_WORD, moveOf } from './moved-words.ts'
import { NamedPerson } from '@qualy/web-table/named-person'
import { movedRead, ROSTER_ROWS } from './reads.ts'
import type { RosterGo } from './use-roster-go.ts'
import type { MovedRow, Roster } from './use-roster.ts'
import { movedChosen } from './chosen.ts'
import { WaitingPlain } from '@qualy/web-table/waiting'
import { assessmentApi } from '../api.ts'
import * as m from '#messages'

// The people the organization has somewhere else by now than the round does:
// where from, where to, and what is to be done about each - taken over into
// the round, or left as the round has them. Somebody who is nowhere any more
// can only be left, or taken off.

const styles = stylex.create({
  kinds: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: { default: 'wrap', [breakpoints.phone]: 'nowrap' },
    gap: 4,
    paddingBlock: 10,
    paddingInline: { default: 20, [breakpoints.phone]: `calc(${layout.pageGutter} - 8px)` },
    overflowX: { default: 'visible', [breakpoints.phone]: 'auto' },
    scrollbarWidth: 'none',
  },
  kind: {
    height: { default: 30, [breakpoints.phone]: 44 },
    flexShrink: 0,
    paddingInline: 9,
    borderRadius: 8,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    whiteSpace: 'nowrap',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  kindOn: { fontWeight: 600, backgroundColor: tokens.surfaceMuted },
  many: {
    marginInlineStart: 6,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  body: { overflowX: 'auto' },
  fill: { flexGrow: 1 },
  above: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  to: { display: 'flex', gap: 10 },
  arrow: {
    width: 15,
    height: 15,
    flexShrink: 0,
    marginBlockStart: 2,
    color: tokens.mutedForeground,
  },
  now: { fontWeight: 500 },
  due: { color: tokens.warningForeground },
  cost: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.warningForeground },
  acts: { display: 'flex', justifyContent: 'flex-end', gap: 6 },
  // ---- in the hand ----
  list: { display: 'flex', flexDirection: 'column', paddingInline: layout.pageGutter },
  one: {
    paddingBlock: 14,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 15,
    lineHeight: '23px',
  },
  way: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) 20px minmax(0, 1fr)',
    alignItems: 'center',
    columnGap: 6,
    marginBlockStart: 4,
  },
  quiet: { color: tokens.mutedForeground },
  keys: { display: 'flex', gap: 8, marginBlockStart: 10 },
  key: { height: 44, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
})

/** what may be done about one of them */
const actsOn = (row: MovedRow) =>
  ({
    sync: !moveOf(row).stuck,
    // somebody nowhere has nowhere to be taken to
    remove: row.kind === 'nowhere' || row.kind === 'off',
  }) as const

const syncable = (rows: readonly MovedRow[]) => rows.filter((row) => actsOn(row).sync)

export function MovedKinds({ work, go }: { work: Roster; go: RosterGo }) {
  const { place, moved } = work
  const kinds = moved.data?.kinds ?? []
  if (kinds.length === 0) return null
  const all = kinds.reduce((sum, { many }) => sum + many, 0)
  const choices = [
    { kind: null, name: m.queue_actAll(), many: all },
    ...kinds.map(({ kind, many }) => ({ kind, name: KIND_WORD[kind](), many })),
  ]
  return (
    <div role="group" aria-label={m.people_byKind()} {...stylex.props(styles.kinds)}>
      {choices.map(({ kind, name, many }) => (
        <button
          key={kind ?? 'all'}
          type="button"
          aria-pressed={place.kind === kind}
          onClick={() => go.update({ kind: kind ?? '', page: '' }, { history: 'replace' })}
          {...stylex.props(styles.kind, place.kind === kind && styles.kindOn)}
        >
          {name}
          <span {...stylex.props(styles.many)}>{m.queue_many({ count: many })}</span>
        </button>
      ))}
    </div>
  )
}

function Nobody({ work, onClear }: { work: Roster; onClear: () => void }) {
  const { place } = work
  const sought = place.table.search.trim() !== '' || place.table.unitId !== null
  return (
    <NothingHere
      state={sought ? 'narrowed' : 'clear'}
      title={sought ? m.people_noMovedMatch() : m.people_noMoved()}
      says={sought ? m.queue_noMatchSays() : m.people_noMovedSays()}
      onClear={onClear}
    />
  )
}

export function MovedPanel({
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
  const { moved, place, may } = work
  const failures = useLoadFailure()
  const page = moved.data
  const rows = page?.items ?? []
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const asked = movedRead(work.batch.id, place)
  const { picks, picked, drop, rest } = usePicks(rows, {
    list: {
      total: page?.total ?? 0,
      read: (at) =>
        run(
          api.assessment.listParticipantPlacements({ ...asked, query: { ...asked.query, ...at } }),
        ),
    },
    keyOf: (row) => row.participantId,
    nameOf: (row) => row.displayName,
    scope: [place.kind, place.table.search, place.table.unitId].join('\n'),
  })
  const columns: readonly PlainColumn[] = [
    { key: 'who', name: m.records_participant(), width: 236 },
    { key: 'was', name: m.people_unitHere() },
    { key: 'now', name: m.people_unitNow() },
    { key: 'acts', name: m.people_acts(), width: 208, spoken: true },
  ]
  return (
    <>
      <MovedKinds work={work} go={go} />
      <FolioBody xstyle={styles.body} data-testid="moved-body">
        <AsyncSection
          pending={moved.isPending && !moved.isError}
          error={moved.isError && page === undefined ? failures.of(moved.error) : null}
          retrying={moved.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void moved.refetch()}
          skeleton={<WaitingPlain columns={columns} boxes={may} height={59} />}
          xstyle={styles.fill}
        >
          {page === undefined ? null : page.total === 0 ? (
            <Nobody work={work} onClear={go.clear} />
          ) : (
            <PlainTable
              label={m.people_moved()}
              columns={columns}
              width={780}
              rows={rows}
              rowKey={(row) => row.participantId}
              picks={may ? picks : undefined}
              stale={moved.isPlaceholderData}
              cell={(row, column) => {
                const move = moveOf(row)
                switch (column) {
                  case 'who':
                    return (
                      <NamedPerson
                        name={row.displayName}
                        number={row.businessNo}
                        sought={place.table.search}
                        onOpen={() => onOpen(row.participantId)}
                      />
                    )
                  case 'was':
                    return (
                      <>
                        {move.was}
                        <span {...stylex.props(styles.above)}>{move.wasAbove}</span>
                      </>
                    )
                  case 'now':
                    return (
                      <span {...stylex.props(styles.to)}>
                        <ArrowRightIcon aria-hidden {...stylex.props(styles.arrow)} />
                        <span>
                          <span {...stylex.props(styles.now, move.stuck && styles.due)}>
                            {move.now}
                          </span>
                          {move.nowAbove !== '' && (
                            <span {...stylex.props(styles.above)}>{move.nowAbove}</span>
                          )}
                          {move.cost !== null && (
                            <span {...stylex.props(styles.cost)}>{move.cost}</span>
                          )}
                        </span>
                      </span>
                    )
                  default:
                    return may ? <Acts row={row} onDeed={onDeed} /> : null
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
          label={m.people_movedPages()}
          shown={m.people_shown}
          picked={picked.length === 0 ? null : m.people_picked({ count: picked.length })}
          rest={rest}
          onDrop={drop}
        >
          <PickedKey
            name={m.placement_sync()}
            many={syncable(picked).length}
            onPress={() => onDeed({ kind: 'sync', rows: syncable(picked) })}
          />
          <PickedKey
            name={m.people_keep()}
            many={picked.length}
            onPress={() => onDeed({ kind: 'keep', rows: picked })}
          />
          <PickedKey
            name={m.people_remove()}
            many={picked.length}
            onPress={() => onDeed({ kind: 'remove', chosen: movedChosen(picked) })}
          />
        </ListFoot>
      )}
    </>
  )
}

function Acts({
  row,
  onDeed,
  touch = false,
}: {
  row: MovedRow
  onDeed: (deed: RosterDeed) => void
  touch?: boolean
}) {
  const { sync, remove } = actsOn(row)
  const key = touch ? { className: stylex.props(styles.key).className } : { size: 'sm' as const }
  return (
    <span {...stylex.props(touch ? styles.keys : styles.acts)}>
      <Button variant="outline" {...key} onClick={() => onDeed({ kind: 'keep', rows: [row] })}>
        {m.people_keep()}
      </Button>
      {sync && (
        <Button variant="outline" {...key} onClick={() => onDeed({ kind: 'sync', rows: [row] })}>
          {m.placement_sync()}
        </Button>
      )}
      {remove && (
        <Button
          variant="outline"
          {...key}
          onClick={() => onDeed({ kind: 'remove', chosen: movedChosen([row]) })}
        >
          {m.people_remove()}
        </Button>
      )}
    </span>
  )
}

/** the same in the hand, one under the other */
export function MovedList({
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
  const { moved, may, place } = work
  const page = moved.data
  if (page === undefined) return null
  if (page.total === 0) return <Nobody work={work} onClear={go.clear} />
  return (
    <div data-testid="moved-list" {...stylex.props(styles.list)}>
      {page.items.map((row) => {
        const move = moveOf(row)
        return (
          <section
            key={row.participantId}
            data-row={row.participantId}
            {...stylex.props(styles.one)}
          >
            <NamedPerson
              name={row.displayName}
              number={row.businessNo}
              sought={place.table.search}
              inline
              onOpen={() => onOpen(row.participantId)}
            />
            <div {...stylex.props(styles.way)}>
              <span {...stylex.props(styles.quiet)}>{move.was}</span>
              <ArrowRightIcon
                role="img"
                aria-label={m.people_becomes()}
                {...stylex.props(styles.arrow)}
              />
              <span {...stylex.props(styles.now, move.stuck && styles.due)}>{move.now}</span>
            </div>
            {move.cost !== null && <span {...stylex.props(styles.cost)}>{move.cost}</span>}
            {may && <Acts row={row} onDeed={onDeed} touch />}
          </section>
        )
      })}
    </div>
  )
}
