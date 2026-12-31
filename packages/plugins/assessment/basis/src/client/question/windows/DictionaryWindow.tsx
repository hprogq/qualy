import type { ReactNode } from 'react'
import { WorkWindow } from '@qualy/ui/work-window'
import { type ReadDictionary, RowsPane } from './RowsPane.tsx'
import * as m from '#messages'

/** a dictionary a question is looked up in, all of it, in a window of its own */
export function DictionaryWindow({
  open,
  batchId,
  dictionary,
  keys,
  onClose,
}: {
  /** false while it goes away */
  readonly open: boolean
  readonly batchId: string
  readonly dictionary: ReadDictionary
  /** what may be done with it, at the end of its foot */
  readonly keys?: ReactNode
  readonly onClose: () => void
}) {
  return (
    <WorkWindow
      open={open}
      testId="dictionary-window"
      width="60rem"
      title={m.basis_dictionaries()}
      onClose={onClose}
    >
      <RowsPane batchId={batchId} dictionary={dictionary} keys={keys} />
    </WorkWindow>
  )
}
