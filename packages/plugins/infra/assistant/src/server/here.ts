import { Context, Effect, Layer } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { Plugin } from '@qualy/plugin-kit'
import { UiObjects } from '@qualy/plugin-ui-registry/objects'
import type { Principal } from '@qualy/rbac-contract'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { PlaceDeclarations, type DeclaredPlaces, type PlaceAsk } from '../capability.ts'
import type { Where } from '../input.ts'
import type { Here } from '../view.ts'
import { Conversations } from './conversations.ts'
import { openedPage } from './where.ts'

// What the assistant can do for somebody where they are, which is what an
// empty conversation opens on (docs/architecture/assistant.md, 3.5).

const m = messageRefs<typeof M>(import.meta.url)

/** more to choose from than this is a menu, and nobody reads it */
const ASKS = 4

interface BoundAsk {
  readonly ask: Omit<PlaceAsk, 'due'>
  readonly due: Effect.Success<NonNullable<PlaceAsk['due']>> | undefined
}
interface BoundPlace {
  readonly ability: string
  readonly offers: ((name: string) => Text) | undefined
  readonly asks: readonly BoundAsk[]
}
export class Places extends Context.Service<
  Places,
  /** by the kind of thing, or the page, and in the order of the plugins */
  ReadonlyMap<string, readonly BoundPlace[]>
>()('@qualy/plugin-assistant/Places') {}

export const compilePlaces = <R>(declared: readonly DeclaredPlaces<R>[]) =>
  Effect.gen(function* () {
    const bound = new Map<string, readonly BoundPlace[]>()
    for (const { ability, places } of declared)
      for (const [at, { offers, asks }] of Object.entries(places)) {
        const all = bound.get(at) ?? []
        if (all.some((one) => one.ability === ability))
          return yield* Effect.die(new Error(`${ability} offers something at ${at} twice`))
        const ready: BoundAsk[] = []
        for (const { due, ...ask } of asks)
          ready.push({ ask, due: due === undefined ? undefined : yield* due })
        bound.set(at, [...all, { ability, offers, asks: ready }])
      }
    return bound
  })

export const placesProvider = Plugin.provideExtension(PlaceDeclarations, {
  compile: (declared) => Layer.effect(Places, compilePlaces(declared.map(({ value }) => value))),
})

/** the first of every list before the second of any */
const inTurn = <A>(lists: readonly (readonly A[])[]): readonly A[] =>
  Array.from({ length: Math.max(0, ...lists.map(({ length }) => length)) }, (_, at) =>
    lists.flatMap((list) => list.slice(at, at + 1)),
  ).flat()

/** what an empty conversation opens on, on the page somebody has open */
export const hereFor = Effect.fn('Assistant.here')(function* (
  principal: Principal,
  locale: SupportedLocale,
  { page, params = {} }: Where,
) {
  const reader = { principal, locale }
  const say = (words: Text) => render(words, { locale })
  const conversations = yield* Conversations
  const abilities = yield* conversations.usable(principal, locale)
  const opened = page === undefined ? undefined : yield* openedPage(reader, { id: page, params })
  const { object } = opened ?? {}
  const places = yield* Places
  const at = (key: string | undefined) =>
    (key === undefined ? [] : (places.get(key) ?? [])).filter(({ ability }) =>
      abilities.some(({ code }) => code === ability),
    )
  const [here = []] = [at(object?.type), at(opened?.id)].filter(({ length }) => length > 0)
  const { kinds } = yield* UiObjects
  const about = opened
    ? {
        icon: (object && kinds.get(object.type)?.icon) ?? opened.icon,
        name: object?.name ?? opened.title,
      }
    : null
  const wire = (
    ability: string | null,
    { icon, label, says = label, hint, fill, wants, material }: PlaceAsk,
    due = false,
  ) => ({
    ability,
    icon,
    label: say(label),
    says: say(says),
    hint: hint ? say(hint) : null,
    write: fill || wants ? { fill: fill ? say(fill) : '', wants: wants ? say(wants) : null } : null,
    material: material ? { from: material.from, act: say(material.act) } : null,
    due,
  })
  const listed = (words: readonly Text[]) =>
    new Intl.ListFormat(locale, { type: 'conjunction' }).format(words.map(say))
  // how the page is used is always something to ask about, where that is told
  const help = opened ? (yield* conversations.help(principal, locale, [opened])).topics : []
  const title = opened?.title ?? ''
  const told = help.length
    ? [
        ...help.flatMap(({ ask }) =>
          ask ? [wire(null, { icon: 'list-checks', label: ask })] : [],
        ),
        wire(null, {
          icon: 'book-open-text',
          label: text(m.askPage),
          says: text(m.askPageSays, { page: title }),
          hint: text(m.askPageHint),
        }),
      ]
    : []
  const thing = { id: object?.id ?? '', within: opened?.within?.id }
  const asked = yield* Effect.forEach(here, ({ ability, asks }) =>
    Effect.map(
      Effect.forEach(asks, ({ ask, due }) =>
        due === undefined
          ? Effect.succeed([wire(ability, ask)])
          : due(thing, reader).pipe(
              // what cannot be told waits for nobody
              Effect.catchCause(() => Effect.succeed(false)),
              Effect.map((waits) => (waits ? [wire(ability, ask, true)] : [])),
            ),
      ),
      (all) => all.flat(),
    ),
  )
  const offers = here.flatMap(({ offers }) => offers?.(about?.name ?? '') ?? [])
  return {
    about,
    // what it can do by itself, where the page has nothing of its own
    offers: offers.length
      ? listed(offers)
      : listed([
          ...(told.length ? [text(m.offersPage, { page: title })] : []),
          ...(told.length ? [] : abilities.map(({ offers }) => offers)),
        ]),
    // what is done here comes before how: and a page that nobody has anything to say of has none
    asks: [...inTurn(asked).toSorted((a, b) => Number(b.due) - Number(a.due)), ...told].slice(
      0,
      ASKS,
    ),
  } satisfies Omit<Here, 'reader'>
})
