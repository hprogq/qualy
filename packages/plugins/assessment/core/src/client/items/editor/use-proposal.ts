import { useCallback, useEffect, useRef, useState } from 'react'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import { toast } from '@qualy/ui/toast'

import type { QuestionProposal } from '../../../surfaces.ts'
import type { ItemDto } from '../../entry/model.ts'
import type { Question } from './use-question.ts'

// A change somebody proposes to the open question, on its way into the form.
//
// It goes in onto the version it was made from and onto no other. The list on
// the page may be behind that version - it was read before somebody saved -
// so a question that looks like another one is read again before it is said to
// be. What the reader has written here themselves is never written over
// without a word: they are asked, and until then the proposal waits.

export function useProposal({
  question,
  readOnly,
  readAgain,
  onTaken,
}: {
  question: Question
  /** nothing may be changed here, by anybody */
  readOnly: boolean
  /** the question as the server holds it now; null once it is gone */
  readAgain: () => Promise<ItemDto | null>
  /** it is in the form */
  onTaken: () => void
}) {
  const [offered, setOffered] = useState<QuestionProposal | null>(null)
  // It would take the place of what was written here, so the reader is asked.
  // What waits for the answer is held beside what is drawn, so that it is
  // answered once: a dialog that shuts on its answer calls itself off as well.
  const [waiting, setWaiting] = useState<QuestionProposal | null>(null)
  const asked = useRef<{ by: QuestionProposal; saved: ItemDto } | null>(null)
  const askAbout = (next: { by: QuestionProposal; saved: ItemDto } | null) => {
    const was = asked.current
    asked.current = next
    setWaiting(next?.by ?? null)
    return was
  }

  const propose = useCallback((by: QuestionProposal) => {
    setOffered(by)
    return () => setOffered((was) => (was === by ? null : was))
  }, [])

  // as of the last render, for what is answered later than it was asked
  const now = useRef({ question, readOnly, readAgain, onTaken })
  useEffect(() => {
    now.current = { question, readOnly, readAgain, onTaken }
  })

  const put = (by: QuestionProposal, saved: ItemDto) => {
    now.current.question.take(by, saved)
    now.current.onTaken()
  }
  useEffect(() => {
    if (offered === null) return
    let over = false
    const { question: here, readOnly: closed, readAgain: read } = now.current
    const arrive = (saved: ItemDto) => {
      if (now.current.question.written) askAbout({ by: offered, saved })
      else put(offered, saved)
    }
    if (closed || here.newest === null) offered.onEnd('left')
    else if (here.newest.currentRevision?.id === offered.revisionId) arrive(here.newest)
    else {
      read().then(
        (fresh) => {
          if (over) return
          if (fresh !== null && fresh.currentRevision?.id === offered.revisionId) arrive(fresh)
          else offered.onEnd('stale')
        },
        (error: unknown) => {
          if (over) return
          toast.error(formatError(error))
          offered.onEnd('left')
        },
      )
    }
    return () => {
      over = true
      askAbout(null)
      now.current.question.release(offered)
    }
  }, [offered])

  return {
    propose,
    /** what the reader is asked about, before it takes the place of their own */
    waiting,
    onReplace: () => {
      const answered = askAbout(null)
      if (answered) put(answered.by, answered.saved)
    },
    onKeep: () => askAbout(null)?.by.onEnd('left'),
  }
}
