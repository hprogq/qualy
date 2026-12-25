import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PageLink } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ClaimName } from '../../claims/ClaimName.tsx'
import { ClaimRing } from '../../claims/ClaimRing.tsx'
import { spanWord } from '../../claims/words.ts'
import { useWhen } from '../../batch/when.ts'
import { type Column, factsOf, fieldColumns, usualFields } from '../../table/column.ts'
import { FieldCell } from '../../table/FieldCell.tsx'
import { Marked } from '../../table/Marked.tsx'
import type { ColumnWords } from '../../table/use-column-words.ts'
import type { RoundSort } from '../../../review/round-sorts.ts'
import { SortDot } from './SortBar.tsx'
import { sortParts } from './sort-parts.ts'
import { isSort, SORT_WORD, SORTS_LISTED } from './sorts.ts'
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
  const when = useWhen()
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
  const known = new Set(all.map((column) => column.key))
  const shown = (place.table.fields ?? usualFields(all)).filter((key) => known.has(key))
  const fields = shown.length === 0 ? usualFields(all) : shown
  const columns = useMemo(
    () => all.filter((column) => column.field !== true || fields.includes(column.key)),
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
    sorts: (today: number) =>
      sortParts(
        today,
        SORTS_LISTED.flatMap((sort: RoundSort) => {
          const many = sorts.find((one) => one.key === sort)?.many ?? 0
          return many === 0 && !sortsChosen.includes(sort) ? [] : [{ sort, many }]
        }),
      ),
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
              <SortDot sort={row.sort} />
              {SORT_WORD[row.sort]()}
            </span>
          )
        case 'filed':
          return (
            <span {...stylex.props(styles.quiet)}>{when.moment(Date.parse(row.submittedAt))}</span>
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
