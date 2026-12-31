import { createContext, use, type RefObject } from 'react'
import type { NamespacedId } from '@qualy/ui-contract'
import type { Here } from '../view.ts'
import type { Hearing } from './hearing.ts'
import type { useChanges } from './use-changes.ts'
import type { Draft } from './use-draft.ts'
import type { Quiz } from './use-quiz.ts'
import type { Thread } from './use-thread.ts'

// The conversation in the panel: what was said, what waits, what is being
// written, and all that can be done about it.
//
// It is kept apart from what shows it. In a hand the panel is put away and
// comes up again, and is drawn anew each time; and while it is away, its key
// still says how things stand.

/** what is looked at in the panel; everything but the conversation leads back to it */
export type Look = 'talk' | 'history' | 'work' | 'info'

/** what was sent and has not been seen to arrive yet */
export interface Outbox {
  readonly revision: number
  readonly text: string
  readonly files?: readonly { readonly name: string; readonly icon: string | null }[]
  readonly on?: readonly { readonly icon: string; readonly name: string }[]
  readonly pairs?: readonly { readonly question: string; readonly answer: string }[]
}

export interface Talk {
  /** in a hand, where the panel lies over the page and is put away to see it */
  readonly phone: boolean
  readonly open: boolean
  readonly look: Look
  readonly turnTo: (look: Look) => void
  /** the conversation; empty for one that nobody has begun */
  readonly id: string
  readonly thread: Thread | undefined
  /** what is heard of a turn that runs in it */
  readonly hearing: Hearing
  /** it could not be read */
  readonly lost: boolean
  readonly reload: () => void
  readonly here: Here | undefined
  /** what a message goes along with: the open page, unless the reader left it out */
  readonly about: Here['about']
  readonly leaveOut: () => void
  readonly draft: Draft
  readonly quiz: Quiz
  /** the input takes the answer to a question rather than a message */
  readonly asking: boolean
  readonly questions: number
  readonly answerNow: () => void
  readonly skip: () => void
  readonly input: RefObject<HTMLTextAreaElement | null>
  readonly outbox: Outbox | null
  /** the assistant is at work, or is about to be */
  readonly processing: boolean
  readonly locked: boolean
  readonly valid: boolean
  readonly submit: () => void
  /** none while there is nothing to stop yet, or it is being stopped */
  readonly stop: (() => void) | undefined
  readonly again: (() => void) | undefined
  readonly begin: (ask: Here['asks'][number]) => void
  /** what of the product can go along with a message */
  readonly materials: readonly {
    readonly id: NamespacedId
    readonly icon: string
    readonly label: string
  }[]
  /** opens the window it is chosen in; `ask` is what choosing begins, where it does */
  readonly choose: (from: NamespacedId, ask?: Here['asks'][number]) => void
  readonly permit: (decision: 'allow' | 'decline') => void
  readonly permitting: boolean
  readonly changes: ReturnType<typeof useChanges>
  readonly full: boolean
  readonly carry: (() => void) | undefined
  /** goes to another conversation, or to a new one */
  readonly switchTo: (id: string) => void
  readonly rename: (input: { id: string; revision: number; title: string }) => void
  readonly erase: (id: string, done?: () => void) => void
  readonly erasing: boolean
  readonly iconOf: (type: string) => string
}

/** the conversation of the panel around this; its provider runs it (TalkProvider) */
export const Talking = createContext<Talk | null>(null)
export const useTalk = (): Talk => {
  const talk = use(Talking)
  if (talk === null) throw new Error('there is no conversation around this')
  return talk
}
