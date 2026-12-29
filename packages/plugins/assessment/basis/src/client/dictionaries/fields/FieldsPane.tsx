import { type ReactNode, useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  CheckIcon,
  ChevronDownIcon,
  GripVerticalIcon,
  KeyIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react'
import { noAutofill } from '@qualy/ui/autofill'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { IconKey } from '@qualy/ui/icon-key'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useReorder } from '@qualy/ui/use-reorder'
import {
  type Column,
  type ColumnKind,
  COLUMNS_MOST,
  KINDS,
  OPTIONS_MOST,
} from '../../../dictionaries/columns.ts'
import { Bar, Work } from '../../charter/Bar.tsx'
import { cellWords, KIND } from '../../words/dictionary-words.ts'
import { barStyles as b } from '../rows/bar-styles.ts'
import { freshColumns } from '../rows/fresh-columns.ts'
import { StepKeys } from '../rows/StepKeys.tsx'
import { TagBox } from '../rows/TagBox.tsx'
import type { Findings } from '../sheet/findings.ts'
import {
  changeColumn,
  choosable,
  insertColumns,
  moveColumn,
  removeColumns,
  setKind,
  type Sheet,
} from '../sheet/state.ts'
import type { SheetStore } from '../sheet/store.ts'
import * as m from '#messages'

// The fields of a list on a page of their own: what each is called and for,
// which of them tell the rows apart, and what stands in them.

const COLUMNS = '18px 20px 190px 138px 44px minmax(0, 1fr) 72px 30px'

const styles = stylex.create({
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 2,
    minHeight: 38,
    borderBlockEndColor: tokens.border,
    fontSize: 13,
    fontWeight: 600,
    backgroundColor: tokens.surfaceInset,
  },
  list: { margin: 0, padding: 0, listStyle: 'none' },
  line: {
    display: 'grid',
    boxSizing: 'border-box',
    minWidth: 760,
    minHeight: 54,
    gridTemplateColumns: COLUMNS,
    columnGap: 14,
    alignItems: 'center',
    paddingBlock: 8,
    paddingInline: '22px 20px',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  picked: { backgroundColor: tokens.selectedSurface },
  lifted: { opacity: 0.55 },
  before: { boxShadow: `inset 0 2px 0 0 ${tokens.primary}` },
  after: { boxShadow: `inset 0 -2px 0 0 ${tokens.primary}` },
  grip: {
    display: 'grid',
    width: 20,
    height: 32,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 6,
    color: {
      default: `color-mix(in oklab, ${tokens.foreground} 26%, transparent)`,
      ':hover': tokens.foreground,
    },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'grab', ':active': 'grabbing' },
    touchAction: 'none',
  },
  glyph: { width: 15, height: 15 },
  name: {
    boxSizing: 'border-box',
    width: 'calc(100% + 16px)',
    height: 32,
    marginInline: -8,
    paddingBlock: 0,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 7,
    font: 'inherit',
    fontWeight: 500,
    textOverflow: 'ellipsis',
    color: tokens.foreground,
    backgroundColor: {
      default: 'transparent',
      ':hover:not(:focus)': tokens.hoverSurface,
      ':focus': tokens.surface,
    },
    outline: 'none',
    boxShadow: { default: 'none', ':focus': `inset 0 0 0 1.5px ${tokens.foreground}` },
  },
  plain: { fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  kind: { display: 'inline-flex', alignItems: 'center', gap: 8 },
  key: {
    color: `color-mix(in oklab, ${tokens.mutedForeground} 50%, transparent)`,
  },
  // the only one there is cannot be let go of, and is one all the same
  keyOn: { color: tokens.foreground, opacity: 1 },
  whole: { width: '100%' },
  still: { display: 'grid', width: 27, placeItems: 'center' },
  some: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  blank: {
    justifySelf: 'start',
    padding: 0,
    borderWidth: 0,
    font: 'inherit',
    fontSize: 13,
    whiteSpace: 'nowrap',
    color: tokens.warningForeground,
    backgroundColor: 'transparent',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 3,
    outline: 'none',
    borderRadius: 4,
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  add: {
    width: '100%',
    borderWidth: 0,
    textAlign: 'start',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    font: 'inherit',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  words: { gridColumn: '3 / -1' },
})

/** as many of the things in it as show what a column has */
const SHOWN = 3

const someOf = ({ rows }: Sheet, column: Column): string => {
  const words = new Set<string>()
  for (const { cells } of rows) {
    const cell = cells[column.key] ?? ''
    if (cell !== '') words.add(cellWords(column, cell))
    if (words.size === SHOWN) break
  }
  return [...words].join(m.words_and())
}

function KindWords({ kind }: { readonly kind: ColumnKind }) {
  const [word, Glyph] = KIND[kind]
  return (
    <span {...stylex.props(styles.kind)}>
      <Glyph aria-hidden {...stylex.props(styles.glyph)} />
      {word()}
    </span>
  )
}

/** what a field is called, written where it stands */
function NameBox({
  name,
  first,
  onName,
}: {
  readonly name: string
  /** the hand goes to it as it is added */
  readonly first: boolean
  readonly onName: (name: string) => void
}) {
  const [text, setText] = useState<string | null>(null)
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!first) return
    box.current?.focus()
    box.current?.select()
    box.current?.scrollIntoView({ block: 'nearest' })
  }, [first])
  const leave = () => {
    const next = text?.trim() ?? ''
    setText(null)
    if (next !== '' && next !== name) onName(next)
  }
  return (
    <input
      ref={box}
      {...noAutofill}
      aria-label={m.columns_nameOf({ name })}
      placeholder={m.columns_namePlaceholder()}
      maxLength={63}
      value={text ?? name}
      onChange={(event) => setText(event.target.value)}
      onBlur={leave}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') event.currentTarget.blur()
        else if (event.key === 'Escape') {
          setText(null)
          event.currentTarget.blur()
        }
      }}
      {...stylex.props(styles.name)}
    />
  )
}

