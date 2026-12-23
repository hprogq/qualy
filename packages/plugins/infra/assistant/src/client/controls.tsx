import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { toast } from '@qualy/ui/toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import { updateAssistant } from '@qualy/web-runtime'
import * as m from '#messages'

const s = stylex.create({
  held: { display: 'inline-flex', borderRadius: 8 },
})
export const fail = () => toast.error(m.failed())
export const close = () => updateAssistant({ open: false })

export const icon = (label: string, node: ReactNode, click: () => void, disabled = false) => (
  <Button
    type="button"
    size="icon-sm"
    variant="ghost"
    title={label}
    aria-label={label}
    onClick={click}
    disabled={disabled}
  >
    {node}
  </Button>
)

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
