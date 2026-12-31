import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@qualy/ui/toast'
import type { AssistantReference } from '@qualy/web-runtime'
import * as m from '#messages'
import { drafts, type Chosen } from './dock-state.ts'

const MAX_FILES = 5

// What the reader is writing, taken up again when the panel is drawn anew
// under another shell of the same document.
export function useDraft() {
  const cache = useQueryClient()
  const written = drafts.get(cache)
  const [text, edit] = useState(written?.text ?? '')
  const [refs, refer] = useState<readonly AssistantReference[]>(written?.refs ?? [])
  const [files, attach] = useState<readonly File[]>(written?.files ?? [])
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
