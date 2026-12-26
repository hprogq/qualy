import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, FunnelIcon, XIcon } from 'lucide-react'
import { Checkbox } from '@qualy/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// The head of a column that is narrowed by choosing some of what it holds:
// its name opens the choices with how many each has.

const styles = stylex.create({
  top: { display: 'flex', minHeight: 24, alignItems: 'center', gap: 6 },
  key: {
    display: 'inline-flex',
    minWidth: 0,
    maxWidth: 'calc(100% + 8px)',
    height: 24,
    alignItems: 'center',
    gap: 2,
    marginInlineStart: -4,
    paddingInline: 4,
    borderRadius: 6,
    fontSize: 13,
    fontWeight: 500,
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  keyOpen: { backgroundColor: tokens.surfaceMuted },
  // some of the rows are held back by it
  keyOn: { fontWeight: 600 },
  funnel: { width: 12, height: 12, flexShrink: 0, marginInlineStart: 3, fill: 'currentColor' },
  arrow: { width: 12, height: 12, flexShrink: 0, color: tokens.mutedForeground },
  window: { gap: 0, padding: 6, maxHeight: 420, overflowY: 'auto' },
  heading: {
    paddingBlockStart: 7,
    paddingBlockEnd: 3,
    paddingInline: 10,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  row: {
    display: 'flex',
    minHeight: { default: 36, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 10,
    paddingInline: 10,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
  },
  name: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  many: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  sum: {
    display: 'flex',
    height: 18,
    alignItems: 'center',
    fontSize: 12,
    lineHeight: '18px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  sumOn: { fontWeight: 600, color: tokens.foreground },
  clear: {
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    width: 20,
    height: 18,
    borderRadius: 4,
    color: tokens.foreground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  clearGlyph: { width: 11, height: 11 },
})

export interface Choice {
  readonly key: string
  readonly name: string
  readonly many: number
}

/** boxes to choose some of several by, each with how many it has */
export function ChoiceRows({
  heading,
  choices,
  chosen,
  onToggle,
}: {
  heading: string
  choices: readonly Choice[]
  chosen: readonly string[]
  onToggle: (key: string) => void
}) {
  return (
    <div role="group" aria-label={heading}>
      <div {...stylex.props(styles.heading)}>{heading}</div>
      {choices.map(({ key, name, many }) => (
        <label key={key} data-choice={key} {...stylex.props(styles.row)}>
          <Checkbox checked={chosen.includes(key)} onCheckedChange={() => onToggle(key)} />
          <span title={name} {...stylex.props(styles.name)}>
            {name}
          </span>
          <span {...stylex.props(styles.many)}>{m.queue_many({ count: many })}</span>
        </label>
      ))}
    </div>
  )
}

/** the name of a column, and the choices it opens */
export function ChoiceHead({
  name,
  heading,
  choices,
  chosen,
  onToggle,
  align = 'start',
  children,
}: {
  name: string
  heading: string
  choices: readonly Choice[]
  chosen: readonly string[]
  onToggle: (key: string) => void
  align?: 'start' | 'end'
  /** what stands after the name */
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <div {...stylex.props(styles.top)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="column-key"
            {...stylex.props(styles.key, chosen.length > 0 && styles.keyOn, open && styles.keyOpen)}
          >
            <span {...stylex.props(styles.name)}>{name}</span>
            {chosen.length > 0 ? (
              <FunnelIcon
                role="img"
                aria-label={m.table_narrowed()}
                {...stylex.props(styles.funnel)}
              />
            ) : (
              <ChevronDownIcon aria-hidden {...stylex.props(styles.arrow)} />
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align={align}
          width={256}
          aria-label={name}
          fitViewport
          xstyle={styles.window}
        >
          <ChoiceRows heading={heading} choices={choices} chosen={chosen} onToggle={onToggle} />
        </PopoverContent>
      </Popover>
      {children}
    </div>
  )
}

/** what a column holds in a few words, or what it was narrowed to with the way back */
export function ChoiceSum({
  says,
  onClear,
  clearLabel,
}: {
  says: string
  /** there where it is narrowed */
  onClear: (() => void) | null
  clearLabel: string
}) {
  return (
    <div
      data-chosen={onClear !== null || undefined}
      {...stylex.props(styles.sum, onClear !== null && styles.sumOn)}
    >
      <span title={says} {...stylex.props(styles.name)}>
        {says}
      </span>
      {onClear !== null && (
        <button
          type="button"
          aria-label={clearLabel}
          onClick={onClear}
          {...stylex.props(styles.clear)}
        >
          <XIcon aria-hidden {...stylex.props(styles.clearGlyph)} />
        </button>
      )}
    </div>
  )
}
