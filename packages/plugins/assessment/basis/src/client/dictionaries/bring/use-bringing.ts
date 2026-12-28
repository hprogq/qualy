import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { upload } from '@qualy/plugin-storage/client'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { basisApi, type BringPreview } from '../../api.ts'
import { broughtWords } from '../../words/dictionary-words.ts'
import { refusedWords } from '../rows/use-row-writing.ts'
import { type Mapping, mappingOf } from './mapping.ts'
import * as m from '#messages'

// A file somebody brings into a dictionary: handed over, read, and looked at
// column by column until it is taken in. What each answer would come to is
// worked out anew by the server, and only what was asked last is shown.

/** how the file is read, as it is shown */
export interface Reading {
  readonly table: number
  readonly head: number | null
  readonly mappings: readonly Mapping[]
  readonly existing: 'update' | 'keep'
}

const readingOf = ({ table, head, existing, columns }: BringPreview): Reading => ({
  table,
  head,
  existing,
  mappings: columns.map(mappingOf),
})

export interface Bringing {
  /** the file on its way: how much of it is there, and null once it is being read */
  readonly sending: { readonly name: string; readonly done: number | null } | null
  readonly failure: string | null
  readonly preview: BringPreview | null
  /** something was changed, and what it comes to is not known yet */
  readonly asking: boolean
  readonly applying: boolean
  readonly send: (file: File) => void
  /** reads it another way; what is left out of the answer is proposed anew */
  readonly read: (to: (reading: Reading) => Partial<Reading>) => void
  readonly apply: () => void
}

export const useBringing = (dictionaryId: string, onDone: () => void): Bringing => {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const [sending, setSending] = useState<Bringing['sending']>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [preview, setPreview] = useState<BringPreview | null>(null)
  const [asking, setAsking] = useState(false)
  const [applying, setApplying] = useState(false)
  /** what was asked last, which may be ahead of what is shown */
  const said = useRef<Reading | null>(null)
  const turn = useRef(0)
  const params = { dictionaryId }

  const wordsOf = (error: unknown): string =>
    error instanceof Error && !('_tag' in error) ? m.upload_failed() : refusedWords(error)

  const send = async (file: File) => {
    setFailure(null)
    setSending({ name: file.name, done: 0 })
    try {
      const ticket = await run(
        assessmentBasis.prepareDictionaryUpload({
          params,
          payload: {
            fileName: file.name.slice(-255),
            declaredMime: file.type || 'application/octet-stream',
            size: String(file.size),
          },
        }),
      )
      await upload({ ...ticket, expiresAt: Date.parse(ticket.expiresAt) }, file, {
        onProgress: ({ loaded, total }) =>
          setSending({ name: file.name, done: total === 0 ? 0 : loaded / total }),
      })
      setSending({ name: file.name, done: null })
      const opened = await run(
        assessmentBasis.openDictionaryImport({
          params,
          payload: { reservationId: ticket.reservationId },
        }),
      )
      said.current = readingOf(opened)
      setPreview(opened)
    } catch (error) {
      setFailure(wordsOf(error))
    } finally {
      setSending(null)
    }
  }

  const read = async (to: (reading: Reading) => Partial<Reading>) => {
    if (preview === null || said.current === null) return
    const payload = to(said.current)
    said.current = { ...said.current, ...payload }
    turn.current += 1
    const own = turn.current
    setAsking(true)
    try {
      const next = await run(
        assessmentBasis.previewDictionaryImport({
          params: { ...params, importId: preview.importId },
          payload,
        }),
      )
      if (turn.current !== own) return
      said.current = readingOf(next)
      setPreview(next)
    } catch (error) {
      if (turn.current !== own) return
      said.current = readingOf(preview)
      toast.error(refusedWords(error))
    } finally {
      if (turn.current === own) setAsking(false)
    }
  }

  const apply = async () => {
    if (preview === null) return
    setApplying(true)
    try {
      const done = await run(
        assessmentBasis.applyDictionaryImport({
          params: { ...params, importId: preview.importId },
          // as it was shown, whatever would be proposed for it by now
          payload: readingOf(preview),
        }),
      )
      const parts = broughtWords(done)
      // somebody may have written the same in the meantime
      toast.success(
        parts.length === 0
          ? m.bring_allSame()
          : m.bring_done({ parts: parts.join(m.dictionary_comma()) }),
      )
      onDone()
    } catch (error) {
      toast.error(refusedWords(error))
    } finally {
      setApplying(false)
      void queryClient.invalidateQueries({ queryKey: query.key() })
    }
  }

  return {
    sending,
    failure,
    preview,
    asking,
    applying,
    send: (file) => void send(file),
    read: (to) => void read(to),
    apply: () => void apply(),
  }
}
