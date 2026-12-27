import { Fragment, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useLocale } from '@qualy/web-i18n'
import { Checkbox } from '@qualy/ui/checkbox'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { Bits } from '@qualy/web-table/bits'
import type { RowPicks } from '@qualy/web-table/data-table'
import { allotted, stripOf } from '@qualy/web-table/drawing'
import { ChoiceHead, ChoiceSum } from './Choices.tsx'
import type { StaffDeed } from './deeds.ts'
import { Mark } from './Mark.tsx'
import { MarkWindow } from './MarkWindow.tsx'
import { postsOf } from './posts.ts'
import type { Lasting } from './reads.ts'
import { StaffName } from './StaffName.tsx'
import { type StaffGo, turnedOne } from './use-staff-go.ts'
import type { StaffDto, StaffRow } from './dto.ts'
import type { Staff } from './use-staff.ts'
import { CODE_GROUPS, codeColumn, codeName, CODES, LASTING_WORD, type StaffCode } from './words.ts'
import * as m from '#messages'

// Everybody who works on the round, a line to each: what they hold and where,
// a mark for each capability, and until when. The heads say how all of them
// stand and narrow the list to some of them.

const NAME = 208
const ROLE = 200
const ENDS = 122
/** the least a column of marks takes, and what a word in its head does */
const LEAST = 50
const WORD = { wide: 12.6, narrow: 6.9 } as const

