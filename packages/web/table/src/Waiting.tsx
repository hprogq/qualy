import { OutlineTable } from '@qualy/ui/outline'
import type { Column } from './column.ts'
import type { PlainColumn } from './PlainTable.tsx'

// The tables of a sheet before their rows are here: the same columns, under
// the same names, as wide as they are going to stand.

/** a table that says over every column what all of it holds */
export function WaitingClaims({ columns }: { columns: readonly Column[] }) {
  return (
    <OutlineTable
      facts
      columns={columns.map(({ key, name, width, kind, left, stays }, at) => ({
        name,
        width,
        figure: kind === 'number' && left !== true,
        ...(at === 0 ? { lead: 'box' as const, beside: true } : {}),
        ...(stays === 'end' && key !== 'worth' && kind !== 'number'
          ? { lead: 'ring' as const }
          : {}),
      }))}
    />
  )
}

/** a table of a few plain columns */
export function WaitingPlain({
  columns,
  boxes = false,
  tall = false,
  height,
}: {
  columns: readonly PlainColumn[]
  /** rows may be taken together */
  boxes?: boolean
  /** a head with more in it than a word */
  tall?: boolean
  height?: number
}) {
  return (
    <OutlineTable
      exact
      {...(height === undefined ? {} : { height })}
      {...(tall ? { headHeight: 48 } : {})}
      columns={columns.map(({ name, width, figure, spoken }, at) => ({
        name,
        ...(width === undefined ? {} : { width }),
        ...(figure === true ? { figure: true } : {}),
        ...(spoken === true ? { unsaid: true } : {}),
        ...(at === 0 && boxes ? { lead: 'box' as const } : {}),
      }))}
    />
  )
}
