import { Fragment } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Switch } from '@qualy/ui/switch'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import type { StaffDeed } from './deeds.ts'
import { Mark } from './Mark.tsx'
import { columnsOf, type GrantColumn, outcomeOf } from './person-grants.ts'
import { useStaffActs } from './use-staff-acts.ts'
import type { PersonDto } from './dto.ts'
import type { Staff } from './use-staff.ts'
import { CODE_GROUPS, codeName, MARK_WORD, type StaffCode, unitWord } from './words.ts'
import * as m from '#messages'

// Everything somebody may do in the round and where each of it comes from: a
// column to every time something was given, and at the end what it comes to
// here, which can be turned off.

/** as many units as a column names before it says how many there are */
const UNITS = 3

const styles = stylex.create({
  room: { marginBlockStart: 18, overflowX: 'auto', scrollbarWidth: 'thin' },
  table: {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    tableLayout: 'fixed',
    lineHeight: '19px',
  },
  wide: (width: number) => ({ minWidth: width }),
  label: { width: { default: 148, [breakpoints.phone]: 104 } },
  end: { width: { default: 116, [breakpoints.phone]: 92 } },
  head: {
    paddingBlockStart: 0,
    paddingBlockEnd: 12,
    paddingInlineStart: 0,
    paddingInlineEnd: { default: 14, [breakpoints.phone]: 8 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    textAlign: 'start',
    verticalAlign: 'top',
    fontSize: 13,
    fontWeight: 400,
  },
  low: { verticalAlign: 'bottom', color: tokens.mutedForeground },
  way: {
    borderBlockStartWidth: 2,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: `color-mix(in oklab, ${tokens.foreground} 16%, transparent)`,
    paddingBlockStart: 8,
    color: tokens.mutedForeground,
  },
  wayRound: {
    borderBlockStartStyle: 'dashed',
    borderBlockStartColor: `color-mix(in oklab, ${tokens.foreground} 55%, transparent)`,
  },
  wayOffered: { borderBlockStartColor: marks.settled },
  role: { fontSize: 14, lineHeight: '21px', fontWeight: 600, overflowWrap: 'anywhere' },
  cut: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  quiet: { color: tokens.mutedForeground },
  near: { color: tokens.warningForeground },
  gain: { color: tokens.successForeground },
  keys: { display: 'flex', gap: 16, marginBlockStart: 5 },
  key: {
    minHeight: { default: 20, [breakpoints.phone]: 36 },
    padding: 0,
    borderRadius: 4,
    fontWeight: 500,
    color: tokens.foreground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  here: {
    paddingInlineStart: { default: 14, [breakpoints.phone]: 10 },
    backgroundColor: tokens.surfaceInset,
  },
  hereTop: {
    borderStartStartRadius: 10,
    borderStartEndRadius: 10,
    verticalAlign: 'bottom',
    fontSize: 14,
    fontWeight: 600,
    color: tokens.foreground,
  },
  hereEnd: { height: 14, borderEndStartRadius: 10, borderEndEndRadius: 10 },
  group: {
    paddingBlockStart: 9,
    paddingBlockEnd: 3,
    fontSize: 13,
    fontWeight: 400,
    textAlign: 'start',
    color: tokens.mutedForeground,
  },
  groupNext: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  cell: { height: { default: 37, [breakpoints.phone]: 44 }, padding: 0, verticalAlign: 'middle' },
  name: { fontWeight: 500, textAlign: 'start', paddingInlineEnd: 8, overflowWrap: 'anywhere' },
  nameOut: { fontWeight: 400, color: tokens.mutedForeground },
  none: { display: 'inline-block', width: 9, marginInlineStart: 3, color: tokens.mutedForeground },
  seat: { display: 'inline-block', marginInlineStart: -4, verticalAlign: 'middle' },
  // the widget keeps a margin of its own around itself
  switch: { display: 'inline-flex', marginInlineStart: -7, alignItems: 'center', gap: 2 },
  said: { fontSize: 13 },
})

const WEEK = 7 * 86_400_000

function Head({
  column,
  work,
  self,
  onDeed,
}: {
  column: GrantColumn
  work: Staff
  self: boolean
  onDeed: (deed: StaffDeed) => void
}) {
  const when = useWhen()
  const { temporary, holdings, until, offered } = column
  const units = holdings.map(unitWord)
  const shown = units.length > UNITS ? units.slice(0, UNITS - 1) : units
  const ids = holdings.flatMap(({ sourceId }) => (sourceId === null ? [] : [sourceId]))
  return (
    <>
      <div
        {...stylex.props(
          styles.way,
          temporary && styles.wayRound,
          offered && !temporary && styles.wayOffered,
        )}
      >
        {temporary ? m.access_markTemporary() : m.access_markOrganization()}
      </div>
      <div {...stylex.props(styles.role)}>{column.roleName}</div>
      {shown.map((unit, at) => (
        <div key={at} title={unit} {...stylex.props(styles.cut)}>
          {unit}
        </div>
      ))}
      {units.length > shown.length && (
        <div title={units.join(m.records_pause())}>
          {m.access_unitsAll({ count: units.length })}
        </div>
      )}
      <div
        {...stylex.props(
          styles.quiet,
          until !== null && Date.parse(until) - work.now < WEEK && styles.near,
          offered && styles.gain,
        )}
      >
        {offered
          ? m.access_markOffered()
          : until === null
            ? temporary
              ? m.access_untilEnd()
              : m.access_open()
            : m.access_endsAt({ at: when.until(Date.parse(until)) })}
      </div>
      {temporary && !self && ids.length > 0 && (
        <div {...stylex.props(styles.keys)}>
          {!work.over && (
            <button
              type="button"
              onClick={() => onDeed({ kind: 'until', appointments: { sourceIds: ids } })}
              {...stylex.props(styles.key)}
            >
              {m.access_adjustKey()}
            </button>
          )}
          <button
            type="button"
            onClick={() => onDeed({ kind: 'revoke', appointments: { sourceIds: ids } })}
            {...stylex.props(styles.key)}
          >
            {m.access_dismissKey()}
          </button>
        </div>
      )}
    </>
  )
}

function Here({
  told,
  code,
  work,
  onDeed,
}: {
  told: PersonDto
  code: StaffCode
  work: Staff
  onDeed: (deed: StaffDeed) => void
}) {
  const acts = useStaffActs(work)
  const { person } = told
  const outcome = outcomeOf(told, code)
  if (outcome === 'on' || outcome === 'off') {
    const on = outcome === 'on'
    return (
      <span {...stylex.props(styles.switch)}>
        <Switch
          checked={on}
          aria-label={codeName(code)}
          // whoever reads changes nothing about themselves, and a closed round gives nothing back
          disabled={person.self || acts.busy || (work.over && !on)}
          onCheckedChange={() => {
            if (on)
              onDeed({
                kind: 'off',
                people: { whom: { userIds: [person.userId] }, many: 1, names: [person.name] },
                code,
              })
            else acts.turnOn({ whom: { userIds: [person.userId] }, codes: [code] })
          }}
        />
        {!on && <span {...stylex.props(styles.said, styles.near)}>{m.access_markOff()}</span>}
      </span>
    )
  }
  return (
    <span {...stylex.props(styles.said, outcome === 'offered' ? styles.gain : styles.quiet)}>
      {outcome === 'offered'
        ? m.access_markOffered()
        : outcome === 'refused'
          ? m.access_markRefused()
          : m.access_notGiven()}
    </span>
  )
}

export function PersonGrants({
  work,
  told,
  onDeed,
}: {
  work: Staff
  told: PersonDto
  onDeed: (deed: StaffDeed) => void
}) {
  const columns = columnsOf(told.holdings)
  const seats = Math.max(1, columns.length)
  return (
    <div {...stylex.props(styles.room)}>
      <table
        aria-label={m.access_columnPermissions()}
        data-testid="person-grants"
        {...stylex.props(styles.table, styles.wide(210 + columns.length * 92))}
      >
        <colgroup>
          <col {...stylex.props(styles.label)} />
          {Array.from({ length: seats }, (_, at) => (
            <col key={at} />
          ))}
          <col {...stylex.props(styles.end)} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" {...stylex.props(styles.head, styles.low)}>
              {m.access_columnPermissions()}
            </th>
            {columns.length === 0 && <th {...stylex.props(styles.head)} />}
            {columns.map((column) => (
              <th key={column.key} scope="col" {...stylex.props(styles.head)}>
                <Head column={column} work={work} self={told.person.self} onDeed={onDeed} />
              </th>
            ))}
            <th scope="col" {...stylex.props(styles.head, styles.here, styles.hereTop)}>
              {m.access_here()}
            </th>
          </tr>
        </thead>
        <tbody>
          {CODE_GROUPS.map((group, at) => (
            <Fragment key={group.key}>
              <tr>
                <th
                  scope="rowgroup"
                  colSpan={seats + 1}
                  {...stylex.props(styles.group, at > 0 && styles.groupNext)}
                >
                  {group.name()}
                </th>
                <td {...stylex.props(styles.here, at > 0 && styles.groupNext)} />
              </tr>
              {group.codes.map((code) => {
                const outcome = outcomeOf(told, code)
                return (
                  <tr key={code} data-code={code} data-outcome={outcome}>
                    <th
                      scope="row"
                      {...stylex.props(
                        styles.cell,
                        styles.name,
                        outcome === 'none' && styles.nameOut,
                      )}
                    >
                      {codeName(code)}
                    </th>
                    {columns.length === 0 && <td {...stylex.props(styles.cell)} />}
                    {columns.map((column) => {
                      const mark = column.marks.get(code) ?? null
                      return (
                        <td key={column.key} {...stylex.props(styles.cell)}>
                          {mark === null ? (
                            <span aria-hidden {...stylex.props(styles.none)}>
                              –
                            </span>
                          ) : (
                            <span {...stylex.props(styles.seat)}>
                              <Mark kind={mark} label={MARK_WORD[mark]()} />
                            </span>
                          )}
                        </td>
                      )
                    })}
                    <td {...stylex.props(styles.cell, styles.here)}>
                      <Here told={told} code={code} work={work} onDeed={onDeed} />
                    </td>
                  </tr>
                )
              })}
            </Fragment>
          ))}
          <tr aria-hidden>
            <td colSpan={seats + 1} />
            <td {...stylex.props(styles.here, styles.hereEnd)} />
          </tr>
        </tbody>
      </table>
    </div>
  )
}
