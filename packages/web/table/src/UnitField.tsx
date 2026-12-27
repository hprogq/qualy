import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronsUpDownIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { lineageOf } from './unit-lines.ts'
import { type PickedUnit, UnitPick } from './UnitPick.tsx'

// A field that holds a unit: its name, where it stands, and the tree to choose
// another from once it is pressed.

const styles = stylex.create({
  field: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: { default: 38, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 8,
    paddingBlock: 6,
    paddingInline: 12,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusMd,
    fontFamily: 'inherit',
    fontSize: 14,
    lineHeight: '20px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: tokens.surface,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  words: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  above: { marginInlineStart: 4, fontSize: 13, color: tokens.mutedForeground },
  empty: { color: tokens.mutedForeground },
  glyph: { width: 14, height: 14, flexShrink: 0, color: tokens.mutedForeground },
  window: { padding: 0 },
})

export function UnitField({
  id,
  label,
  placeholder,
  units,
  chosen,
  may,
  why,
  near,
  onChoose,
}: {
  id?: string
  /** what is chosen, for whoever does not see what stands over it */
  label: string
  placeholder: string
  units: readonly PickedUnit[]
  chosen: string | null
  may?: (id: string) => boolean
  why?: (id: string) => string | undefined
  near?: readonly string[]
  onChoose: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const line =
    chosen === null ? [] : lineageOf(new Map(units.map((unit) => [unit.id, unit])), chosen)
  const unit = line.at(-1)
  const above = line
    .slice(0, -1)
    .slice(-2)
    .map(({ name }) => name)
    .join(' / ')
  // what it says is part of what it is called: whoever speaks to the page says what they see
  const says = [unit?.name ?? placeholder, above].filter((words) => words !== '').join(' ')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          aria-label={`${label}: ${says}`}
          {...stylex.props(styles.field)}
        >
          <span {...stylex.props(styles.words, unit === undefined && styles.empty)}>
            {unit?.name ?? placeholder}
            {above !== '' && (
              <>
                {' '}
                <span {...stylex.props(styles.above)}>{above}</span>
              </>
            )}
          </span>
          <ChevronsUpDownIcon aria-hidden {...stylex.props(styles.glyph)} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" width={380} xstyle={styles.window}>
        <UnitPick
          bare
          label={label}
          units={units}
          chosen={chosen}
          height={320}
          {...(may === undefined ? {} : { may })}
          {...(why === undefined ? {} : { why })}
          {...(near === undefined ? {} : { near })}
          onChoose={(next) => {
            onChoose(next)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
