import {
  type ChangeEvent,
  type ClipboardEvent,
  type CompositionEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react'

const SETTLE_MS = 250
const MOST = 200

/**
 * A field that searches: what is typed goes out once it rests, never a
 * keystroke at a time, and never in the middle of a word being composed,
 * however long somebody takes to pick a character.
 *
 * A field may take a whole list instead of words, pasted or typed and entered:
 * `take` says whether something was one. Words still on their way out are
 * then let go of, or they would be looked for over what was just taken.
 */
export function useFind(
  sought: string,
  seek: (words: string) => void,
  take?: (text: string) => boolean,
) {
  const [draft, setDraft] = useState(sought)
  const [composing, setComposing] = useState(false)
  const composingNow = useRef(false)
  const sent = useRef<string | null>(null)
  const out = useRef(seek)
  out.current = seek
  useEffect(() => {
    if (sent.current === sought) {
      sent.current = null
      return
    }
    if (!composingNow.current) setDraft(sought)
  }, [sought])
  useEffect(() => {
    if (composing || draft === sought) return
    const timer = setTimeout(() => {
      if (composingNow.current) return
      sent.current = draft
      out.current(draft)
    }, SETTLE_MS)
    return () => clearTimeout(timer)
  }, [composing, draft, sought])
  const begin = () => {
    composingNow.current = true
    setComposing(true)
  }
  const taken = (event: { preventDefault: () => void }, text: string) => {
    if (take === undefined || !take(text)) return
    event.preventDefault()
    setDraft(sought)
  }
  return {
    value: draft,
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      if (event.nativeEvent instanceof InputEvent && event.nativeEvent.isComposing) begin()
      setDraft(event.currentTarget.value.slice(0, MOST))
    },
    onCompositionStart: begin,
    onCompositionEnd: (event: CompositionEvent<HTMLInputElement>) => {
      setDraft(event.currentTarget.value.slice(0, MOST))
      composingNow.current = false
      setComposing(false)
    },
    onPaste: (event: ClipboardEvent<HTMLInputElement>) =>
      taken(event, event.clipboardData.getData('text/plain')),
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter' && !composingNow.current) taken(event, event.currentTarget.value)
    },
  }
}
