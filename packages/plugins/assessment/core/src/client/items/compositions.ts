import { useCallback, useMemo, useRef, useState } from 'react'

import type { HeldPart, QuestionProposal } from '../../surfaces.ts'
import type { ItemDto } from '../entry/model.ts'
import { draftOf, sinceSaved } from './editor/draft/reading.ts'
import type { Draft } from './editor/draft/shape.ts'
import type { ItemOptions } from './options.ts'
import { itemKey, type UnsavedQuestion } from './question-keys.ts'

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
  /** what other plugins keep of it that was changed, by the name of each; left out where nothing was */
  readonly parts?: HeldParts | undefined
  /** a change somebody proposes that it was filled in from, and as it was then */
  readonly proposed?:
    | {
        readonly by: QuestionProposal
        readonly draft: Draft
        readonly parts?: HeldParts | undefined
      }
    | undefined
}

export type HeldParts = Readonly<Record<string, HeldPart>>

/** what was sent of a question with its save */
export interface Sent {
  readonly draft: Draft
  readonly parts?: HeldParts | undefined
}

/** what is left of what was held once some of it was saved: what was changed since */
export const partsSince = (held: HeldParts | undefined, sent: HeldParts | undefined) => {
  const left = Object.entries(held ?? {}).filter(([key, part]) => sent?.[key] !== part)
  return left.length === 0 ? undefined : Object.fromEntries(left)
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
  sent: Sent,
  { groups, options }: Known,
): Composition => ({
  base: saved,
  opening: null,
  draft:
    was.draft === sent.draft
      ? draftOf(saved, groups, options)
      : sinceSaved(was.draft, sent.draft, saved.currentRevision?.scoringConfig),
  parts: partsSince(was.parts, sent.parts),
})

export interface Compositions {
  /** the questions with changes, by the key they are kept under */
  readonly unsaved: ReadonlyMap<string, UnsavedQuestion>
  /** the composition as it was left */
  readonly resume: (key: string) => Composition | undefined
  readonly hold: (key: string, composition: Composition) => void
  /** let go */
  readonly drop: (key: string) => void
  /** saved: what was typed since the save left is kept, under the question it is now */
  readonly settle: (key: string, saved: ItemDto, sent: Sent, known: Known) => void
}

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
    (key: string, saved: ItemDto, sent: Sent, known: Known) => {
      const held = kept.current.get(key)
      drop(key)
      if (
        held !== undefined &&
        (held.draft !== sent.draft || partsSince(held.parts, sent.parts) !== undefined)
      ) {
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
