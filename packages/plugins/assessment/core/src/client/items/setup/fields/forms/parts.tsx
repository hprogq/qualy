import { type ReactNode, useId, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronDownIcon, LinkIcon, LockIcon } from 'lucide-react'
import { noAutofill } from '@qualy/ui/autofill'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// The pieces the settings of a field are made of, in the little window that
// opens at its row and in the sheet that comes from below in the hand.

const EDGE = `inset 0 0 0 1px ${tokens.border}`
const INK = `inset 0 0 0 1.5px ${tokens.foreground}`

const styles = stylex.create({
  form: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    gap: { default: 14, [breakpoints.phone]: 18 },
    padding: { default: 18, [breakpoints.phone]: 0 },
  },
  labelled: { display: 'block', minWidth: 0 },
  label: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  lineKey: {
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    font: 'inherit',
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  body: { marginBlockStart: 6 },
  field: {
    display: 'block',
    boxSizing: 'border-box',
    width: '100%',
    height: { default: 36, [breakpoints.phone]: 46 },
    paddingInline: { default: 12, [breakpoints.phone]: 14 },
    borderWidth: 0,
    borderRadius: { default: 9, [breakpoints.phone]: 11 },
    outline: 'none',
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    color: tokens.foreground,
    backgroundColor: 'transparent',
    boxShadow: { default: EDGE, ':focus': INK },
    '::placeholder': { color: tokens.mutedForeground, opacity: 1 },
  },
  code: {
    fontFamily: "'SFMono-Regular', ui-monospace, Menlo, Consolas, monospace",
    fontSize: { default: 13, [breakpoints.phone]: 15 },
  },
  wrong: {
    boxShadow: {
      default: `inset 0 0 0 1.5px ${tokens.danger}`,
      ':focus': `inset 0 0 0 1.5px ${tokens.danger}`,
    },
  },
  sub: {
    display: 'block',
    marginBlockStart: 5,
    fontSize: { default: 12.5, [breakpoints.phone]: 13.5 },
    lineHeight: '18px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  subWrong: { color: tokens.danger },
  pair: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 },
  stacked: { gridTemplateColumns: 'minmax(0, 1fr)' },
  end: {
    display: 'flex',
    height: { default: 36, [breakpoints.phone]: 46 },
    boxSizing: 'border-box',
    alignItems: 'center',
    gap: 8,
    paddingInline: 12,
    borderRadius: { default: 9, [breakpoints.phone]: 11 },
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    color: tokens.mutedForeground,
    boxShadow: { default: EDGE, ':focus-within': INK },
  },
  endWrong: {
    boxShadow: {
      default: `inset 0 0 0 1.5px ${tokens.danger}`,
      ':focus-within': `inset 0 0 0 1.5px ${tokens.danger}`,
    },
  },
  endName: { flexShrink: 0, whiteSpace: 'nowrap' },
  endBox: {
    width: '100%',
    minWidth: 0,
    padding: 0,
    borderWidth: 0,
    outline: 'none',
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    textAlign: 'end',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.foreground,
    backgroundColor: 'transparent',
    '::placeholder': { color: tokens.mutedForeground, opacity: 1 },
  },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 7 },
  chip: {
    display: 'inline-flex',
    maxWidth: '100%',
    minHeight: { default: 32, [breakpoints.phone]: 42 },
    boxSizing: 'border-box',
    alignItems: 'center',
    gap: 6,
    paddingInline: { default: 12, [breakpoints.phone]: 15 },
    paddingBlock: 5,
    borderWidth: 0,
    borderRadius: { default: 9, [breakpoints.phone]: 11 },
    fontFamily: 'inherit',
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    lineHeight: '20px',
    textAlign: 'start',
    overflowWrap: 'anywhere',
    color: tokens.mutedForeground,
    backgroundColor: 'transparent',
    boxShadow: { default: EDGE, ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    outline: 'none',
    transitionProperty: 'box-shadow, color',
    transitionDuration: '150ms',
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  chipOn: {
    fontWeight: 500,
    color: tokens.foreground,
    boxShadow: { default: INK, ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  sign: { width: 12, height: 12, flexShrink: 0, strokeWidth: 3 },
  lock: { width: 12, height: 12, flexShrink: 0 },
  link: {
    display: 'flex',
    minHeight: { default: 38, [breakpoints.phone]: 46 },
    boxSizing: 'border-box',
    alignItems: 'center',
    gap: 8,
    paddingInline: '12px 5px',
    borderRadius: 10,
    backgroundColor: tokens.surfaceInset,
  },
  linkSign: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
  linkName: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    fontWeight: 600,
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  keys: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  further: {
    display: 'inline-flex',
    height: 28,
    alignItems: 'center',
    gap: 5,
    padding: 0,
    borderWidth: 0,
    borderRadius: 6,
    fontFamily: 'inherit',
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  furtherSign: {
    width: 14,
    height: 14,
    transitionProperty: 'transform',
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(180deg)' },
  furtherBody: { marginBlockStart: 8 },
  foot: {
    display: 'flex',
    justifyContent: 'space-between',
    marginInline: -8,
    marginBlock: '-2px -4px',
  },
})

/** the settings of one thing, one under another */
export function Form({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} {...stylex.props(styles.form)}>
      {children}
    </div>
  )
}

export function FormFoot({ children }: { children: ReactNode }) {
  return <div {...stylex.props(styles.foot)}>{children}</div>
}

/** some of it under a name; one control is named by it, several are held together by it */
export function Labelled({
  name,
  aside,
  sub,
  wrong = false,
  single = false,
  children,
}: {
  name: string
  /** at the end of the line it is named in */
  aside?: ReactNode
  /** what there is to know before it is set, or what is wrong with it */
  sub?: ReactNode
  wrong?: boolean
  /** there is one control in it, which a press on its name leads to */
  single?: boolean
  children: ReactNode
}) {
  const id = useId()
  const inner = (
    <>
      <span id={id} {...stylex.props(styles.label)}>
        {name}
        {aside}
      </span>
      <span style={{ display: 'block' }} {...stylex.props(styles.body)}>
        {children}
      </span>
      {sub !== undefined && sub !== null && (
        <span {...stylex.props(styles.sub, wrong && styles.subWrong)}>{sub}</span>
      )}
    </>
  )
  return single ? (
    <label {...stylex.props(styles.labelled)}>{inner}</label>
  ) : (
    <div role="group" aria-labelledby={id} {...stylex.props(styles.labelled)}>
      {inner}
    </div>
  )
}

/** one line of words */
export function Line({
  value,
  onChange,
  hint,
  most,
  code = false,
  wrong = false,
  first = false,
  label,
  testId,
}: {
  value: string
  onChange: (value: string) => void
  hint: string
  most: number
  /** something that is no language */
  code?: boolean
  wrong?: boolean
  /** it is what is written first in a thing that was just started */
  first?: boolean
  label?: string
  testId?: string
}) {
  return (
    <input
      type="text"
      {...noAutofill}
      {...(first ? { 'data-autofocus': true, autoFocus: true } : {})}
      spellCheck={code ? false : undefined}
      data-testid={testId}
      aria-label={label}
      aria-invalid={wrong || undefined}
      value={value}
      maxLength={most}
      placeholder={hint}
      onChange={(event) => onChange(event.currentTarget.value)}
      {...stylex.props(styles.field, code && styles.code, wrong && styles.wrong)}
    />
  )
}

export interface End {
  readonly name: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly hint?: string
  readonly wrong?: boolean
}

/** a number each with its own name before it: the least and the most of something */
export function Ends({
  ends,
  numeric = 'numeric',
  accepts,
  stacked = false,
}: {
  ends: readonly End[]
  numeric?: 'numeric' | 'decimal'
  /** which of what is typed is taken at all */
  accepts: RegExp
  stacked?: boolean
}) {
  return (
    <span {...stylex.props(styles.pair, stacked && styles.stacked)}>
      {ends.map(({ name, value, onChange, hint, wrong = false }) => (
        <label key={name} {...stylex.props(styles.end, wrong && styles.endWrong)}>
          <span {...stylex.props(styles.endName)}>{name}</span>
          <input
            type="text"
            inputMode={numeric}
            {...noAutofill}
            aria-invalid={wrong || undefined}
            value={value}
            placeholder={hint}
            onChange={(event) => {
              const next = event.currentTarget.value
              if (accepts.test(next)) onChange(next)
            }}
            {...stylex.props(styles.endBox)}
          />
        </label>
      ))}
    </span>
  )
}

export interface Chip {
  readonly value: string
  readonly name: string
  readonly on: boolean
  /** it stays as it is, and why */
  readonly held?: string | undefined
}

/** several of a few, each pressed on or off; or the one of them there is */
export function Chips({
  chips,
  single = false,
  still = false,
  onTurn,
}: {
  chips: readonly Chip[]
  /** one of them at a time */
  single?: boolean
  /** they are only told here */
  still?: boolean
  onTurn?: (value: string) => void
}) {
  return (
    <span role={single ? 'radiogroup' : undefined} {...stylex.props(styles.chips)}>
      {chips.map(({ value, name, on, held }) =>
        still && !on ? null : (
          <button
            key={value}
            type="button"
            {...(single
              ? { role: 'radio', 'aria-checked': on }
              : { 'aria-pressed': still ? undefined : on })}
            disabled={still || held !== undefined}
            title={held}
            data-chip={value}
            onClick={() => onTurn?.(value)}
            {...stylex.props(styles.chip, on && styles.chipOn)}
          >
            {held !== undefined ? (
              <LockIcon aria-hidden {...stylex.props(styles.lock)} />
            ) : (
              on && !still && !single && <CheckIcon aria-hidden {...stylex.props(styles.sign)} />
            )}
            {name}
          </button>
        ),
      )}
    </span>
  )
}

/** what it is linked with, and the ways on from there */
export function Linked({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <span {...stylex.props(styles.link)}>
      <LinkIcon aria-hidden {...stylex.props(styles.linkSign)} />
      <span title={name} {...stylex.props(styles.linkName)}>
        {name}
      </span>
      {children}
    </span>
  )
}

export function Keys({ children }: { children: ReactNode }) {
  return <span {...stylex.props(styles.keys)}>{children}</span>
}

/** a few words that do something, at the end of the line a setting is named in */
export function LineKey({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} {...stylex.props(styles.lineKey)}>
      {children}
    </button>
  )
}

/** a key among the settings of something */
export function SmallKey({
  outlined = false,
  danger = false,
  disabled = false,
  onClick,
  children,
}: {
  outlined?: boolean
  danger?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant={outlined ? 'outline' : 'ghost'}
      size="sm"
      disabled={disabled}
      onClick={onClick}
      {...(danger ? { style: { color: 'var(--q-danger)' } } : {})}
    >
      {children}
    </Button>
  )
}

/** what few need stays folded until it is asked for, or while there is nothing in it */
export function Further({
  name,
  open: from,
  children,
}: {
  name: ReactNode
  open: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(from)
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        {...stylex.props(styles.further)}
      >
        {name}
        <ChevronDownIcon aria-hidden {...stylex.props(styles.furtherSign, open && styles.turned)} />
      </button>
      {open && <div {...stylex.props(styles.furtherBody)}>{children}</div>}
    </div>
  )
}
