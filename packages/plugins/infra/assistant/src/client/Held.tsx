import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'

const s = stylex.create({
  held: { display: 'inline-flex', borderRadius: 8 },
})

// A key that cannot be pressed yet, with the reason on hover: a disabled
// button takes no pointer, so the reason hangs on a host around it.
export function Held({ hint, children }: { hint: string | null; children: ReactNode }) {
  if (hint === null) return <>{children}</>
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} {...stylex.props(s.held)}>
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}
