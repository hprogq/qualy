import * as stylex from '@stylexjs/stylex'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import type { GridActs, Hanging } from './acts.ts'
import { sheetStyles as g } from './styles.ts'

const styles = stylex.create({ menu: { gap: 0, padding: 6 } })

const WIDE: Readonly<Record<Hanging['about'], number>> = { column: 268, rows: 236, offer: 226 }

/** what may be done with a column, a few rows or a cell, hung from where it stands */
export function HangingWindow({
  hanging,
  acts,
  onClose,
}: {
  readonly hanging: Hanging
  readonly acts: GridActs
  readonly onClose: () => void
}) {
  const { about, seat } = hanging
  return (
    <Popover open onOpenChange={(opened) => !opened && onClose()}>
      <PopoverTrigger asChild>
        <span aria-hidden style={seat} {...stylex.props(g.seat)} />
      </PopoverTrigger>
      <PopoverContent
        align={about === 'rows' ? 'start' : 'end'}
        width={WIDE[about]}
        fitViewport
        xstyle={styles.menu}
      >
        {about === 'column'
          ? acts.columnMenu(hanging.column, onClose)
          : about === 'rows'
            ? acts.rowMenu(hanging.rows, onClose)
            : acts.offerMenu(hanging.row, hanging.column, onClose)}
      </PopoverContent>
    </Popover>
  )
}
