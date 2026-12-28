import { useCallback, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { formatPlatformFailure, isUseCaseApiFailure } from '@qualy/web-i18n'
import { upload } from '@qualy/plugin-storage/client'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { basisApi } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'
import * as m from '#messages'

// Files on their way to the library, several side by side, each from the
// browser to where files are kept and then to the list of what is to be read.

export interface Upload {
  readonly id: number
  readonly name: string
  /** how much of it is there, from 0 to 1 */
  readonly done: number
  readonly failure: string | null
}

/** as many as go at once: more only make each of them slower */
const AT_ONCE = 3

export interface Uploads {
  readonly files: readonly Upload[]
  readonly add: (files: readonly File[], unitId: string) => void
  readonly drop: (id: number) => void
}

export const useUploads = (): Uploads => {
  const api = useApi(basisApi)
  const run = useRunApi()
  const query = useApiQuery(basisApi)
  const queryClient = useQueryClient()
  const [files, setFiles] = useState<readonly Upload[]>([])
  const waiting = useRef<{ id: number; file: File; unitId: string }[]>([])
  const running = useRef(0)
  const next = useRef(1)

  const change = useCallback((id: number, with_: Partial<Upload>) => {
    setFiles((all) => all.map((one) => (one.id === id ? { ...one, ...with_ } : one)))
  }, [])

  const send = async (id: number, file: File, unitId: string) => {
    try {
      const { assessmentBasis } = api
      const ticket = await run(
        assessmentBasis.prepareCharterUpload({
          payload: {
            orgNodeId: unitId,
            fileName: file.name.slice(-255),
            declaredMime: file.type || 'application/octet-stream',
            size: String(file.size),
          },
        }),
      )
      await upload({ ...ticket, expiresAt: Date.parse(ticket.expiresAt) }, file, {
        onProgress: ({ loaded, total }) => change(id, { done: total === 0 ? 0 : loaded / total }),
      })
      await run(
        assessmentBasis.importCharter({
          payload: { reservationId: ticket.reservationId, orgNodeId: unitId },
        }),
      )
      // from here on it is on the list with the others
      await queryClient.invalidateQueries({ queryKey: query.assessmentBasis.key() })
      setFiles((all) => all.filter((one) => one.id !== id))
    } catch (error) {
      const failure = isUseCaseApiFailure(error)
        ? refusalWords(error as never)
        : error instanceof Error && !('_tag' in error)
          ? m.upload_failed()
          : formatPlatformFailure(error)
      change(id, { failure })
    }
  }

  const go = () => {
    while (running.current < AT_ONCE && waiting.current.length > 0) {
      const { id, file, unitId } = waiting.current.shift()!
      running.current += 1
      void send(id, file, unitId).finally(() => {
        running.current -= 1
        go()
      })
    }
  }

  return {
    files,
    add: (added, unitId) => {
      const own = added.map((file) => ({ id: next.current++, file, unitId }))
      setFiles((all) => [
        ...all,
        ...own.map(({ id, file }) => ({ id, name: file.name, done: 0, failure: null })),
      ])
      waiting.current.push(...own)
      go()
    },
    drop: (id) => setFiles((all) => all.filter((one) => one.id !== id)),
  }
}
