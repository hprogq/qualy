import { useCallback, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useApi, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { basisApi } from '../api.ts'
import { sendingWords, useSending } from './use-sending.ts'

// Files on their way to the library, several side by side, each from the
// browser to where files are kept and then to the list of what is to be read.

type Unit = { readonly id: string; readonly name: string }

export interface Upload {
  readonly id: number
  readonly name: string
  readonly unit: Unit
  /** how much of it is there, from 0 to 1 */
  readonly done: number
  readonly failure: string | null
}

interface Sent {
  readonly id: number
  readonly file: File
  readonly unit: Unit
  /** what was brought in before and could not be read: it goes once this one is there */
  readonly instead: string | undefined
}

/** as many as go at once: more only make each of them slower */
const AT_ONCE = 3

export interface Uploads {
  readonly files: readonly Upload[]
  readonly add: (files: readonly File[], unit: Unit, instead?: string) => void
  /** tries one once more that did not arrive */
  readonly again: (id: number) => void
  readonly drop: (id: number) => void
}

export const useUploads = (): Uploads => {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const toStore = useSending()
  const query = useApiQuery(basisApi)
  const queryClient = useQueryClient()
  const [files, setFiles] = useState<readonly Upload[]>([])
  const sent = useRef(new Map<number, Sent>())
  const waiting = useRef<number[]>([])
  const running = useRef(0)
  const next = useRef(1)

  const change = useCallback((id: number, with_: Partial<Upload>) => {
    setFiles((all) => all.map((one) => (one.id === id ? { ...one, ...with_ } : one)))
  }, [])
  const forget = (id: number) => {
    sent.current.delete(id)
    setFiles((all) => all.filter((one) => one.id !== id))
  }

  const send = async ({ id, file, unit, instead }: Sent) => {
    try {
      const reservationId = await toStore(file, unit.id, {
        onProgress: (done) => change(id, { done }),
      })
      await run(assessmentBasis.importCharter({ payload: { reservationId, orgNodeId: unit.id } }))
      if (instead !== undefined) {
        await run(assessmentBasis.dropCharterDraft({ params: { charterId: instead } }))
      }
      // from here on it is on the list with the others
      await queryClient.invalidateQueries({ queryKey: query.assessmentBasis.key() })
      forget(id)
    } catch (error) {
      change(id, { failure: sendingWords(error) })
    }
  }

  const go = () => {
    while (running.current < AT_ONCE && waiting.current.length > 0) {
      const one = sent.current.get(waiting.current.shift()!)
      // somebody took it away before it was its turn
      if (one === undefined) continue
      running.current += 1
      void send(one).finally(() => {
        running.current -= 1
        go()
      })
    }
  }

  return {
    files,
    add: (added, unit, instead) => {
      const own = added.map((file) => ({ id: next.current++, file, unit, instead }))
      for (const one of own) sent.current.set(one.id, one)
      setFiles((all) => [
        ...own.map(({ id, file }) => ({ id, name: file.name, unit, done: 0, failure: null })),
        ...all,
      ])
      waiting.current.push(...own.map(({ id }) => id))
      go()
    },
    again: (id) => {
      change(id, { done: 0, failure: null })
      waiting.current.push(id)
      go()
    },
    drop: forget,
  }
}
