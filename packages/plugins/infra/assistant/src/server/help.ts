import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { UiHelp, readHelp } from '@qualy/plugin-ui-registry/help'
import { UiAuthorizer } from '@qualy/plugin-ui-registry/server/authorizer'
import { UiManifest } from '@qualy/plugin-ui-registry/service'
import type { Principal } from '@qualy/rbac-contract'
import { render, type Text } from '@qualy/text'

// The help there is for one person: how things are done on the pages they can
// open, as the plugins that own those pages tell it. Nobody is told how
// something is done that they have no page for, or may not do.

/** more topics than this are not listed: a model that reads on to the end of a list forgets its head */
const TOPICS = 80

export interface Topic {
  readonly id: string
  readonly title: string
  readonly ask: Text | undefined
  readonly pages: readonly string[]
  readonly text: string
}

export const makeHelp = Effect.gen(function* () {
  const { topics } = yield* UiHelp
  const authorizer = yield* UiAuthorizer
  const manifest = yield* UiManifest
  const all = [...topics.values()]

  const topicsFor = Effect.fn('Assistant.help')(function* (
    as: Principal,
    locale: SupportedLocale,
    pages: readonly { readonly id: string }[],
  ) {
    const there = new Set(pages.map(({ id }) => id))
    const some = all.filter((topic) => topic.pages.some((id) => there.has(id)))
    if (some.length === 0) return []
    const may = yield* authorizer.permissionsFor(as)
    return some
      .filter(
        ({ permissions }) => permissions === undefined || permissions.some((one) => may.has(one)),
      )
      .slice(0, TOPICS)
      .map(({ id, title, ask, askedBy, pages, body }): Topic => ({
        id,
        title: render(title, { locale }),
        ask: askedBy === undefined || askedBy.some((one) => may.has(one)) ? ask : undefined,
        pages,
        text: readHelp(body, locale, may),
      }))
  })

  /**
   * All there is to say of a page to this reader: its own topics, and what
   * other plugins have put on it, each told by whoever put it there.
   */
  const pageFor = Effect.fn('Assistant.pageHelp')(function* (
    as: Principal,
    locale: SupportedLocale,
    page: { readonly id: string; readonly title: string },
    topics: readonly Topic[],
  ) {
    const own = topics.filter(({ pages }) => pages.includes(page.id))
    const parts = yield* manifest
      .parts(as, page.id)
      .pipe(Effect.provideService(UiAuthorizer, authorizer))
    if (own.length === 0 && parts.length === 0) return undefined
    const may = yield* authorizer.permissionsFor(as)
    return {
      topic: page.id,
      title: page.title,
      text: [
        ...own.map(({ title, text }) => `# ${title}\n${text}`),
        ...(parts.length
          ? [
              `# Also on this page\n${parts.map((one) => `- ${readHelp(one, locale, may)}`).join('\n')}`,
            ]
          : []),
      ].join('\n\n'),
    }
  })
  return { topicsFor, pageFor }
})
