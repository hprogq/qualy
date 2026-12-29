import * as stylex from '@stylexjs/stylex'
import { Redo2Icon, Undo2Icon } from 'lucide-react'
import { IconKey } from '@qualy/ui/icon-key'
import type { SheetStore } from '../sheet/store.ts'
import { barStyles as b } from './bar-styles.ts'
import * as m from '#messages'

/** taking back what was done, and doing it again */
export function StepKeys({ store }: { readonly store: SheetStore }) {
  const { undoable, redoable } = store.get()
  return (
    <span {...stylex.props(b.steps)}>
      <IconKey label={m.sheet_undo()} disabled={!undoable} onClick={store.undo}>
        <Undo2Icon aria-hidden {...stylex.props(b.glyph)} />
      </IconKey>
      <IconKey label={m.sheet_redo()} disabled={!redoable} onClick={store.redo}>
        <Redo2Icon aria-hidden {...stylex.props(b.glyph)} />
      </IconKey>
    </span>
  )
}
