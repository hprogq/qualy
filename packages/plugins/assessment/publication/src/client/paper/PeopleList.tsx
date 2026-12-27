import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { points } from '@qualy/web-table/points'
import { useFind } from '@qualy/web-table/use-find'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Button } from '@qualy/ui/button'
import { Pager } from '@qualy/ui/pager'
import { SearchField } from '@qualy/ui/search-field'
import { SearchSelect } from '@qualy/ui/search-select'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { SeenList, SeenPeople, SeenPerson } from '../api.ts'
import { type LineColumn, LineTable } from '../LineTable.tsx'
import { useMark } from './mark.ts'
import type { PaperAt } from './place.ts'
import * as m from '#messages'

// The others of a publication, as far as they are opened: who they are and
// what they came to. Lines rather than cells with edges, in one table where
// there is more to a person than a total and in two or three beside each other
// where there is not.

const styles = stylex.create({
  tools: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginInlineStart: 'auto',
  },
  toolsPhone: { width: '100%', paddingBlockStart: 10 },
  find: { width: 220 },
  findPhone: { width: '100%' },
  glyph: { width: 14, height: 14 },
  order: { width: 136 },
  part: { width: 176 },
  half: { flexGrow: 1, flexBasis: '40%', width: 'auto' },
  // ---- the table ----
  page: { paddingInline: 36, paddingBlockEnd: 40 },
  pagePhone: { paddingInline: 16, paddingBlockEnd: 28 },
  quiet: { color: tokens.mutedForeground },
  figure: { color: tokens.surfaceMutedForeground },
  less: { color: tokens.danger },
  name: { fontWeight: 500 },
  strong: { fontWeight: 600, color: tokens.foreground },
  tag: { marginInlineStart: 8, fontSize: 12.5, fontWeight: 400, color: tokens.mutedForeground },
  mark: {
    marginInlineStart: 8,
    paddingBlock: 2,
    paddingInline: 7,
    borderRadius: 5,
    fontSize: 12,
    fontWeight: 500,
    color: tokens.background,
    backgroundColor: tokens.foreground,
  },
  stale: { opacity: 0.55 },
  none: { margin: 0, paddingBlock: 40, textAlign: 'center', color: tokens.mutedForeground },
  foot: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingBlockStart: 16 },
  // ---- on a phone ----
  card: {
    display: 'flex',
    minHeight: 54,
    alignItems: 'center',
    gap: 12,
    marginInline: -10,
    paddingBlock: 7,
    paddingInline: 10,
    borderRadius: 9,
  },
  cardSelf: { backgroundColor: tokens.surfaceMuted },
  cardPlace: { minWidth: 34, flexShrink: 0, fontVariantNumeric: 'tabular-nums' },
  cardWords: { minWidth: 0, flexGrow: 1 },
  cardName: { display: 'block', overflowWrap: 'anywhere', fontWeight: 500 },
  cardLine: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 12,
    fontSize: 13,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  cardTotal: { flexShrink: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
})

const ANYWHERE = 'all'
/** past this many figures the total goes first and the rest by, under a hand */
const MOST_BESIDE = 5
/** as few as this and they stand in one column, however wide the room */
const FEW = 8

const orderWord = (order: SeenList['order'], number: string) =>
  order === 'rank'
    ? m.order_rank()
    : order === 'number'
      ? m.order_number({ businessNo: number })
      : m.order_name()

