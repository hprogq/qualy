import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { contentMark, contentOf, newKey, savedForm, type DraftContent } from './content.ts'
import {
  adopt,
  arrived,
  edit,
  isDirty,
  keepOver,
  opened,
  put,
  redo,
  rewrite,
  saved,
  undo,
  type DraftState,
  type SavedDraft,
} from './draft-state.ts'
import {
  forgetLocalDraft,
  keepLocalDraft,
  readLocalDrafts,
  type LocalDraft,
} from './local-draft.ts'

/** how long after the last edit this browser keeps them */
const KEEP_AFTER_MS = 800

export interface Draft extends DraftState {
  /** there is something here that the server does not have */
  readonly dirty: boolean
  /** `typing` names the place something is typed into, all of which is one step back */
  readonly edit: (
    change: (now: DraftContent) => Partial<DraftContent>,
    typing?: string | null,
  ) => void
  /** the same where it changes the source, which the editor then takes over */
  readonly rewrite: (change: (now: DraftContent) => Partial<DraftContent>) => void
  /** back and forth through what was done to the parameters and the examples */
  readonly undo: () => void
  readonly redo: () => void
  /** another content in place of this one, which can be undone in the source */
  readonly put: (content: DraftContent) => void
  /** leaves the ways to begin for the editor, with `source` in it */
  readonly begin: (source: string) => void
  /** the server's draft in place of what is here */
  readonly adopt: (from: SavedDraft) => void
  /** what a save of this page answered with */
  readonly saved: (answer: SavedDraft) => void
  readonly discard: () => void
  /** goes on with what is here over a draft that moved */
  readonly keepMine: () => void
  /** the newest edits an earlier visit or another tab left in this browser */
  readonly kept: LocalDraft | null
  readonly takeKept: () => void
  readonly dropKept: () => void
}

/**
 * The draft of one formula, as this page edits it. `formula` is what the
 * server has, whichever read brought it.
 */
export const useDraft = (
  formula: SavedDraft & { readonly id: string },
  onFollowed: (revision: number) => void,
): Draft => {
  const [state, setState] = useState(() => opened(formula))
  const [offered, setOffered] = useState<readonly LocalDraft[]>([])
  // this page among the tabs that may keep edits of the same formula
  const [keeper] = useState(newKey)
  const dirty = useMemo(() => isDirty(state), [state])

  const meet = useEffectEvent(() => {
    const met = arrived(state, formula)
    if (met.state !== state) setState(met.state)
    // the text changed under its reader without their doing: said once
    if (met.followed) onFollowed(formula.draftRevision)
  })
  useEffect(() => meet(), [formula.draftRevision])

  // edits kept by a visit that ended before they were saved, unless the
  // server has the very same by now
  const offer = useEffectEvent((rows: readonly LocalDraft[]) => {
    const here = contentMark(formula.draft)
    const worth = rows.filter(({ content }) => contentMark(content) !== here)
    for (const row of rows) {
      if (!worth.includes(row)) void forgetLocalDraft(formula.id, row.keptBy)
    }
    setOffered(worth)
  })
  useEffect(() => {
    let live = true
    void readLocalDrafts(formula.id).then((rows) => {
      if (live) offer(rows)
    })
    return () => {
      live = false
    }
  }, [formula.id])

  const keepNow = useEffectEvent(() => {
    // only what this page kept: another tab's unsaved edits stay kept
    if (!dirty) return void forgetLocalDraft(formula.id, keeper)
    void keepLocalDraft({
      functionId: formula.id,
      keptBy: keeper,
      keptAt: Date.now(),
      base: state.base,
      content: savedForm(state.content),
    })
  })
  useEffect(() => {
    const timer = setTimeout(() => keepNow(), KEEP_AFTER_MS)
    return () => clearTimeout(timer)
  }, [state])
  // At once when the window is put away, which may be the last chance, and on
  // the way out: leaving by a link of the page's hides no window.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') keepNow()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onHide)
      keepNow()
    }
  }, [])

  const kept = offered[0] ?? null
  return {
    ...state,
    dirty,
    edit: (change, typing = null) => setState((now) => edit(now, change(now.content), typing)),
    rewrite: (change) => setState((now) => rewrite(now, change(now.content))),
    undo: () => setState(undo),
    redo: () => setState(redo),
    put: (content) => setState((now) => put(now, content)),
    begin: (source) => setState((now) => rewrite(now, { source })),
    adopt: (from) => setState((now) => adopt(now, from)),
    saved: (answer) => setState((now) => saved(now, answer)),
    discard: () => setState((now) => adopt(now, formula)),
    keepMine: () => setState((now) => keepOver(now, formula)),
    kept,
    takeKept: () => {
      if (kept === null) return
      const sameBase =
        kept.base.revision === formula.draftRevision &&
        kept.base.mark === contentMark(formula.draft)
      setState((now) => put(now, contentOf(kept.content), kept.base, !sameBase))
      // the others that were on offer stay kept for another visit to choose
      setOffered([])
      // the taken row is this page's from here on
      void forgetLocalDraft(formula.id, kept.keptBy)
      void keepLocalDraft({ ...kept, keptBy: keeper, keptAt: Date.now() })
    },
    dropKept: () => {
      if (kept === null) return
      void forgetLocalDraft(formula.id, kept.keptBy)
      setOffered((rows) => rows.slice(1))
    },
  }
}
