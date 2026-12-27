import { Effect } from 'effect'
import { sql } from 'kysely'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import { Audit } from '@qualy/audit-contract/effect'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { FormulaVersionInfoChanged } from '../../actions.ts'
import { query, type Scoped } from '../db.ts'
import {
  FormulaReleaseNameTaken,
  FormulaVersionInfoConflict,
  FormulaVersionNotFound,
} from '../errors.ts'
import { actorOf, type Authority } from './authority.ts'
import { versionDetailDto, versionViewDto, type PageRequest } from './rows.ts'
import type { Uses } from './uses.ts'

/** one published version with the names a screen shows beside it */
export const publishedVersion = (
  tenantId: string,
  which:
    | { readonly functionId: string; readonly versionNo: number }
    | { readonly versionId: string },
) =>
  query((k) => {
    const versions = k
      .selectFrom('FormulaVersion as v')
      // LEFT: publishing carries no foreign key to the publisher
      .leftJoin('User as u', (join) =>
        join.onRef('u.tenantId', '=', 'v.tenantId').onRef('u.id', '=', 'v.publishedBy'),
      )
      // LEFT twice: whoever last rewrote the label need not be the
      // publisher, and either row may be gone
      .leftJoin('User as m', (join) =>
        join.onRef('m.tenantId', '=', 'v.tenantId').onRef('m.id', '=', 'v.metadataUpdatedBy'),
      )
      .selectAll('v')
      .select(['u.displayName as publishedByName', 'm.displayName as metadataUpdatedByName'])
      .where('v.tenantId', '=', tenantId)
    return (
      'versionId' in which
        ? versions.where('v.id', '=', which.versionId)
        : versions
            .where('v.functionId', '=', which.functionId)
            .where('v.versionNo', '=', which.versionNo)
    ).executeTakeFirst()
  })

/** the versions of a formula as a list has them, each with how many units it is offered to */
const listed = (k: Scoped, tenantId: string, functionId: string) =>
  k
    .selectFrom('FormulaVersion as v')
    .leftJoin('User as u', (join) =>
      join.onRef('u.tenantId', '=', 'v.tenantId').onRef('u.id', '=', 'v.publishedBy'),
    )
    .select([
      'v.id as id',
      'v.versionNo as versionNo',
      'v.releaseName as releaseName',
      'v.releaseNotes as releaseNotes',
      'v.publishedBy as publishedBy',
      'u.displayName as publishedByName',
      'v.publishedAt as publishedAt',
      // the label's own revision: a list this is relabelled from must
      // hand the rewrite the revision it read, or the second rewrite
      // in a row reads as somebody else's
      'v.metadataRevision as metadataRevision',
      'v.draftRevision as draftRevision',
    ])
    // how wide each publication's audience is, so the list of versions
    // can say it without a request per row
    .select((eb) =>
      eb
        .selectFrom('FormulaShareScope as s')
        .whereRef('s.tenantId', '=', 'v.tenantId')
        .whereRef('s.versionId', '=', 'v.id')
        .select(eb.fn.countAll<string>().as('count'))
        .as('sharedCount'),
    )
    .where('v.tenantId', '=', tenantId)
    .where('v.functionId', '=', functionId)
    .orderBy('v.versionNo', 'desc')

type Listed = Awaited<ReturnType<ReturnType<typeof listed>['execute']>>[number]

