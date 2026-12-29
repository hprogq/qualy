'use client'

import { type ReactNode, use } from 'react'
import * as stylex from '@stylexjs/stylex'
import { type LucideIcon, MoreHorizontalIcon } from 'lucide-react'
import { tokens } from '../theme/tokens.stylex.ts'

import { Button } from './button.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './dropdown-menu.tsx'
import { InLevel, levelGlyph, levelKey } from './folio/key.tsx'

const styles = stylex.create({
  glyph: { width: 16, height: 16, flexShrink: 0 },
  note: {
    marginInlineStart: 'auto',
    paddingInlineStart: 24,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

export interface MoreAct {
  readonly name: ReactNode
  readonly icon?: LucideIcon
  /** what there is to know of it before it is done, at the far end of its line */
  readonly note?: ReactNode
  readonly onAct: () => void
  readonly disabled?: boolean
  /** it takes something away */
  readonly danger?: boolean
}

/**
 * What else may be done with something, behind one key: groups of acts with a
 * line between them. An act that does not apply is false, and a group or a
 * whole menu with nothing left in it is not drawn.
 */
export function MoreMenu({
  label,
  groups,
  outlined = false,
  disabled = false,
  icon: Glyph = MoreHorizontalIcon,
  testId,
}: {
  label: string
  /** what is drawn on the key, where it leads to something else than what is left over */
  icon?: LucideIcon
  groups: readonly (readonly (MoreAct | false)[])[]
  /** a key among other keys has an edge of its own */
  outlined?: boolean
  /** nobody knows yet whether any of it may be done */
  disabled?: boolean
  testId?: string
}) {
  const level = use(InLevel)
  const shown = groups
    .map((group) => group.filter((act) => act !== false))
    .filter((group) => group.length > 0)
  if (shown.length === 0) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={outlined && !level ? 'outline' : 'ghost'}
          size={outlined || level ? 'icon' : 'icon-sm'}
          disabled={disabled}
          aria-label={label}
          data-testid={testId}
          {...(level ? { className: stylex.props(levelKey).className } : {})}
        >
          <Glyph aria-hidden {...(level ? stylex.props(levelGlyph.sign) : {})} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {shown.flatMap((group, at) => [
          at > 0 && <DropdownMenuSeparator key={`line-${String(at)}`} />,
          ...group.map((act, k) => (
            <DropdownMenuItem
              key={`${String(at)}-${String(k)}`}
              disabled={act.disabled === true}
              {...(act.danger === true ? { variant: 'destructive' as const } : {})}
              onSelect={act.onAct}
            >
              {act.icon !== undefined && <act.icon aria-hidden {...stylex.props(styles.glyph)} />}
              {act.name}
              {act.note !== undefined && <span {...stylex.props(styles.note)}>{act.note}</span>}
            </DropdownMenuItem>
          )),
        ])}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
