'use client'

import * as React from 'react'
import type { StyleXStyles } from '@stylexjs/stylex'
import * as stylex from '@stylexjs/stylex'
import { Input as MInput, InputWrapperContext } from '@mantine/core'

// The Qualy text input. The public API stays "a native input's props":
// name, value, onChange, placeholder, type, aria-* and data-* all reach the
// real <input> element, refs point at it, and the label wired by id keeps
// working. The widget library adds one positioning wrapper around the input;
// `className` continues to style the input element itself (border, padding,
// focus - that is where those styles live), and the rare consumer that needs
// to size the wrapper passes `wrapperClassName` or the formal `wrapperXstyle`.
//
// `lead`/`tail` seat a small ornament inside the field's edge - a search
// glyph, a unit - which is what the old InputGroup wrapper existed to do.
// They are ornaments, not controls: they do not take the pointer, and the
// input keeps the whole clickable surface.
//
// A search field looks for somebody or something else, so nothing of the
// reader's own belongs in it: the browser is told not to offer past entries
// or to correct the words, and password managers are told it is no login -
// a field in a dialog with a name on it is exactly what they otherwise fill.
// A caller may still say otherwise; what it passes wins. A plain field about
// something other than the reader - an institution's name, its public contact -
// says so with `autofill={false}`.

/** what a field that is not about the reader says unless its caller says otherwise */
const LOOKUP = {
  autoComplete: 'off',
  autoCorrect: 'off',
  autoCapitalize: 'off',
  spellCheck: false,
  'data-1p-ignore': '',
  'data-lpignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
} as const

function Input({
  className,
  wrapperClassName,
  wrapperXstyle,
  lead,
  leadWidth,
  tail,
  size,
  type,
  autofill = type !== 'search',
  'aria-invalid': ariaInvalid,
  'aria-describedby': describedBy,
  ...props
}: React.ComponentProps<'input'> & {
  wrapperClassName?: string
  /** the formal StyleX seat for the positioning wrapper (widths live here) */
  wrapperXstyle?: StyleXStyles
  /** an ornament inside the field's leading edge */
  lead?: React.ReactNode
  /** Space reserved for a text lead instead of an icon. */
  leadWidth?: React.CSSProperties['width']
  /** an ornament inside the field's trailing edge - a unit, a count */
  tail?: React.ReactNode
  /** false where what is asked for is not the reader's own; a search field never is */
  autofill?: boolean
}) {
  // the product marks invalid controls with aria-invalid; the widget wants
  // its own error prop and would otherwise overwrite the attribute
  const invalid = ariaInvalid === true || ariaInvalid === 'true'
  const sx = stylex.props(wrapperXstyle)
  // the widget takes the words that describe it from the wrapper it expects
  // to sit in, and overwrites whatever it was handed: so the words are handed
  // to it as that wrapper would, and a field's hint and refusal stay attached
  return (
    <InputWrapperContext
      value={{
        offsetTop: false,
        offsetBottom: false,
        describedBy,
        inputId: undefined,
        labelId: undefined,
        getStyles: null,
      }}
    >
      <MInput
        className={
          wrapperClassName === undefined
            ? sx.className
            : `${sx.className ?? ''} ${wrapperClassName}`.trim()
        }
        style={sx.style}
        classNames={{ input: className ?? '' }}
        {...(lead === undefined
          ? {}
          : {
              leftSection: lead,
              leftSectionPointerEvents: 'none',
              ...(leadWidth === undefined ? {} : { leftSectionWidth: leadWidth }),
            })}
        {...(tail === undefined ? {} : { rightSection: tail, rightSectionPointerEvents: 'none' })}
        // the native size attribute; the visual size is the theme's business
        {...(size === undefined ? {} : { inputSize: String(size) })}
        {...(invalid ? { error: true } : {})}
        data-slot="input"
        type={type}
        {...(autofill ? {} : LOOKUP)}
        // a window begins at the first thing in it unless one says it is the one
        {...(props.autoFocus === true ? { 'data-autofocus': true } : {})}
        {...props}
      />
    </InputWrapperContext>
  )
}

export { Input }
