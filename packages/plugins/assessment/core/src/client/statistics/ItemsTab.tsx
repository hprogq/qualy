import { useEffect, useMemo, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PageLink, usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLead } from '../round-claims/use-lead.ts'
import { ChoiceMenu } from './ChoiceMenu.tsx'
import type { ItemDto, ItemsDto } from './dto.ts'
import { lasting, percent, score, useWhole } from './format.ts'
import { tones } from './marks.stylex.ts'
import { part, table } from './part-styles.ts'
import { pieceFor, piecesOf, shareFor } from './pieces.ts'
import { sheet } from './widths.stylex.ts'
import * as m from '#messages'

// What each question takes to review against what it does to who gets a place,
// on either side of one line: how many claims there are of it to the left, and
// how much of the places would go to others without it to the right.

const styles = stylex.create({
  part: { paddingBlock: '18px 20px' },
  row: { minHeight: 34 },
  rowPhone: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 },
  whole: { gridColumn: '1 / -1' },
  table: { marginBlockStart: 16 },
  line: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 17fr) minmax(0, 27fr) minmax(0, 27fr) 58px 58px 92px 76px',
      [sheet.tight]: 'minmax(0, 17fr) minmax(0, 27fr) minmax(0, 27fr) 56px 56px',
    },
    alignItems: 'center',
    columnGap: 14,
  },
  heads: {
    alignItems: 'end',
    paddingBlockEnd: 9,
    fontSize: 13,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  item: {
    height: 42,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceInset },
  },
  // the one somebody came for, over the edges of the table
  sought: {
    backgroundColor: tokens.selectedSurface,
    boxShadow: `-10px 0 0 ${tokens.selectedSurface}, 10px 0 0 ${tokens.selectedSurface}`,
  },
  soughtIdle: { fontWeight: 600, color: tokens.foreground },
  pair: { display: 'flex', justifyContent: 'space-between', gap: 8 },
  each: { fontSize: 12 },
  endHead: { textAlign: 'end', overflowWrap: 'break-word' },
  less: { display: { default: 'block', [sheet.tight]: 'none' } },
  name: { minWidth: 0, fontWeight: 500 },
  link: {
    color: tokens.foreground,
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 4,
  },
  left: {
    display: 'flex',
    height: 42,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 9,
    marginInlineEnd: -7,
    paddingInlineEnd: 8,
    borderInlineEndWidth: 1,
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.border,
  },
  right: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 9, marginInlineStart: 1 },
  count: { fontSize: 13, color: tokens.surfaceMutedForeground },
  effect: { fontSize: 13, fontWeight: 500 },
  pieces: { display: 'flex', flexShrink: 0, height: 14 },
  piece: { borderRadius: 1.5 },
  wide: (width: string) => ({ width }),
  filed: { backgroundColor: tones.grey5 },
  recorded: { backgroundColor: tones.grey2 },
  moved: { backgroundColor: tones.ink },
  idle: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 18,
    rowGap: 4,
    paddingBlock: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    color: tokens.mutedForeground,
  },
  idleMany: { color: tokens.foreground },
  foot: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 18,
    rowGap: 6,
    marginBlockStart: 10,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  key: { display: 'inline-flex', alignItems: 'center', gap: 6 },
  swatch: { width: 6, height: 12, borderRadius: 1.5 },
  says: { flexGrow: 1, flexBasis: 300, textWrap: 'pretty' },
  // ---- in the hand ----
  scales: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    columnGap: 16,
    marginBlockStart: 12,
    paddingBlockEnd: 6,
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  cards: { margin: 0, padding: 0, listStyle: 'none' },
  card: {
    paddingBlock: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  both: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    marginBlockStart: 4,
  },
  leftPhone: { height: 26, marginInlineEnd: 0 },
  rightPhone: { paddingInlineStart: 8 },
  pairs: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    columnGap: 24,
    margin: 0,
    marginBlockStart: 4,
    fontSize: 13,
  },
})

type Measure = 'moved' | 'part'
type Order = 'claims' | 'effect' | 'form'

