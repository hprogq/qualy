import { useState } from 'react'
import { openAssistant } from '@qualy/web-runtime'

export interface Asking {
  /** puts a question about this formula into the conversation */
  readonly ask: (prompt: string) => void
  /** the assistant reads the draft as it was last saved, so what is unsaved is saved before it is asked */
  readonly savesFirst: boolean
  readonly busy: boolean
}

/**
 * The ways to the assistant from this formula; null where nothing may be asked
 * of it. Whether this reader has an assistant at all is known to the stylesheet
 * from the first frame, by the assistant's own key being on the page, and to a
 * script only later: a key to it is drawn either way and shown where there is
 * one (`./AskKey.tsx`).
 */
export const useAsking = ({
  id,
  name,
  revision,
  dirty,
  shut,
  save,
}: {
  readonly id: string
  readonly name: string
  readonly revision: number
  readonly dirty: boolean
  /** nothing may be asked of it now: it is archived, or has nothing in it */
  readonly shut: boolean
  /** saves the draft; answers with the revision it made, or null when it did not go in */
  readonly save: () => Promise<number | null>
}): Asking | null => {
  const [busy, setBusy] = useState(false)
  if (shut) return null
  const open = (prompt: string, version: number) =>
    openAssistant(prompt, [{ type: 'formula', id, name, version: String(version) }])
  return {
    savesFirst: dirty,
    busy,
    ask: (prompt) => {
      if (!dirty) return open(prompt, revision)
      setBusy(true)
      void save()
        .then((made) => {
          if (made !== null) open(prompt, made)
        })
        .finally(() => setBusy(false))
    },
  }
}
