import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronRightIcon, type LucideIcon } from 'lucide-react'
import { noAutofill } from '@qualy/ui/autofill'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The lines of the menus that hang from a column or a row: an act each, some
// with a number to them, some with more behind them.

const styles = stylex.create({
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 34,
    alignItems: 'center',
    gap: 10,
    margin: 0,
    paddingBlock: 0,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 7,
    fontSize: 14,
    lineHeight: '20px',
    textAlign: 'start',
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover:not(:disabled)': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
    opacity: { default: null, ':disabled': 0.5 },
  },
  danger: { color: tokens.danger },
  glyph: { width: 15, height: 15, flexShrink: 0, color: tokens.surfaceMutedForeground },
  glyphDanger: { color: tokens.danger },
  end: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    marginInlineStart: 'auto',
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  small: { width: 13, height: 13, flexShrink: 0 },
  rule: {
    height: 1,
    marginBlock: 6,
    marginInline: -6,
    borderWidth: 0,
    backgroundColor: tokens.divider,
  },
  words: {
    padding: 0,
    borderWidth: 0,
    font: 'inherit',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    cursor: 'inherit',
  },
  many: {
    boxSizing: 'border-box',
    width: 38,
    height: 24,
    marginInline: -2,
    paddingBlock: 0,
    paddingInline: 2,
    borderWidth: 0,
    borderRadius: 6,
    font: 'inherit',
    fontSize: 13,
    textAlign: 'center',
    color: tokens.foreground,
    backgroundColor: tokens.surface,
    outline: 'none',
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus': `inset 0 0 0 1.5px ${tokens.foreground}`,
    },
  },
})

export const MenuRule = () => <hr {...stylex.props(styles.rule)} />

export function MenuLine({
  icon: Icon,
  children,
  end,
  more = false,
  checked,
  danger = false,
  disabled = false,
  testId,
  onAct,
}: {
  readonly icon: LucideIcon
  readonly children: ReactNode
  /** what is so of it now */
  readonly end?: ReactNode
  /** something opens in its place */
  readonly more?: boolean
  readonly checked?: boolean
  readonly danger?: boolean
  readonly disabled?: boolean
  readonly testId?: string
  readonly onAct: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      data-testid={testId}
      {...(checked === undefined ? {} : { role: 'switch', 'aria-checked': checked })}
      onClick={onAct}
      {...stylex.props(styles.line, danger && styles.danger)}
    >
      <Icon aria-hidden {...stylex.props(styles.glyph, danger && styles.glyphDanger)} />
      <span>{children}</span>
      {(end !== undefined || more || checked === true) && (
        <span {...stylex.props(styles.end)}>
          {end !== undefined && <span {...stylex.props(styles.cut)}>{end}</span>}
          {more && <ChevronRightIcon aria-hidden {...stylex.props(styles.small)} />}
          {checked === true && <CheckIcon aria-hidden {...stylex.props(styles.small)} />}
        </span>
      )}
    </button>
  )
}

/** as many as are put in at once; more than that are pasted, or brought in with a file */
const MOST = 100

/** an act with a number in the middle of what it says; a press anywhere else on it does it */
export function CountedLine({
  icon: Icon,
  before,
  after,
  label,
  most = MOST,
  testId,
  onAct,
}: {
  readonly icon: LucideIcon
  readonly before: string
  readonly after: string
  /** what the number is of, where only the number is read */
  readonly label: string
  readonly most?: number
  readonly testId?: string
  readonly onAct: (many: number) => void
}) {
  const [text, setText] = useState('1')
  const many = Math.min(most, Math.max(1, Math.trunc(Number(text)) || 1))
  return (
    <form
      data-testid={testId}
      onSubmit={(event) => {
        event.preventDefault()
        onAct(many)
      }}
      onClick={(event) => {
        if (event.target instanceof HTMLInputElement) return
        event.preventDefault()
        onAct(many)
      }}
      {...stylex.props(styles.line)}
    >
      <Icon aria-hidden {...stylex.props(styles.glyph)} />
      <button type="submit" {...stylex.props(styles.words)}>
        {before}
      </button>
      <input
        aria-label={label}
        {...noAutofill}
        inputMode="numeric"
        value={text}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setText(event.target.value.replace(/\D/gu, '').slice(0, 3))}
        {...stylex.props(styles.many)}
      />
      <span aria-hidden>{after}</span>
    </form>
  )
}
