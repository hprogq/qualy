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
    const may = yield* authorizer.permissionsFor(as)
    const has = (needed: readonly string[] | undefined) =>
      needed === undefined || needed.some((one) => may.has(one))
    const open = all.filter(
      ({ pages, permissions }) => pages.some((id) => there.has(id)) && has(permissions),
    )
    /**
     * What this person may not do, by name alone. It is so that somebody who
     * asks for just that is told that they may not, and not that it might not
     * exist; nothing else of it is known to whoever answers.
     */
    const withheld = all.flatMap(({ title, ask, askedBy, ...topic }) =>
      !open.some(({ id }) => id === topic.id)
        ? [render(title, { locale })]
        : ask && !has(askedBy)
          ? [render(ask, { locale })]
          : [],
    )
    const topics = open.slice(0, TOPICS).map(({ id, title, ask, askedBy, pages, body }): Topic => ({
      id,
      title: render(title, { locale }),
      ask: has(askedBy) ? ask : undefined,
      pages,
      text: readHelp(body, locale, may),
    }))
    return { topics, withheld: withheld.slice(0, TOPICS) }
  })

  /**
   * What there is on a page for this reader: what its own plugin says of it,
   * what other plugins have put on it, and by their names alone the things
   * that are done from it. How each of those goes is read when it is asked
   * for: told of it all at once, somebody who asked what a page is for got
   * every step of every task.
   */
  const pageFor = Effect.fn('Assistant.pageHelp')(function* (
    as: Principal,
    locale: SupportedLocale,
    page: { readonly id: string; readonly title: string },
    topics: readonly Topic[],
  ) {
    const [about, ...tasks] = topics
      .filter(({ pages }) => pages.includes(page.id))
      .toSorted((a, b) => Number(b.pages[0] === page.id) - Number(a.pages[0] === page.id))
    const parts = yield* manifest
      .parts(as, page.id)
      .pipe(Effect.provideService(UiAuthorizer, authorizer))
    if (!about && parts.length === 0) return undefined
    const may = yield* authorizer.permissionsFor(as)
    return {
      topic: page.id,
      title: page.title,
      text: [
        ...(about ? [about.text] : []),
        ...(parts.length
          ? [
              `# Also on this page\n${parts.map((one) => `- ${readHelp(one, locale, may)}`).join('\n')}`,
            ]
          : []),
        ...(tasks.length
          ? [
              `# Topics that tell how something is done from here\n${tasks.map(({ id, title }) => `- ${id} | ${title}`).join('\n')}`,
            ]
          : []),
      ].join('\n\n'),
    }
  })
  return { topicsFor, pageFor }
})
