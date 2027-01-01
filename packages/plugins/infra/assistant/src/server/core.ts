import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { Audit } from '@qualy/audit-contract/effect'
import { QueryFailed, transaction, withDatabase, type Orm } from '@qualy/plugin-database/server'
import { LlmFeatures } from '@qualy/plugin-llm/server'
import { UiAuthorizer } from '@qualy/plugin-ui-registry/server/authorizer'
import { UiManifest } from '@qualy/plugin-ui-registry/service'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import { primaryNavigation, type NavigationItem } from '@qualy/ui-contract'
import {
  compileAbilities,
  type AbilityTools,
  type OperationHandler,
  type ReadHandler,
} from '../capability.ts'
import { USE } from '../permissions.ts'
import { FEATURE, latest, owned, refuse, type Message } from './db.ts'
import { isToRead, type Filed } from './files/told.ts'
import { makeHelp } from './help.ts'
import { gateOf, spokeAt } from './log.ts'
import type { PageFact } from './prompt.ts'
import { transcript, type Standing } from './transcript.ts'
import type { Work } from './work.ts'

// What every part of the engine stands on: the abilities with the services
// that answer for them, who may use what, and the one way into the database.

/** how many pages are listed for a model; with more, only those of the menu */
const PAGES = 60

/** an ability for one person, in words and in fact */
export type Access = Effect.Success<ReturnType<LlmFeatures['Service']['access']>>[number]

