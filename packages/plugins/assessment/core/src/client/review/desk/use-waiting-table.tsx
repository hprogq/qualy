import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PageLink } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ClaimName } from '../../claims/ClaimName.tsx'
import { ClaimRing } from '../../claims/ClaimRing.tsx'
import { spanWord } from '../../claims/words.ts'
import { Moment } from '@qualy/web-table/moment'
import { type Column, drawnOf, factsOf, shownOf } from '@qualy/web-table/column'
import { fieldColumns } from '../../claims/field-columns.ts'
import { FieldCell } from '@qualy/web-table/field-cell'
import { Marked } from '@qualy/web-table/marked'
import { PartDot } from '@qualy/web-table/part-bar'
import type { ColumnWords } from '@qualy/web-table/use-column-words'
import type { RoundSort } from '../../../review/round-sorts.ts'
import { sortParts } from './sort-parts.ts'
import { isSort, SORT_TONE, SORT_WORD, SORTS_LISTED } from './sorts.ts'
import type { ReviewDesk, WaitingDto } from './use-desk.ts'
import * as m from '#messages'

// The columns of what waits for a reviewer, and what a claim says in each:
// who, then what was filed - in a few words over all questions, field by
// field on one of them - then what sort of round it is in and how long it has
// waited.

const styles = stylex.create({
  who: {
    display: 'flex',
    maxWidth: '100%',
    alignItems: 'baseline',
    gap: 8,
    color: 'inherit',
    textDecorationLine: 'none',
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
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
  sort: { display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 500 },
  waited: {
    display: 'flex',
    alignItems: 'center',
    gap: 9,
    fontVariantNumeric: 'tabular-nums',
  },
})

/** what is said to wait where nothing does: the ordinary sort, and none of it */
const NOTHING_WAITS = [{ sort: 'first', many: 0 }] as const

export function useWaitingTable({
  work,
  words,
  run,
  now,
}: {
  work: ReviewDesk
  words: ColumnWords
  /** the run a claim opened from here belongs to */
  run: string
  now: number
}) {
  const { place, queue, batch, items } = work
  const page = queue.data
  const all = useMemo((): readonly Column[] => {
    const unit = new Map((page?.units ?? []).map((one) => [one.id, one.name]))
    const question = new Map(items.map((item) => [item.id, item.title]))
    const sort = (said: string) => (isSort(said) ? SORT_WORD[said]() : said)
    const who: Column = {
      key: 'person',
      name: m.queue_person(),
      kind: 'person',
      width: 168,
      stays: 'start',
      nameOf: (id) => unit.get(id) ?? id,
    }
    const round: Column = {
      key: 'round',
      name: m.queue_round(),
      kind: 'state',
      width: 112,
      nameOf: sort,
    }
    const waited: Column = {
      key: 'waited',
      name: m.queue_waited(),
      kind: 'span',
      width: 160,
      stays: 'end',
    }
    return place.itemId !== null
      ? [who, ...fieldColumns(page?.fields ?? []), round, waited]
      : [
          who,
          {
            key: 'item',
            name: m.queue_item(),
            kind: 'question',
            width: 128,
            nameOf: (id) => question.get(id) ?? id,
          },
          { key: 'called', name: m.queue_called(), kind: 'claim', width: 196 },
          round,
          { key: 'filed', name: m.queue_filed(), kind: 'moment', width: 144 },
          waited,
        ]
  }, [page?.units, page?.fields, items, place.itemId])
  const fields = shownOf(all, place.table.fields)
  const columns = useMemo(
    () => drawnOf(all, fields),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, fields.join()],
  )
  const sorts = factsOf(page?.facts ?? [], 'round').values
  const chosen = place.table.filter['round']
  const sortsChosen = (Array.isArray(chosen) ? (chosen as readonly string[]) : []).filter(isSort)
  const sought = place.table.search
  return {
    all,
    columns,
    shown: fields,
    sortsChosen,
    sorts: (today: number, onToday: () => void) => {
      if (page === undefined) return null
      const counted = SORTS_LISTED.map((sort: RoundSort) => ({
        key: sort,
        sort,
        many: sorts.find((one) => one.key === sort)?.many ?? 0,
      })).filter(({ sort, many }) => many > 0 || sortsChosen.includes(sort))
      return sortParts(today, counted.length > 0 ? counted : NOTHING_WAITS, onToday)
    },
    cell: (row: WaitingDto, column: Column) => {
      switch (column.key) {
        case 'person':
          return (
            <PageLink
              page="assessment/review-instance"
              params={{ batchId: batch.id, instanceId: row.instanceId }}
              search={run === '' ? {} : { run }}
              {...stylex.props(styles.who)}
            >
              <span {...stylex.props(styles.name)}>
                <Marked text={row.participantName} sought={sought} />
              </span>
              <span {...stylex.props(styles.unit)}>
                <Marked text={row.unitName ?? ''} sought={sought} />
              </span>
            </PageLink>
          )
        case 'item':
          return <Marked text={row.itemTitle} sought={sought} />
        case 'called':
          return <ClaimName name={row.name} question={row.itemTitle} />
        case 'round':
          return row.sort === 'first' ? (
            <span {...stylex.props(styles.quiet)}>{SORT_WORD.first()}</span>
          ) : (
            <span {...stylex.props(styles.sort)}>
              <PartDot tone={SORT_TONE[row.sort]} />
              {SORT_WORD[row.sort]()}
            </span>
          )
        case 'filed':
          return (
            <span {...stylex.props(styles.quiet)}>
              <Moment at={row.submittedAt} />
            </span>
          )
        case 'waited':
          return (
            <span {...stylex.props(styles.waited)}>
              <ClaimRing state="review" course={row} size={16} />
              {row.waitingSince === null
                ? null
                : spanWord(Math.max(0, now - Date.parse(row.waitingSince)))}
            </span>
          )
        default:
          return (
            <FieldCell column={column} said={row.cells[column.key]} sought={sought} words={words} />
          )
      }
    },
  }
}
