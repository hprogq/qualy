import { type ChangeEvent, type CompositionEvent, useEffect, useRef, useState } from 'react'
import { usePageQueryUpdate } from '@qualy/web-runtime'

const SEARCH_DELAY = 250

/**
 * The address records finished searches, not keystrokes. In particular a
 * composition must not navigate, even if a user pauses to pick a candidate.
 */
export function useReviewSearch(
  search: string,
  enabled: boolean,
  update: ReturnType<typeof usePageQueryUpdate>,
) {
  const [draft, setDraft] = useState(search)
  const [composing, setComposing] = useState(false)
  const composingNow = useRef(false)
  const sent = useRef<string | null>(null)
  useEffect(() => {
    if (sent.current === search) {
      sent.current = null
      return
    }
    if (!composingNow.current) setDraft(search)
  }, [search])
  useEffect(() => {
    if (!enabled || composing || draft === search) return
    const timer = setTimeout(() => {
      if (composingNow.current) return
      sent.current = draft
      update({ q: draft, page: '', groupPage: '' })
    }, SEARCH_DELAY)
    return () => clearTimeout(timer)
  }, [enabled, composing, draft, search, update])
  const start = () => {
    composingNow.current = true
    setComposing(true)
  }
  return {
    value: draft,
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      if (event.nativeEvent instanceof InputEvent && event.nativeEvent.isComposing) start()
      setDraft(event.currentTarget.value.slice(0, 200))
    },
    onCompositionStart: start,
    onCompositionEnd: (event: CompositionEvent<HTMLInputElement>) => {
      setDraft(event.currentTarget.value.slice(0, 200))
      composingNow.current = false
      setComposing(false)
    },
    resetSearch: () => setDraft(''),
  }
}
