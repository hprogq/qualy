import { DRAFTS, DRAFTS_BY_FUNCTION, inStores } from './local-store.ts'
import type { SavedContent } from './content.ts'
import type { DraftState } from './draft-state.ts'

// Unsaved edits to a formula, kept in this browser.
//
// Not a save: nothing here reaches the server, and the server's draft stays
// the only one anyone else sees. It is what stands between a person and the
// half hour of edits a closed tab, a crashed browser or an in-app link would
// otherwise take with it. One row per formula and page, replaced whole - a
// draft has no history worth keeping locally, only its latest state. Two
// tabs on one formula each keep their own row, and a page lets go only of
// the row it kept itself.

export interface LocalDraft {
  readonly functionId: string
  /** the page that kept it */
  readonly keptBy: string
  /** when the edits were last kept, epoch milliseconds */
  readonly keptAt: number
  /**
   * What the edits were made on. A revision number repeats once a database is
   * put back from a copy, so what the revision held goes with it.
   */
  readonly base: DraftState['base']
  readonly content: SavedContent
}

/** every page's kept edits to one formula, the newest first */
export const readLocalDrafts = (functionId: string): Promise<readonly LocalDraft[]> =>
  inStores(
    [DRAFTS],
    'readonly',
    (open) => {
      const request = open(DRAFTS).index(DRAFTS_BY_FUNCTION).getAll(IDBKeyRange.only(functionId))
      return () =>
        ((request.result ?? []) as LocalDraft[]).sort((one, other) => other.keptAt - one.keptAt)
    },
    [] as readonly LocalDraft[],
  )

export const keepLocalDraft = (draft: LocalDraft): Promise<void> =>
  inStores(
    [DRAFTS],
    'readwrite',
    (open) => {
      open(DRAFTS).put(draft)
    },
    undefined,
  )

/** lets go of the edits one page kept; another tab's unsaved work stays */
export const forgetLocalDraft = (functionId: string, keptBy: string): Promise<void> =>
  inStores(
    [DRAFTS],
    'readwrite',
    (open) => {
      open(DRAFTS).delete([functionId, keptBy])
    },
    undefined,
  )
