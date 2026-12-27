import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supportedLocales, type SupportedLocale } from '@qualy/i18n-contract'
import { toast } from '@qualy/ui/toast'
import { useApi, useLeaveGuard, useManifestRefresh, useRunApi } from '@qualy/web-runtime'
import type { TermView } from '../api.ts'
import { settingsApi } from './api.ts'
import { TERMINOLOGY_KEY } from './terminology-key.ts'
import * as m from '#messages'

type Words = Readonly<Partial<Record<SupportedLocale, string>>>
type Drafts = Readonly<Record<string, Words>>

/** the word a term has in a language, as it is written in its field: nothing where it keeps the product's */
export const chosenWord = (term: TermView, locale: SupportedLocale): string =>
  term.override[locale] ?? ''

const tagOf = (error: unknown): string =>
  typeof error === 'object' && error !== null && '_tag' in error ? String(error._tag) : ''

/**
 * Words that are written and not saved yet, over all the terms at once: one
 * bar saves them, a term after another, each under the version it was read at.
 */
export const useTermDrafts = (terms: readonly TermView[]) => {
  const api = useApi(settingsApi)
  const run = useRunApi()
  const queryClient = useQueryClient()
  const refreshManifest = useManifestRefresh()
  const [drafts, setDrafts] = useState<Drafts>({})
  const [saving, setSaving] = useState(false)
  const wordOf = (term: TermView, locale: SupportedLocale): string =>
    drafts[term.id]?.[locale] ?? chosenWord(term, locale)
  const isMoved = (term: TermView, locale: SupportedLocale): boolean =>
    wordOf(term, locale).trim() !== chosenWord(term, locale)
  const moved = terms.filter((term) => supportedLocales.some((locale) => isMoved(term, locale)))
  const count = moved.reduce(
    (sum, term) => sum + supportedLocales.filter((locale) => isMoved(term, locale)).length,
    0,
  )
  const drop = () => setDrafts({})
  const save = async (): Promise<boolean> => {
    if (saving) return false
    setSaving(true)
    let problem: string | null = null
    const kept = new Set<string>()
    for (const term of moved) {
      const [namespace, name] = term.id.split('/') as [string, string]
      try {
        await run(
          api.settings.putTerm({
            params: { namespace, name },
            payload: {
              version: term.version,
              override: Object.fromEntries(
                supportedLocales.map((locale) => [locale, wordOf(term, locale).trim()]),
              ),
            },
          }),
        )
        kept.add(term.id)
      } catch (error) {
        switch (tagOf(error)) {
          case 'SETTING_VERSION_CONFLICT':
            problem = m.error_versionConflict({ term: term.label })
            break
          case 'SETTING_VALUE_INVALID':
            problem = m.error_valueInvalid({ term: term.label })
            break
          case 'SETTING_NOT_FOUND':
            problem = m.error_notFound({ term: term.label })
            break
          default:
            // whatever stands in the way of every request is said by the runtime
            problem = ''
        }
        break
      }
    }
    // what was saved is no draft any more; the rest stays as it was written
    setDrafts((now) => Object.fromEntries(Object.entries(now).filter(([id]) => !kept.has(id))))
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: TERMINOLOGY_KEY }),
      queryClient.invalidateQueries({ queryKey: ['audit'] }),
      // the words every other page reads come with the manifest
      kept.size > 0 ? refreshManifest() : undefined,
    ])
    setSaving(false)
    if (problem !== null) {
      if (problem !== '') toast.error(problem)
      return false
    }
    toast.success(m.terminology_saved())
    return true
  }
  useLeaveGuard({ when: count > 0, onSave: save })
  return {
    wordOf,
    isMoved,
    count,
    saving,
    drop,
    save,
    write: (term: TermView, locale: SupportedLocale, word: string) =>
      setDrafts((now) => ({ ...now, [term.id]: { ...now[term.id], [locale]: word } })),
    /** back to the product's own words, in every language */
    reset: (term: TermView) =>
      setDrafts((now) => ({
        ...now,
        [term.id]: Object.fromEntries(supportedLocales.map((locale) => [locale, ''])),
      })),
  }
}

export type TermDrafts = ReturnType<typeof useTermDrafts>
