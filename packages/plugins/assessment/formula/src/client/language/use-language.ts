import { useEffect, useState } from 'react'
import { useHydrating } from '@qualy/ui/use-hydrating'
import { formulaLanguage, type FormulaLanguageClient } from './index.ts'

/** the page's half of a formula's language, which arrives when a formula is opened */
export type LanguageState = {
  /** which language it is, as the formula names it */
  readonly id: string
} & (
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly client: FormulaLanguageClient }
  /** no plugin of this release brings it */
  | { readonly state: 'missing' }
  /** its files could not be loaded */
  | { readonly state: 'unavailable'; readonly retry: () => void }
)

const loaded = new Map<string, FormulaLanguageClient>()

export const useFormulaLanguage = (id: string): LanguageState => {
  const entry = formulaLanguage(id)
  const hydrating = useHydrating()
  const [attempt, setAttempt] = useState(0)
  // which language and which attempt it is about, so that neither speaks for another
  const [answer, setAnswer] = useState<{ of: string; client: FormulaLanguageClient | null }>()
  const asked = `${id}/${String(attempt)}`
  const client = loaded.get(id)
  useEffect(() => {
    if (entry === undefined || loaded.has(id)) return
    let live = true
    entry.load().then(
      (arrived) => {
        loaded.set(id, arrived)
        if (live) setAnswer({ of: asked, client: arrived })
      },
      () => {
        if (live) setAnswer({ of: asked, client: null })
      },
    )
    return () => {
      live = false
    }
  }, [entry, id, asked])

  // a server has none of them: they come with the page's own scripts
  if (entry === undefined) return { id, state: hydrating ? 'loading' : 'missing' }
  if (client !== undefined) return { id, state: 'ready', client }
  if (answer?.of !== asked || answer.client !== null) return { id, state: 'loading' }
  return { id, state: 'unavailable', retry: () => setAttempt((count) => count + 1) }
}

export const languageClient = (language: LanguageState): FormulaLanguageClient | null =>
  language.state === 'ready' ? language.client : null