/** what narrows the list and puts it in order; it stands on the line of the tabs */
export function PeopleTools({
  list,
  people,
  at,
  compact,
}: {
  list: SeenList
  people: SeenPeople | undefined
  at: PaperAt
  compact: boolean
}) {
  const number = useTerm(authTerms.businessNumber)
  const find = useFind(at.q, (q) => at.go({ q }))
  const { orders } = list
  const parts = people?.parts ?? []
  return (
    <div {...stylex.props(styles.tools, compact && styles.toolsPhone)}>
      {orders.length > 1 && (
        <Select
          value={orders.find((one) => one === at.order) ?? list.order}
          onValueChange={(order) => at.go({ order })}
        >
          <SelectTrigger
            aria-label={m.people_order()}
            xstyle={compact ? styles.half : styles.order}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {orders.map((order) => (
              <SelectItem key={order} value={order}>
                {orderWord(order, number)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {(parts.length > 0 || at.unit !== '') && (
        <SearchSelect
          id={`people-part-${compact ? 'phone' : 'desk'}`}
          aria-label={people?.partsOf ?? m.people_unit()}
          value={at.unit === '' ? ANYWHERE : at.unit}
          options={[
            {
              value: ANYWHERE,
              label: m.people_partAll({ kind: people?.partsOf ?? 'none' }),
            },
            ...parts.map(({ id, name }) => ({ value: id, label: name })),
          ]}
          placeholder={m.people_unit()}
          noMatches={m.level_none()}
          onValueChange={(unit) => at.go({ unit: unit === ANYWHERE ? '' : unit })}
          xstyle={compact ? styles.half : styles.part}
        />
      )}
      <SearchField
        aria-label={m.people_find()}
        placeholder={
          list.numbers ? m.people_findNumbers({ businessNo: number }) : m.people_findUnits()
        }
        lead={<SearchIcon aria-hidden {...stylex.props(styles.glyph)} />}
        input={find}
        xstyle={compact ? styles.findPhone : styles.find}
      />
    </div>
  )
}

type Column = LineColumn<SeenPerson>

function useColumns(list: SeenList, people: SeenPeople): readonly Column[] {
  const number = useTerm(authTerms.businessNumber)
  const ranked = [...people.items, ...(people.own === null ? [] : [people.own])].some(
    ({ place }) => place !== null,
  )
  const wide = list.columns.length > MOST_BESIDE
  const total: Column = {
    key: 'total',
    name: m.results_total(),
    least: wide ? 84 : 68,
    ...(list.columns.length === 0 || wide ? {} : { share: 1 }),
    end: true,
    cell: (row) => <span {...stylex.props(styles.strong)}>{points(row.total)}</span>,
  }
  const values = list.columns.map(({ id, name }, index): Column => ({
    key: id,
    name,
    least: wide ? 96 : 76,
    share: 1,
    end: true,
    cell: ({ values: of }) => {
      const value = of[index]
      return value == null ? (
        ''
      ) : (
        <span {...stylex.props(styles.figure, Number(value) < 0 && styles.less)}>
          {points(value)}
        </span>
      )
    },
  }))
  return [
    ...(ranked
      ? [
          {
            key: 'place',
            name: m.results_place(),
            least: 48,
            cell: ({ place, self }: SeenPerson) =>
              place === null ? (
                ''
              ) : (
                <span {...stylex.props(self ? styles.strong : styles.quiet)}>
                  {m.figure_people({ count: place })}
                </span>
              ),
          },
        ]
      : []),
    ...(list.numbers
      ? [
          {
            key: 'number',
            name: number,
            least: 88,
            share: 0.9,
            cell: ({ businessNo }: SeenPerson) => (
              <span {...stylex.props(styles.quiet)}>{businessNo}</span>
            ),
          },
        ]
      : []),
    {
      key: 'name',
      name: m.results_name(),
      least: 112,
      share: 1.3,
      cell: ({ displayName, self, tag }) => (
        <>
          <span {...stylex.props(styles.name)}>{displayName}</span>
          {tag !== null && <span {...stylex.props(styles.tag)}>{m.results_tag({ tag })}</span>}
          {self && <span {...stylex.props(styles.mark)}>{m.results_self()}</span>}
        </>
      ),
    },
    ...(people.unitsOf === null
      ? []
      : [
          {
            key: 'unit',
            name: people.unitsOf,
            least: 104,
            share: 1.3,
            cell: ({ unit }: SeenPerson) => <span {...stylex.props(styles.quiet)}>{unit}</span>,
          },
        ]),
    ...(wide ? [total, ...values] : [...values, total]),
  ]
}

function DeskList({
  list,
  people,
  near,
  nearAt,
  onNear,
}: {
  list: SeenList
  people: SeenPeople
  near: number | null
  /** which piece of the ring a line is; null where the list is not of the whole unit */
  nearAt: ((index: number) => number) | null
  onNear: (at: number | null) => void
}) {
  const columns = useColumns(list, people)
  const rows = [...(people.own === null ? [] : [people.own]), ...people.items]
  const pinned = rows.length - people.items.length
  return (
    <LineTable
      label={m.tab_people()}
      columns={columns}
      rows={rows}
      rowKey={({ id }, index) => `${id} ${index < pinned ? 'own' : ''}`}
      split={list.shows === 'total' && rows.length > FEW}
      isOwn={({ self }) => self}
      testId="published-person"
      {...(nearAt === null
        ? {}
        : {
            near: near === null ? null : near - nearAt(0) + pinned,
            onNear: (index: number | null) =>
              onNear(index === null || index < pinned ? null : nearAt(index - pinned)),
          })}
    />
  )
}

function PhoneList({ list, people }: { list: SeenList; people: SeenPeople }) {
  const rows = [...(people.own === null ? [] : [people.own]), ...people.items]
  return (
    <div role="list" aria-label={m.tab_people()}>
      {rows.map((row, index) => (
        <div
          key={`${row.id} ${String(index === 0 && people.own !== null)}`}
          role="listitem"
          data-testid="published-person"
          data-self={row.self || undefined}
          {...stylex.props(styles.card, row.self && styles.cardSelf)}
        >
          {row.place !== null && (
            <span {...stylex.props(styles.cardPlace, row.self ? styles.strong : styles.quiet)}>
              {m.figure_people({ count: row.place })}
            </span>
          )}
          <span {...stylex.props(styles.cardWords)}>
            <span {...stylex.props(styles.cardName)}>
              {row.displayName}
              {row.tag !== null && (
                <span {...stylex.props(styles.tag)}>{m.results_tag({ tag: row.tag })}</span>
              )}
              {row.self && <span {...stylex.props(styles.mark)}>{m.results_self()}</span>}
            </span>
            <span {...stylex.props(styles.cardLine)}>
              {row.businessNo !== null && <span>{row.businessNo}</span>}
              {people.unitsOf !== null && row.unit !== null && <span>{row.unit}</span>}
            </span>
            {list.columns.length > 0 && (
              <span {...stylex.props(styles.cardLine)}>
                {list.columns.map(({ id, name }, column) => {
                  const value = row.values[column]
                  return value == null ? null : (
                    <span key={id}>{m.results_value({ name, value: points(value) })}</span>
                  )
                })}
              </span>
            )}
          </span>
          <span {...stylex.props(styles.cardTotal)}>{points(row.total)}</span>
        </div>
      ))}
    </div>
  )
}

export function PeopleList({
  list,
  people,
  stale,
  at,
  near,
  nearAt,
  onNear,
  compact,
}: {
  list: SeenList
  people: SeenPeople
  /** the lines are still of what was asked before */
  stale: boolean
  at: PaperAt
  near: number | null
  nearAt: ((index: number) => number) | null
  onNear: (at: number | null) => void
  compact: boolean
}) {
  const mark = useMark('list', true)
  const { total, page, pageSize, ownPage } = people
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (total === 0)
    return (
      <p data-testid="people-none" {...stylex.props(styles.none)}>
        {m.people_none()}
      </p>
    )
  return (
    <div
      aria-busy={stale}
      {...stylex.props(styles.page, compact && styles.pagePhone, stale && styles.stale, mark)}
    >
      {compact ? (
        <PhoneList list={list} people={people} />
      ) : (
        <DeskList list={list} people={people} near={near} nearAt={nearAt} onNear={onNear} />
      )}
      {pages > 1 && (
        <div {...stylex.props(styles.foot)}>
          {ownPage !== null && ownPage !== page && (
            <Button variant="outline" size="sm" onClick={() => at.go({ page: ownPage })}>
              {m.people_toSelf()}
            </Button>
          )}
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