const styles = stylex.create({
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed' },
  wide: (width: number) => ({ minWidth: width }),
  column: (width: number | null) => ({ width }),
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 2,
    boxSizing: 'border-box',
    paddingBlockStart: 9,
    paddingBlockEnd: 6,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    textAlign: 'start',
    verticalAlign: 'top',
    fontWeight: 400,
    backgroundColor: tokens.surfaceInset,
  },
  over: { zIndex: 3 },
  first: {
    insetInlineStart: 0,
    paddingInlineStart: 28,
    paddingInlineEnd: 8,
  },
  last: { paddingInlineEnd: 28 },
  named: {
    display: 'flex',
    height: 24,
    alignItems: 'center',
    gap: 12,
    fontSize: 13,
    fontWeight: 500,
  },
  strip: { display: 'flex', height: 26, alignItems: 'center' },
  fill: { flexGrow: 1 },
  sum: {
    height: 18,
    fontSize: 12,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // ---- the capabilities, under what they are ----
  group: {
    height: 26,
    paddingBlockStart: 7,
    paddingBlockEnd: 0,
    paddingInline: 3,
    borderBlockEndWidth: 0,
  },
  groupName: {
    display: 'block',
    height: 18,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 12,
    lineHeight: '15px',
    color: tokens.mutedForeground,
  },
  code: { insetBlockStart: 26, paddingBlockStart: 4, paddingBlockEnd: 5, paddingInline: 2 },
  codeKey: {
    display: 'block',
    boxSizing: 'border-box',
    width: '100%',
    padding: 0,
    borderRadius: 8,
    textAlign: 'center',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  codeOn: {
    backgroundColor: tokens.surfaceMuted,
    boxShadow: {
      default: `inset 0 0 0 1.5px ${tokens.foreground}`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  codeName: {
    display: 'flex',
    height: 32,
    flexDirection: 'column',
    justifyContent: 'center',
    fontSize: 12.5,
    lineHeight: '15px',
    fontWeight: 500,
    // a word of these breaks where its message has a space, and nowhere else
    wordBreak: 'keep-all',
  },
  codeMany: { fontWeight: 600, color: tokens.foreground },
  // ---- the lines ----
  row: {
    '--row-ground': { default: tokens.surface, ':hover': tokens.surfaceInset },
    cursor: 'pointer',
  },
  rowPicked: {
    '--row-ground': { default: tokens.selectedSurface, ':hover': tokens.selectedSurface },
  },
  cell: {
    boxSizing: 'border-box',
    height: 42,
    paddingBlock: 0,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    backgroundColor: 'var(--row-ground)',
  },
  stays: { position: 'sticky', insetInlineStart: 0, zIndex: 1 },
  who: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 12 },
  seat: { display: 'grid', width: 15, flexShrink: 0 },
  posts: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8, whiteSpace: 'nowrap' },
  role: { flexShrink: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' },
  unit: {
    // it gives way long before the role's name does
    flexShrink: 1000,
    minWidth: 38,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  side: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  close: { marginInlineStart: -4 },
  end: { marginInlineStart: 'auto' },
  marked: { paddingInline: 0, textAlign: 'center' },
  until: { whiteSpace: 'nowrap', color: tokens.mutedForeground },
  dated: { color: tokens.foreground },
  near: { color: tokens.warningForeground },
  part: {
    height: 38,
    paddingInline: 28,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 12.5,
    color: tokens.mutedForeground,
    verticalAlign: 'middle',
  },
  partMany: { marginInlineStart: 8, fontWeight: 600, color: tokens.surfaceMutedForeground },
  stale: { opacity: 0.55 },
  bits: { display: 'flex', width: '100%', gap: 2 },
  bit: { height: 10, minWidth: 1, flexGrow: 1, flexBasis: '0%', borderRadius: 1.5 },
  bitOpen: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)` },
  bitNear: { backgroundColor: marks.due },
  bitLater: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 46%, transparent)` },
})

/** how wide a column of marks stands: as wide as the longest word of its name */
const roomOf = (name: string): number => {
  const long = Math.max(
    ...name
      .split(/[\s-]/)
      .map((word) =>
        [...word].reduce(
          (sum, letter) => sum + (letter.charCodeAt(0) > 0x2e80 ? WORD.wide : WORD.narrow),
          0,
        ),
      ),
  )
  return Math.max(LEAST, Math.ceil(long) + 10)
}

function LastingBits({ counts }: { counts: Record<Lasting, number> }) {
  const order = ['open', 'near', 'later'] as const
  const given = allotted(
    order.map((one) => counts[one]),
    7,
  )
  const tone = { open: styles.bitOpen, near: styles.bitNear, later: styles.bitLater }
  return (
    <span aria-hidden {...stylex.props(styles.bits)}>
      {order.flatMap((one, at) =>
        Array.from({ length: given[at]! }, (_, index) => (
          <span key={`${one} ${String(index)}`} {...stylex.props(styles.bit, tone[one])} />
        )),
      )}
    </span>
  )
}

function Posts({ row }: { row: StaffRow }) {
  const posts = postsOf(row.holdings)
  if (posts === null) return null
  return (
    <div title={posts.all} {...stylex.props(styles.posts)}>
      <span {...stylex.props(styles.role)}>{posts.role}</span>
      {posts.temporary && <Mark kind="temporary" size={17} label={m.access_markTemporary()} />}
      <span {...stylex.props(styles.unit)}>{posts.unit}</span>
      {posts.units !== null && (
        <span {...stylex.props(styles.side, styles.close)}>{posts.units}</span>
      )}
      {posts.more !== null && <span {...stylex.props(styles.side, styles.end)}>{posts.more}</span>}
    </div>
  )
}

export function StaffTable({
  work,
  go,
  page,
  picks,
  label,
  onOpen,
  onDeed,
}: {
  work: Staff
  go: StaffGo
  page: StaffDto
  picks: RowPicks<StaffRow>
  label: string
  onOpen: (userId: string) => void
  onDeed: (deed: StaffDeed) => void
}) {
  const { place, people, contents } = work
  const when = useWhen()
  // a head is as wide as the words of the page's language
  useLocale()
  const { counts, items, total } = page
  const { roleIds, codes, lasting } = place
  const roles = counts.roles
  const facts = {
    column: 'role',
    filled: roles.reduce((sum, { many }) => sum + many, 0),
    blank: 0,
    kinds: roles.length,
    repeated: 0,
    values: roles.map(({ id, many }) => ({ key: id, many })),
    lengths: null,
    scale: null,
  }
  const roleName = (id: string) => roles.find((role) => role.id === id)?.name ?? ''
  const rooms = new Map<StaffCode, number>(CODES.map((code) => [code, roomOf(codeColumn(code))]))
  const width = NAME + ROLE + ENDS + [...rooms.values()].reduce((sum, one) => sum + one, 0)
  const turnRole = (id: string) => go.narrow({ role: turnedOne(roleIds, id) })
  const turnLasting = (one: string) => go.narrow({ lasting: lasting === one ? '' : one })
  const near = counts.lasting.near
  const columns = CODES.length + 3
  /** seen from a unit, whoever is there comes before whoever is above it */
  const parts: readonly { name: string | null; many: number; rows: readonly StaffRow[] }[] =
    place.unitId === null
      ? [{ name: null, many: total, rows: items }]
      : (
          [
            {
              name: (contents.data?.units ?? []).some(({ parentId }) => parentId === place.unitId)
                ? m.access_sideWithin()
                : m.access_sideHere(),
              side: 'here',
            },
            { name: m.access_sideAbove(), side: 'above' },
          ] as const
        ).flatMap(({ name, side }) => {
          const rows = items.filter((row) => row.side === side)
          const here = contents.data?.units.find(({ id }) => id === place.unitId)?.many
          const many = side === 'here' ? here : here === undefined ? undefined : total - here
          return rows.length === 0 ? [] : [{ name, many: many ?? rows.length, rows }]
        })
  const heads: ReactNode = (
    <>
      <tr>
        <th scope="col" rowSpan={2} {...stylex.props(styles.head, styles.over, styles.first)}>
          <div {...stylex.props(styles.named)}>
            <Checkbox
              aria-label={m.table_pickAll()}
              checked={picks.all ? true : picks.some ? 'indeterminate' : false}
              disabled={items.length === 0}
              onCheckedChange={picks.toggleAll}
            />
            {m.access_columnPerson()}
          </div>
          <div {...stylex.props(styles.strip)} />
          <div {...stylex.props(styles.sum)}>{m.table_people({ count: total })}</div>
        </th>
        <th scope="col" rowSpan={2} {...stylex.props(styles.head)}>
          <ChoiceHead
            name={m.access_columnPosts()}
            heading={m.access_columnRole()}
            choices={roles.map(({ id, name, many }) => ({ key: id, name, many }))}
            chosen={roleIds}
            onToggle={turnRole}
          />
          <div {...stylex.props(styles.strip)}>
            <div {...stylex.props(styles.fill)}>
              <Bits
                bits={stripOf({ kind: 'choice' }, facts, 22, roleIds.length === 0 ? null : roleIds)}
                titleOf={(of) =>
                  of.kind === 'value'
                    ? `${roleName(of.key)} ${m.table_people({ count: of.many })}`
                    : m.access_rolesMany({ count: of.kind === 'rest' ? of.kinds : 0 })
                }
                onPick={(of) => of.kind === 'value' && turnRole(of.key)}
              />
            </div>
          </div>
          <ChoiceSum
            says={
              roleIds.length === 0
                ? m.access_rolesMany({ count: roles.length })
                : roleIds.length === 1
                  ? roleName(roleIds[0]!)
                  : m.access_rolesChosen({ count: roleIds.length })
            }
            onClear={roleIds.length === 0 ? null : () => go.narrow({ role: '' })}
            clearLabel={m.table_clearColumn({ name: m.access_columnPosts() })}
          />
        </th>
        {CODE_GROUPS.map((group) => (
          <th
            key={group.key}
            scope="colgroup"
            colSpan={group.codes.length}
            {...stylex.props(styles.head, styles.group)}
          >
            <span {...stylex.props(styles.groupName)}>{group.name()}</span>
          </th>
        ))}
        <th scope="col" rowSpan={2} {...stylex.props(styles.head, styles.last)}>
          <ChoiceHead
            name={m.access_columnUntil()}
            heading={m.access_columnUntil()}
            align="end"
            choices={(['near', 'later', 'open'] as const).map((key) => ({
              key,
              name: LASTING_WORD[key](),
              many: counts.lasting[key],
            }))}
            chosen={lasting === null ? [] : [lasting]}
            onToggle={turnLasting}
          />
          <div {...stylex.props(styles.strip)}>
            <LastingBits counts={counts.lasting} />
          </div>
          <ChoiceSum
            says={
              lasting !== null
                ? LASTING_WORD[lasting]()
                : near > 0
                  ? m.access_nearMany({ count: near })
                  : counts.lasting.later > 0
                    ? m.access_laterMany({ count: counts.lasting.later })
                    : m.access_open()
            }
            onClear={lasting === null ? null : () => go.narrow({ lasting: '' })}
            clearLabel={m.table_clearColumn({ name: m.access_columnUntil() })}
          />
        </th>
      </tr>
      <tr>
        {CODES.map((code) => {
          const on = codes.includes(code)
          return (
            <th key={code} scope="col" {...stylex.props(styles.head, styles.code)}>
              <button
                type="button"
                data-code={code}
                aria-pressed={on}
                aria-label={m.access_onlyWith({ name: codeName(code) })}
                title={codeName(code)}
                onClick={() => go.narrow({ can: turnedOne(codes, code) })}
                {...stylex.props(styles.codeKey, on && styles.codeOn)}
              >
                <span {...stylex.props(styles.codeName)}>{codeColumn(code)}</span>
                <span {...stylex.props(styles.sum, on && styles.codeMany)}>
                  {m.queue_many({ count: counts.codes[code] ?? 0 })}
                </span>
              </button>
            </th>
          )
        })}
      </tr>
    </>
  )
  return (
    <table
      aria-label={label}
      data-testid="staff-table"
      {...stylex.props(styles.table, styles.wide(width))}
    >
      <colgroup>
        <col {...stylex.props(styles.column(NAME))} />
        <col />
        {CODES.map((code) => (
          <col key={code} {...stylex.props(styles.column(rooms.get(code)!))} />
        ))}
        <col {...stylex.props(styles.column(ENDS))} />
      </colgroup>
      <thead>{heads}</thead>
      <tbody
        aria-busy={people.isPlaceholderData}
        {...stylex.props(people.isPlaceholderData && styles.stale)}
      >
        {parts.map(({ name, many, rows }) => (
          <Fragment key={name ?? 'all'}>
            {name !== null && (
              <tr data-part={name}>
                <td colSpan={columns} {...stylex.props(styles.part)}>
                  {name}
                  <span {...stylex.props(styles.partMany)}>{m.queue_many({ count: many })}</span>
                </td>
              </tr>
            )}
            {rows.map((row) => {
              const { person, until } = row
              const picked = picks.has(row)
              return (
                <tr
                  key={person.userId}
                  data-row={person.userId}
                  data-picked={picked || undefined}
                  onClick={(event) => {
                    // a key or a box in the row does its own work
                    if (
                      event.target instanceof Element &&
                      event.target.closest('a, button, input, label') !== null
                    )
                      return
                    if (window.getSelection()?.isCollapsed === false) return
                    onOpen(person.userId)
                  }}
                  {...stylex.props(styles.row, picked && styles.rowPicked)}
                >
                  <td {...stylex.props(styles.cell, styles.first, styles.stays)}>
                    <div {...stylex.props(styles.who)}>
                      <span {...stylex.props(styles.seat)}>
                        {!person.self && (
                          <Checkbox
                            aria-label={m.table_pick({ name: person.name })}
                            checked={picked}
                            onCheckedChange={() => picks.toggle(row)}
                          />
                        )}
                      </span>
                      <StaffName
                        person={person}
                        sought={place.search}
                        onOpen={() => onOpen(person.userId)}
                      />
                    </div>
                  </td>
                  <td {...stylex.props(styles.cell)}>
                    <Posts row={row} />
                  </td>
                  {CODES.map((code) => {
                    const mark = row.marks[code]
                    return (
                      <td key={code} {...stylex.props(styles.cell, styles.marked)}>
                        {mark !== undefined && (
                          <MarkWindow
                            work={work}
                            person={person}
                            code={code}
                            mark={mark}
                            onDeed={onDeed}
                          />
                        )}
                      </td>
                    )
                  })}
                  <td
                    {...stylex.props(
                      styles.cell,
                      styles.last,
                      styles.until,
                      until !== null && styles.dated,
                      row.lasting === 'near' && styles.near,
                    )}
                  >
                    {until === null ? m.access_open() : when.dayUntil(Date.parse(until))}
                  </td>
                </tr>
              )
            })}
          </Fragment>
        ))}
      </tbody>
    </table>
  )
}
