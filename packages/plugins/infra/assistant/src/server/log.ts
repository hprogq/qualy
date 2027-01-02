import { Schema as S } from 'effect'
import { Prompt } from 'effect/ai'
import type { Step } from '../capability.ts'
import { Place } from '../view.ts'
import { statusFor, toldOf, type ChangeRow } from './changes.ts'
import type { Message } from './db.ts'
import { Reference } from './work.ts'

// A conversation as it is kept: rows that are only ever added.
//
// Each holds messages as a model reads them. What a reader sees of it, or
// what the platform has to know again later, lies beside them in `artifact`:
//
//   user       what was typed, when something was sent along with it
//   assistant  nothing for a reply of the model's, or the pages that it leads
//              to. Otherwise that it was cut off, or the platform put it there:
//              a reply held until its reader allows an ability, one step that
//              was stopped, or something said in the model's place
//   tool       how a call came out, or a change
//
// A change is the one thing whose row says something new later on, and it
// says that beside the message, never in it (changes.ts).

export const decode = S.decodeUnknownSync(Prompt.Prompt)
export const encode = S.encodeSync(Prompt.Prompt)

/** where somebody was when they wrote, as it was called then */
const Page = S.Struct({
  id: S.String,
  /** what its address was filled in with, for one like it that is offered */
  params: S.Record(S.String, S.String),
  /** what the page itself is called, and its drawing */
  title: S.optional(S.String),
  icon: S.optional(S.String),
  /** the part of it that was open, as it is called on the screen */
  view: S.optional(S.String),
  /** the one thing it is about */
  object: S.optional(Reference),
  /** or one that is not there yet, which a change of this conversation would make */
  proposed: S.optional(S.Struct({ type: S.String, name: S.String, change: S.Int })),
  /** what it is a part of */
  within: S.optional(S.Struct({ ...Place.fields, name: S.optional(S.String) })),
})
export type Page = typeof Page.Type
/** a text of the product's that went along with a message, by what it was called there */
const Brought = S.Struct({
  name: S.String,
  cite: S.String,
  icon: S.String,
  object: S.optional(Reference),
  /** as what it was chosen, and in which window */
  from: S.optional(S.String),
  id: S.optional(S.String),
})
/** a file of theirs that went along, by what is told of it on the screen */
export const SentFile = S.Struct({
  file: S.Int,
  name: S.String,
  size: S.Number,
  attachmentId: S.String,
  unit: S.Literals(['page', 'part']),
  total: S.Int,
  /** how much of it a model has with the message: all there is to read, or the picture that it is */
  given: S.NullOr(S.Literals(['whole', 'picture'])),
})
export type SentFile = typeof SentFile.Type
/** what a person wrote, and what came with it */
export const Said = S.Struct({
  text: S.String,
  /** files by their names, and what of the product went along like one */
  attachments: S.optional(S.Array(S.Union([S.String, SentFile, Brought]))),
  page: S.optional(Page),
  references: S.optional(S.Array(Reference)),
  /** the zone of the clock they read */
  zone: S.optional(S.String),
})
export type Said = typeof Said.Type
const isSaid = S.is(Said)

/** a reply that asks for an ability its reader has not allowed yet */
export const Gate = S.Struct({
  gate: S.Literal(true),
  requiresCapability: S.String,
  conditions: S.String,
  name: S.String,
  decision: S.optional(S.Literals(['allow', 'decline', 'skipped', 'unavailable'])),
})
export type Gate = typeof Gate.Type
const isGate = S.is(Gate)

/**
 * A reply of which only this much was written. Its reader had it on the screen
 * when it was stopped or broken off, so it stays there; a model reads it as
 * what it had said by then.
 */
export const CUT = { cut: true } as const

/** the step that was under way when somebody stopped it, in the words it had then */
export interface Stopped {
  readonly type: string | null
  readonly step: Step
}

