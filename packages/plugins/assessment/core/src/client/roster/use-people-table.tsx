import { type ReactNode, useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { groupColumn, PROGRESS } from '../../roster/progress.ts'
import { points } from '../claims/words.ts'
import { Moment } from '@qualy/web-table/moment'
import { type Column, drawnOf, factsOf, shownOf } from '@qualy/web-table/column'
import { Marked } from '@qualy/web-table/marked'
import type { Part } from '@qualy/web-table/part-bar'
import type { ColumnWords } from '@qualy/web-table/use-column-words'
import { partsShown } from '@qualy/web-table/parts'
import { ClaimPieces } from './ClaimPieces.tsx'
import { isProgress, PROGRESS_TONE, PROGRESS_WORD, standingOf } from './standing.ts'
import type { PersonDto, Roster } from './use-roster.ts'
import * as m from '#messages'

// The columns of the people of a round, and what somebody's line says in
// each: who they are and where they stand, what they filed and how far that
// has got, and what each part of the round came to. Before anybody could file
// anything there is only who, where and since when.

const styles = stylex.create({
  who: {
    display: 'flex',
    minWidth: 0,
    maxWidth: '100%',
    alignItems: 'baseline',
    gap: 8,
    padding: 0,
    color: 'inherit',
    textAlign: 'start',
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  name: { flexShrink: 0, fontWeight: 500 },
  number: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  quiet: { color: tokens.mutedForeground },
  moved: {
    display: 'inline-block',
    width: 7,
    height: 7,
    marginInlineStart: 6,
    borderRadius: '50%',
    verticalAlign: 1,
    backgroundColor: marks.due,
  },
  filed: { display: 'flex', alignItems: 'center', gap: 8, fontVariantNumeric: 'tabular-nums' },
  many: { minWidth: 16, textAlign: 'end' },
  due: { fontWeight: 500, color: tokens.warningForeground },
  aside: {
    marginInlineStart: 7,
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  total: { fontWeight: 600 },
  less: { color: tokens.danger },
})

/** a word in the head is told whole up to here, and shortened past it */
const roomFor = (name: string, least: number) =>
  Math.min(156, Math.max(least, [...name].length * 13 + 44))

export function usePeopleTable({
  work,
  words,
  onOpen,
}: {
  work: Roster
  words: ColumnWords
  onOpen: (personId: string) => void
}) {
  const { place, contents, labels, begun, now } = work
  const page = work.people.data
  const numberName = useTerm(authTerms.businessNumber)
  const units = contents.data?.units
  const types = contents.data?.types
  const groups = page?.groups
  const all = useMemo((): readonly Column[] => {
    const longest = Math.max(
      0,
      ...(units ?? []).flatMap(({ id, many }) =>
        many > 0 ? [[...(labels.get(id) ?? '')].length] : [],
      ),
    )
    const typeName = new Map((types ?? []).map((type) => [type.id, type.name]))
    const mean = m.records_mean
    const about = m.people_partAbout()
    const filed = m.people_partFiled()
    const score = m.people_partScore()
    const joined: Column = {
      key: 'joined',
      name: m.people_joined(),
      kind: 'moment',
      width: 138,
      part: about,
      optional: begun ? 'hidden' : 'shown',
    }
    return [
      {
        key: 'person',
        name: m.records_participant(),
        kind: 'person',
        width: 212,
        stays: 'start',
        orders: [
          m.people_numberUp({ number: numberName }),
          m.people_numberDown({ number: numberName }),
        ],
      },
      {
        key: 'unit',
        name: m.records_unit(),
        kind: 'unit',
        width: Math.min(188, Math.max(108, longest * 14 + 26)),
        part: about,
        optional: 'shown',
        nameOf: (id) => labels.get(id) ?? id,
        sum: ({ kinds }) => m.people_unitMany({ count: kinds }),
      },
      ...((types ?? []).length > 1
        ? [
            {
              key: 'type',
              name: m.people_type(),
              kind: 'choice',
              width: 126,
              part: about,
              optional: 'shown',
              nameOf: (id: string) => typeName.get(id) ?? id,
              options: (types ?? []).map((type) => ({ value: type.id, label: type.name })),
            } satisfies Column,
          ]
        : []),
      ...(begun ? [] : [joined]),
      ...(begun
        ? ([
            {
              key: 'filed',
              name: m.people_filed(),
              kind: 'number',
              whole: true,
              width: 100,
              part: filed,
              optional: 'shown',
              left: true,
              sum: ({ scale }) =>
                scale === null ? m.table_nothing() : mean({ value: words.measure(scale.mean) }),
            },
            {
              key: 'state',
              name: m.people_state(),
              kind: 'state',
              width: 172,
              part: filed,
              optional: 'shown',
              nameOf: (said) => (isProgress(said) ? PROGRESS_WORD[said]() : said),
              sum: ({ filled, values }) =>
                filled === 0
                  ? m.table_nothing()
                  : m.people_doneShare({
                      share: words.share(
                        values.find(({ key }) => key === 'done')?.many ?? 0,
                        filled,
                      ),
                    }),
            },
            {
              key: 'last',
              name: m.people_last(),
              kind: 'moment',
              width: 138,
              part: filed,
              optional: 'hidden',
            },
            joined,
            ...(groups ?? []).map(({ id, name, cap }): Column => ({
              key: groupColumn(id),
              name,
              kind: 'number',
              points: true,
              width: roomFor(name, 97),
              part: score,
              optional: 'shown',
              ...(cap === null ? {} : { note: m.people_cap({ cap: points(cap) }) }),
              sum: ({ scale }) =>
                scale === null ? m.table_nothing() : mean({ value: points(scale.mean) }),
            })),
            {
              key: 'total',
              name: m.people_total(),
              kind: 'number',
              points: true,
              width: 112,
              part: score,
              optional: 'shown',
              stays: 'end',
              sum: ({ scale }) =>
                scale === null ? m.table_nothing() : mean({ value: points(scale.mean) }),
            },
          ] satisfies readonly Column[])
        : []),
    ]
  }, [units, types, groups, labels, begun, numberName, words])
  const shown = shownOf(all, place.table.fields)
  const columns = useMemo(
    () => drawnOf(all, shown),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, shown.join()],
  )
  const groupAt = useMemo(
    () => new Map((groups ?? []).map(({ id }, at) => [groupColumn(id), at])),
    [groups],
  )
  const typeName = useMemo(
    () => new Map((types ?? []).map((type) => [type.id, type.name])),
    [types],
  )
  const said = place.table.filter['state']
  const statesChosen = Array.isArray(said) ? (said as readonly string[]) : []
  const states = factsOf(page?.facts ?? [], 'state').values
  // before anything may be filed there is no way to stand in, and no line for one
  const parts: readonly Part[] | null = !begun
    ? []
    : page === undefined
      ? null
      : partsShown(
          PROGRESS.map((state) => ({
            key: state,
            name: PROGRESS_WORD[state](),
            tone: PROGRESS_TONE[state],
            many: states.find(({ key }) => key === state)?.many ?? 0,
          })),
          statesChosen,
        )
  const sought = place.table.search
  const figure = (value: string | null | undefined, strong = false) =>
    value == null ? null : (
      <span {...stylex.props(strong && styles.total, Number(value) < 0 && styles.less)}>
        {points(value)}
      </span>
    )
  return {
    all,
    columns,
    shown,
    parts,
    statesChosen,
    cell: (row: PersonDto, column: Column): ReactNode => {
      switch (column.key) {
        case 'person':
          return (
            <button
              type="button"
              data-testid="open-person"
              onClick={() => onOpen(row.participantId)}
              {...stylex.props(styles.who)}
            >
              <span {...stylex.props(styles.name)}>
                <Marked text={row.name} sought={sought} />
              </span>
              <span {...stylex.props(styles.number)}>
                <Marked text={row.businessNo ?? ''} sought={sought} />
              </span>
            </button>
          )
        case 'unit':
          return (
            <>
              <Marked text={labels.get(row.unitId) ?? row.unitName ?? ''} sought={sought} />
              {row.moved && (
                <span
                  role="img"
                  aria-label={m.people_movedMark()}
                  title={m.people_movedMark()}
                  {...stylex.props(styles.moved)}
                />
              )}
            </>
          )
        case 'type':
          return typeName.get(row.userTypeId) ?? null
        case 'filed':
          return row.claims.all === 0 ? null : (
            <span {...stylex.props(styles.filed)}>
              <span {...stylex.props(styles.many)}>{words.count(row.claims.all)}</span>
              <ClaimPieces claims={row.claims} />
            </span>
          )
        case 'state': {
          const { progress, says, aside } = standingOf(row, now)
          return (
            <span data-state={progress}>
              <span
                {...stylex.props(
                  (progress === 'stuck' || progress === 'owner') && styles.due,
                  progress === 'none' && styles.quiet,
                )}
              >
                {says}
              </span>
              {aside !== null && <span {...stylex.props(styles.aside)}>{aside}</span>}
            </span>
          )
        }
        case 'last':
        case 'joined': {
          const at = column.key === 'last' ? row.lastAt : row.joinedAt
          return at === null ? null : (
            <span {...stylex.props(styles.quiet)}>
              <Moment at={at} />
            </span>
          )
        }
        case 'total':
          return figure(row.total, true)
        default:
          return figure(row.points?.[groupAt.get(column.key) ?? -1])
      }
    },
  }
}
