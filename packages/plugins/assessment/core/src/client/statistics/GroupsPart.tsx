import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { GroupDto, GroupsDto } from './dto.ts'
import { percent, score } from './format.ts'
import { GroupBands } from './GroupBands.tsx'
import { part, table } from './part-styles.ts'
import { StripBits } from './StripBits.tsx'
import { sheet } from './widths.stylex.ts'
import * as m from '#messages'

// The groups the round adds up by, each with those inside it: how the points
// lie in it, how much of what it can give people came to, how much of the
// difference between them it makes, and who would have a place without it.

const styles = stylex.create({
  table: { marginBlockStart: 22 },
  row: { backgroundColor: 'transparent' },
  rowSeen: { backgroundColor: tokens.surfaceInset },
  first: { height: 42, paddingInlineEnd: 12 },
  inset: (depth: number) => ({ paddingInlineStart: depth * 20 }),
  top: { fontWeight: 600 },
  fold: {
    display: 'inline-flex',
    maxWidth: '100%',
    height: 32,
    alignItems: 'center',
    gap: 6,
    padding: 0,
    fontWeight: 'inherit',
    borderRadius: 5,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  glyph: {
    width: 14,
    height: 14,
    flexShrink: 0,
    color: tokens.mutedForeground,
    transitionProperty: 'transform',
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(90deg)' },
  strip: { maxWidth: 270, paddingInlineEnd: 8 },
  cap: { color: tokens.mutedForeground },
  share: { width: { default: '9%', [sheet.tight]: '12.5%' } },
  rate: { width: { default: '7.5%', [sheet.tight]: '12.5%' } },
  // ---- in the hand ----
  cards: { margin: 0, marginBlockStart: 16, padding: 0, listStyle: 'none' },
  card: {
    paddingBlock: 12,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  cardHead: { display: 'flex', minHeight: 32, alignItems: 'center', gap: 10 },
  mean: { marginInlineStart: 'auto', flexShrink: 0, fontVariantNumeric: 'tabular-nums' },
  pairs: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    columnGap: 24,
    rowGap: 2,
    margin: 0,
    marginBlockStart: 6,
    fontSize: 13,
  },
  pair: { display: 'flex', minWidth: 0, justifyContent: 'space-between', gap: 8 },
})

/** so many of them stand open together; past that only the widest do */
const OPEN = 14
const OPEN_PHONE = 8

export function GroupsPart({ told, compact }: { told: GroupsDto; compact: boolean }) {
  const { groups, places } = told
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [seen, setSeen] = useState<string | null>(null)
  const inside = useMemo(() => new Set(groups.map(({ parentId }) => parentId)), [groups])
  const all = groups.length <= (compact ? OPEN_PHONE : OPEN)
  const isOpen = (id: string) => turned.get(id) ?? all
  const rows: GroupDto[] = []
  let shut: number | null = null
  for (const group of groups) {
    if (shut !== null && group.depth > shut) continue
    shut = inside.has(group.id) && !isOpen(group.id) ? group.depth : null
    rows.push(group)
  }
  // the widest group each of them is part of, which is the one the bands tell
  const widest = useMemo(() => {
    const found = new Map<string, string>()
    let top = ''
    for (const { id, depth } of groups) {
      if (depth === 0) top = id
      found.set(id, top)
    }
    return found
  }, [groups])
  const tops = groups.filter(({ depth }) => depth === 0)
  const capped = tops.every(({ cap }) => cap !== null)
  const weights = tops.map(({ cap, mean }) => (capped ? cap! : Math.max(0, mean)))
  const whole = weights.reduce((sum, one) => sum + one, 0)
  const parts = tops.reduce((sum, one) => sum + (one.part ?? 0), 0)
  const foldKey = (group: GroupDto) =>
    inside.has(group.id) ? (
      <button
        type="button"
        aria-expanded={isOpen(group.id)}
        onClick={() => setTurned(new Map(turned).set(group.id, !isOpen(group.id)))}
        {...stylex.props(styles.fold)}
      >
        <span {...stylex.props(table.clip)}>{group.name}</span>
        <ChevronRightIcon
          aria-hidden
          {...stylex.props(styles.glyph, isOpen(group.id) && styles.turned)}
        />
      </button>
    ) : (
      group.name
    )
  const mean = ({ mean: came, cap }: GroupDto) => (
    <>
      <span {...stylex.props(table.strong)}>{score(came)}</span>
      {cap !== null && <span {...stylex.props(styles.cap)}> / {score(cap)}</span>}
    </>
  )
  const figures = (group: GroupDto) => ({
    rate: group.cap === null || group.cap === 0 ? '' : percent(group.mean / group.cap),
    deviation: group.deviation === null ? '' : score(group.deviation),
    full: group.full === null ? '' : percent(group.full),
    part: group.part === null ? '' : percent(group.part),
    moved: group.moved === null ? '' : percent(group.moved),
  })
  return (
    <section
      aria-label={m.statistics_groups()}
      onPointerLeave={() => setSeen(null)}
      {...stylex.props(part.part, compact && part.phone, part.ruled)}
    >
      <h2 {...stylex.props(part.heading)}>{m.statistics_groups()}</h2>
      {/* one group alone is all there is of both */}
      {tops.length > 1 && whole > 0 && (
        <GroupBands
          groups={tops.map(({ id, name, part: own }, index) => ({
            id,
            name,
            weight: weights[index]! / whole,
            part: own ?? 0,
          }))}
          capped={capped}
          seen={seen}
          onSee={setSeen}
          compact={compact}
        />
      )}
      {compact ? (
        <ul {...stylex.props(styles.cards)}>
          {rows.map((group) => {
            const said = figures(group)
            return (
              <li key={group.id} {...stylex.props(styles.card, styles.inset(group.depth * 0.7))}>
                <div {...stylex.props(styles.cardHead)}>
                  <span {...stylex.props(table.clip, group.depth === 0 && styles.top)}>
                    {foldKey(group)}
                  </span>
                  <span {...stylex.props(styles.mean)}>{mean(group)}</span>
                </div>
                <StripBits strip={group.strip} />
                <dl {...stylex.props(styles.pairs)}>
                  {(
                    [
                      [m.statistics_rate(), said.rate],
                      [m.statistics_full(), said.full],
                      [m.statistics_part(), said.part],
                      [m.statistics_moved(), said.moved],
                    ] as const
                  ).map(
                    ([name, says]) =>
                      says !== '' && (
                        <div key={name} {...stylex.props(styles.pair)}>
                          <dt {...stylex.props(part.term)}>{name}</dt>
                          <dd {...stylex.props(part.value)}>{says}</dd>
                        </div>
                      ),
                  )}
                </dl>
              </li>
            )
          })}
        </ul>
      ) : (
        <table aria-label={m.statistics_groups()} {...stylex.props(table.table, styles.table)}>
          <thead>
            <tr>
              <th scope="col" {...stylex.props(table.head, table.wide('20%'))}>
                {m.statistics_group()}
              </th>
              <th scope="col" {...stylex.props(table.head, table.wide('25%'))}>
                {m.statistics_lies()}
              </th>
              <th scope="col" {...stylex.props(table.head, table.headEnd)}>
                {m.statistics_mean()}
              </th>
              <th scope="col" {...stylex.props(table.head, table.headEnd, styles.rate)}>
                {m.statistics_rate()}
              </th>
              <th
                scope="col"
                {...stylex.props(table.head, table.headEnd, table.less, table.wide('7.5%'))}
              >
                {m.statistics_deviation()}
              </th>
              <th
                scope="col"
                {...stylex.props(table.head, table.headEnd, table.less, table.wide('9.5%'))}
              >
                {m.statistics_full()}
              </th>
              <th scope="col" {...stylex.props(table.head, table.headEnd, styles.share)}>
                {m.statistics_part()}
              </th>
              <th scope="col" {...stylex.props(table.head, table.headEnd, styles.share)}>
                {m.statistics_moved()}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((group) => {
              const said = figures(group)
              const top = widest.get(group.id) ?? null
              return (
                <tr
                  key={group.id}
                  onPointerEnter={() => setSeen(top)}
                  {...stylex.props(styles.row, seen === top && styles.rowSeen)}
                >
                  <th
                    scope="row"
                    title={group.name}
                    {...stylex.props(
                      table.head,
                      table.cell,
                      table.clip,
                      styles.first,
                      rowName.name,
                      group.depth === 0 && styles.top,
                      styles.inset(group.depth),
                    )}
                  >
                    {foldKey(group)}
                  </th>
                  <td {...stylex.props(table.cell)}>
                    <div {...stylex.props(styles.strip)}>
                      <StripBits strip={group.strip} />
                    </div>
                  </td>
                  <td {...stylex.props(table.cell, table.end)}>{mean(group)}</td>
                  <td {...stylex.props(table.cell, table.end)}>{said.rate}</td>
                  <td {...stylex.props(table.cell, table.end, table.less)}>{said.deviation}</td>
                  <td {...stylex.props(table.cell, table.end, table.less)}>{said.full}</td>
                  <td {...stylex.props(table.cell, table.end, table.strong)}>{said.part}</td>
                  <td {...stylex.props(table.cell, table.end, table.strong)}>{said.moved}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <p {...stylex.props(part.foot)}>
        {/* a limit over all of them takes a part no group answers for */}
        {Math.abs(parts - 1) < 0.0005
          ? m.statistics_groupsFoot({ count: places })
          : m.statistics_groupsFootPart({ count: places })}
      </p>
    </section>
  )
}

/** a row's own name is a head of it, and written like what stands beside it */
const rowName = stylex.create({
  name: {
    paddingBlock: 0,
    fontSize: 14,
    verticalAlign: 'middle',
    color: tokens.foreground,
  },
})