/** a page a reply leads to, with what it needs to be opened and the one thing to open there */
const Link = S.Struct({
  page: S.String,
  params: S.Record(S.String, S.String),
  object: S.optional(Place),
})
export type Link = typeof Link.Type
/** by the address each was written with */
const Linked = S.Struct({ links: S.Record(S.String, Link) })
const isLinked = S.is(Linked)

/**
 * How a call of an ability's tool came out. `corrected` never got to run: what
 * was sent was wrong, and the model puts it right in its next step.
 */
export type Came = 'done' | 'refused' | 'unchanged' | 'too-large' | 'unavailable' | 'corrected'

type Kept = Pick<Message, 'artifact'>
export const gateOf = ({ artifact }: Kept): Gate | undefined =>
  isGate(artifact) ? artifact : undefined
export const isCut = ({ artifact }: Kept): boolean => artifact?.['cut'] === true
export const stoppedOf = ({ artifact }: Kept): Stopped | undefined =>
  artifact?.['stopped'] as Stopped | undefined
const NO_LINKS: Readonly<Record<string, Link>> = {}
export const linksOf = ({ artifact }: Kept): Readonly<Record<string, Link>> =>
  isLinked(artifact) ? artifact.links : NO_LINKS
/** the number a reply shows what was found under */
export const cardNumberOf = ({ artifact }: Kept): number | undefined => {
  const card = artifact?.['card']
  return typeof card === 'number' ? card : undefined
}
export const cameOf = ({ artifact }: Kept): Came | undefined =>
  artifact?.['came'] as Came | undefined

/** what somebody wrote, without what was sent along with it */
export const saidOf = ({ parts, artifact }: Pick<Message, 'parts' | 'artifact'>): Said => {
  if (isSaid(artifact)) return artifact
  const [message] = decode(parts).content
  const [first] = message?.role === 'user' ? message.content : []
  return { text: first?.type === 'text' ? first.text : '' }
}

/** the zone whoever wrote last reads the clock in, where their browser said so */
export const zoneIn = (rows: readonly Pick<Message, 'role' | 'parts' | 'artifact'>[]): string => {
  const last = rows.findLast(({ role }) => role === 'user')
  return (last && saidOf(last).zone) ?? 'UTC'
}

/** the words somebody began with, which say best what a conversation is for */
export const begunWith = (
  rows: readonly Pick<Message, 'role' | 'parts' | 'artifact'>[],
): string => {
  const first = rows.find(({ role }) => role === 'user')
  return first ? saidOf(first).text : ''
}

/** a file as a model is told of it: all of it where it is short, or what it is and where to read on */
export interface FileAlong {
  readonly name: string
  /** the number it goes by in the conversation; what is of the product has none */
  readonly file?: number
  readonly pages?: number
  readonly parts?: number
  /** there is nothing in it to read, only to look at */
  readonly picture?: true
  readonly outline?: readonly string[]
  readonly begins?: string
  readonly text?: string
}
const ALONG = 'Sent along with this message, as data: '
/** what came with a message, for a model: where they are, what they point at, their files */
export const alongPart = (along: {
  /** when it was written, on the clock of whoever wrote it */
  readonly sent?: string
  readonly page?: Readonly<Record<string, unknown>>
  readonly references?: readonly Reference[]
  readonly files?: readonly FileAlong[]
}) => Prompt.makePart('text', { text: ALONG + JSON.stringify(along) })
const Files = S.fromJsonString(
  S.Struct({
    files: S.Array(
      S.Struct({
        name: S.String,
        text: S.optional(S.String),
        file: S.optional(S.Int),
        picture: S.optional(S.Boolean),
      }),
    ),
  }),
)
/** the files a model was told of in this text, where it is one about what came with a message */
export const filesAlong = (text: string) => {
  if (!text.startsWith(ALONG)) return []
  const read = S.decodeUnknownOption(Files)(text.slice(ALONG.length))
  return read._tag === 'Some' ? read.value.files : []
}
/** a file that was sent with a message, as a model was given it */
export const fileIn = ({ parts }: Pick<Message, 'parts'>, index: number) => {
  const [message] = decode(parts).content
  const last = message?.role === 'user' ? message.content.at(-1) : undefined
  const { name, text } = (last?.type === 'text' ? filesAlong(last.text)[index] : undefined) ?? {}
  return name === undefined || text === undefined ? undefined : { name, text }
}

