import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import type { AssistantReference } from '@qualy/web-runtime'
import * as m from '#messages'
import type { SensitiveInput } from '../errors.ts'
import { drafts } from './dock-state.ts'

const MAX_FILES = 5

/** what may not be sent, and where it stands */
export type Found = SensitiveInput['found'][number]
export const unsendable = ({ kind, file, excerpt }: Found) =>
  m.unsendable({ kind, place: file === null ? 'message' : 'file', file: file ?? '', excerpt })

// What the reader is writing, taken up again when the panel is drawn anew
// under another shell of the same document.
export function useDraft() {
  const cache = useQueryClient()
  const written = drafts.get(cache)
  const [text, edit] = useState(written?.text ?? '')
  const [refs, refer] = useState<readonly AssistantReference[]>(written?.refs ?? [])
  const [files, attach] = useState<readonly File[]>(written?.files ?? [])
  // the ability of what they began with: a suggestion, or a page's key for it
  const [ability, begin] = useState<string | undefined>(written?.ability)
  useEffect(() => {
    drafts.set(cache, { text, refs, files, ability })
  }, [cache, text, refs, files, ability])
  const clear = () => {
    edit('')
    refer([])
    attach([])
    begin(undefined)
  }
  // Files from the chooser, a paste or a drop, added to what is already
  // attached: up to five text files, the same file once.
  const take = (list: FileList) => {
    const fit = [...list].filter(
      (x) => x.size > 0 && x.size <= 131072 && /\.(txt|md|markdown)$/i.test(x.name),
    )
    if (fit.length < list.length) toast.error(m.invalidFile())
    const fresh = fit.filter(
      (x) =>
        !files.some(
          (y) => y.name === x.name && y.size === x.size && y.lastModified === x.lastModified,
        ),
    )
    const room = MAX_FILES - files.length
    if (fresh.length > room) toast.info(m.tooManyFiles({ count: MAX_FILES }))
    if (fresh.length && room > 0) attach([...files, ...fresh.slice(0, room)])
  }
  return { text, edit, refs, refer, files, attach, take, ability, begin, clear }
}
export type Draft = ReturnType<typeof useDraft>
