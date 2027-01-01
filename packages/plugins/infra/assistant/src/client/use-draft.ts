import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import type { AssistantReference } from '@qualy/web-runtime'
import * as m from '#messages'
import { drafts, type Chosen } from './dock-state.ts'
import { FILE_BYTES, FILES_AT_ONCE, type Along } from './files.ts'
import { useUploading } from './use-uploading.ts'

// What the reader is writing, taken up again when the panel is drawn anew
// under another shell of the same document.
export function useDraft() {
  const cache = useQueryClient()
  const written = drafts.get(cache)
  const [text, edit] = useState(written?.text ?? '')
  const [refs, refer] = useState<readonly AssistantReference[]>(written?.refs ?? [])
  const [files, attach] = useState<readonly Along[]>(() =>
    // what was on its way with another panel is not waited for by this one
    (written?.files ?? []).filter(({ state }) => state === 'there'),
  )
  const [materials, choose] = useState<readonly Chosen[]>(written?.materials ?? [])
  // the ability of what they began with: a suggestion, or a page's key for it
  const [ability, setAbility] = useState<string | undefined>(written?.ability)
  // what that suggestion wants said, for as long as nothing is
  const [wants, want] = useState<string>()
  const begin = (ability: string | undefined, wants?: string) => {
    setAbility(ability)
    want(wants)
  }
  useEffect(() => {
    drafts.set(cache, { text, refs, files, materials, ability })
  }, [cache, text, refs, files, materials, ability])
  const clear = () => {
    edit('')
    refer([])
    attach([])
    choose([])
    begin(undefined)
  }
  const bring = useUploading(attach)
  // Files from the chooser, a paste or a drop, added to what is there already
  // and on their way from this moment.
  const take = (list: FileList) => {
    const fresh = [...list].filter((one) => one.size > 0)
    const room = FILES_AT_ONCE - files.length
    if (fresh.length > room) toast.info(m.tooManyFiles({ count: FILES_AT_ONCE }))
    const fit = fresh.slice(0, Math.max(0, room))
    for (const one of fit) if (one.size > FILE_BYTES) toast.error(m.fileTooLarge())
    bring(fit.filter(({ size }) => size <= FILE_BYTES))
  }
  return {
    text,
    edit,
    refs,
    refer,
    files,
    attach,
    take,
    materials,
    choose,
    ability,
    wants,
    begin,
    clear,
  }
}
export type Draft = ReturnType<typeof useDraft>
