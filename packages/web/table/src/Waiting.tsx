import { AtWidth } from '@qualy/ui/at-width'
import { HandWaits } from '@qualy/ui/folio'
import { OutlineTable } from '@qualy/ui/outline'
import type { Column } from './column.ts'
import { type PlainColumn, PlainWaiting } from './PlainTable.tsx'

// The tables of a sheet before their rows are here: the same columns, under
// the same names, as wide as they are going to stand.

/** a table that says over every column what all of it holds */
export function WaitingClaims({
  columns,
  boxes = true,
}: {
  columns: readonly Column[]
  /** rows may be taken together, and somebody is named in each */
  boxes?: boolean
}) {
  return (
    <>
      <AtWidth from={768}>
        <OutlineTable
          facts
          columns={columns.map(({ key, name, width, kind, left, stays }, at) => ({
            name,
            width,
            figure: kind === 'number' && left !== true,
            ...(at === 0 && boxes ? { lead: 'box' as const, beside: true } : {}),
            ...(stays === 'end' && key !== 'worth' && kind === 'state'
              ? { lead: 'ring' as const }
              : {}),
          }))}
        />
      </AtWidth>
      <AtWidth below={768}>
        <HandWaits rows={9} />
      </AtWidth>
    </>
  )
}

/** a table of a few plain columns, and in the hand the lines there are instead */
export function WaitingPlain({
  columns,
  width = 640,
  rows = 7,
  ...of
}: {
  columns: readonly PlainColumn[]
  /** the least it is drawn in, as of the table itself */
  width?: number
  rows?: number
  /** rows may be taken together */
  boxes?: boolean
  /** a head with more in it than a word */
  tall?: boolean
}) {
  return (
    <>
      <AtWidth from={768}>
        <PlainWaiting columns={columns} width={width} rows={rows} {...of} />
      </AtWidth>
      <AtWidth below={768}>
        <HandWaits rows={rows} />
      </AtWidth>
    </>
  )
}
