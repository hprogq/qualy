import { Schema as S } from 'effect'
import { Prompt, type Tool } from 'effect/ai'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { render } from '@qualy/text'
import type { AbilityCatalog } from '../capability.ts'
import { changesIn, statusFor, type ChangeRow } from './changes.ts'
import type { Message } from './db.ts'
import { SYSTEM } from './prompt.ts'
import { PLATFORM, isPlatform, toolBytes } from './tools.ts'

// What a model is sent of a conversation (docs/plans/assistant-platform.md, 4).
//
// The constant, the tools, the facts of now, and then everything that was
// said, in the order it was said and only ever longer: a provider charges a
// fraction for a beginning it has seen before, and a model follows a history
// that did not change behind it.
//
// Two things are filled in as it is sent. An ability's guide is stored as the
// name of the ability, so an old conversation is told what holds today. And
// what came from an ability that may no longer be used here is not sent at
// all; the same pass tells the gateway which abilities are in it.

export const decode = S.decodeUnknownSync(Prompt.Prompt)
export const encode = S.encodeSync(Prompt.Prompt)

/** the whole of a request; a conversation that would be longer is carried into a new one */
export const REQUEST_BYTES = 128 * 1024

/** how an ability stands for the person, here and now */
export interface Standing {
  /** opened by the institution, and this person may use it */
  readonly usable: boolean
  /** and has said so, under today's terms */
  readonly allowed: boolean
}

export const DECLINED = 'user-declined-capability'
export const UNAVAILABLE = 'capability-unavailable'

const Opened = S.Struct({ ability: S.String })
const isOpened = S.is(Opened)
const Failed = S.Struct({ error: S.String })
const isFailed = S.is(Failed)
const Told = S.Struct({ change: S.Int })
const isTold = S.is(Told)

/** the messages of a conversation as they were sent; a reply held back for a permission was not */
const sent = (rows: readonly Message[]) =>
  rows.filter((row) => !row.artifact?.['gate']).flatMap((row) => decode(row.parts).content)

/** what has been opened here, in that order */
export const openedIn = (rows: readonly Message[]): readonly string[] => [
  ...new Set(
    sent(rows).flatMap((message) =>
      message.role === 'tool'
        ? message.content.flatMap((part) =>
            part.type === 'tool-result' && part.name === 'open_ability' && isOpened(part.result)
              ? [part.result.ability]
              : [],
          )
        : [],
    ),
  ),
]

export const resultPart = (
  call: { readonly id: string; readonly name: string },
  result: unknown,
  isFailure = false,
) => Prompt.makePart('tool-result', { ...call, isFailure, result, providerExecuted: false })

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

/** what became of a change, said where the conversation has got to */
export const outcome = (change: ChangeRow) =>
  exchange(`change_${change.number}`, 'change_status', { change: change.number }, statusFor(change))

/** an ability opened before the model asks for it */
export const opening = (id: string, ability: string) =>
  exchange(id, 'open_ability', { code: ability }, { ability })

export interface Transcript {
  readonly prompt: Prompt.Prompt
  readonly tools: readonly Tool.Any[]
  /** opened here and still to be used; only their tools are offered */
  readonly open: readonly string[]
  /** what is in it of any ability, for the gateway to hold the request to */
  readonly includes: readonly { readonly code: string; readonly allowed: boolean }[]
  readonly bytes: number
}

export const transcript = (input: {
  readonly rows: readonly Message[]
  readonly facts: string
  readonly catalog: AbilityCatalog
  readonly standing: ReadonlyMap<string, Standing>
  /** turned down since the person last wrote */
  readonly declined: ReadonlySet<string>
  readonly locale: SupportedLocale
}): Transcript => {
  const { rows, catalog, standing, declined, locale } = input
  const usable = (code: string) => catalog.abilities.has(code) && !!standing.get(code)?.usable
  const readable = (code: string | undefined): code is string =>
    code !== undefined && usable(code) && !!standing.get(code)?.allowed && !declined.has(code)
  const open = openedIn(rows).filter((code) => usable(code) && !declined.has(code))
  const included = new Map(open.map((code) => [code, readable(code)]))
  const changes = new Map(changesIn(rows).map((change) => [change.number, change.ability]))
  const include = (code: string | undefined) => {
    if (!readable(code)) return false
    included.set(code, true)
    return true
  }

  const guide = (code: string) => {
    const ability = usable(code) ? catalog.abilities.get(code) : undefined
    if (!ability) return { error: UNAVAILABLE }
    if (!included.has(code)) included.set(code, false)
    const terms = Object.entries(ability.terms ?? {}).map(([term, label]) => [
      term,
      render(label, { locale }),
    ])
    return {
      guide: ability.guide,
      ...(terms.length ? { terms: Object.fromEntries(terms) } : {}),
    }
  }
  const answered = (part: Prompt.ToolResultPart): Prompt.ToolResultPart => {
    const { name, result } = part
    if (name === 'open_ability')
      return isOpened(result) ? resultPart(part, guide(result.ability)) : part
    if (name === 'change_status') {
      if (!isTold(result) || include(changes.get(result.change))) return part
      return resultPart(part, { change: result.change, error: UNAVAILABLE }, true)
    }
    if (isPlatform(name) || include(catalog.tools.get(name)?.definition.ability)) return part
    // that somebody said no is no data of the ability's, and still the reason
    const kept = isFailed(result) && result.error === DECLINED ? DECLINED : UNAVAILABLE
    return resultPart(part, { error: kept }, true)
  }
  const history = sent(rows).map((message) => {
    if (message.role === 'tool')
      return Prompt.makeMessage('tool', {
        content: message.content.map((part) =>
          part.type === 'tool-result' ? answered(part) : part,
        ),
      })
    if (message.role !== 'assistant') return message
    return Prompt.makeMessage('assistant', {
      content: message.content.map((part) =>
        part.type === 'tool-call' &&
        !isPlatform(part.name) &&
        !include(catalog.tools.get(part.name)?.definition.ability)
          ? { ...part, params: {} }
          : part,
      ),
    })
  })
  const tools = [
    ...PLATFORM,
    ...open.flatMap((code) =>
      [...catalog.tools.values()].flatMap(({ definition }) =>
        definition.ability === code ? [definition.tool] : [],
      ),
    ),
  ]
  const prompt = Prompt.fromMessages([
    Prompt.makeMessage('system', { content: SYSTEM }),
    Prompt.makeMessage('user', { content: [Prompt.makePart('text', { text: input.facts })] }),
    ...history,
  ])
  return {
    prompt,
    tools,
    open,
    includes: [...included].map(([code, allowed]) => ({ code, allowed })),
    bytes: Buffer.byteLength(JSON.stringify(encode(prompt))) + toolBytes(tools),
  }
}
