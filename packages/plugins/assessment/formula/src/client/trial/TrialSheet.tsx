import * as stylex from '@stylexjs/stylex'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@qualy/ui/sheet'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ParameterMark } from '../parameters/ParameterLines.tsx'
import { TrialPanel } from './TrialPanel.tsx'
import type { Trial } from './use-trial.ts'
import * as m from '#messages'

const styles = stylex.create({
  panel: { width: 'min(372px, 92vw)', backgroundColor: tokens.surfaceInset },
})

/** the try brought over the page, where there is no room for it beside the work */
export function TrialSheet({
  open,
  trial,
  marked,
  onClose,
}: {
  readonly open: boolean
  readonly trial: Trial
  readonly marked?: ReadonlyMap<string, ParameterMark> | undefined
  readonly onClose: () => void
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <SheetContent side="right" restfulFocus xstyle={styles.panel}>
        <SheetHeader>
          <SheetTitle>{m.editor_tryTitle()}</SheetTitle>
        </SheetHeader>
        <TrialPanel trial={trial} marked={marked} lit={null} titled={false} />
      </SheetContent>
    </Sheet>
  )
}
