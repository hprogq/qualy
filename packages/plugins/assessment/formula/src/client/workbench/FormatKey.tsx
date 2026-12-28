import { useEffect, useState } from 'react'
import { AlignLeftIcon, CheckIcon } from 'lucide-react'
import { layOutDraft } from '../code/lazy-editors.ts'
import { IconKey } from '@qualy/ui/icon-key'
import * as m from '#messages'

/** how long the key says that the code was laid out, which may have changed nothing to see */
const DONE_MS = 1_200

/** lays the code out the way its language does */
export function FormatKey({ lease }: { readonly lease: string }) {
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => setDone(false), DONE_MS)
    return () => clearTimeout(timer)
  }, [done])
  return (
    <IconKey
      label={m.editor_formatCode()}
      hint={done ? m.editor_formatDone() : m.editor_formatCode()}
      data-testid="formula-format"
      data-done={done || undefined}
      onClick={() => void layOutDraft(lease).then(setDone)}
    >
      {done ? <CheckIcon size={16} aria-hidden /> : <AlignLeftIcon size={16} aria-hidden />}
    </IconKey>
  )
}
