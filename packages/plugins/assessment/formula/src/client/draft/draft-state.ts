import { begun, changedTo, redone, undone, type Steps } from '@qualy/ui/undo-steps'
import {
  contentMark,
  contentOf,
  isBlank,
  savedForm,
  type DraftContent,
  type SavedContent,
} from './content.ts'

// The draft in the editor and the one the server has, held against each other.
//
// Every save names the revision it was made on, so the editor always knows
// which one that is and what it held. It follows the server only while it has
// nothing of its own to lose.

/** a revision of the draft as the server has it */
export interface SavedDraft {
  readonly draftRevision: number
  readonly draft: SavedContent
}

/** what is written in tables: a change of the one mostly is one of the other */
type Tables = Pick<DraftContent, 'parameters' | 'examples'>

export interface DraftState {
  readonly content: DraftContent
  /** the way back through what was done to the tables; the source has its own, in the editor */
  readonly steps: Steps<Tables>
  /** the revision the content was made on, and the mark of what that held */
  readonly base: { readonly revision: number; readonly mark: string }
  /** goes up when the source is replaced by anything but typing */
  readonly seed: number
  /** somebody saved over the base while there were edits here */
  readonly moved: boolean
  /** its author has begun; until then an empty formula shows how one can */
  readonly begun: boolean
}

const baseOf = ({ draftRevision, draft }: SavedDraft): DraftState['base'] => ({
  revision: draftRevision,
  mark: contentMark(draft),
})

const tablesOf = ({ parameters, examples }: DraftContent): Tables => ({ parameters, examples })

const adopted = (saved: SavedDraft, before: Pick<DraftState, 'seed' | 'begun'>): DraftState => {
  const content = contentOf(saved.draft, `r${String(saved.draftRevision)}`)
  return {
    content,
    steps: begun(tablesOf(content)),
    base: baseOf(saved),
    seed: before.seed + 1,
    moved: false,
    begun: before.begun || !isBlank(saved.draft.source),
  }
}

export const opened = (saved: SavedDraft): DraftState => adopted(saved, { seed: 0, begun: false })

/** takes the server's draft for the editor's, and lets go of what was here */
export const adopt = (state: DraftState, saved: SavedDraft): DraftState => adopted(saved, state)

export const isDirty = ({ content, base }: DraftState): boolean =>
  contentMark(savedForm(content)) !== base.mark

/** `typing`: the place it is typed into; the next letter in the same one is the same step back */
export const edit = (
  state: DraftState,
  change: Partial<DraftContent>,
  typing: string | null = null,
): DraftState => {
  const content = { ...state.content, ...change }
  const still =
    content.parameters === state.content.parameters && content.examples === state.content.examples
  return {
    ...state,
    content,
    steps: still ? state.steps : changedTo(state.steps, tablesOf(content), typing),
  }
}

/** the same where the source is changed by anything but typing in the editor */
export const rewrite = (state: DraftState, change: Partial<DraftContent>): DraftState => ({
  ...edit(state, change),
  seed: state.seed + 1,
  begun: true,
})

const stepped = (state: DraftState, steps: Steps<Tables>): DraftState =>
  steps === state.steps ? state : { ...state, steps, content: { ...state.content, ...steps.now } }

/** one step back through what was done to the tables */
export const undo = (state: DraftState): DraftState => stepped(state, undone(state.steps))
export const redo = (state: DraftState): DraftState => stepped(state, redone(state.steps))

/** another content put in whole, as one step that can be undone in the source */
export const put = (
  state: DraftState,
  content: DraftContent,
  base: DraftState['base'] = state.base,
  moved = state.moved,
): DraftState => ({ ...rewrite(state, content), base, moved })

/** this page's own save: what is on screen is the draft now, however it was typed on since */
export const saved = (state: DraftState, answer: SavedDraft): DraftState => ({
  ...state,
  base: baseOf(answer),
  moved: false,
})

/** goes on with what is here, over the draft as it now stands */
export const keepOver = (state: DraftState, latest: SavedDraft): DraftState => saved(state, latest)

/**
 * A revision this page did not make. It is followed while nothing here is
 * unsaved, and while what is here is what it holds; otherwise the choice is
 * the author's, and nothing moves.
 */
export const arrived = (
  state: DraftState,
  latest: SavedDraft,
): { readonly state: DraftState; readonly followed: boolean } => {
  if (latest.draftRevision === state.base.revision) return { state, followed: false }
  if (contentMark(savedForm(state.content)) === contentMark(latest.draft)) {
    return { state: saved(state, latest), followed: false }
  }
  return isDirty(state)
    ? { state: { ...state, moved: true }, followed: false }
    : { state: adopt(state, latest), followed: true }
}
