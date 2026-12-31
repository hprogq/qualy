import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocale } from '@qualy/web-i18n'
import { useLiveChannel } from '@qualy/web-runtime'
import type { View } from '../view.ts'
import { HEARD_LETTERS, WORDS_SUBPROTOCOL } from '../words.ts'
import { urls } from './api.ts'
import { makeHearing, type Going, type Hearing } from './hearing.ts'

const LANGUAGE = { subprotocol: WORDS_SUBPROTOCOL, frame: HEARD_LETTERS }

/** follows the turn that runs in a conversation, and says whether it is heard */
export function useHearing(
  id: string,
  thread: View | undefined,
  read: () => Promise<{ readonly data: View | undefined }>,
) {
  const locale = useLocale()
  const latest = useRef({ read, revision: 0 })
  useEffect(() => {
    latest.current = { read, revision: thread?.conversation.revision ?? 0 }
  })
  const [hearing] = useState(() =>
    makeHearing(
      async () => ({ runs: (await latest.current.read()).data?.turn?.status === 'running' }),
      () => latest.current.revision,
    ),
  )
  const turn = thread?.turn
  const path =
    id && turn?.status === 'running'
      ? urls.assistant.followTurn({ params: { id }, query: { turn: turn.id, locale } })
      : undefined
  const { live } = useLiveChannel(path, (_, word) => hearing.hear(word), LANGUAGE)
  useEffect(() => {
    if (!live) return
    return () => hearing.silence()
  }, [live, path, hearing])
  return { hearing, live }
}

/** what there is of the turn by now: as it is heard, or else as it was read */
export const useGoing = (hearing: Hearing, read: Going): Going =>
  useSyncExternalStore(hearing.subscribe, hearing.get, () => null) ?? read
