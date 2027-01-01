import { Effect } from 'effect'
import { UiObjects, type ObjectReader } from '@qualy/plugin-ui-registry/objects'
import { UiManifest } from '@qualy/plugin-ui-registry/service'
import {
  isProposed,
  navigationCollections,
  type NavigationItem,
  type PagePlace,
} from '@qualy/ui-contract'
import type { Send } from '../input.ts'
import { proposalIn } from '../proposed.ts'
import type { Page } from './log.ts'

// Where somebody is (docs/architecture/assistant.md, 3.5).
//
// A browser says which page it has open and which things its address names,
// and nothing else. What they are called comes from the plugins that own them:
// no page tells the assistant anything, and none has to know that there is one.

/** where a page has no entry in any menu, and so no drawing of its own */
const PLAIN = 'file-text'

/** a page somebody has open, as it is called for them */
export interface Opened extends Page {
  readonly title: string
  readonly icon: string
  /** the kinds on it that are people: what they are called stays on their reader's screen */
  readonly people: ReadonlySet<string>
  /** one of the things of a change is on it, which is not there yet */
  readonly proposal?: ReturnType<typeof proposalIn>
  readonly unsaved: boolean
}

/** the page they have open; nothing where it is none of theirs */
export const openedPage = Effect.fn('Assistant.openedPage')(function* (
  reader: ObjectReader,
  where: NonNullable<Send['page']>,
) {
  const objects = yield* UiObjects
  const manifest = yield* UiManifest
  const { pages, collections } = yield* manifest.build(reader.principal, reader.locale)
  const page = pages.find(({ id }) => id === where.id)
  if (!page) return undefined
  const named = (place: PagePlace | undefined) => {
    const id = place && where.params[place.param]
    if (!id || isProposed(id)) return Effect.succeed(undefined)
    const { type } = place
    return Effect.map(
      objects.glance({ type, id }, reader),
      (glance) => glance && { type, id, ...glance },
    )
  }
  const [object, within] = yield* Effect.all([named(page.object), named(page.within)])
  const people = new Set(
    [object, within].flatMap((one) =>
      one && objects.kinds.get(one.type)?.person ? [one.type] : [],
    ),
  )
  const kept = within && !people.has(within.type) ? { within: placeOf(within) } : {}
  const entry = navigationCollections
    .flatMap((key) => (collections[key] ?? []) as readonly NavigationItem[])
    .find(({ target }) => target.kind === 'page' && target.pageId === page.id)
  const view = yield* manifest.viewOf(page.id, where.view, reader.locale)
  return {
    id: page.id,
    params: where.params,
    ...(view === undefined ? {} : { view }),
    title: page.title ?? '',
    icon: entry?.icon ?? PLAIN,
    ...(object ? { object: { ...object, ...kept } } : {}),
    ...(within ? { within: { ...placeOf(within), name: within.name } } : {}),
    proposal: proposalIn((page.object && where.params[page.object.param]) ?? ''),
    people,
    unsaved: where.unsaved ?? false,
  } satisfies Opened
})
const placeOf = ({ type, id }: { readonly type: string; readonly id: string }) => ({ type, id })

/**
 * What is said of it to a model: names, and of a person only which one. What
 * is known of them comes from the tools, which ask who wants to know.
 */
export const whereabouts = ({ id, view, object, proposed, within, people, unsaved }: Opened) => ({
  id,
  // which of its parts is before their eyes, in the words that stand on it
  ...(view === undefined ? {} : { openPart: view }),
  ...(object
    ? { object: people.has(object.type) ? { type: object.type, id: object.id } : object }
    : {}),
  ...(proposed
    ? {
        proposed: {
          ...proposed,
          note: `It is one of the things of change ${String(proposed.change)}, and not there yet. To have it otherwise, submit all that still waits of that change once more, with replaces.`,
        },
      }
    : {}),
  ...(within
    ? { within: people.has(within.type) ? { type: within.type, id: within.id } : within }
    : {}),
  ...(unsaved
    ? { unsaved: 'There are changes on it that are not saved; tools read what is.' }
    : {}),
})
