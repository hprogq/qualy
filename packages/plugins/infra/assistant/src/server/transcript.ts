import { Schema as S } from 'effect'
import { Prompt, type Tool } from 'effect/ai'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { render } from '@qualy/text'
import type { AbilityCatalog } from '../capability.ts'
import { changesIn } from './changes.ts'
import type { Message } from './db.ts'
import { decode, encode, gateOf, resultPart } from './log.ts'
import { SYSTEM, facts, type AbilityFact, type HelpFact, type PageFact } from './prompt.ts'
import { PLATFORM, isPlatform, toolBytes } from './tools.ts'
import type { Summary } from './work.ts'

// What a model is sent of a conversation (docs/architecture/assistant.md, 4).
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

/** the whole of a request; a conversation that would be longer is carried into a new one */
export const REQUEST_BYTES = 128 * 1024
/**
 * What the last word of a turn may be asked for with. Whoever waits for what a
 * long search has found is told it, although nothing can come after that.
 */
export const LAST_BYTES = REQUEST_BYTES + 64 * 1024

/** how an ability stands for the person, here and now */
export interface Standing {
  /** opened by the institution, and this person may use it */
  readonly usable: boolean
  /** and has said so, under today's terms */
  readonly allowed: boolean
}

/** why a tool of an ability did not run, as a model reads it */
export const DECLINED = 'user-declined'
export const UNAVAILABLE = 'unavailable'
export const UNKNOWN = 'unknown-tool'
export const NOT_OPEN = 'ability-not-open'
export const ANSWER_FIRST = 'answer-required'
/** said before the tool was reached, so that nothing of its ability's is in them */
const OWN: ReadonlySet<string> = new Set([DECLINED, UNKNOWN, NOT_OPEN, ANSWER_FIRST])

const Opened = S.Struct({ ability: S.String })
const isOpened = S.is(Opened)
const Failed = S.Struct({ error: S.String })
const isFailed = S.is(Failed)
const Told = S.Struct({ change: S.Int })
const isTold = S.is(Told)

/** the messages of a conversation as they were sent; a reply held back for a permission was not */
const sent = (rows: readonly Message[]) =>
  rows.filter((row) => !gateOf(row)).flatMap((row) => decode(row.parts).content)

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
  readonly abilities: readonly AbilityFact[]
  readonly pages: readonly PageFact[]
  readonly help: readonly HelpFact[]
  readonly withheld: readonly string[]
  /** what this conversation went on from */
  readonly carried?: Summary | undefined
  readonly catalog: AbilityCatalog
  readonly standing: ReadonlyMap<string, Standing>
  /** turned down since the person last wrote */
  readonly declined: ReadonlySet<string>
  readonly locale: SupportedLocale
}): Transcript => {
  const { rows, abilities, pages, help, withheld, carried, catalog, standing, declined, locale } =
    input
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
    const kept = isFailed(result) && OWN.has(result.error) ? result.error : UNAVAILABLE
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
  // what was done in the conversation before is its abilities' to tell as well
  const brought = carried && {
    ...carried,
    results: carried.results.filter(({ object }) => include(catalog.objects.get(object.type))),
  }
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
    Prompt.makeMessage('user', {
      content: [
        Prompt.makePart('text', {
          text: facts({ locale, abilities, pages, help, withheld, carried: brought }),
        }),
      ],
    }),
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
