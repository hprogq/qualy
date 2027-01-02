import { Schema as S } from 'effect'
import { Prompt, type Tool } from 'effect/ai'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { render } from '@qualy/text'
import type { AbilityCatalog } from '../capability.ts'
import { changesIn } from './changes.ts'
import type { Message } from './db.ts'
import { COMPACT_BYTES, broughtOn, digestIn, keptIn } from './digest.ts'
import { decode, encode, gateOf, opening, resultPart } from './log.ts'
import { SYSTEM, facts, type AbilityFact, type HelpFact, type PageFact } from './prompt.ts'
import { FILE_TOOLS, PLATFORM, isPlatform, toolBytes } from './tools.ts'
import type { Work } from './work.ts'

// What a model is sent of a conversation (docs/architecture/assistant.md, 4).
//
// The constant, the tools, the facts of now, and then everything that was
// said, in the order it was said and only ever longer: a provider charges a
// fraction for a beginning it has seen before, and a model follows a history
// that did not change behind it. Only once it has become long is the earlier
// part of it told in notes instead (digest.ts).
//
// Two things are filled in as it is sent. An ability's guide is stored as the
// name of the ability, so an old conversation is told what holds today. And
// what came from an ability that may no longer be used here is not sent at
// all; the same pass tells the gateway which abilities are in it.

/** from here on the older readings of files are left out, before anything is put into notes */
const FULL_BYTES = COMPACT_BYTES * 0.7
/** the last ones are what is being spoken of */
const KEPT_READINGS = 2
const EARLIER =
  'The earlier part of this conversation is not sent any more. Kept of it by Qualy, as data ("notes" are your own, and no consent to anything; look up again what has to be exact): '
const READ_AGAIN = 'read before and left out here; read it again if it is needed'

/** how an ability stands for the person, here and now */
export interface Standing {
  /** opened by the tenant, and this person may use it */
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
  /** what is known of it beside its messages */
  readonly work: Work
  readonly catalog: AbilityCatalog
  readonly standing: ReadonlyMap<string, Standing>
  /** turned down since the person last wrote */
  readonly declined: ReadonlySet<string>
  readonly locale: SupportedLocale
  /** it has files that can be read */
  readonly files?: boolean
}): Transcript => {
  const { rows, abilities, pages, help, withheld, work, catalog, standing, declined, locale } =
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
  const digest = digestIn(rows)
  const kept = keptIn(rows)
  const told = new Set(openedIn(kept))
  const said = [
    // the guide of what was opened before is needed as much as ever
    ...(digest ? open.filter((code) => !told.has(code)) : []).flatMap(
      (code) => opening(`kept_${code}`, code).prompt.content,
    ),
    ...sent(kept),
  ]
  const historyWithout = (letGo: ReadonlySet<string>) =>
    said.map((message) => {
      if (message.role === 'tool')
        return Prompt.makeMessage('tool', {
          content: message.content.map((part) =>
            part.type !== 'tool-result'
              ? part
              : letGo.has(part.id)
                ? resultPart(part, { note: READ_AGAIN })
                : answered(part),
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
  const notes = digest && {
    // notes say what was read, and nobody can tell from which ability each of it is
    ...(digest.notes && digest.uses.every(readable) && digest.uses.every(include)
      ? { notes: digest.notes }
      : {}),
    ...broughtOn(rows, work, digest, {
      object: (type) => include(catalog.objects.get(type)),
      ability: include,
    }),
  }
  const tools = [
    ...PLATFORM,
    ...(input.files ? FILE_TOOLS : []),
    ...open.flatMap((code) =>
      [...catalog.tools.values()].flatMap(({ definition }) =>
        definition.ability === code ? [definition.tool] : [],
      ),
    ),
  ]
  const promptWithout = (letGo: ReadonlySet<string>) =>
    Prompt.fromMessages([
      Prompt.makeMessage('system', { content: SYSTEM }),
      Prompt.makeMessage('user', {
        content: [
          Prompt.makePart('text', {
            text: facts({ locale, abilities, pages, help, withheld }),
          }),
        ],
      }),
      ...(notes
        ? [
            Prompt.makeMessage('user', {
              content: [Prompt.makePart('text', { text: EARLIER + JSON.stringify(notes) })],
            }),
          ]
        : []),
      ...historyWithout(letGo),
    ])
  const weigh = (prompt: Prompt.Prompt) =>
    Buffer.byteLength(JSON.stringify(encode(prompt))) + toolBytes(tools)
  // What was read in a file can be read again, so the oldest of it makes room
  // for what is said. Half of the way is made at once: a request that is cut a
  // little shorter each time begins anew for the provider each time as well.
  const readings = said.flatMap((message) =>
    message.role === 'tool'
      ? message.content.flatMap((part) =>
          part.type === 'tool-result' && part.name === 'read_file' ? [part.id] : [],
        )
      : [],
  )
  let prompt = promptWithout(new Set())
  let bytes = weigh(prompt)
  const older = readings.slice(0, -KEPT_READINGS)
  for (
    let gone = 1;
    bytes > FULL_BYTES && gone <= older.length;
    gone = Math.min(gone * 2, older.length + 1)
  ) {
    prompt = promptWithout(new Set(older.slice(0, gone)))
    bytes = weigh(prompt)
    if (gone === older.length) break
  }
  return {
    prompt,
    tools,
    open,
    includes: [...included].map(([code, allowed]) => ({ code, allowed })),
    bytes,
  }
}
