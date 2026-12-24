import { useCallback, useMemo, useRef, useState } from 'react'

import type { QuestionProposal } from '../../surfaces.ts'
import type { ItemDto } from '../entry/model.ts'
import { draftOf, withMintedIds } from './editor/draft/reading.ts'
import type { Draft } from './editor/draft/shape.ts'
import type { ItemOptions } from './options.ts'

// What has been typed into the round's questions and not saved yet, kept for
// as long as the page is open.
//
// Going from one question to the next is the ordinary way to work here, so
// it never asks what to do with a change: the change stays with its question
// and is there when the reader comes back. What the page does ask about is
// being left altogether, and it knows from here how much would be lost.
//
// The compositions themselves are written on every keystroke and nothing
// draws them but the form they belong to, so they are held without a render.
// What the list shows of them - that a question has changes, and the name
// typed so far - is state, and moves only when that does.

/** a question as it is being composed */
export interface Composition {
  readonly draft: Draft
  /** the saved question the draft was taken from; null until it is saved once */
  readonly base: ItemDto | null
  /**
   * What a question never saved opened as, which is what tells something
   * written from a blank page; null once it is saved.
   */
  readonly opening: Draft | null
  /** a change somebody proposes that it was filled in from, and as it was then */
  readonly proposed?: { readonly by: QuestionProposal; readonly draft: Draft } | undefined
}

/** what reading a saved question needs of the round it is in */
export interface Known {
  readonly groups: readonly { id: string }[]
  readonly options: ItemOptions
}

/**
 * A composition once `sent` has been saved.
 *
 * It becomes what was saved, in the server's own words: determinations it
 * minted ids for, values it normalised. Left as written, the next save would
 * mint those determinations afresh and the form would go on calling a saved
 * question unsaved. What was typed while the save was out stays as typed -
 * but the ids it minted are taken on even then, or the next save would
 * replace the determinations it just created with new ones.
 */
export const settled = (
  was: Composition,
  saved: ItemDto,
  sent: Draft,
  { groups, options }: Known,
): Composition => ({
  base: saved,
  opening: null,
  draft:
    was.draft === sent
      ? draftOf(saved, groups, options)
      : withMintedIds(was.draft, sent, saved.currentRevision?.scoringConfig),
})

/** what the list says of a question with changes */
export interface UnsavedQuestion {
  readonly title: string
  /** the section it is being composed into */
  readonly groupId: string
}

export interface Compositions {
  /** the questions with changes, by the key they are kept under */
  readonly unsaved: ReadonlyMap<string, UnsavedQuestion>
  /** the composition as it was left */
  readonly resume: (key: string) => Composition | undefined
  readonly hold: (key: string, composition: Composition) => void
  /** let go */
  readonly drop: (key: string) => void
  /** saved: what was typed since the save left is kept, under the question it is now */
  readonly settle: (key: string, saved: ItemDto, sent: Draft, known: Known) => void
}

/** the key of a saved question */
export const itemKey = (itemId: string) => `item:${itemId}`

/** how a question with no id yet is spelled, in the address and as a key */
export const DRAFT = 'draft:'
export const draftKey = (localId: string) => `${DRAFT}${localId}`

export const useCompositions = (): Compositions => {
  const kept = useRef(new Map<string, Composition>())
  const [unsaved, setUnsaved] = useState<ReadonlyMap<string, UnsavedQuestion>>(() => new Map())
  const resume = useCallback((key: string) => kept.current.get(key), [])
  const hold = useCallback((key: string, composition: Composition) => {
    kept.current.set(key, composition)
    const { title, scoreGroupId: groupId } = composition.draft
    setUnsaved((was) => {
      const said = was.get(key)
      return said !== undefined && said.title === title && said.groupId === groupId
        ? was
        : new Map(was).set(key, { title, groupId })
    })
  }, [])
  const drop = useCallback((key: string) => {
    kept.current.delete(key)
    setUnsaved((was) => {
      if (!was.has(key)) return was
      const next = new Map(was)
      next.delete(key)
      return next
    })
  }, [])
  const settle = useCallback(
    (key: string, saved: ItemDto, sent: Draft, known: Known) => {
      const held = kept.current.get(key)
      drop(key)
      if (held !== undefined && held.draft !== sent) {
        hold(itemKey(saved.id), settled(held, saved, sent, known))
      }
    },
    [hold, drop],
  )
  return useMemo(
    () => ({ unsaved, resume, hold, drop, settle }),
    [unsaved, resume, hold, drop, settle],
  )
}
