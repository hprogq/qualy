import { Effect, Stream } from 'effect'
import type { Text } from '@qualy/text'
import type { NamespacedId } from '@qualy/ui-contract'
import type { AbilityCatalog, AbilityTool, Step } from '../capability.ts'
import type { Message } from './db.ts'
import { isReply } from './log.ts'
import { unfinished } from './unfinished.ts'

// What can be followed of a turn while it runs (docs/architecture/assistant.md, 5).
//
// Three things: the words of the reply its model is writing, the call it is
// writing, and the call that runs. A call is written long before it runs and
// takes much longer than that: what it will do is known from its first piece,
// and what is in it from the next ones.
//
// All of it is kept in this process only, and nothing is done with it. What
// counts is the reply that is written down once it is whole and the gateway
// has let it through. Whoever follows a turn is woken when there is more, and
// reads from here how far it has come.

/** what a turn is at, in the words of the ability it belongs to */
export interface Doing {
  /** the kind of thing it is about */
  readonly type: string | null
  readonly step: Pick<Step, 'doing' | 'object' | 'by'>
  /** of several things the ones there are already, the last of them still being written */
  readonly names: readonly string[]
  /** as much as there is of a text it writes, such as source */
  readonly text: string | null
  /** nothing more is to be written: it is being worked out, or looked up */
  readonly written: boolean
  /** what its card will be headed by, for a change, and who draws its contents */
  readonly operation?:
    | { readonly label: Text; readonly component: NamespacedId | undefined }
    | undefined
}

/** of a list that is only shown as it grows, more than this is nobody's to follow */
const NAMES = 50

/** the words for a call that is still being written; none where its tool has none, or breaks over what is there */
export const formingOf = (definition: AbilityTool, given: string): Doing | undefined => {
  if (!definition.forming) return undefined
  try {
    const { doing, object, by, names = [], text } = definition.forming(unfinished(given) ?? {})
    return {
      type: definition.object ?? null,
      step: { doing, object, by },
      names: names.filter((one) => typeof one === 'string' && one.trim() !== '').slice(0, NAMES),
      text: typeof text === 'string' && text !== '' ? text : null,
      written: false,
    }
  } catch {
    return undefined
  }
}

interface Now {
  /** how many replies the turn had before the one that is being written */
  replies: number
  /** what the request was made with, for whoever keeps a part of its answer */
  uses: readonly { readonly code: string; readonly allowed: boolean }[]
  text: string
  /** the call that was begun last */
  call: { readonly id: string; readonly name: string; given: string } | undefined
}
export interface Running {
  readonly type: string | null
  readonly step: Step
}

export const makeAlong = (
  catalog: Pick<AbilityCatalog, 'tools' | 'abilities'>,
  /** the words for the tools the platform brings itself, where a reader is to know of them */
  own: Readonly<Record<string, Text>>,
) => {
  const writing = new Map<string, Now>()
  const running = new Map<string, Running & Pick<Doing, 'names' | 'text' | 'operation'>>()
  /** how often something of a turn was written down */
  const kept = new Map<string, number>()
  const followers = new Map<string, Set<() => void>>()
  /** wakes whoever follows it; what there is to be told they look for themselves */
  const stir = (turnId: string) => {
    for (const wake of followers.get(turnId) ?? []) wake()
  }

  /** hands a reply on as it comes, and notes what there is of it */
  const hear =
    (turnId: string, replies: number, uses: Now['uses']) =>
    <A extends { readonly type: string }, E, R>(reply: Stream.Stream<A, E, R>) =>
      Stream.tap(reply, (part) =>
        Effect.sync(() => {
          const now = writing.get(turnId) ?? { replies, uses, text: '', call: undefined }
          if (part.type === 'text-delta' && 'delta' in part) now.text += String(part.delta)
          else if (part.type === 'tool-params-start' && 'id' in part && 'name' in part)
            now.call = { id: String(part.id), name: String(part.name), given: '' }
          else if (part.type === 'tool-params-delta' && 'id' in part && 'delta' in part) {
            if (now.call?.id !== part.id) return
            now.call = { ...now.call!, given: now.call!.given + String(part.delta) }
          } else return
          writing.set(turnId, now)
          stir(turnId)
        }),
      )

  /** a call has been written and runs from now on */
  const run = (turnId: string, definition: AbilityTool, params: unknown, step: Step) => {
    const formed = definition.forming && formingOf(definition, JSON.stringify(params ?? {}))
    running.set(turnId, {
      type: definition.object ?? null,
      step,
      names: formed?.names ?? [],
      text: formed?.text ?? null,
      operation: operationOf(definition),
    })
    stir(turnId)
  }

  /** a file is being read, which is no ability's to tell of */
  const look = (turnId: string, doing: Text, by: string | undefined) => {
    running.set(turnId, { type: null, step: { doing, label: doing, by }, names: [], text: null })
    stir(turnId)
  }

  /** the words that are not among the replies yet */
  const words = (
    turnId: string,
    rows: readonly Pick<Message, 'turnId' | 'role' | 'artifact'>[],
  ): string | null => {
    const now = writing.get(turnId)
    const text = now?.text.trim() ?? ''
    const kept = rows.filter((row) => row.turnId === turnId && isReply(row)).length
    return now === undefined || text === '' || kept > now.replies ? null : text
  }

  /** the change a call of this tool is, in the words of the terms */
  const operationOf = (definition: AbilityTool): Doing['operation'] => {
    if (definition.kind !== 'operation') return undefined
    const { component, operation, ability } = definition
    const label = catalog.abilities.get(ability)?.operations[operation]?.label
    return label && { label, component }
  }

  const doing = (turnId: string): Doing | undefined => {
    const now = running.get(turnId)
    if (now) return { ...now, written: true }
    const call = writing.get(turnId)?.call
    if (!call) return undefined
    const said = Object.hasOwn(own, call.name) ? own[call.name] : undefined
    if (said) return { type: null, step: { doing: said }, names: [], text: null, written: false }
    const definition = catalog.tools.get(call.name)?.definition
    const formed = definition && formingOf(definition, call.given)
    return formed && { ...formed, operation: operationOf(definition) }
  }

  return {
    hear,
    run,
    look,
    words,
    doing,
    /** the call that runs, for a line that says it was stopped */
    ranInto: (turnId: string): Running | undefined => running.get(turnId),
    /** what the reply that is being written was asked for with */
    usesOf: (turnId: string): Now['uses'] => writing.get(turnId)?.uses ?? [],
    /** something of it is in the conversation now, for everybody who reads that */
    wroteDown: (turnId: string) => {
      kept.set(turnId, (kept.get(turnId) ?? 0) + 1)
      stir(turnId)
    },
    keptOf: (turnId: string): number => kept.get(turnId) ?? 0,
    /** its calls have run, and what came of them is in the conversation */
    ran: (turnId: string) => {
      if (running.delete(turnId)) stir(turnId)
    },
    /** the reply is in the conversation by now, or never will be */
    wrote: (turnId: string) => {
      if (writing.delete(turnId)) stir(turnId)
    },
    /** calls back whenever there is something new about it, until the answer is called */
    follow: (turnId: string, wake: () => void) => {
      const all = followers.get(turnId) ?? new Set()
      followers.set(turnId, all.add(wake))
      return () => {
        all.delete(wake)
        if (all.size === 0) followers.delete(turnId)
      }
    },
    forget: (turnId: string) => {
      writing.delete(turnId)
      running.delete(turnId)
      stir(turnId)
      kept.delete(turnId)
    },
  }
}
export type Along = ReturnType<typeof makeAlong>
