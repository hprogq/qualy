import { useMemo } from 'react'
import { formatDateTime, useLocale } from '@qualy/web-i18n'
import { isScaled } from '../../claims-table/columns.ts'
import { useWhen } from '../batch/when.ts'
import { points, spanWord } from '../claims/words.ts'
import type { Column, Facts } from './column.ts'
import type { Chosen, Stretch } from './place.ts'
import type { Bit } from './drawing.ts'
import * as m from '#messages'

// What a column holds, in words: one value, a place on its scale, a stretch
// of it, and the few words under its name that sum it up.

const DAY_MS = 86_400_000

/** a day counted from 1970 as a field of dates keeps it, and back */
export const dayText = (days: number): string =>
  new Date(Math.round(days) * DAY_MS).toISOString().slice(0, 10)
export const dayNumber = (text: string): number => Date.parse(`${text}T00:00:00Z`) / DAY_MS

/** what the rows of a table are, for them to be counted in its own word */
export type RowsOf = 'claims' | 'people'

export const useColumnWords = (of: RowsOf = 'claims') => {
  const locale = useLocale()
  const when = useWhen()
  return useMemo(() => {
    const counted = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 })
    const measured = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
    /** a value as somebody chose or typed it */
    const value = (column: Column, said: string): string => {
      switch (column.kind) {
        case 'choice':
          return column.options?.find((option) => option.value === said)?.label ?? said
        case 'yes-no':
          return (said === 'true' ? m.recognition_yes : m.recognition_no)()
        case 'files':
          return m.table_files({ count: Number(said) })
        default:
          return column.nameOf?.(said) ?? said
      }
    }
    /** a place on the column's scale */
    const amount = (column: Column, at: number): string => {
      switch (column.kind) {
        case 'date':
          return dayText(at)
        case 'moment':
          return when.day(at * 1000)
        case 'span':
          return spanWord(at * 1000)
        default:
          return column.points === true
            ? points(at)
            : (column.whole === true ? counted : measured).format(at)
      }
    }
    const stretch = (column: Column, { from, to }: Stretch): string => {
      const [least, most] = [from, to].map((at) => (at === null ? null : amount(column, at)))
      if (least == null) return m.table_upTo({ most: most ?? '' })
      if (most == null) return m.table_from({ least })
      return least === most ? least : m.table_between({ least, most })
    }
    const share = (many: number, all: number) =>
      many > 0 && many / all < 0.01
        ? m.table_underOne()
        : `${String(Math.round((many / all) * 100))}%`
    /** a run of days in the largest units that still tell its ends apart */
    const months = (from: number, to: number) => {
      const [a, b] = [new Date(from * DAY_MS), new Date(to * DAY_MS)]
      const named = (day: Date, style: 'month-short' | 'calendar-year') =>
        formatDateTime(day, locale, style, 'UTC')
      if (a.getUTCFullYear() !== b.getUTCFullYear())
        return m.table_between({
          least: String(a.getUTCFullYear()),
          most: String(b.getUTCFullYear()),
        })
      return a.getUTCMonth() === b.getUTCMonth()
        ? named(a, 'month-short')
        : m.table_between({ least: named(a, 'month-short'), most: named(b, 'month-short') })
    }
    return {
      value,
      amount,
      stretch,
      share,
      count: (many: number) => counted.format(many),
      /** a figure worked out of the values, which has places of its own whatever they had */
      measure: (at: number, column?: Column) =>
        column?.points === true ? points(at) : measured.format(at),
      /** what one piece of the strip stands for */
      piece: (column: Column, facts: Facts, bit: NonNullable<Bit['of']>): string =>
        bit.kind === 'rest'
          ? m.table_rest({ kinds: bit.kinds, count: bit.many, of })
          : bit.kind === 'value'
            ? m.table_pieceValue({
                value: value(column, bit.key),
                count: bit.many,
                share: share(bit.many, facts.filled),
                of,
              })
            : m.table_piece({ value: stretch(column, bit), count: bit.many, of }),
      /** how many rows say nothing in a column */
      blanks: (count: number) => m.table_blankMany({ count, of }),
      /** the way back from what narrows a list to what is left of it */
      show: (count: number) => m.table_showMany({ count, of }),
      /** what a column was narrowed to */
      chosen: (column: Column, chosen: Chosen): string =>
        Array.isArray(chosen)
          ? chosen.length === 1
            ? value(column, (chosen as readonly string[])[0]!)
            : m.table_chosen({ count: chosen.length })
          : stretch(column, chosen as Stretch),
      /** the column in a few words, for under its name */
      sum: (column: Column, facts: Facts, people: number): string => {
        if (column.kind === 'person') return m.table_people({ count: people })
        if (column.kind === 'reviewer') return m.table_people({ count: facts.kinds })
        if (facts.filled === 0) return m.table_nothing()
        if (isScaled(column.kind)) {
          const { scale } = facts
          if (scale === null) return m.table_nothing()
          if (column.kind === 'span') return m.table_longest({ span: amount(column, scale.most) })
          if (column.kind === 'date') return months(scale.least, scale.most)
          return stretch(column, { from: scale.least, to: scale.most })
        }
        if (column.kind === 'files')
          return m.table_allFiles({
            count: facts.values.reduce((all, { key, many }) => all + Number(key) * many, 0),
          })
        const first = facts.values[0]!
        if (facts.kinds === 1) return value(column, first.key)
        if (column.kind === 'question') return m.table_questions({ count: facts.kinds })
        if (column.kind === 'text' || column.kind === 'claim')
          return m.table_kinds({ count: facts.kinds })
        return m.table_top({
          value: value(column, first.key),
          share: share(first.many, facts.filled),
        })
      },
    }
  }, [locale, when, of])
}

export type ColumnWords = ReturnType<typeof useColumnWords>
