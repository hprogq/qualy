import { useCallback, useEffect, useRef, useState } from 'react'
import { upload } from '@qualy/plugin-storage/client'
import { useApi, useRunApi } from '@qualy/web-runtime'
import { basisApi, type OpenedFile } from '../../api.ts'
import { refusedWords } from '../sheet/use-saving.ts'
import * as m from '#messages'

// Files with lists in them, on their way from somebody's machine to where
// their tables can be chosen among. Nothing is made of any of them before
// somebody says so.

export interface BroughtFile {
  readonly id: number
  readonly name: string
  readonly size: number
  /** how much of it is there, from 0 to 1; null while it is being read */
  readonly done: number | null
  readonly failure: string | null
  /** what is in it, once that is known */
  readonly opened: OpenedFile | null
  /** which of its tables are wanted, by their numbers from 0 */
  readonly chosen: ReadonlySet<number>
}

export interface Files {
  readonly files: readonly BroughtFile[]
  /** one of them is still on its way */
  readonly busy: boolean
  readonly add: (files: readonly File[]) => void
  readonly drop: (id: number) => void
  readonly choose: (id: number, table: number, on: boolean) => void
}

export const useFiles = ({
  scans = true,
}: {
  /** files whose pages are pictures may come as well: they are read after the window is shut */
  readonly scans?: boolean
} = {}): Files => {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const [files, setFiles] = useState<readonly BroughtFile[]>([])
  const next = useRef(1)
  const stops = useRef(new Map<number, AbortController>())
  const change = useCallback(
    (id: number, to: Partial<BroughtFile>) =>
      setFiles((all) => all.map((one) => (one.id === id ? { ...one, ...to } : one))),
    [],
  )
  // a window that is shut waits for nothing
  useEffect(() => {
    const all = stops.current
    return () => {
      for (const stop of all.values()) stop.abort()
    }
  }, [])

  const send = async (id: number, file: File) => {
    const stop = new AbortController()
    stops.current.set(id, stop)
    try {
      const ticket = await run(
        assessmentBasis.prepareDictionaryUpload({
          payload: {
            fileName: file.name.slice(-255),
            declaredMime: file.type || 'application/octet-stream',
            size: String(file.size),
          },
        }),
      )
      await upload({ ...ticket, expiresAt: Date.parse(ticket.expiresAt) }, file, {
        onProgress: ({ loaded, total }) => change(id, { done: total === 0 ? 0 : loaded / total }),
        signal: stop.signal,
      })
      change(id, { done: null })
      const opened = await run(
        assessmentBasis.openDictionaryImport({ payload: { reservationId: ticket.reservationId } }),
      )
      if (opened.scanned && !scans) return change(id, { failure: m.bring_scanAppend() })
      change(id, {
        opened,
        chosen: new Set(opened.tables.flatMap((table, at) => (table.chosen ? [at] : []))),
      })
    } catch (error) {
      if (stop.signal.aborted) return
      change(id, {
        failure:
          error instanceof Error && !('_tag' in error) ? m.upload_failed() : refusedWords(error),
      })
    } finally {
      stops.current.delete(id)
    }
  }

  return {
    files,
    busy: files.some(({ opened, failure }) => opened === null && failure === null),
    add: (more) => {
      const added = more.map((file): readonly [BroughtFile, File] => [
        {
          id: next.current++,
          name: file.name,
          size: file.size,
          done: 0,
          failure: null,
          opened: null,
          chosen: new Set(),
        },
        file,
      ])
      setFiles((all) => [...all, ...added.map(([one]) => one)])
      for (const [{ id }, file] of added) void send(id, file)
    },
    drop: (id) => {
      stops.current.get(id)?.abort()
      setFiles((all) => all.filter((one) => one.id !== id))
    },
    choose: (id, table, on) =>
      setFiles((all) =>
        all.map((one) => {
          if (one.id !== id) return one
          const chosen = new Set(one.chosen)
          if (on) chosen.add(table)
          else chosen.delete(table)
          return { ...one, chosen }
        }),
      ),
  }
}