export function FieldsPane({
  sheet,
  store,
  findings,
  older,
  end,
  onBlank,
}: {
  readonly sheet: Sheet
  /** missing where nothing may be changed */
  readonly store: SheetStore | null
  readonly findings: Findings
  readonly older?: string | undefined
  readonly end: ReactNode
  /** opens the rows that have nothing in a column */
  readonly onBlank: (column: string) => void
}) {
  const { columns } = sheet
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set())
  const [added, setAdded] = useState<string | null>(null)
  const reorder = useReorder(columns.length, (from, to) =>
    store?.act((before) => moveColumn(before, from, to)),
  )
  const chosen = columns.filter(({ key }) => picked.has(key))
  const pick = (keys: readonly string[], on: boolean) =>
    setPicked((before) => {
      const next = new Set(before)
      for (const key of keys) {
        if (on) next.add(key)
        else next.delete(key)
      }
      return next
    })
  const act = store?.act
  const kinds = [...new Set(chosen.map(({ kind }) => kind))]
  const keys = new Set(chosen.map(({ key }) => key))
  const add = () => {
    const [fresh] = freshColumns(sheet, 1)
    if (fresh === undefined) return
    act?.((before) => insertColumns(before, before.columns.length, [fresh]))
    setAdded(fresh.key)
  }

  const bar =
    act !== undefined && chosen.length > 0 ? (
      <Bar
        title={m.fields_picked({ count: chosen.length })}
        beside={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" data-testid="fields-kind">
                  {m.fields_changeKind()}
                  <ChevronDownIcon aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {KINDS.map((kind) => {
                  // there are too many different things in one of them to choose among
                  const over =
                    kind === 'choice' &&
                    chosen.some((column) => column.kind !== kind && !choosable(sheet, column.key))
                  return (
                    <DropdownMenuItem
                      key={kind}
                      disabled={over}
                      onSelect={() => act((before) => setKind(before, keys, kind))}
                    >
                      <KindWords kind={kind} />
                      {over ? (
                        <span {...stylex.props(styles.some)}>
                          {m.fields_tooMany({ count: OPTIONS_MOST })}
                        </span>
                      ) : (
                        kinds.length === 1 &&
                        kinds[0] === kind && (
                          <CheckIcon aria-hidden {...stylex.props(styles.glyph)} />
                        )
                      )}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              size="sm"
              variant="outline"
              // a list of nothing is none
              disabled={chosen.length === columns.length}
              data-testid="fields-remove"
              onClick={() => {
                act((before) => removeColumns(before, keys))
                setPicked(new Set())
              }}
            >
              {m.rows_remove()}
            </Button>
          </>
        }
      >
        <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
          {m.rows_unchoose()}
        </Button>
      </Bar>
    ) : (
      <Bar title={m.fields_title()} {...(older === undefined ? {} : { note: older })}>
        {store !== null && <StepKeys store={store} />}
        <span {...stylex.props(b.keys)}>{end}</span>
      </Bar>
    )

  const all = chosen.length === columns.length
  return (
    <Work label={m.fields_title()} bar={bar}>
      <div {...stylex.props(styles.line, styles.head)}>
        {act === undefined ? (
          <span />
        ) : (
          <Checkbox
            aria-label={m.fields_pickAll()}
            checked={all ? true : chosen.length > 0 ? 'indeterminate' : false}
            onCheckedChange={(on) =>
              pick(
                columns.map(({ key }) => key),
                on,
              )
            }
          />
        )}
        <span />
        <span>{m.fields_name()}</span>
        <span>{m.columns_kind()}</span>
        <span>{m.fields_key()}</span>
        <span>{m.fields_content()}</span>
        <span>{m.fields_blank()}</span>
        <span />
      </div>
      <ul aria-label={m.fields_title()} {...stylex.props(styles.list)}>
        {columns.map((column, at) => {
          const { key, name, kind, prime, options = [] } = column
          const edge = reorder.edge(at)
          const blanks = findings.blanks.get(key) ?? 0
          return (
            <li
              key={key}
              data-testid="field"
              {...(act === undefined ? {} : reorder.row(at))}
              {...stylex.props(
                styles.line,
                picked.has(key) && styles.picked,
                reorder.lifted(at) && styles.lifted,
                edge === 'before' && styles.before,
                edge === 'after' && styles.after,
              )}
            >
              {act === undefined ? (
                <>
                  <span />
                  <span />
                  <span title={name} {...stylex.props(styles.plain)}>
                    {name}
                  </span>
                  <KindWords kind={kind} />
                  <span {...stylex.props(styles.still)}>
                    {prime && (
                      <KeyIcon
                        role="img"
                        aria-label={m.fields_key()}
                        {...stylex.props(styles.glyph)}
                      />
                    )}
                  </span>
                </>
              ) : (
                <>
                  <Checkbox
                    aria-label={m.fields_pick({ name })}
                    checked={picked.has(key)}
                    onCheckedChange={(on) => pick([key], on)}
                  />
                  <button
                    type="button"
                    aria-label={m.columns_move({ name })}
                    title={m.columns_moveHint()}
                    {...reorder.handle(at)}
                    {...stylex.props(styles.grip)}
                  >
                    <GripVerticalIcon aria-hidden {...stylex.props(styles.glyph)} />
                  </button>
                  <NameBox
                    name={name}
                    first={added === key}
                    onName={(next) => act((before) => changeColumn(before, key, { name: next }))}
                  />
                  <Select
                    value={kind}
                    onValueChange={(next) =>
                      act((before) => setKind(before, new Set([key]), next as ColumnKind))
                    }
                  >
                    <SelectTrigger aria-label={m.columns_kindOf({ name })} xstyle={styles.whole}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {KINDS.map((one) => (
                        <SelectItem
                          key={one}
                          value={one}
                          disabled={one === 'choice' && kind !== one && !choosable(sheet, key)}
                        >
                          <KindWords kind={one} />
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <IconKey
                    label={prime ? m.fields_unsetKey() : m.fields_setKey()}
                    aria-pressed={prime}
                    // something has to tell the rows apart
                    disabled={prime && columns.filter((one) => one.prime).length === 1}
                    onClick={() => act((before) => changeColumn(before, key, { prime: !prime }))}
                    xstyle={prime ? styles.keyOn : styles.key}
                  >
                    <KeyIcon aria-hidden {...stylex.props(styles.glyph)} />
                  </IconKey>
                </>
              )}
              {kind === 'choice' ? (
                <TagBox
                  label={m.columns_optionsOf({ name })}
                  options={options}
                  onChange={
                    act === undefined
                      ? undefined
                      : (next) => act((before) => changeColumn(before, key, { options: next }))
                  }
                />
              ) : (
                <span {...stylex.props(styles.some)}>{someOf(sheet, column)}</span>
              )}
              {blanks === 0 ? (
                <span aria-label={m.fields_noBlank()}>{m.fields_none()}</span>
              ) : (
                <button type="button" onClick={() => onBlank(key)} {...stylex.props(styles.blank)}>
                  {m.rows_many({ count: blanks })}
                </button>
              )}
              {act !== undefined && columns.length > 1 && (
                <IconKey
                  label={m.columns_remove({ name })}
                  onClick={() => {
                    act((before) => removeColumns(before, new Set([key])))
                    pick([key], false)
                  }}
                >
                  <Trash2Icon aria-hidden {...stylex.props(styles.glyph)} />
                </IconKey>
              )}
            </li>
          )
        })}
      </ul>
      {act !== undefined && columns.length < COLUMNS_MOST && (
        <button
          type="button"
          data-testid="field-add"
          onClick={add}
          {...stylex.props(styles.line, styles.add)}
        >
          <span />
          <PlusIcon aria-hidden {...stylex.props(styles.glyph)} />
          <span {...stylex.props(styles.words)}>{m.fields_add()}</span>
        </button>
      )}
    </Work>
  )
}
