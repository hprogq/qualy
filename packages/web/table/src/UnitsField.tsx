import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { unitLabels } from './unit-lines.ts'
import { type PickedUnit, UnitPick } from './UnitPick.tsx'
import * as m from '#messages'

// A field that holds a few units: each by its name with the way to let go of
// it, and after them the tree to add another from.

const styles = stylex.create({
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  chip: {
    display: 'inline-flex',
    maxWidth: '100%',
    height: { default: 32, [breakpoints.phone]: 40 },
    alignItems: 'center',
    gap: 2,
    paddingInlineStart: 11,
    borderRadius: tokens.radiusMd,
    fontSize: 14,
    backgroundColor: tokens.surfaceMuted,
  },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  drop: {
    display: 'grid',
    width: { default: 30, [breakpoints.phone]: 40 },
    height: '100%',
    flexShrink: 0,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: tokens.radiusMd,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  cross: { width: 13, height: 13 },
  add: { height: { default: 32, [breakpoints.phone]: 40 } },
  window: { padding: 0 },
})

export function UnitsField({
  label,
  units,
  chosen,
  may,
  why,
  onChange,
}: {
  label: string
  units: readonly PickedUnit[]
  chosen: readonly string[]
  may?: (id: string) => boolean
  why?: (id: string) => string | undefined
  onChange: (ids: readonly string[]) => void
}) {
  const [open, setOpen] = useState(false)
  // one name may be of several units: the one above tells them apart
  const labels = useMemo(() => unitLabels(units), [units])
  const nameOf = (id: string) => labels.get(id) ?? ''
  return (
    <div role="group" aria-label={label} {...stylex.props(styles.chips)}>
      {chosen.map((id) => (
        <span key={id} data-unit={id} {...stylex.props(styles.chip)}>
          <span title={nameOf(id)} {...stylex.props(styles.cut)}>
            {nameOf(id)}
          </span>
          <button
            type="button"
            aria-label={m.dropOne({ name: nameOf(id) })}
            onClick={() => onChange(chosen.filter((one) => one !== id))}
            {...stylex.props(styles.drop)}
          >
            <XIcon aria-hidden {...stylex.props(styles.cross)} />
          </button>
        </span>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className={stylex.props(styles.add).className}>
            <PlusIcon aria-hidden />
            {chosen.length === 0 ? m.chooseUnit() : m.addUnit()}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" width={380} xstyle={styles.window}>
          <UnitPick
            bare
            label={label}
            units={units}
            chosen={null}
            height={320}
            {...(chosen.length === 0 ? {} : { near: chosen.slice(-1) })}
            may={(id) => !chosen.includes(id) && (may?.(id) ?? true)}
            why={(id) => (chosen.includes(id) ? m.unitChosen() : why?.(id))}
            onChoose={(id) => {
              onChange([...chosen, id])
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}
