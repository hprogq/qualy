import * as stylex from '@stylexjs/stylex'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody } from '@qualy/ui/folio'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '../batch/when.ts'
import { ClaimName } from '../claims/ClaimName.tsx'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import { NamedPerson } from '../table/NamedPerson.tsx'
import { ListFoot } from '../table/ListFoot.tsx'
import { Marked } from '../table/Marked.tsx'
import { type PlainColumn, PlainTable } from '../table/PlainTable.tsx'
import type { TableMoves } from '../table/use-place.ts'
import { OFFICE_ROWS } from './reads.ts'
import type { Office } from './use-office.ts'
import { WaitingPlain } from '../table/Waiting.tsx'
import * as m from '#messages'

// What the office took back again: what it was, why it was taken back, when
// and by whom. A record keeps everything it said.

const styles = stylex.create({
  body: { overflowX: 'auto' },
  fill: { flexGrow: 1 },
  item: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  why: { overflowWrap: 'anywhere' },
  at: { fontVariantNumeric: 'tabular-nums' },
  by: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  // ---- in the hand ----
  row: {
    display: 'block',
    boxSizing: 'border-box',
    width: '100%',
    paddingBlock: 12,
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 15,
    lineHeight: '22px',
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  line: { display: 'flex', alignItems: 'baseline', gap: 8 },
  name: { fontWeight: 500 },
  when: { marginInlineStart: 'auto', flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  quiet: { fontSize: 13, color: tokens.mutedForeground },
})

export function NothingRevoked({ work, onClear }: { work: Office; onClear: () => void }) {
  const { search, unitId } = work.place.table
  const sought = search.trim() !== '' || unitId !== null
  return (
    <NothingHere
      state={sought ? 'narrowed' : 'none'}
      title={sought ? m.office_noMatch() : m.office_noneRevoked()}
      says={sought ? m.queue_noMatchSays() : m.office_noneRevokedSays()}
    >
      {sought && (
        <Button variant="outline" onClick={onClear}>
          {m.queue_clear()}
        </Button>
      )}
    </NothingHere>
  )
}

export function RevokedPanel({
  work,
  moves,
  onOpen,
  onClear,
}: {
  work: Office
  moves: TableMoves
  onOpen: (entryId: string) => void
  onClear: () => void
}) {
  const { revoked, place } = work
  const failures = useLoadFailure()
  const when = useWhen()
  const page = revoked.data
  const sought = place.table.search
  const columns: readonly PlainColumn[] = [
    { key: 'who', name: m.records_participant(), width: 182 },
    { key: 'was', name: m.office_was() },
    { key: 'why', name: m.office_whyRevoked() },
    { key: 'at', name: m.office_revokedAt(), width: 178 },
  ]
  return (
    <>
      <FolioBody xstyle={styles.body} data-testid="revoked-body">
        <AsyncSection
          pending={revoked.isPending && !revoked.isError}
          error={revoked.isError && page === undefined ? failures.of(revoked.error) : null}
          retrying={revoked.isFetching}
          headingLevel={2}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void revoked.refetch()}
          skeleton={<WaitingPlain columns={columns} height={59} />}
          xstyle={styles.fill}
        >
          {page === undefined ? null : page.total === 0 ? (
            <NothingRevoked work={work} onClear={onClear} />
          ) : (
            <PlainTable
              label={m.office_revoked()}
              columns={columns}
              width={760}
              rows={page.items}
              rowKey={(row) => row.entryId}
              stale={revoked.isPlaceholderData}
              cell={(row, column) => {
                switch (column) {
                  case 'who':
                    return (
                      <NamedPerson
                        name={row.participantName}
                        number={row.businessNo}
                        sought={sought}
                        onOpen={() => onOpen(row.entryId)}
                      />
                    )
                  case 'was':
                    return (
                      <>
                        {place.itemId === null && (
                          <span {...stylex.props(styles.item)}>
                            <Marked text={row.itemTitle} sought={sought} />
                          </span>
                        )}
                        <ClaimName name={row.name} question={row.itemTitle} wraps />
                      </>
                    )
                  case 'why':
                    return <span {...stylex.props(styles.why)}>{row.reason}</span>
                  default:
                    return (
                      <span {...stylex.props(styles.at)}>
                        {when.moment(Date.parse(row.at))}
                        <span {...stylex.props(styles.by)}>{row.byName ?? m.records_nobody()}</span>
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
          size={OFFICE_ROWS}
          total={page.total}
          moves={moves}
          label={m.office_revokedPages()}
          shown={m.queue_shown}
          picked={null}
          onDrop={() => {}}
        />
      )}
    </>
  )
}

/** the same in the hand */
export function RevokedList({ work, onOpen }: { work: Office; onOpen: (entryId: string) => void }) {
  const when = useWhen()
  const { place, revoked } = work
  return (
    <div data-testid="revoked-list">
      {(revoked.data?.items ?? []).map((row) => (
        <button
          key={row.entryId}
          type="button"
          data-row={row.entryId}
          onClick={() => onOpen(row.entryId)}
          {...stylex.props(styles.row)}
        >
          <span {...stylex.props(styles.line)}>
            <span {...stylex.props(styles.name)}>
              <Marked text={row.participantName} sought={place.table.search} />
            </span>
            <span {...stylex.props(styles.quiet)}>{row.businessNo}</span>
            <span {...stylex.props(styles.when)}>{when.moment(Date.parse(row.at))}</span>
          </span>
          {place.itemId === null && <span {...stylex.props(styles.item)}>{row.itemTitle}</span>}
          <ClaimName name={row.name} question={row.itemTitle} />
          <span {...stylex.props(styles.item)}>
            {[row.reason, row.byName].filter((one) => one !== null).join(m.records_comma())}
          </span>
        </button>
      ))}
    </div>
  )
}
