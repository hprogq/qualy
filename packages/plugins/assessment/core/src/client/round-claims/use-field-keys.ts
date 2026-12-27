import { useMemo } from 'react'
import { shownOf } from '@qualy/web-table/column'
import { fieldColumns } from '../claims/field-columns.ts'
import type { RoundClaims } from './use-round-claims.ts'

/** the question's own fields the table shows, for a copy of it to hold the same ones */
export const useFieldKeys = ({ page, place }: RoundClaims): readonly string[] =>
  useMemo(() => {
    const columns = fieldColumns(page?.fields ?? [])
    const shown = new Set(shownOf(columns, place.table.fields))
    return columns.flatMap(({ key }) => (shown.has(key) ? [key] : []))
  }, [page?.fields, place.table.fields])
