'use client'

import { type ComponentProps, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { Combobox, useCombobox } from '@mantine/core'

import { panel } from '../lib/panel.ts'
import { breakpoints } from '../theme/breakpoints.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'

// A field that is searched in, and answers with what the words may mean while
// they are still being typed: some of it to be looked for as it was typed,
// some of it to be chosen outright and kept in the field as a tag.
//
// What is typed is never lost to the list: it stands under the field only as
// long as there is something in it, Enter takes the line it stands on, and
// Escape puts it away and leaves the words. The widget brings the arrow keys,
// the listbox and where it stands; what a line says is the caller's.

export interface Suggestion {
  readonly value: string
  readonly content: ReactNode
}

export interface SuggestionGroup {
  readonly id: string
  /** what its lines have in common; none for the first, which needs no name */
  readonly name?: ReactNode
  readonly items: readonly Suggestion[]
}

const styles = stylex.create({
  field: {
    display: 'flex',
    boxSizing: 'border-box',
    minWidth: 0,
    minHeight: { default: 36, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 6,
    paddingInlineStart: 11,
    paddingInlineEnd: 4,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: { default: tokens.border, ':focus-within': tokens.foreground },
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surface,
    color: tokens.foreground,
    cursor: 'text',
    transitionProperty: 'border-color',
    transitionDuration: '120ms',
  },
  lead: { display: 'grid', flexShrink: 0, color: tokens.mutedForeground },
  input: {
    minWidth: 60,
    height: 32,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    padding: 0,
    borderWidth: 0,
    borderStyle: 'none',
    outline: 'none',
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    color: 'inherit',
    backgroundColor: 'transparent',
    '::placeholder': { color: tokens.mutedForeground },
    '::-webkit-search-cancel-button': { display: 'none' },
  },
  dropdown: { padding: 0, overflow: 'hidden' },
  options: {
    maxHeight: 'min(380px, 60dvh)',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    padding: 6,
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  option: {
    boxSizing: 'border-box',
    display: 'flex',
    minHeight: { default: 36, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 10,
    paddingBlock: 4,
    paddingInline: 10,
    borderRadius: 7,
    fontSize: 14,
    lineHeight: '20px',
    color: tokens.foreground,
    backgroundColor: {
      default: 'transparent',
      ':hover': tokens.hoverSurface,
      '[data-combobox-selected]': tokens.surfaceMuted,
    },
    cursor: 'pointer',
  },
  name: {
    marginBlockStart: 4,
    paddingBlock: 5,
    paddingInline: 10,
    fontSize: 12.5,
    lineHeight: '18px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  note: {
    margin: 0,
    paddingBlock: 8,
    paddingInline: 16,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
})

export function SuggestField({
  'aria-label': label,
  placeholder,
  input,
  groups,
  likely,
  note,
  tags,
  lead,
  end,
  width = 420,
  onPick,
  onDropLast,
  xstyle,
}: {
  'aria-label': string
  placeholder?: string
  /** the words in the field and what happens to them */
  input: Pick<
    ComponentProps<'input'>,
    'value' | 'onChange' | 'onCompositionStart' | 'onCompositionEnd'
  >
  /** what the words may mean; nothing for words that have not been answered */
  groups: readonly SuggestionGroup[]
  /** the line Enter takes at once; the first where none is said */
  likely?: string | undefined
  /** a word under the lines, about the ones that are not there */
  note?: ReactNode
  /** what was chosen before, standing before the words */
  tags?: ReactNode
  /** an ornament at the field's leading edge */
  lead?: ReactNode
  /** a key at its trailing edge */
  end?: ReactNode
  /** how wide the list stands; a phone gives it the field's own width */
  width?: number
  onPick: (value: string) => void
  /** backspace in an empty field, which takes the last tag back */
  onDropLast?: (() => void) | undefined
  xstyle?: StyleXStyles
}) {
  const field = useRef<HTMLInputElement | null>(null)
  const notes = useId()
  // Asked for by whoever types, and there once there is something in it: the
  // answer to the words comes a moment after them.
  const [wanted, setWanted] = useState(false)
  const lines = groups.flatMap((group) => group.items)
  const said = lines.map((line) => line.value).join('\n')
  const words = String(input.value ?? '')
  // the list belongs to the words that are there: none of them, no list
  const answers = lines.length > 0 && words.trim() !== ''
  const store = useCombobox({
    opened: wanted && answers,
    onOpenedChange: setWanted,
    onDropdownClose: () => store.resetSelectedOption(),
  })
  const stands = answers
    ? Math.max(
        0,
        lines.findIndex((line) => line.value === likely),
      )
    : -1
  const select = useRef(store.selectOption)
  select.current = store.selectOption
  const opened = store.dropdownOpened
  useEffect(() => {
    if (opened && stands !== -1) select.current(stands)
  }, [opened, said, stands])
  return (
    <Combobox
      store={store}
      width={width}
      position="bottom-end"
      middlewares={{ flip: false, shift: { padding: 8 } }}
      dropdownPadding={0}
      onOptionSubmit={(value) => {
        onPick(value)
        setWanted(false)
      }}
    >
      <Combobox.DropdownTarget>
        {/* the whole of it is the field: a press beside the words is a press on them */}
        <div
          data-slot="suggest-field"
          onMouseDown={(event) => {
            if (event.target instanceof Element && event.target.closest('button, input') === null) {
              event.preventDefault()
              field.current?.focus()
            }
          }}
          {...stylex.props(styles.field, xstyle)}
        >
          {lead !== undefined && <span {...stylex.props(styles.lead)}>{lead}</span>}
          {tags}
          <Combobox.EventsTarget withExpandedAttribute>
            <input
              ref={field}
              type="search"
              aria-label={label}
              aria-autocomplete="list"
              aria-describedby={opened && note !== undefined ? notes : undefined}
              placeholder={placeholder}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-1p-ignore=""
              data-lpignore="true"
              data-bwignore="true"
              data-form-type="other"
              {...input}
              onChange={(event) => {
                input.onChange?.(event)
                setWanted(true)
              }}
              onFocus={() => setWanted(true)}
              onClick={() => setWanted(true)}
              onBlur={() => setWanted(false)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'Backspace' && words === '') onDropLast?.()
                // the list is put away and nothing else: not the drawer or
                // the page behind it, and not the words
                if (event.key === 'Escape' && opened) {
                  event.preventDefault()
                  event.stopPropagation()
                }
              }}
              {...stylex.props(styles.input)}
            />
          </Combobox.EventsTarget>
          {end}
        </div>
      </Combobox.DropdownTarget>
      <Combobox.Dropdown className={stylex.props(panel.material, styles.dropdown).className}>
        <Combobox.Options aria-label={label} className={stylex.props(styles.options).className}>
          {groups.map((group) =>
            group.items.length === 0 ? null : (
              <div key={group.id} role="presentation">
                {group.name !== undefined && (
                  <div aria-hidden {...stylex.props(styles.name)}>
                    {group.name}
                  </div>
                )}
                {group.items.map((item) => (
                  <Combobox.Option
                    key={item.value}
                    value={item.value}
                    data-suggestion={item.value}
                    className={stylex.props(styles.option).className}
                  >
                    {item.content}
                  </Combobox.Option>
                ))}
              </div>
            ),
          )}
        </Combobox.Options>
        {note !== undefined && (
          <p id={notes} {...stylex.props(styles.note)}>
            {note}
          </p>
        )}
      </Combobox.Dropdown>
    </Combobox>
  )
}