export const makeCore = Effect.fn('Assistant.core')(function* (declared: readonly AbilityTools[]) {
  const catalog = compileAbilities(declared)
  const features = yield* LlmFeatures
  const rbac = yield* Rbac
  const audit = yield* Audit
  const manifest = yield* UiManifest
  const authorizer = yield* UiAuthorizer
  const withDb = yield* withDatabase
  const helping = yield* makeHelp

  const opened = new Set(features.capabilities(FEATURE).map(({ code }) => code))
  for (const code of new Set([...opened, ...catalog.abilities.keys()])) {
    if (!catalog.abilities.has(code)) throw new Error(`the ability ${code} has no tools`)
    if (!opened.has(code)) throw new Error(`nobody can turn on the ability ${code}`)
  }

  const reads = new Map<string, ReadHandler<unknown, unknown>>()
  const operations = new Map<string, OperationHandler<unknown, unknown, unknown, unknown>>()
  for (const { tools, bind } of declared) {
    const handlers = yield* bind as Effect.Effect<Readonly<Record<string, never>>>
    for (const [key, { kind, tool }] of Object.entries(tools)) {
      if (kind === 'read') reads.set(tool.name, handlers[key]!)
      else operations.set(tool.name, handlers[key]!)
    }
  }

  /**
   * The terms an ability has now, as one value. Whatever waits for somebody
   * was shown to them under these, and lapses when they are others.
   */
  const conditions = new Map(
    [...catalog.abilities.keys()].map((code) => [
      code,
      createHash('sha256')
        .update(JSON.stringify([features.conditionKeys(FEATURE), features.conditionKeys(code)]))
        .digest('hex'),
    ]),
  )

  const safe = <A, E>(task: Effect.Effect<A, E | QueryFailed, Orm>) =>
    Effect.catchIf(withDb(task), (e): e is QueryFailed => e instanceof QueryFailed, Effect.die)
  const requireAccess = (as: Principal, lock: boolean | 'write' = false) =>
    Effect.gen(function* () {
      yield* rbac.require(as, USE)
      if (!(yield* features.check(as, FEATURE, lock))) return yield* refuse('unavailable')
    })
  /**
   * The transaction everything of a conversation happens in, for somebody who
   * may still use the assistant. `write` is for one that also writes to the
   * tenant's business or its audit trail: those lock the tenant, and it has to
   * be locked before the conversation is.
   */
  const tx = <A, E>(as: Principal, task: Effect.Effect<A, E, Orm>, write = false) =>
    safe(transaction(requireAccess(as, write ? 'write' : true).pipe(Effect.andThen(task))))

  /** a turn that is still under way, with its conversation locked */
  const active = Effect.fn('Assistant.active')(function* (
    as: Principal,
    id: string,
    turnId: string,
  ) {
    const row = yield* owned(as, id)
    const turn = yield* latest(row)
    if (turn?.id !== turnId || turn.status !== 'running') return yield* refuse('conflict')
    return row
  })

  const access = (as: Principal, locale: SupportedLocale, lock = false) =>
    features.access(as, FEATURE, locale, lock)
  const standingOf = (
    abilities: readonly Access[],
  ): ReadonlyMap<string, Standing & { readonly conditions: string }> =>
    new Map(
      abilities.map(({ code, usable, allowed }) => [
        code,
        { usable, allowed, conditions: conditions.get(code) ?? '' },
      ]),
    )
  /** may this ability still be used, by somebody who has allowed it? */
  const may = (as: Principal, code: string, lock = false) =>
    features.validate(as, FEATURE, [{ code, allowed: true }], lock)

  const pagesOf = Effect.fn('Assistant.pages')(function* (as: Principal, locale: SupportedLocale) {
    const { pages, collections } = yield* manifest
      .build(as, locale)
      .pipe(Effect.provideService(UiAuthorizer, authorizer))
    const named = pages.flatMap(({ id, title, path, object, within }): PageFact[] =>
      title
        ? [
            {
              id,
              title,
              needs: path.split('/').flatMap((part) => (part[0] === ':' ? [part.slice(1)] : [])),
              object,
              within,
            },
          ]
        : [],
    )
    if (named.length <= PAGES) return named
    const menu = new Set<string>(
      (collections[primaryNavigation.key] ?? []).flatMap((item) => {
        const { target } = item as NavigationItem
        return target.kind === 'page' ? [target.pageId] : []
      }),
    )
    return named.filter(({ id }) => menu.has(id)).slice(0, PAGES)
  })

  /** what somebody has turned down since they last said something; they are not asked twice */
  const declinedIn = (rows: readonly Message[]): ReadonlySet<string> => {
    const spoke = spokeAt(rows)
    return new Set(
      rows.flatMap((row) => {
        const gate = row.sequence > spoke ? gateOf(row) : undefined
        return gate?.decision === 'decline' ? [gate.requiresCapability] : []
      }),
    )
  }

  /** everything the next request is made of */
  const compose = Effect.fn('Assistant.compose')(function* (
    as: Principal,
    rows: readonly Message[],
    work: Work,
    locale: SupportedLocale,
    files: readonly Filed[] = [],
  ) {
    const abilities = yield* access(as, locale)
    const pages = yield* pagesOf(as, locale)
    const { topics: help, withheld } = yield* helping.topicsFor(as, locale, pages)
    const standing = standingOf(abilities)
    const declined = declinedIn(rows)
    return {
      ...transcript({
        rows,
        abilities,
        pages,
        help,
        withheld,
        carried: work.carried,
        catalog,
        standing,
        declined,
        locale,
        files: isToRead(files),
      }),
      files,
      abilities,
      standing,
      pages,
      /** what a topic says, or all there is to say of a page */
      helpOn: (id: string) => {
        // a topic may be called as its page is, and the page is the more of the two
        const page = pages.find((one) => one.id === id)
        if (page) return helping.pageFor(as, locale, page, help)
        const topic = help.find((one) => one.id === id)
        return Effect.succeed(topic && { topic: id, title: topic.title, text: topic.text })
      },
      declined,
    }
  })

  return {
    catalog,
    features,
    rbac,
    audit,
    reads,
    operations,
    conditions,
    withDb,
    safe,
    requireAccess,
    tx,
    active,
    access,
    standingOf,
    may,
    compose,
    helping,
  }
})
export type Core = Effect.Success<ReturnType<typeof makeCore>>
