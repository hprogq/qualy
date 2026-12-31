import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { focusBack } from '@qualy/ui/focus-back'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import type { At } from './use-at.ts'

/** a little beside the pointer, so that what was pressed is still seen */
const BESIDE = 36
const UNDER = 14

const styles = stylex.create({
  panel: { display: 'block', padding: 0, overflowX: 'hidden', overflowY: 'auto' },
})

/** a few settings that open where they were asked for */
export function PressPop({
  open,
  at,
  label,
  width = 340,
  onShut,
  children,
}: {
  /** false while it goes away */
  open: boolean
  at: At
  label: string
  width?: number
  onShut: () => void
  children: ReactNode
}) {
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) return
        onShut()
        focusBack(at.from)
      }}
    >
      <PopoverTrigger asChild>
        <span
          aria-hidden
          style={{ position: 'fixed', insetInlineStart: at.x - BESIDE, insetBlockStart: at.y }}
        />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        width={width}
        sideOffset={UNDER}
        fitViewport
        aria-label={label}
        xstyle={styles.panel}
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}
