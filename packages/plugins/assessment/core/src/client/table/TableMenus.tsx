import { Fragment, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { Input } from '@qualy/ui/input'
import { type Column, isChoosable, usualColumns } from './column.ts'
import { Marked } from './Marked.tsx'
import { Menu } from './Menu.tsx'
import { menu } from './menu-styles.ts'
import type { ColumnWords } from './use-column-words.ts'
import { kindWord } from './words.ts'
import { type TableUnit, unitLines } from './unit-lines.ts'
import * as m from '#messages'

// The two choices about a table that are no column's: whose claims it lists,
// by the unit they stand at, and which of the question's fields it shows.

/** whose claims the table lists, by the unit they stand at */
export function UnitsMenu({
  units,
  chosen,
  all,
  words,
  quiet = false,
  onChoose,
}: {
  units: readonly TableUnit[]
  chosen: string | null
  /** every claim there is, whichever unit is chosen */
  all: number
  words: ColumnWords
  /** see `Menu` */
  quiet?: boolean
  onChoose: (unitId: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [sought, setSought] = useState('')
  const lines = useMemo(() => unitLines(units), [units])
  const here = lines.find((line) => line.id === chosen) ?? units.find((unit) => unit.id === chosen)
  const looked = sought.trim().toLowerCase()
  const listed =
    looked === '' ? lines : lines.filter((line) => line.name.toLowerCase().includes(looked))
  if (lines.length < 2 && chosen === null) return null
  const choose = (unitId: string | null) => {
    onChoose(unitId)
    setOpen(false)
    setSought('')
  }
  return (
    <Menu
      name={here?.name ?? m.table_allUnits()}
      chosen={chosen !== null}
      label={m.table_units()}
      quiet={quiet}
      open={open}
      onOpen={setOpen}
    >
      <div {...stylex.props(menu.find)}>
        <Input
          type="search"
          aria-label={m.table_findUnit()}
          placeholder={m.table_unitName()}
          value={sought}
          onChange={(event) => setSought(event.target.value)}
          lead={<SearchIcon aria-hidden {...stylex.props(menu.findGlyph)} />}
        />
      </div>
      <div role="listbox" aria-label={m.table_units()} {...stylex.props(menu.list)}>
        {looked === '' && (
          <button
            type="button"
            role="option"
            aria-selected={chosen === null}
            onClick={() => choose(null)}
            {...stylex.props(menu.line, chosen === null && menu.lineOn)}
          >
            <span {...stylex.props(menu.name)}>{m.table_allUnits()}</span>
            <span {...stylex.props(menu.many)}>{words.count(all)}</span>
          </button>
        )}
        {listed.map((line) => (
          <button
            key={line.id}
            type="button"
            role="option"
            aria-selected={line.id === chosen}
            onClick={() => choose(line.id)}
            {...stylex.props(menu.line, line.id === chosen && menu.lineOn)}
          >
            {looked === '' &&
              Array.from({ length: line.depth }, (_, level) => (
                <span key={level} aria-hidden {...stylex.props(menu.rule)} />
              ))}
            <span {...stylex.props(menu.name)}>
              <Marked text={line.name} sought={sought} />
            </span>
            <span {...stylex.props(menu.many)}>{words.count(line.within)}</span>
          </button>
        ))}
        {listed.length === 0 && <p {...stylex.props(menu.none)}>{m.table_noUnit()}</p>}
      </div>
    </Menu>
  )
}

/** which of the question's fields the table shows */
export function FieldsMenu({
  columns,
  shown,
  quiet = false,
  onShow,
}: {
  columns: readonly Column[]
  /** the keys of the fields that are shown */
  shown: readonly string[]
  /** see `Menu` */
  quiet?: boolean
  /** null goes back to what is shown until somebody chooses; `gone` is what is left out now */
  onShow: (fields: readonly string[] | null, gone: readonly string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const choosable = columns.filter(isChoosable)
  const all = choosable.map((column) => column.key)
  // in the table's own order, whatever order they were asked for in
  const show = (keys: readonly string[]) => {
    const next = all.filter((key) => keys.includes(key))
    const usual = usualColumns(columns)
    onShow(
      next.length === usual.length && next.every((key) => usual.includes(key)) ? null : next,
      shown.filter((key) => !next.includes(key)),
    )
  }
  // what was filed, what only a reviewer says and what the table adds itself,
  // each under a word of its own where there is more than one of them
  const headed = [...new Set(choosable.flatMap(({ part }) => part ?? []))]
  const parts = [
    ...headed.map((name) => ({ name, columns: choosable.filter(({ part }) => part === name) })),
    {
      name: m.claims_filed(),
      columns: choosable.filter((one) => one.field === true && one.staff !== true),
    },
    { name: m.claims_byReviewer(), columns: choosable.filter((one) => one.staff === true) },
    {
      name: m.table_ofReview(),
      columns: choosable.filter((one) => one.field !== true && one.part === undefined),
    },
  ].filter((part) => part.columns.length > 0)
  /** one of the question's fields stays: a table of nothing but names lists no claims */
  const last = (column: Column) =>
    shown.filter((key) => choosable.some((one) => one.key === key && one.field === column.field))
      .length === 1 && column.field === true
  return (
    <Menu
      name={m.table_fields()}
      says={m.table_fieldsShown({ shown: shown.length, all: choosable.length })}
      label={m.table_fields()}
      quiet={quiet}
      open={open}
      onOpen={setOpen}
    >
      <div role="group" aria-label={m.table_fields()} {...stylex.props(menu.list)}>
        {parts.map((part) => (
          <Fragment key={part.name}>
            {parts.length > 1 && <p {...stylex.props(menu.part)}>{part.name}</p>}
            {part.columns.map((column) => {
              const on = shown.includes(column.key)
              return (
                <label key={column.key} data-field={column.key} {...stylex.props(menu.line)}>
                  <Checkbox
                    checked={on}
                    disabled={on && last(column)}
                    onCheckedChange={() =>
                      show(on ? shown.filter((key) => key !== column.key) : [...shown, column.key])
                    }
                  />
                  <span {...stylex.props(menu.name)}>{column.name}</span>
                  <span {...stylex.props(menu.many)}>
                    {column.field === true ? kindWord(column.kind) : null}
                  </span>
                </label>
              )
            })}
          </Fragment>
        ))}
      </div>
      <div {...stylex.props(menu.foot)}>
        <Button
          variant="ghost"
          className={stylex.props(menu.whole).className}
          disabled={shown.length === all.length}
          onClick={() => show(all)}
        >
          {m.table_everyField()}
        </Button>
      </div>
    </Menu>
  )
}
