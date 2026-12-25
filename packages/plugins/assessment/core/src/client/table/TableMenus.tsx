import { Fragment, type ReactNode, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, SearchIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { Input } from '@qualy/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type Column, isChoosable, usualColumns } from './column.ts'
import { Marked } from './Marked.tsx'
import type { ColumnWords } from './use-column-words.ts'
import { kindWord } from './words.ts'
import { type TableUnit, unitLines } from './unit-lines.ts'
import * as m from '#messages'

// The two choices about a table that are no column's: whose claims it lists,
// by the unit they stand at, and which of the question's fields it shows.

const styles = stylex.create({
  key: {
    height: { default: 34, [breakpoints.phone]: 44 },
    maxWidth: 240,
    gap: 6,
    fontSize: 13.5,
    fontWeight: 400,
  },
  keyName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  keyOn: { fontWeight: 600 },
  quiet: { color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  glyph: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
  window: { gap: 0, padding: 0, overflow: 'hidden' },
  find: {
    padding: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  findGlyph: { width: 15, height: 15 },
  list: {
    maxHeight: 372,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    padding: 6,
  },
  line: {
    display: 'flex',
    width: '100%',
    minHeight: { default: 34, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 10,
    paddingInline: 8,
    borderRadius: 7,
    fontSize: 14,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  lineOn: { fontWeight: 600, backgroundColor: tokens.selectedSurface },
  rule: {
    alignSelf: 'stretch',
    flexShrink: 0,
    boxSizing: 'border-box',
    width: 12,
    marginInlineEnd: -10,
    borderInlineStartWidth: 1.5,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
  },
  name: { minWidth: 0, overflowWrap: 'anywhere', paddingBlock: 5, lineHeight: '19px' },
  many: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  none: {
    margin: 0,
    paddingBlock: 12,
    paddingInline: 8,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  part: {
    margin: 0,
    paddingBlockStart: 8,
    paddingBlockEnd: 4,
    paddingInline: 8,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  foot: {
    padding: 6,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  whole: { width: '100%', height: 34, fontSize: 13, fontWeight: 400 },
})

function Menu({
  name,
  says,
  chosen = false,
  open,
  onOpen,
  children,
  label,
}: {
  name: ReactNode
  says?: ReactNode
  chosen?: boolean
  open: boolean
  onOpen: (next: boolean) => void
  children: ReactNode
  label: string
}) {
  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className={stylex.props(styles.key).className}>
          <span {...stylex.props(styles.keyName, chosen && styles.keyOn)}>{name}</span>
          {says !== undefined && <span {...stylex.props(styles.quiet)}>{says}</span>}
          <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label={label} align="end" width={332} fitViewport xstyle={styles.window}>
        {children}
      </PopoverContent>
    </Popover>
  )
}

/** whose claims the table lists, by the unit they stand at */
export function UnitsMenu({
  units,
  chosen,
  all,
  words,
  onChoose,
}: {
  units: readonly TableUnit[]
  chosen: string | null
  /** every claim there is, whichever unit is chosen */
  all: number
  words: ColumnWords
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
      open={open}
      onOpen={setOpen}
    >
      <div {...stylex.props(styles.find)}>
        <Input
          type="search"
          aria-label={m.table_findUnit()}
          placeholder={m.table_unitName()}
          value={sought}
          onChange={(event) => setSought(event.target.value)}
          lead={<SearchIcon aria-hidden {...stylex.props(styles.findGlyph)} />}
        />
      </div>
      <div role="listbox" aria-label={m.table_units()} {...stylex.props(styles.list)}>
        {looked === '' && (
          <button
            type="button"
            role="option"
            aria-selected={chosen === null}
            onClick={() => choose(null)}
            {...stylex.props(styles.line, chosen === null && styles.lineOn)}
          >
            <span {...stylex.props(styles.name)}>{m.table_allUnits()}</span>
            <span {...stylex.props(styles.many)}>{words.count(all)}</span>
          </button>
        )}
        {listed.map((line) => (
          <button
            key={line.id}
            type="button"
            role="option"
            aria-selected={line.id === chosen}
            onClick={() => choose(line.id)}
            {...stylex.props(styles.line, line.id === chosen && styles.lineOn)}
          >
            {looked === '' &&
              Array.from({ length: line.depth }, (_, level) => (
                <span key={level} aria-hidden {...stylex.props(styles.rule)} />
              ))}
            <span {...stylex.props(styles.name)}>
              <Marked text={line.name} sought={sought} />
            </span>
            <span {...stylex.props(styles.many)}>{words.count(line.within)}</span>
          </button>
        ))}
        {listed.length === 0 && <p {...stylex.props(styles.none)}>{m.table_noUnit()}</p>}
      </div>
    </Menu>
  )
}

/** which of the question's fields the table shows */
export function FieldsMenu({
  columns,
  shown,
  onShow,
}: {
  columns: readonly Column[]
  /** the keys of the fields that are shown */
  shown: readonly string[]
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
      open={open}
      onOpen={setOpen}
    >
      <div role="group" aria-label={m.table_fields()} {...stylex.props(styles.list)}>
        {parts.map((part) => (
          <Fragment key={part.name}>
            {parts.length > 1 && <p {...stylex.props(styles.part)}>{part.name}</p>}
            {part.columns.map((column) => {
              const on = shown.includes(column.key)
              return (
                <label key={column.key} data-field={column.key} {...stylex.props(styles.line)}>
                  <Checkbox
                    checked={on}
                    disabled={on && last(column)}
                    onCheckedChange={() =>
                      show(on ? shown.filter((key) => key !== column.key) : [...shown, column.key])
                    }
                  />
                  <span {...stylex.props(styles.name)}>{column.name}</span>
                  <span {...stylex.props(styles.many)}>
                    {column.field === true ? kindWord(column.kind) : null}
                  </span>
                </label>
              )
            })}
          </Fragment>
        ))}
      </div>
      <div {...stylex.props(styles.foot)}>
        <Button
          variant="ghost"
          className={stylex.props(styles.whole).className}
          disabled={shown.length === all.length}
          onClick={() => show(all)}
        >
          {m.table_everyField()}
        </Button>
      </div>
    </Menu>
  )
}
