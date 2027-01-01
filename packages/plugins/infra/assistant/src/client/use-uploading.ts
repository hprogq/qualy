import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { upload } from '@qualy/plugin-storage/client'
import { newId, useApi, useRunApi } from '@qualy/web-runtime'
import type { AssistantFileRefused } from '../errors.ts'
import { client } from './api.ts'
import type { Along } from './files.ts'

/** as many as are on their way at once; the others wait their turn */
const AT_ONCE = 3

const isLater = (error: unknown) => {
  const { _tag, reason } = (error ?? {}) as Partial<AssistantFileRefused>
  return _tag === 'ASSISTANT_FILE_REFUSED' && reason === 'later'
}
/** one that has to wait for others on their way, from another window maybe, is asked for again */
const patiently = async <A>(ask: () => Promise<A>): Promise<A> => {
  for (const ms of [1_000, 2_000, 4_000]) {
    try {
      return await ask()
    } catch (error) {
      if (!isLater(error)) throw error
      await new Promise((go) => setTimeout(go, ms))
    }
  }
  return ask()
}

/** brings files up as they are chosen, and keeps what is said of each of them up to date */
export function useUploading(attach: Dispatch<SetStateAction<readonly Along[]>>) {
  const api = useApi(client).assistant
  const run = useRunApi()
  const waiting = useRef<{ readonly key: string; readonly file: File }[]>([])
  const going = useRef(new Set<string>())
  const over = useRef(false)
  useEffect(() => {
    over.current = false
    return () => {
      over.current = true
    }
  }, [])
  const say = (key: string, more: Partial<Along>) => {
    if (!over.current)
      attach((all) => all.map((one) => (one.key === key ? { ...one, ...more } : one)))
  }
  const bring = async (key: string, file: File) => {
    try {
      const ticket = await patiently(() =>
        run(
          api.prepareFile({ payload: { filename: file.name, size: file.size, mime: file.type } }),
        ),
      )
      await upload(ticket, file, {
        onProgress: ({ loaded, total }) => say(key, { part: total > 0 ? loaded / total : 0 }),
      })
      say(key, { part: 1 })
      const { id, pages } = await run(api.completeFile({ params: { id: ticket.reservationId } }))
      say(key, { state: 'there', id, pages })
    } catch (error) {
      const refusal = error as Partial<AssistantFileRefused> | undefined
      say(key, {
        state: 'failed',
        why: refusal?._tag === 'ASSISTANT_FILE_REFUSED' ? refusal.reason : 'later',
      })
    }
  }
  const next = () => {
    while (going.current.size < AT_ONCE) {
      const one = waiting.current.shift()
      if (!one) return
      going.current.add(one.key)
      void bring(one.key, one.file).finally(() => {
        going.current.delete(one.key)
        next()
      })
    }
  }
  return (files: readonly File[]) => {
    const fresh = files.map((file) => ({ key: newId(), file }))
    attach((all) => [
      ...all,
      ...fresh.map(({ key, file: { name, size } }): Along => ({
        key,
        name,
        size,
        state: 'coming',
        part: 0,
      })),
    ])
    waiting.current.push(...fresh)
    next()
  }
}
