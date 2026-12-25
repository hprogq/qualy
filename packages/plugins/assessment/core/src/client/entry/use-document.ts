import { useEffect, useState } from 'react'

export type DocumentState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed' }
  /** where the bytes stand in this page, for a frame to be pointed at */
  | { readonly kind: 'ready'; readonly url: string }

/**
 * A document's bytes, fetched and handed to a frame as a blob of a type this
 * page chose.
 *
 * They are still served as a download - that rule is what keeps html and svg
 * from running - so a page that shows one reads it itself. Only types the
 * browser renders inertly are ever shown this way (LOOKS_LIKE_A_DOCUMENT).
 * One failed read is authorized and made once more; another stays failed.
 */
export const useDocument = ({
  href,
  mime,
  renew,
  wanted = true,
}: {
  href: string
  mime: string
  renew: () => Promise<string | null>
  /** not before it is asked for: a page of documents reads the ones in sight */
  wanted?: boolean
}): DocumentState => {
  const [state, setState] = useState<DocumentState>({ kind: 'loading' })
  // Renewal changes the descriptor in the parent. It must not reset this
  // load's retry budget by starting another effect from the new URL.
  const [initialHref] = useState(href)
  useEffect(() => {
    if (!wanted) return
    const controller = new AbortController()
    let made: string | null = null
    const load = async () => {
      let current = initialHref
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const response = await fetch(current, { signal: controller.signal })
          if (!response.ok) {
            await response.body?.cancel()
            throw new Error('attachment read failed')
          }
          const bytes = await response.arrayBuffer()
          if (controller.signal.aborted) return
          made = URL.createObjectURL(new Blob([bytes], { type: mime }))
          setState({ kind: 'ready', url: made })
          return
        } catch {
          if (controller.signal.aborted) return
          if (attempt === 0) {
            let fresh: string | null = null
            try {
              fresh = await renew()
            } catch {
              /* API failure is handled by the runtime */
            }
            if (controller.signal.aborted) return
            if (fresh !== null) {
              current = fresh
              continue
            }
          }
          setState({ kind: 'failed' })
          return
        }
      }
    }
    void load()
    return () => {
      controller.abort()
      if (made !== null) URL.revokeObjectURL(made)
    }
  }, [initialHref, mime, renew, wanted])
  return state
}
