import * as stylex from '@stylexjs/stylex'
import { DownloadIcon, SearchIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { points } from '@qualy/web-table/points'
import { useFind } from '@qualy/web-table/use-find'
import { useWhen } from '@qualy/web-runtime/when'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Button } from '@qualy/ui/button'
import { Pager } from '@qualy/ui/pager'
import { SearchField } from '@qualy/ui/search-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PublicationAccounts, PublicationDetail } from '../api.ts'
import { type LineColumn, LineTable } from '../LineTable.tsx'
import type { ManageAt } from './place.ts'
import type { AccountSort } from './tabs.ts'
import * as m from '#messages'

// Everybody of a publication with their places and what they came to, to be
// searched, put in order and gone through one by one: a press on anybody shows
// the page they have before them.

const styles = stylex.create({
  tools: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    minHeight: 56,
    paddingBlock: 10,
    paddingInline: 36,
  },
  toolsPhone: { minHeight: 0, gap: 8, paddingBlock: '12px 6px', paddingInline: 16 },
  find: { width: 248 },
  findPhone: { width: 'auto', flexGrow: 1, flexBasis: 0 },
  glyph: { width: 14, height: 14 },
  sort: { width: 152 },
  sortPhone: { width: 'auto', flexGrow: 1, flexBasis: '100%' },
  filter: { height: 36, gap: 7, fontWeight: 400 },
  filterPhone: { height: 40, borderRadius: 20 },
  filterOn: { borderColor: tokens.foreground, backgroundColor: tokens.surfaceMuted },
  many: { color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  space: { flexGrow: 1 },
  said: { fontSize: 13, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  export: { height: 36, gap: 7 },
  exportPhone: { width: 44, height: 44, paddingInline: 0 },
  icon: { width: 15, height: 15 },
  page: { paddingInline: 36, paddingBlockEnd: 40 },
  pagePhone: { paddingInline: 16, paddingBlockEnd: 24 },
  stale: { opacity: 0.55 },
  none: { margin: 0, paddingBlock: 44, textAlign: 'center', color: tokens.mutedForeground },
  foot: { paddingBlockStart: 16 },
  // ---- what is in the lines ----
  quiet: { color: tokens.mutedForeground },
  figure: { color: tokens.surfaceMutedForeground },
  less: { color: tokens.danger },
  strong: { fontWeight: 600 },
  up: { fontWeight: 500, color: tokens.successForeground },
  moved: { fontWeight: 500 },
  due: { color: tokens.warningForeground },
  person: {
    maxWidth: '100%',
    padding: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    font: 'inherit',
    fontWeight: 500,
    textAlign: 'start',
    backgroundColor: 'transparent',
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  // ---- on a phone ----
  card: {
    boxSizing: 'border-box',
    display: 'flex',
    width: '100%',
    minHeight: 58,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    font: 'inherit',
    textAlign: 'start',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  cardPlace: { minWidth: 38, flexShrink: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  cardWords: { minWidth: 0, flexGrow: 1 },
  cardName: { display: 'block', overflowWrap: 'anywhere', fontWeight: 500 },
  cardLine: {
    display: 'block',
    fontSize: 13,
    lineHeight: '18px',
    fontVariantNumeric: 'tabular-nums',
  },
  cardEnd: { flexShrink: 0, textAlign: 'end', fontVariantNumeric: 'tabular-nums' },
})

type Row = PublicationAccounts['items'][number]

/** past this many groups the total goes first and the rest by, under a hand */
const MOST_BESIDE = 5

const signed = (change: string) => `${Number(change) > 0 ? '+' : ''}${points(change)}`

export function AccountsTools({
  publication,
  accounts,
  at,
  onExport,
  compact,
}: {
  publication: PublicationDetail
  accounts: PublicationAccounts | undefined
  at: ManageAt
  onExport: () => void
  compact: boolean
}) {
  const number = useTerm(authTerms.businessNumber)
  const find = useFind(at.q, (q) => at.go({ q }))
  const { previous } = publication
  const watched = publication.seen !== null
  const sorts: readonly (readonly [AccountSort, string])[] = [
    ['rank', m.order_rank()],
    ['number', m.order_number({ businessNo: number })],
    ['name', m.order_name()],
    ...(previous === null ? [] : [['change', m.order_change()] as const]),
    ...(watched ? [['seen', m.order_seen()] as const] : []),
  ]
  const filter = (only: 'moved' | 'unseen', name: string, many: number) => (
    <Button
      variant="outline"
      aria-pressed={at.only === only}
      onClick={() => at.go({ only: at.only === only ? '' : only })}
      className={
        stylex.props(
          styles.filter,
          compact && styles.filterPhone,
          at.only === only && styles.filterOn,
        ).className
      }
    >
      {name}
      <span {...stylex.props(styles.many)}>{m.figure_people({ count: many })}</span>
    </Button>
  )
  const narrowed = at.q !== '' || at.only !== ''
  return (
    <div {...stylex.props(styles.tools, compact && styles.toolsPhone)}>
      <SearchField
        aria-label={m.accounts_find()}
        placeholder={m.people_findNumbers({ businessNo: number })}
        lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
        input={find}
        xstyle={compact ? styles.findPhone : styles.find}
      />
      {compact && (
        <Button
          variant="outline"
          aria-label={m.export_title()}
          onClick={onExport}
          className={stylex.props(styles.exportPhone).className}
        >
          <DownloadIcon aria-hidden {...stylex.props(styles.icon)} />
        </Button>
      )}
      <Select value={at.sort} onValueChange={(sort) => at.go({ sort: sort as AccountSort })}>
        <SelectTrigger
          aria-label={m.people_order()}
          xstyle={compact ? styles.sortPhone : styles.sort}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {sorts.map(([value, name]) => (
            <SelectItem key={value} value={value}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {accounts?.moved != null && filter('moved', m.accounts_moved(), accounts.moved)}
      {accounts?.unseen != null && filter('unseen', m.seen_not(), accounts.unseen)}
      {!compact && (
        <>
          <span {...stylex.props(styles.space)} />
          {narrowed && accounts !== undefined && (
            <span role="status" {...stylex.props(styles.said)}>
              {m.units_people({ count: accounts.total })}
            </span>
          )}
          <Button
            variant="outline"
            onClick={onExport}
            className={stylex.props(styles.export).className}
          >
            <DownloadIcon aria-hidden {...stylex.props(styles.icon)} />
            {m.act_export()}
          </Button>
        </>
      )}
    </div>
  )
}

function useColumns(
  publication: PublicationDetail,
  { levels, items }: PublicationAccounts,
  onOpen: (row: Row) => void,
): readonly LineColumn<Row>[] {
  const number = useTerm(authTerms.businessNumber)
  const { moment } = useWhen()
  const { groups, previous, seen } = publication
  const wide = groups.length > MOST_BESIDE
  const total: LineColumn<Row> = {
    key: 'total',
    name: m.results_total(),
    least: wide ? 84 : 54,
    ...(wide ? {} : { share: 0.4 }),
    end: true,
    cell: (row) => <span {...stylex.props(styles.strong)}>{points(row.total)}</span>,
  }
  const values = groups.map(({ id, name }, index): LineColumn<Row> => ({
    key: id,
    name,
    least: wide ? 96 : 76,
    share: 0.6,
    end: true,
    cell: (row) => {
      const value = row.groups[index]
      return value === undefined ? (
        ''
      ) : (
        <span {...stylex.props(styles.figure, Number(value) < 0 && styles.less)}>
          {points(value)}
        </span>
      )
    },
  }))
  return [
    ...levels.map(({ id, name }, index): LineColumn<Row> => ({
      key: id,
      name: m.ring_kind({ kind: name ?? 'none' }),
      least: 54,
      cell: ({ places }) => {
        const place = places[index]
        return place == null ? (
          ''
        ) : (
          // the widest is the one the list is in the order of
          <span {...stylex.props(index === 0 ? styles.strong : styles.quiet)}>
            {m.figure_people({ count: place })}
          </span>
        )
      },
    })),
    ...(items.some(({ businessNo }) => businessNo !== null)
      ? [
          {
            key: 'number',
            name: number,
            least: 86,
            share: 0.5,
            cell: ({ businessNo }: Row) => (
              <span {...stylex.props(styles.quiet)}>{businessNo}</span>
            ),
          },
        ]
      : []),
    {
      key: 'name',
      name: m.results_name(),
      least: 64,
      share: 0.6,
      cell: (row) => (
        <button
          type="button"
          title={row.displayName}
          aria-label={m.accounts_open({ name: row.displayName })}
          onClick={(event) => {
            event.stopPropagation()
            onOpen(row)
          }}
          {...stylex.props(styles.person)}
        >
          {row.displayName}
        </button>
      ),
    },
    {
      key: 'unit',
      name: m.people_unit(),
      least: 100,
      share: 1.4,
      cell: ({ unit }) => (
        <span title={unit ?? undefined} {...stylex.props(styles.quiet)}>
          {unit}
        </span>
      ),
    },
    ...(wide ? [total, ...values] : [...values, total]),
    ...(previous === null
      ? []
      : [
          {
            key: 'change',
            name: m.accounts_against({ name: previous.name }),
            least: 76,
            share: 0.5,
            end: true,
            cell: ({ change }: Row) =>
              change === null || Number(change) === 0 ? (
                ''
              ) : (
                <span {...stylex.props(Number(change) > 0 ? styles.up : styles.moved)}>
                  {signed(change)}
                </span>
              ),
          },
        ]),
    ...(seen === null
      ? []
      : [
          {
            key: 'seen',
            name: m.export_seen(),
            least: 110,
            share: 0.5,
            end: true,
            cell: ({ seenAt }: Row) => (
              <span {...stylex.props(seenAt === null ? styles.due : styles.quiet)}>
                {seenAt === null ? m.seen_not() : moment(Date.parse(seenAt))}
              </span>
            ),
          },
        ]),
  ]
}

function DeskList({
  publication,
  accounts,
  onOpen,
}: {
  publication: PublicationDetail
  accounts: PublicationAccounts
  onOpen: (row: Row) => void
}) {
  const columns = useColumns(publication, accounts, onOpen)
  return (
    <LineTable
      label={m.accounts_title()}
      columns={columns}
      rows={accounts.items}
      rowKey={({ participantId }) => participantId}
      onOpen={onOpen}
      testId="account-row"
    />
  )
}

function PhoneList({
  accounts,
  onOpen,
}: {
  accounts: PublicationAccounts
  onOpen: (row: Row) => void
}) {
  const { moment } = useWhen()
  return (
    <div role="list" aria-label={m.accounts_title()}>
      {accounts.items.map((row) => (
        <div role="listitem" key={row.participantId}>
          <button
            type="button"
            data-testid="account-row"
            aria-label={m.accounts_open({ name: row.displayName })}
            onClick={() => onOpen(row)}
            {...stylex.props(styles.card)}
          >
            <span {...stylex.props(styles.cardPlace)}>
              {row.places[0] == null ? '' : m.figure_people({ count: row.places[0] })}
            </span>
            <span {...stylex.props(styles.cardWords)}>
              <span {...stylex.props(styles.cardName)}>{row.displayName}</span>
              {row.unit !== null && (
                <span {...stylex.props(styles.cardLine, styles.quiet)}>{row.unit}</span>
              )}
              {accounts.unseen !== null && (
                <span
                  {...stylex.props(
                    styles.cardLine,
                    row.seenAt === null ? styles.due : styles.quiet,
                  )}
                >
                  {row.seenAt === null
                    ? m.seen_not()
                    : m.fact_seenAt({ at: moment(Date.parse(row.seenAt)) })}
                </span>
              )}
            </span>
            <span {...stylex.props(styles.cardEnd)}>
              <span {...stylex.props(styles.strong)}>{points(row.total)}</span>
              {row.change !== null && Number(row.change) !== 0 && (
                <span
                  {...stylex.props(
                    styles.cardLine,
                    Number(row.change) > 0 ? styles.up : styles.moved,
                  )}
                >
                  {signed(row.change)}
                </span>
              )}
            </span>
          </button>
        </div>
      ))}
    </div>
  )
}

export function AccountsList({
  publication,
  accounts,
  stale,
  at,
  compact,
}: {
  publication: PublicationDetail
  accounts: PublicationAccounts
  stale: boolean
  at: ManageAt
  compact: boolean
}) {
  const { items, total, page, pageSize } = accounts
  const open = ({ participantId }: Row) => at.go({ person: participantId })
  if (items.length === 0)
    return (
      <p data-testid="people-none" {...stylex.props(styles.none)}>
        {m.people_none()}
      </p>
    )
  return (
    <div
      aria-busy={stale}
      {...stylex.props(styles.page, compact && styles.pagePhone, stale && styles.stale)}
    >
      {compact ? (
        <PhoneList accounts={accounts} onOpen={open} />
      ) : (
        <DeskList publication={publication} accounts={accounts} onOpen={open} />
      )}
      {total > pageSize && (
        <div {...stylex.props(styles.foot)}>
          <Pager
            page={page}
            pageSize={pageSize}
            total={total}
            label={m.pages_label()}
            touch={compact}
            onPage={(next) => at.go({ page: next })}
          />
        </div>
      )}
    </div>
  )
}
