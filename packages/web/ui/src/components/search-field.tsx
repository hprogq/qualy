'use client'

import type { ComponentProps, ReactNode, Ref, RefObject } from 'react'
import { useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'

import { noAutofill } from '../lib/autofill.ts'
import { breakpoints } from '../theme/breakpoints.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'

// A field a list is searched in, which may hold what was asked for otherwise
// than in words as tags before them. What the words may mean, told under the
// field while they are typed, is suggest-field.tsx, which stands on the same
// frame.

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
})

/** the words in a field and what happens to them */
export type SearchInput = Pick<
  ComponentProps<'input'>,
  'value' | 'onChange' | 'onCompositionStart' | 'onCompositionEnd' | 'onPaste' | 'onKeyDown'
>

/** the box around the words: the whole of it is the field, and a press beside the words is a press on them */
export function SearchFrame({
  field,
  lead,
  tags,
  end,
  xstyle,
  children,
  ref,
  ...props
}: {
  field: RefObject<HTMLInputElement | null>
  lead?: ReactNode
  tags?: ReactNode
  end?: ReactNode
  xstyle?: StyleXStyles | undefined
  children: ReactNode
  ref?: Ref<HTMLDivElement>
} & Omit<ComponentProps<'div'>, 'className' | 'style'>) {
  return (
    <div
      {...props}
      ref={ref}
      data-slot="search-field"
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
      {children}
      {end}
    </div>
  )
}

/** the words themselves; no manager of passwords has any business with them */
export function SearchWords({
  ref,
  ...props
}: Omit<ComponentProps<'input'>, 'className' | 'style' | 'type'> & {
  ref?: Ref<HTMLInputElement>
}) {
  return (
    <input
      {...noAutofill}
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      {...props}
      ref={ref}
      type="search"
      {...stylex.props(styles.input)}
    />
  )
}

export function SearchField({
  'aria-label': label,
  placeholder,
  input,
  tags,
  lead,
  end,
  onDropLast,
  autoFocus = false,
  xstyle,
}: {
  'aria-label': string
  placeholder?: string
  /** somebody has just asked for the field, and writes in it next */
  autoFocus?: boolean
  input: SearchInput
  /** what is asked for otherwise than in words, standing before them */
  tags?: ReactNode
  /** an ornament at the field's leading edge */
  lead?: ReactNode
  /** a key at its trailing edge */
  end?: ReactNode
  /** backspace in an empty field, which takes the last tag back */
  onDropLast?: (() => void) | undefined
  xstyle?: StyleXStyles
}) {
  const field = useRef<HTMLInputElement | null>(null)
  return (
    <SearchFrame field={field} lead={lead} tags={tags} end={end} xstyle={xstyle}>
      <SearchWords
        ref={field}
        aria-label={label}
        placeholder={placeholder}
        autoFocus={autoFocus}
        {...input}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Backspace' && String(input.value ?? '') === '') onDropLast?.()
          input.onKeyDown?.(event)
        }}
      />
    </SearchFrame>
  )
}