/** how many pieces there is room for on either side, and how wide one is with the room before the next */
const DESK = { pieces: 26, wide: 'clamp(3px, 0.42vw, 6px)', gap: 2 }
const PHONE = { pieces: 13, wide: '6px', gap: 2 }

export function ItemsTab({
  batchId,
  told,
  opens,
  compact,
}: {
  batchId: string
  told: ItemsDto
  /** the reader reads the claims of the round, and a question leads to its own */
  opens: boolean
  compact: boolean
}) {
  const whole = useWhole()
  const lead = useLead('statistics')
  const [measure, setMeasure] = useState<Measure>('moved')
  const [order, setOrder] = useState<Order>('claims')
  // a group, or one question among the others, may be what somebody came here for
  const [asked] = usePageQueryState('group')
  const [sought] = usePageQueryState('item')
  const update = usePageQueryUpdate()
  const room = compact ? PHONE : DESK
  const { items, groups, people, places } = told
  const group = groups.some(({ id }) => id === asked) ? asked : ''
  const list = useRef<HTMLElement>(null)
  useEffect(() => {
    if (sought === '') return
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' })
  }, [sought])
  const kept = items.filter(({ groupId }) => group === '' || groupId === group)
  const idle = kept.filter((item) => item.people === 0 && (item.claims?.filed ?? 0) === 0)
  const effect = (item: ItemDto) => Math.max(0, item[measure] ?? 0)
  const claims = (item: ItemDto) => item.claims?.filed ?? 0
  const shown = useMemo(() => {
    const rows = kept.filter((item) => !idle.includes(item))
    if (order === 'form') return rows
    return rows.toSorted((a, b) =>
      order === 'claims'
        ? claims(b) - claims(a) || effect(b) - effect(a)
        : effect(b) - effect(a) || claims(b) - claims(a),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, group, order, measure])
  // one scale for all of them, whichever group is looked at
  const each = pieceFor(Math.max(1, ...items.map(claims)), room.pieces)
  const rate = shareFor(Math.max(0.001, ...items.map(effect)), room.pieces)
  const name = measure === 'moved' ? m.statistics_moved() : m.statistics_part()
  const eachSays = m.statistics_eachClaims({ count: each })
  const rateSays = m.statistics_eachShare({
    share: percent(rate, rate < 0.01 ? 2 : rate < 0.1 && (rate * 1000) % 10 !== 0 ? 1 : 0),
  })
  const filed = (item: ItemDto) =>
    item.claims === null || item.claims.filed === 0 ? '' : whole(item.claims.filed)
  const figures = (item: ItemDto) => {
    const judged = item.by === 'participant' && item.claims !== null ? item.claims : null
    const share = people === 0 ? 0 : item.people / people
    return {
      share: percent(share, share > 0 && share < 0.01 ? 1 : 0),
      pass:
        judged === null || judged.passed + judged.refused === 0
          ? ''
          : percent(judged.passed / (judged.passed + judged.refused), 0),
      took: judged === null || judged.middle === null ? '' : lasting(judged.middle),
      mean: item.mean === null ? '' : score(item.mean),
      effect: item[measure] === null ? '' : percent(item[measure]),
    }
  }
  const title = (item: ItemDto) =>
    opens && item.claims !== null ? (
      <PageLink
        page="assessment/batch-claims"
        params={{ batchId }}
        search={{ item: item.id, ...lead }}
        title={item.title}
        {...stylex.props(styles.link, table.clip, linkBlock.block)}
      >
        {item.title}
      </PageLink>
    ) : (
      <span title={item.title} {...stylex.props(table.clip, linkBlock.block)}>
        {item.title}
      </span>
    )
  const left = (item: ItemDto) => (
    <Pieces
      amount={claims(item)}
      each={each}
      room={room}
      tone={item.by === 'participant' ? styles.filed : styles.recorded}
      outward
    />
  )
  const right = (item: ItemDto) => (
    <Pieces amount={effect(item)} each={rate} room={room} tone={styles.moved} />
  )
  const orders = [
    ['claims', m.statistics_orderClaims()],
    ['effect', m.statistics_orderEffect()],
    ['form', m.statistics_orderForm()],
  ] as const
  const measures = (
    <ToggleGroup
      aria-label={m.statistics_measureBy()}
      size={compact ? 'touch' : 'sm'}
      fill={compact}
      value={measure}
      onValueChange={(next) => setMeasure(next as Measure)}
      xstyle={compact && styles.whole}
    >
      <ToggleGroupItem value="moved">{m.statistics_moved()}</ToggleGroupItem>
      <ToggleGroupItem value="part">{m.statistics_part()}</ToggleGroupItem>
    </ToggleGroup>
  )
  return (
    <section
      ref={list}
      aria-label={m.statistics_items()}
      {...stylex.props(part.part, styles.part, compact && part.phone)}
    >
      <div {...stylex.props(compact ? styles.rowPhone : [part.row, styles.row])}>
        <ChoiceMenu
          title={m.statistics_group()}
          label={m.statistics_groupNow({
            name: groups.find(({ id }) => id === group)?.name ?? m.statistics_allGroups(),
          })}
          value={group}
          choices={[
            { value: '', name: m.statistics_allGroups() },
            ...groups.map(({ id, name: called }) => ({ value: id, name: called })),
          ]}
          onChoose={(next) => update({ group: next, item: '' })}
          compact={compact}
        />
        {compact ? (
          <ChoiceMenu
            title={m.statistics_order()}
            label={m.statistics_orderNow({ name: orders.find(([key]) => key === order)![1] })}
            value={order}
            choices={orders.map(([value, called]) => ({ value, name: called }))}
            onChoose={(next) => setOrder(next as Order)}
            compact
          />
        ) : (
          <span {...stylex.props(part.gap)} />
        )}
        {measures}
        {!compact && (
          <ToggleGroup
            aria-label={m.statistics_order()}
            value={order}
            onValueChange={(next) => setOrder(next as Order)}
          >
            {orders.map(([value, called]) => (
              <ToggleGroupItem key={value} value={value}>
                {called}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </div>
      {compact ? (
        <>
          <div {...stylex.props(styles.scales)}>
            <span {...stylex.props(table.end)}>
              {m.statistics_scale({ name: m.statistics_filed(), each: eachSays })}
            </span>
            <span>{m.statistics_scale({ name, each: rateSays })}</span>
          </div>
          <ul {...stylex.props(styles.cards)}>
            {shown.map((item) => {
              const said = figures(item)
              return (
                <li
                  key={item.id}
                  aria-current={item.id === sought || undefined}
                  {...stylex.props(styles.card, item.id === sought && styles.sought)}
                >
                  <div {...stylex.props(styles.name)}>{title(item)}</div>
                  <div {...stylex.props(styles.both)}>
                    <span {...stylex.props(styles.left, styles.leftPhone)}>
                      <span {...stylex.props(styles.count)}>{filed(item)}</span>
                      {left(item)}
                    </span>
                    <span {...stylex.props(styles.right, styles.rightPhone)}>
                      {right(item)}
                      <span {...stylex.props(styles.effect)}>{said.effect}</span>
                    </span>
                  </div>
                  <dl {...stylex.props(styles.pairs)}>
                    {(
                      [
                        [m.statistics_taking(), said.share],
                        [m.statistics_passRate(), said.pass],
                        [m.statistics_took(), said.took],
                        [m.statistics_perPerson(), said.mean],
                      ] as const
                    ).map(
                      ([called, says]) =>
                        says !== '' && (
                          <div key={called} {...stylex.props(styles.pair)}>
                            <dt {...stylex.props(part.term)}>{called}</dt>
                            <dd {...stylex.props(part.value)}>{says}</dd>
                          </div>
                        ),
                    )}
                  </dl>
                </li>
              )
            })}
          </ul>
        </>
      ) : (
        <div role="table" aria-label={m.statistics_items()} {...stylex.props(styles.table)}>
          <div role="row" {...stylex.props(styles.line, styles.heads)}>
            <span role="columnheader">{m.statistics_item()}</span>
            <span role="columnheader" {...stylex.props(styles.pair)}>
              <span {...stylex.props(styles.each)}>{eachSays}</span>
              {m.statistics_filed()}
            </span>
            <span role="columnheader" {...stylex.props(styles.pair)}>
              {name}
              <span {...stylex.props(styles.each)}>{rateSays}</span>
            </span>
            <span role="columnheader" {...stylex.props(styles.endHead)}>
              {m.statistics_taking()}
            </span>
            <span role="columnheader" {...stylex.props(styles.endHead)}>
              {m.statistics_passRate()}
            </span>
            <span role="columnheader" {...stylex.props(styles.endHead, styles.less)}>
              {m.statistics_took()}
            </span>
            <span role="columnheader" {...stylex.props(styles.endHead, styles.less)}>
              {m.statistics_perPerson()}
            </span>
          </div>
          {shown.map((item) => {
            const said = figures(item)
            return (
              <div
                key={item.id}
                role="row"
                aria-current={item.id === sought || undefined}
                {...stylex.props(styles.line, styles.item, item.id === sought && styles.sought)}
              >
                <span role="rowheader" {...stylex.props(styles.name)}>
                  {title(item)}
                </span>
                <span role="cell" {...stylex.props(styles.left)}>
                  <span {...stylex.props(styles.count)}>{filed(item)}</span>
                  {left(item)}
                </span>
                <span role="cell" {...stylex.props(styles.right)}>
                  {right(item)}
                  <span {...stylex.props(styles.effect)}>{said.effect}</span>
                </span>
                <span role="cell" {...stylex.props(table.end)}>
                  {said.share}
                </span>
                <span role="cell" {...stylex.props(table.end)}>
                  {said.pass}
                </span>
                <span role="cell" {...stylex.props(table.end, styles.less)}>
                  {said.took}
                </span>
                <span role="cell" {...stylex.props(table.end, styles.less)}>
                  {said.mean}
                </span>
              </div>
            )
          })}
        </div>
      )}
      {idle.length > 0 && (
        <div {...stylex.props(styles.idle)}>
          <span {...stylex.props(styles.idleMany)}>
            {m.statistics_idle({ count: idle.length })}
          </span>
          {idle.map(({ id, title: called }) => (
            <span
              key={id}
              aria-current={id === sought || undefined}
              {...stylex.props(id === sought && styles.soughtIdle)}
            >
              {called}
            </span>
          ))}
        </div>
      )}
      <div {...stylex.props(styles.foot)}>
        <span {...stylex.props(styles.key)}>
          <span aria-hidden {...stylex.props(styles.swatch, styles.filed)} />
          {m.statistics_byParticipant()}
        </span>
        <span {...stylex.props(styles.key)}>
          <span aria-hidden {...stylex.props(styles.swatch, styles.recorded)} />
          {m.statistics_byOffice()}
        </span>
        <span {...stylex.props(styles.says)}>
          {measure === 'moved'
            ? m.statistics_itemsFootMoved({ count: places })
            : m.statistics_itemsFootPart()}
        </span>
      </div>
    </section>
  )
}

const linkBlock = stylex.create({ block: { display: 'block' } })

function Pieces({
  amount,
  each,
  room,
  tone,
  outward = false,
}: {
  amount: number
  each: number
  room: typeof DESK
  tone: stylex.StyleXStyles
  /** they grow away from the line to the start of the row, the part of one the furthest from it */
  outward?: boolean
}) {
  const pieces = piecesOf(amount, each)
  return (
    <span aria-hidden {...stylex.props(styles.pieces, pieceGap.of(room.gap))}>
      {(outward ? pieces.toReversed() : pieces).map((share, at) => (
        <span
          key={at}
          {...stylex.props(
            styles.piece,
            tone,
            styles.wide(share === 1 ? room.wide : `calc(${room.wide} * ${share.toFixed(2)})`),
          )}
        />
      ))}
    </span>
  )
}

const pieceGap = stylex.create({ of: (gap: number) => ({ gap }) })
