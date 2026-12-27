import { type ReactNode, useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '@qualy/web-runtime/when'
import { ClaimName } from '../claims/ClaimName.tsx'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import { points } from '../claims/words.ts'
import { isStanding, LISTED_STATES } from '../round-claims/standing.ts'
import { Worth } from '../round-claims/Worth.tsx'
import { Moment } from '@qualy/web-table/moment'
import { type Column, drawnOf, factsOf, shownOf } from '@qualy/web-table/column'
import { fieldColumns } from '../claims/field-columns.ts'
import { FieldCell } from '@qualy/web-table/field-cell'
import { Marked } from '@qualy/web-table/marked'
import type { Part } from '@qualy/web-table/part-bar'
import type { ColumnWords } from '@qualy/web-table/use-column-words'
import { partsShown } from '@qualy/web-table/parts'
import { OFFICE_STATE, OFFICE_TONE, RING_OF, waitsOn } from './standing.ts'
import type { Office, RecordDto } from './use-office.ts'
import * as m from '#messages'

// The columns of what the office recorded, and what a record says in each:
// whose it is, what was determined - in a few words over all questions, field
// by field on one of them - then why, when, what it counts for and how it
// stands.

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
  unit: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  quiet: { color: tokens.mutedForeground },
  found: { marginInlineEnd: 6, fontSize: 12.5, color: tokens.mutedForeground },
  state: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 9 },
  stateWords: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  due: { fontWeight: 500, color: tokens.warningForeground },
})

/** as long as a moment of this year is written */
const DAY_AND_MINUTE = 13

const SOURCES = [
  { value: 'record', name: m.office_sourceRecord },
  { value: 'import', name: m.office_sourceImport },
] as const

export function useRecordsTable({
  work,
  words,
  onOpen,
}: {
  work: Office
  words: ColumnWords
  onOpen: (entryId: string) => void
}) {
  const { place, items, page } = work
  const { table } = place
  const when = useWhen()
  const first = factsOf(page?.facts ?? [], 'recorded').scale?.least ?? null
  const all = useMemo((): readonly Column[] => {
    const unit = new Map((page?.units ?? []).map((one) => [one.id, one.name]))
    const question = new Map(items.map((item) => [item.id, item.title]))
    const who: Column = {
      key: 'person',
      name: m.records_participant(),
      kind: 'person',
      width: 186,
      stays: 'start',
      nameOf: (id) => unit.get(id) ?? id,
    }
    const basis = (optional: Column['optional'] & string): Column => ({
      key: 'basis',
      name: m.office_basis(),
      kind: 'text',
      width: 146,
      optional,
    })
    const rest: readonly Column[] = [
      {
        key: 'source',
        name: m.office_source(),
        kind: 'choice',
        width: 92,
        options: SOURCES.map(({ value, name }) => ({ value, label: name() })),
        optional: 'hidden',
      },
      {
        key: 'recorded',
        name: m.office_recordedAt(),
        kind: 'moment',
        // a day of another year is told with it, and needs the room
        width: first === null || when.moment(first * 1000).length <= DAY_AND_MINUTE ? 130 : 168,
        optional: 'shown',
      },
      {
        key: 'worth',
        name: m.records_score(),
        kind: 'number',
        width: 88,
        stays: 'end',
        // over many questions a mean says nothing: how many of them count at all
        sum: ({ filled, scale }) =>
          scale === null
            ? m.table_nothing()
            : place.itemId === null
              ? m.records_many({ count: filled })
              : m.records_mean({ value: points(scale.mean) }),
      },
      {
        key: 'state',
        name: m.office_state(),
        kind: 'state',
        width: 160,
        stays: 'end',
        nameOf: (said) => (isStanding(said) ? OFFICE_STATE[said]() : said),
        sum: ({ filled, values }) =>
          filled === 0
            ? m.table_nothing()
            : m.office_recordedShare({
                share: words.share(values.find(({ key }) => key === 'settled')?.many ?? 0, filled),
              }),
      },
    ]
    return place.itemId !== null
      ? [who, ...fieldColumns(page?.fields ?? []), basis('shown'), ...rest]
      : [
          who,
          {
            key: 'item',
            name: m.records_question(),
            kind: 'question',
            width: 158,
            nameOf: (id) => question.get(id) ?? id,
          },
          { key: 'called', name: m.office_content(), kind: 'claim', width: 218 },
          basis('hidden'),
          ...rest,
        ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.units, page?.fields, items, place.itemId, words, first])
  const shown = shownOf(all, table.fields)
  const columns = useMemo(
    () => drawnOf(all, shown),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, shown.join()],
  )
  const states = factsOf(page?.facts ?? [], 'state').values
  const chosen = table.filter['state']
  const statesChosen = Array.isArray(chosen) ? (chosen as readonly string[]) : []
  const parts: readonly Part[] | null =
    page === undefined
      ? null
      : partsShown(
          LISTED_STATES.map((state) => ({
            key: state,
            name: OFFICE_STATE[state](),
            tone: OFFICE_TONE[state],
            many: states.find((one) => one.key === state)?.many ?? 0,
          })),
          statesChosen,
        )
  const sought = table.search
  return {
    all,
    columns,
    shown,
    parts,
    statesChosen,
    cell: (row: RecordDto, column: Column): ReactNode => {
      switch (column.key) {
        case 'person':
          return (
            <button
              type="button"
              data-testid="open-record"
              onClick={() => onOpen(row.entryId)}
              {...stylex.props(styles.who)}
            >
              <span {...stylex.props(styles.name)}>
                <Marked text={row.participantName} sought={sought} />
              </span>
              <span {...stylex.props(styles.unit)}>
                <Marked text={row.unitName ?? ''} sought={sought} />
              </span>
            </button>
          )
        case 'item':
          return <Marked text={row.itemTitle} sought={sought} />
        case 'called':
          return row.found === null ? (
            <ClaimName name={row.name} question={row.itemTitle} />
          ) : (
            <>
              <span {...stylex.props(styles.found)}>{row.found.name}</span>
              <Marked text={row.found.value} sought={sought} />
            </>
          )
        case 'basis':
          return <Marked text={row.basis ?? ''} sought={sought} />
        case 'source':
          return (row.act?.by === 'import' ? m.office_sourceImport : m.office_sourceRecord)()
        case 'recorded':
          return (
            <span {...stylex.props(styles.quiet)}>
              <Moment at={row.recordedAt} />
            </span>
          )
        case 'worth':
          return <Worth worth={row.worth} />
        case 'state':
          return (
            <span data-state={row.state} {...stylex.props(styles.state)}>
              <ClaimRing
                state={RING_OF[row.state]}
                course={row.total === 0 ? null : row}
                size={16}
              />
              <span {...stylex.props(styles.stateWords, waitsOn(row.state) && styles.due)}>
                {OFFICE_STATE[row.state]()}
              </span>
            </span>
          )
        default:
          return (
            <FieldCell
              column={column}
              said={row.cells[column.key]}
              was={row.was[column.key]}
              sought={sought}
              words={words}
            />
          )
      }
    },
  }
}
