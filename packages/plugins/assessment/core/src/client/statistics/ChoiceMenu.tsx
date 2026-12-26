import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { FolioRise } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { keys } from './key-styles.ts'

// One thing chosen out of a few, behind the key that says which it is: a
// menu under the key, or a sheet from below in the hand.

const styles = stylex.create({
  words: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  about: {
    display: 'block',
    fontSize: 12.5,
    lineHeight: '18px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  line: {
    boxSizing: 'border-box',
    display: 'flex',
    width: '100%',
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBlock: 8,
    paddingInline: 10,
    borderRadius: 9,
    fontSize: 15,
    textAlign: 'start',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  lineOn: { fontWeight: 600, backgroundColor: tokens.surfaceMuted },
  tick: { width: 16, height: 16, flexShrink: 0 },
})

export interface Choice {
  readonly value: string
  readonly name: string
  /** what tells it from the others, under its name */
  readonly about?: ReactNode
}

export function ChoiceMenu({
  title,
  label,
  value,
  choices,
  onChoose,
  compact,
  strong = false,
  testId,
}: {
  /** what is being chosen */
  title: string
  /** what the key says to whoever cannot see what is around it */
  label: string
  value: string
  choices: readonly Choice[]
  onChoose: (value: string) => void
  compact: boolean
  strong?: boolean
  testId?: string
}) {
  const [open, setOpen] = useState(false)
  const chosen = choices.find((one) => one.value === value)
  const inside = (
    <>
      <span {...stylex.props(styles.words)}>{chosen?.name ?? ''}</span>
      <ChevronDownIcon aria-hidden {...stylex.props(keys.glyph)} />
    </>
  )
  if (compact)
    return (
      <>
        <button
          type="button"
          data-testid={testId}
          aria-label={label}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          {...stylex.props(keys.key, keys.wide, strong && keys.strong)}
        >
          {inside}
        </button>
        <FolioRise open={open} onClose={() => setOpen(false)} title={title} short>
          <div role="radiogroup" aria-label={title}>
            {choices.map((one) => (
              <button
                key={one.value}
                type="button"
                role="radio"
                aria-checked={one.value === value}
                onClick={() => {
                  setOpen(false)
                  onChoose(one.value)
                }}
                {...stylex.props(styles.line, one.value === value && styles.lineOn)}
              >
                <span>
                  {one.name}
                  {one.about !== undefined && (
                    <span {...stylex.props(styles.about)}>{one.about}</span>
                  )}
                </span>
                {one.value === value && <CheckIcon aria-hidden {...stylex.props(styles.tick)} />}
              </button>
            ))}
          </div>
        </FolioRise>
      </>
    )
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        data-testid={testId}
        aria-label={label}
        {...stylex.props(keys.key, strong && keys.strong, open && keys.open)}
      >
        {inside}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" aria-label={title}>
        <DropdownMenuRadioGroup value={value} onValueChange={onChoose}>
          {choices.map((one) => (
            <DropdownMenuRadioItem key={one.value} value={one.value}>
              <span>
                {one.name}
                {one.about !== undefined && (
                  <span {...stylex.props(styles.about)}>{one.about}</span>
                )}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
