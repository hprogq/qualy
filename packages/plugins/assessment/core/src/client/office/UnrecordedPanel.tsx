import * as stylex from '@stylexjs/stylex'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { FolioBody } from '@qualy/ui/folio'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { ListFoot, PickedKey } from '../table/ListFoot.tsx'
import { Marked } from '../table/Marked.tsx'
import { type PlainColumn, PlainTable } from '../table/PlainTable.tsx'
import type { TableMoves } from '../table/use-place.ts'
import type { OfficeDeed } from './deeds.ts'
import { OFFICE_ROWS } from './reads.ts'
import { targetNote } from './refusal-words.ts'
import type { Office, UnrecordedRow } from './use-office.ts'
import { type PeopleWithout, usePeopleWithout } from './use-people-without.ts'
import { WaitingPlain } from '../table/Waiting.tsx'
import * as m from '#messages'

// Whoever nothing is recorded for on a question yet, to be recorded on one by
// one or several at once.

const styles = stylex.create({
  body: { overflowX: 'auto' },
  fill: { flexGrow: 1 },
  who: { display: 'flex', minWidth: 0, alignItems: 'baseline', gap: 8 },
  name: { fontWeight: 500 },
  number: {
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  quiet: { color: tokens.mutedForeground },
  // a key stands in a line no higher than its words make it
  acts: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    marginBlock: -5,
  },
  why: { fontSize: 13, color: tokens.mutedForeground },
  // ---- in the hand ----
  row: {
    display: 'flex',
    minHeight: 60,
    alignItems: 'center',
    gap: 13,
    paddingBlock: 6,
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 15,
    lineHeight: '22px',
    cursor: 'pointer',
  },
  seat: { width: 18, flexShrink: 0 },
  stacked: { minWidth: 0 },
  under: { display: 'block' },
  end: {
    minWidth: 0,
    marginInlineStart: 'auto',
    textAlign: 'end',
    fontSize: 14,
  },
})

export function EverybodyHas({ work, onClear }: { work: Office; onClear: () => void }) {
  const { search, unitId } = work.place.table
  const sought = search.trim() !== '' || unitId !== null
  return (
    <NothingHere
      state={sought ? 'narrowed' : 'none'}
      title={sought ? m.roster_noMatch() : m.office_noneOpen()}
      says={sought ? m.queue_noMatchSays() : m.office_noneOpenSays()}
    >
      {sought && (
        <Button variant="outline" onClick={onClear}>
          {m.queue_clear()}
        </Button>
      )}
    </NothingHere>
  )
}

const noteOf = (work: Office, row: UnrecordedRow) =>
  targetNote(row, { maxEntries: work.item?.maxEntries ?? null, item: work.item })

export function UnrecordedPanel({
  work,
  moves,
  onClear,
  onDeed,
}: {
  work: Office
  moves: TableMoves
  onClear: () => void
  onDeed: (deed: OfficeDeed) => void
}) {
  const { unrecorded, place, may } = work
  const failures = useLoadFailure()
  const page = unrecorded.data
  const { picks, chosen, picked, drop, rows, able } = usePeopleWithout(work)
  const sought = place.table.search
  const record = (people: readonly UnrecordedRow[]) =>
    onDeed({ kind: 'record', itemId: place.itemId, people })
  const columns: readonly PlainColumn[] = [
    { key: 'who', name: m.records_participant() },
    { key: 'unit', name: m.records_unit(), width: 230 },
    { key: 'above', name: m.office_above(), width: 230 },
    { key: 'acts', name: m.people_acts(), width: 156, spoken: true },
  ]
  return (
    <>
      <FolioBody xstyle={styles.body} data-testid="unrecorded-body">
        <AsyncSection
          pending={unrecorded.isPending && !unrecorded.isError}
          error={unrecorded.isError && page === undefined ? failures.of(unrecorded.error) : null}
          retrying={unrecorded.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void unrecorded.refetch()}
          skeleton={<WaitingPlain columns={columns} boxes={may} />}
          xstyle={styles.fill}
        >
          {page === undefined ? null : page.total === 0 ? (
            <EverybodyHas work={work} onClear={onClear} />
          ) : (
            <PlainTable
              label={m.office_open()}
              columns={columns}
              width={760}
              rows={rows}
              rowKey={(row) => row.participantId}
              picks={may ? picks : undefined}
              stale={unrecorded.isPlaceholderData}
              cell={(row, column) => {
                switch (column) {
                  case 'who':
                    return (
                      <span {...stylex.props(styles.who)}>
                        <span {...stylex.props(styles.name)}>
                          <Marked text={row.name} sought={sought} />
                        </span>
                        <span {...stylex.props(styles.number)}>
                          <Marked text={row.businessNo ?? ''} sought={sought} />
                        </span>
                      </span>
                    )
                  case 'unit':
                    return <Marked text={row.unitName ?? ''} sought={sought} />
                  case 'above':
                    return <span {...stylex.props(styles.quiet)}>{row.above}</span>
                  default: {
                    const note = noteOf(work, row)
                    return may ? (
                      <span {...stylex.props(styles.acts)}>
                        {note !== null && <span {...stylex.props(styles.why)}>{note}</span>}
                        {able(row) && (
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={m.office_recordFor({ name: row.name })}
                            onClick={() => record([row])}
                          >
                            {m.office_record()}
                          </Button>
                        )}
                      </span>
                    ) : null
                  }
                }
              }}
            />
          )}
        </AsyncSection>
      </FolioBody>
      {page !== undefined && (
        <ListFoot
          page={page.page}
          size={OFFICE_ROWS}
          total={page.total}
          moves={moves}
          label={m.office_openPages()}
          shown={m.people_shown}
          picked={picked.length === 0 ? null : m.people_picked({ count: picked.length })}
          onDrop={drop}
        >
          <PickedKey name={m.office_record()} many={chosen.length} onPress={() => record(chosen)} />
        </ListFoot>
      )}
    </>
  )
}

/** the same people in the hand: a press takes one, and the key at the foot says how many */
export function UnrecordedList({ work, taking }: { work: Office; taking: PeopleWithout }) {
  const { rows, picks, able } = taking
  const sought = work.place.table.search
  return (
    <div data-testid="unrecorded-list">
      {rows.map((row) => {
        const note = noteOf(work, row)
        return (
          <label key={row.participantId} data-row={row.participantId} {...stylex.props(styles.row)}>
            {work.may && (
              <span {...stylex.props(styles.seat)}>
                {able(row) && (
                  <Checkbox
                    aria-label={m.table_pick({ name: row.name })}
                    checked={picks.has(row)}
                    onCheckedChange={() => picks.toggle(row)}
                  />
                )}
              </span>
            )}
            <span {...stylex.props(styles.stacked)}>
              <span {...stylex.props(styles.name)}>
                <Marked text={row.name} sought={sought} />
              </span>
              <span {...stylex.props(styles.number, styles.under)}>
                <Marked text={row.businessNo ?? ''} sought={sought} />
              </span>
            </span>
            <span {...stylex.props(styles.end)}>
              {row.unitName}
              {note !== null && <span {...stylex.props(styles.number, styles.under)}>{note}</span>}
            </span>
          </label>
        )
      })}
    </div>
  )
}