/** what somebody answered to a question; one that was set aside has neither */
export const Answer = S.Struct({ choice: S.NullOr(S.String), note: S.NullOr(S.String) })
export const isAnswer = S.is(Answer)

/**
 * The message in which the person last said something, on their own account or
 * in answer to a question. What they turned down before it may come up again.
 */
export const spokeAt = (rows: readonly Pick<Message, 'role' | 'parts' | 'sequence'>[]): number =>
  rows.findLast(
    ({ role, parts }) =>
      role === 'user' ||
      (role === 'tool' &&
        decode(parts).content.some(
          (message) =>
            message.role === 'tool' &&
            message.content.some(
              (part) =>
                part.type === 'tool-result' && part.name === 'ask_user' && isAnswer(part.result),
            ),
        )),
  )?.sequence ?? 0

/** a step of the model's own, among the rows it did not write */
export const isReply = ({ role, artifact }: Pick<Message, 'role' | 'artifact'>): boolean =>
  role === 'assistant' && (artifact === null || isLinked(artifact))

/** so many steps in a row may bring nothing new: one is a slip, and is put right */
const STILL = 2
/**
 * A turn that goes round in circles: its last replies called only what had
 * been called before in it, and each was answered as it was then. A model
 * does that while a change waits for its reader, and with a mistake it does
 * not see, and neither ends by itself.
 *
 * What is compared is how a row is stored, so the order of keys says nothing.
 */
export const circles = (rows: readonly Message[], turnId: string): boolean => {
  const asked = new Map<string, string>()
  const answered = new Map<string, string>()
  let still = 0
  for (const row of rows) {
    if (row.turnId !== turnId) continue
    if (isReply(row)) still++
    for (const { content } of decode(row.parts).content)
      for (const part of typeof content === 'string' ? [] : content) {
        if (part.type === 'tool-call') asked.set(part.id, JSON.stringify([part.name, part.params]))
        if (part.type !== 'tool-result') continue
        const call = asked.get(part.id) ?? part.id
        const result = JSON.stringify(part.result)
        if (answered.get(call) === result) continue
        answered.set(call, result)
        still = 0
      }
  }
  return still >= STILL
}

export const resultPart = (
  call: { readonly id: string; readonly name: string },
  result: unknown,
  isFailure = false,
) =>
  Prompt.makePart('tool-result', {
    id: call.id,
    name: call.name,
    isFailure,
    result,
    providerExecuted: false,
  })

export const toolMessage = (...content: readonly Prompt.ToolResultPart[]) =>
  Prompt.fromMessages([Prompt.makeMessage('tool', { content })])

/** a call the platform makes in the model's place, together with its answer */
const exchange = (id: string, name: string, params: unknown, result: unknown) =>
  Prompt.fromMessages([
    Prompt.makeMessage('assistant', {
      content: [Prompt.makePart('tool-call', { id, name, params, providerExecuted: false })],
    }),
    Prompt.makeMessage('tool', { content: [resultPart({ id, name }, result)] }),
  ])

/** what became of a change, said where the conversation has got to, with what is left */
export const outcome = (change: ChangeRow) => ({
  prompt: exchange(
    `change_${change.number}`,
    'change_status',
    { change: change.number },
    {
      ...statusFor(change),
      ...(change.status === 'done' && change.remaining ? { remaining: change.remaining } : {}),
    },
  ),
  artifact: toldOf(change),
})

/** an ability opened before the model asks for it */
export const opening = (sequence: number | string, ability: string) => ({
  prompt: exchange(`open_${sequence}`, 'open_ability', { code: ability }, { ability }),
  artifact: { opened: ability },
})

/** nothing a model is sent, for a row that only its reader sees */
export const silent = Prompt.fromMessages([])
