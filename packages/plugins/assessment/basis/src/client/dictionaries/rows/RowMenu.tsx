import { ArrowDownToLineIcon, ArrowUpToLineIcon, CopyPlusIcon, Trash2Icon } from 'lucide-react'
import { insertRows, removeRows, type Row, type Sheet } from '../sheet/state.ts'
import { CountedLine, MenuLine, MenuRule } from './MenuLine.tsx'
import * as m from '#messages'

/** what may be done to the rows that are chosen */
export function RowMenu({
  sheet,
  rows,
  act,
  onAdded,
  onClose,
}: {
  readonly sheet: Sheet
  readonly rows: readonly Row[]
  readonly act: (to: (sheet: Sheet) => Sheet) => void
  /** rows were put in, which are looked at and written in next */
  readonly onAdded: (keys: readonly string[]) => void
  readonly onClose: () => void
}) {
  const keys = new Set(rows.map(({ key }) => key))
  const places = sheet.rows.flatMap(({ key }, at) => (keys.has(key) ? [at] : []))
  const put = (at: number, lines: readonly Row['cells'][]) => {
    let added: readonly string[] = []
    act((before) => {
      const next = insertRows(before, at, lines)
      added = next.keys
      return next.sheet
    })
    onClose()
    onAdded(added)
  }
  const blank = (at: number) => (many: number) =>
    put(
      at,
      Array.from({ length: many }, () => ({})),
    )
  const [first, last] = [places[0] ?? 0, places.at(-1) ?? 0]
  return (
    <>
      <CountedLine
        icon={ArrowUpToLineIcon}
        before={m.rows_insertBefore()}
        after={m.rows_unit()}
        label={m.rows_howMany()}
        testId="row-before"
        onAct={blank(first)}
      />
      <CountedLine
        icon={ArrowDownToLineIcon}
        before={m.rows_insertAfter()}
        after={m.rows_unit()}
        label={m.rows_howMany()}
        testId="row-after"
        onAct={blank(last + 1)}
      />
      <MenuLine
        icon={CopyPlusIcon}
        onAct={() =>
          put(
            last + 1,
            rows.map(({ cells }) => cells),
          )
        }
      >
        {m.rows_double()}
      </MenuLine>
      <MenuRule />
      <MenuLine
        icon={Trash2Icon}
        danger
        testId="row-remove"
        onAct={() => {
          act((before) => removeRows(before, keys))
          onClose()
        }}
      >
        {rows.length === 1 ? m.rows_removeOne() : m.rows_removeMany({ count: rows.length })}
      </MenuLine>
    </>
  )
}