/** what was published: read, and called something else */
export const makeVersions = Effect.fnUntraced(function* (
  { authoringRow, heldRow }: Authority,
  { usesOf }: Uses,
) {
  const withDb = yield* withDatabase
  const audit = yield* Audit

  /** as a page is told of them, with how many questions run each */
  const told = Effect.fnUntraced(function* (as: Principal, rows: readonly Listed[]) {
    const uses = yield* usesOf(
      as,
      rows.map(({ id }) => id),
    )
    return rows.map((row) => ({
      ...versionViewDto(row),
      sharedCount: Number(row.sharedCount),
      usedCount: uses.countOf([row.id]),
    }))
  })

  /** what was published from each of these saved states */
  const versionsFrom = Effect.fnUntraced(function* (
    as: Principal,
    functionId: string,
    revisions: readonly number[],
  ) {
    const rows =
      revisions.length === 0
        ? []
        : yield* query((k) =>
            listed(k, as.tenantId, functionId).where('v.draftRevision', 'in', revisions).execute(),
          )
    const byRevision = new Map<number, Effect.Success<ReturnType<typeof told>>>()
    for (const [at, view] of (yield* told(as, rows)).entries()) {
      const { draftRevision } = rows[at]!
      byRevision.set(draftRevision, [...(byRevision.get(draftRevision) ?? []), view])
    }
    return byRevision
  })

  const listVersions = Effect.fn('FormulaLibrary.listVersions')(
    function* (functionId: string, page: PageRequest, as: Principal) {
      yield* authoringRow(functionId, as)
      const size = pageSize(page.limit, DEFAULT_PAGE_SIZE)
      const counted = yield* query((k) =>
        k
          .selectFrom('FormulaVersion')
          .where('tenantId', '=', as.tenantId)
          .where('functionId', '=', functionId)
          .select((eb) => eb.fn.countAll<string>().as('count'))
          .executeTakeFirstOrThrow(),
      )
      const total = Number(counted.count)
      const window = pageWindow(pageNumber(page.page), size, total)
      const rows = yield* query((k) =>
        listed(k, as.tenantId, functionId).limit(size).offset(window.offset).execute(),
      )
      return {
        items: yield* told(as, rows),
        total,
        page: window.page,
        pageSize: size,
      }
    },
    (effect) => transaction(effect, { isolation: 'repeatable read', readOnly: true }),
  )

  const getVersion = Effect.fn('FormulaLibrary.getVersion')(function* (
    functionId: string,
    versionNo: number,
    as: Principal,
  ) {
    yield* authoringRow(functionId, as)
    const version = yield* publishedVersion(as.tenantId, { functionId, versionNo })
    if (version === undefined) return yield* new FormulaVersionNotFound()
    return versionDetailDto(version)
  })

  /**
   * Rewriting what a publication is called, and why it was made.
   *
   * The whole of the executable record is left alone, and so is the
   * publication itself: the number, the instant and the publisher stay as
   * they were, because none of them is what changed. Only the label moves,
   * under the function's own lock so that the name it takes is still free
   * when it takes it, and with its own revision so two windows cannot
   * silently overwrite one another.
   */
  const updateVersionInfo = Effect.fn('FormulaLibrary.updateVersionInfo')(function* (
    functionId: string,
    versionNo: number,
    request: {
      readonly expectedMetadataRevision: number
      readonly releaseName: string
      readonly releaseNotes: string | null
    },
    as: Principal,
  ) {
    const { tenantId, userId } = as
    yield* authoringRow(functionId, as)
    const releaseName = request.releaseName.trim()
    const releaseNotes = request.releaseNotes?.trim() || null
    const updated = yield* withDb(
      transaction(
        Effect.gen(function* () {
          // the function row is the lock every write to this formula takes,
          // so a second window renaming another version cannot take the name
          // between this check and this update
          yield* heldRow(functionId, as)
          const version = yield* publishedVersion(tenantId, { functionId, versionNo })
          if (version === undefined) return yield* new FormulaVersionNotFound()
          if (version.metadataRevision !== request.expectedMetadataRevision) {
            return yield* new FormulaVersionInfoConflict({
              metadataRevision: version.metadataRevision,
            })
          }
          const name =
            version.releaseName === releaseName
              ? undefined
              : { from: version.releaseName, to: releaseName }
          const notes =
            version.releaseNotes === releaseNotes
              ? undefined
              : { from: version.releaseNotes, to: releaseNotes }
          // words that did not move are not an act: no revision, no trail row
          if (name === undefined && notes === undefined) return version
          const taken = yield* query((k) =>
            k
              .selectFrom('FormulaVersion')
              .select('id')
              .where('tenantId', '=', tenantId)
              .where('functionId', '=', functionId)
              .where('releaseName', '=', releaseName)
              .where('id', '!=', version.id)
              .executeTakeFirst(),
          )
          if (taken !== undefined) return yield* new FormulaReleaseNameTaken()
          yield* query((k) =>
            k
              .updateTable('FormulaVersion')
              .set({
                releaseName,
                releaseNotes,
                metadataRevision: version.metadataRevision + 1,
                metadataUpdatedAt: sql`now()`,
                metadataUpdatedBy: userId,
              })
              .where('tenantId', '=', tenantId)
              .where('id', '=', version.id)
              .execute(),
          )
          // the version row keeps only the latest words, so the trail is the
          // one account that a publication was ever called something else
          yield* audit.record(FormulaVersionInfoChanged, {
            tenantId,
            actor: actorOf(as),
            target: { id: functionId, label: releaseName },
            details: {
              versionId: version.id,
              versionNo,
              ...(name === undefined ? {} : { name }),
              ...(notes === undefined ? {} : { notes }),
            },
          })
          return yield* publishedVersion(tenantId, { versionId: version.id })
        }),
      ),
    )
    if (updated === undefined) return yield* Effect.die(new Error('a held version vanished'))
    return versionDetailDto(updated)
  })

  return { listVersions, versionsFrom, getVersion, updateVersionInfo }
})

export type Versions = Effect.Success<ReturnType<typeof makeVersions>>
