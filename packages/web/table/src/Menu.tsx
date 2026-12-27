import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { menu } from './menu-styles.ts'

/** a key that says what is chosen, and what may be chosen under it */
export function Menu({
  name,
  says,
  chosen = false,
  open,
  onOpen,
  children,
  label,
  align = 'end',
  quiet = false,
}: {
  name: ReactNode
  says?: ReactNode
  chosen?: boolean
  open: boolean
  onOpen: (next: boolean) => void
  children: ReactNode
  label: string
  align?: 'start' | 'end'
  /** a word among the other ways to narrow a list, rather than a key with an edge of its own */
  quiet?: boolean
}) {
  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger asChild>
        <Button
          variant={quiet ? 'ghost' : 'outline'}
          className={stylex.props(menu.key, quiet && menu.keyQuiet).className}
        >
          <span {...stylex.props(menu.keyName, chosen && menu.keyOn)}>{name}</span>
          {says !== undefined && <span {...stylex.props(menu.quiet)}>{says}</span>}
          <ChevronDownIcon aria-hidden {...stylex.props(menu.glyph)} />
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label={label} align={align} width={332} fitViewport xstyle={menu.window}>
        {children}
      </PopoverContent>
    </Popover>
  )
}
