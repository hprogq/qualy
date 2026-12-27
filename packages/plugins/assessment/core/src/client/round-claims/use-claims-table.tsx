import { type ReactNode, useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ClaimName } from '../claims/ClaimName.tsx'
import { points } from '../claims/words.ts'
import { Moment } from '@qualy/web-table/moment'
import { type Column, drawnOf, factsOf, shownOf } from '@qualy/web-table/column'
import { fieldColumns } from '../claims/field-columns.ts'
import { FieldCell } from '@qualy/web-table/field-cell'
import { Marked } from '@qualy/web-table/marked'
import type { Part } from '@qualy/web-table/part-bar'
import type { TablePlace } from '@qualy/web-table/place'
import type { ColumnWords } from '@qualy/web-table/use-column-words'
import { partsShown } from '@qualy/web-table/parts'
import { isStanding, LISTED_STATES, STATE_TONE, STATE_WORD } from './standing.ts'
import { StandingCell } from './StandingCell.tsx'
import type { ClaimDto, ClaimsDto, RoundClaims } from './use-round-claims.ts'
import { Worth } from './Worth.tsx'
import * as m from '#messages'

// The columns of the claims of a round, and what a claim says in each: whose
// it is, what was filed - in a few words over all questions, field by field
// on one of them, with what it was determined as where that is something
// else - then what it counts for and how it stands.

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
})

export function useClaimsTable({
  work,
  page,
  table,
  words,
  onOpen,
}: {
  work: RoundClaims
  page: ClaimsDto | undefined
  table: TablePlace
  words: ColumnWords
  onOpen: (entryId: string) => void
}) {
  const { place, items, now } = work
  const all = useMemo((): readonly Column[] => {
    const unit = new Map((page?.units ?? []).map((one) => [one.id, one.name]))
    const question = new Map(items.map((item) => [item.id, item.title]))
    const state = (said: string) => (isStanding(said) ? STATE_WORD[said]() : said)
    const who: Column = {
      key: 'person',
      name: m.queue_person(),
      kind: 'person',
      width: 172,
      stays: 'start',
      nameOf: (id) => unit.get(id) ?? id,
    }
    const filed = (optional: Column['optional']): Column => ({
      key: 'filed',
      name: m.records_filed(),
      kind: 'moment',
      width: 126,
      ...(optional === undefined ? {} : { optional }),
    })
    const ends: readonly Column[] = [
      {
        key: 'worth',
        name: m.records_score(),
        kind: 'number',
        width: 96,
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
        name: m.records_review(),
        kind: 'state',
        width: 208,
        stays: 'end',
        nameOf: state,
        sum: ({ filled, values }) =>
          filled === 0
            ? m.table_nothing()
            : m.records_concluded({
                share: words.share(
                  values
                    .filter(({ key }) => key === 'settled' || key === 'refused')
                    .reduce((all, { many }) => all + many, 0),
                  filled,
                ),
              }),
      },
    ]
    return place.itemId !== null
      ? // when it was handed in is one of many things on a page of one question's own fields
        [who, ...fieldColumns(page?.fields ?? []), filed('hidden'), ...ends]
      : [
          who,
          {
            key: 'item',
            name: m.records_question(),
            kind: 'question',
            width: 138,
            nameOf: (id) => question.get(id) ?? id,
          },
          { key: 'called', name: m.records_claim(), kind: 'claim', width: 196 },
          filed('shown'),
          ...ends,
        ]
  }, [page?.units, page?.fields, items, place.itemId, words])
  const shown = shownOf(all, table.fields)
  const columns = useMemo(
    () => drawnOf(all, shown),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, shown.join()],
  )
  const states = factsOf(page?.facts ?? [], 'state').values
  const chosen = table.filter['state']
  const statesChosen = Array.isArray(chosen) ? (chosen as readonly string[]) : []
  const recorded = page?.items[0]?.recorded === true && page.items.every((row) => row.recorded)
  const sought = table.search
  const parts: readonly Part[] | null =
    page === undefined
      ? null
      : partsShown(
          LISTED_STATES.map((state) => ({
            key: state,
            // what the office records is determined, and passed by nobody
            name: state === 'settled' && recorded ? m.claims_stateRecorded() : STATE_WORD[state](),
            tone: STATE_TONE[state],
            many: states.find((one) => one.key === state)?.many ?? 0,
          })),
          statesChosen,
        )
  return {
    all,
    columns,
    shown,
    parts,
    statesChosen,
    cell: (row: ClaimDto, column: Column): ReactNode => {
      switch (column.key) {
        case 'person':
          return (
            <button
              type="button"
              data-testid="open-claim"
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
        case 'filed':
          return (
            <span {...stylex.props(styles.quiet)}>
              <Moment at={row.filedAt} />
            </span>
          )
        case 'worth':
          return <Worth worth={row.worth} />
        case 'state':
          return <StandingCell claim={row} now={now} />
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
