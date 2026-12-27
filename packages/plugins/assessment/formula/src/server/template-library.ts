/**
 * Who a published formula has been offered to, and who may offer it.
 *
 * Separate from `FormulaLibrary` on purpose. That service means one thing -
 * my private, mutable functions - and its every read is hard-scoped to the
 * author. This one is about the audience a published version carries: rows
 * that say "everybody standing here or under here may find this and copy
 * it", and nothing about who may run anything.
 *
 * Sharing is an authoring act on a version the caller wrote, so ownership
 * is the gate. Archival is NOT: a function whose author archived it stops
 * being offered for new configuration, but the versions it published keep
 * whatever audience they were given, and taking that audience back is
 * exactly the act this service exists for. Refusing it because the function
 * is archived would leave an author unable to stop distributing something.
 */

import { createHash } from 'node:crypto'
import { Context, Effect, Layer } from 'effect'
import { sql } from 'kysely'
import { BadRequest, likeContains } from '@qualy/api-kit/schema'
import { Audit } from '@qualy/audit-contract/effect'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import { scopeCoverage } from '@qualy/rbac-contract'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { FormulaTemplateCopied, FormulaVersionSharingChanged } from '../actions.ts'
import { query } from './db.ts'
import {
  FormulaFunctionNotFound,
  FormulaSharingConflict,
  FormulaTemplateNotFound,
  FormulaVersionNotFound,
} from './errors.ts'
import { actorOf, makeAuthority } from './library/authority.ts'
import { appendRevision } from './library/history.ts'
import { contentOf, draftColumns } from './library/rows.ts'
import {
  getTemplate,
  listTemplateCopies,
  listTemplateVersions,
  listTemplates,
  offeredTo,
  type NumberedPage,
  type PageAsked,
  type TemplateCopy,
  type TemplateDetail,
  type TemplateReader,
  type TemplateSummary,
  type TemplateVersion,
} from './templates/offered.ts'

/** how many units one picker request may name */
export const MOST_SHAREABLE_NODES = 200

/** the one spelling of the audience-widening permission */
export const SHARE = 'assessment.formula.share'

export interface SharedScope {
  readonly orgNodeId: string
  readonly name: string
}

export interface VersionSharing {
  readonly scopes: readonly SharedScope[]
  /**
   * What the audience looked like when it was read.
   *
   * Derived from the scope set rather than stored, because the row it
   * belongs to is immutable: a published version must not grow a mutable
   * column so that two screens can take turns editing something beside it.
   */
  readonly token: string
}

/** the audience, as a value two readers can compare */
export const sharingToken = (orgNodeIds: readonly string[]): string =>
  createHash('sha256')
    .update([...orgNodeIds].sort().join('\n'), 'utf8')
    .digest('hex')

export class FormulaTemplateLibrary extends Context.Service<
  FormulaTemplateLibrary,
  {
    /** the formulas this reader is offered, each by its newest version */
    readonly listTemplates: (
      tenantId: string,
      reader: TemplateReader,
      page?: PageAsked & { readonly search?: string | undefined },
    ) => Effect.Effect<NumberedPage<TemplateSummary>>
    readonly getTemplate: (
      tenantId: string,
      versionId: string,
      reader: TemplateReader,
    ) => Effect.Effect<TemplateDetail, FormulaTemplateNotFound>
    /** the versions of that formula they are offered, the newest first */
    readonly listVersions: (
      tenantId: string,
      versionId: string,
      reader: TemplateReader,
      page?: PageAsked,
    ) => Effect.Effect<NumberedPage<TemplateVersion>, FormulaTemplateNotFound>
    /** what they started from it, from whichever version, the newest first */
    readonly listCopies: (
      tenantId: string,
      versionId: string,
      reader: TemplateReader,
      page?: PageAsked,
    ) => Effect.Effect<NumberedPage<TemplateCopy>, FormulaTemplateNotFound>
    /**
     * Fork one template into a private draft of the reader's own.
     *
     * A snapshot, not a subscription: what comes back is theirs, and
     * nothing about the source reaches it afterwards.
     */
    readonly copyTemplate: (
      tenantId: string,
      versionId: string,
      as: Principal,
      input: { readonly name: string; readonly description?: string | undefined },
    ) => Effect.Effect<{ readonly functionId: string }, FormulaTemplateNotFound | AccessDenied>
    /**
     * The units this person may offer a formula to.
     *
     * Their sharing permission's reach, expanded: a subtree grant means the
     * whole subtree, and returning only the anchor would hide most of what
     * they may actually do. Empty rather than refused when they hold none -
     * the screen still shows what is already offered, and still lets them
     * take it back.
     */
    readonly shareableNodes: (
      tenantId: string,
      as: Principal,
      options?: { readonly search?: string | undefined; readonly limit?: number },
    ) => Effect.Effect<{
      readonly nodes: readonly {
        readonly id: string
        readonly name: string
        readonly depth: number
        readonly parentId: string | null
      }[]
      readonly truncated: boolean
    }>
    readonly getSharing: (
      tenantId: string,
      functionId: string,
      versionNo: number,
      as: Principal,
    ) => Effect.Effect<VersionSharing, FormulaFunctionNotFound | FormulaVersionNotFound>
    readonly replaceSharing: (
      tenantId: string,
      functionId: string,
      versionNo: number,
      input: { readonly expectedToken: string; readonly orgNodeIds: readonly string[] },
      as: Principal,
    ) => Effect.Effect<
      VersionSharing,
      | FormulaFunctionNotFound
      | FormulaVersionNotFound
      | FormulaSharingConflict
      | AccessDenied
      | BadRequest
    >
  }
>()('@qualy/plugin-assessment-formula/FormulaTemplateLibrary') {}

/** an org node as this service needs it: its identity and its place */
interface NodeRow {
  readonly id: string
  readonly path: string
}

/**
 * Whether one path is at or under another.
 *
 * The separator is load-bearing: without it an audience at `r.a` would
 * start covering a sibling at `r.ab`.
 */
const covers = (ancestor: string, node: string): boolean =>
  node === ancestor || node.startsWith(`${ancestor}.`)

export const make = Effect.fn('FormulaTemplateLibrary.make')(function* () {
  const database = yield* withDatabase
  const rbac = yield* Rbac
  const audit = yield* Audit
  // held before any version lock, matching other authoring writes
  const { holdAuthor } = yield* makeAuthority

  /** the version being shared, proven to be one the caller wrote */
  const ownedVersion = (
    tenantId: string,
    functionId: string,
    versionNo: number,
    as: Principal,
    lock: 'none' | 'update',
  ) =>
    Effect.gen(function* () {
      // A function somebody else wrote reads as absent, exactly as it does
      // everywhere else in this plugin: whether it exists is not the
      // caller's business. Archival is deliberately NOT consulted - taking
      // back an audience is the one act an archived function still needs.
      const owner = yield* query((k) =>
        k
          .selectFrom('FormulaFunction')
          .select('createdBy')
          .where('tenantId', '=', tenantId)
          .where('id', '=', functionId)
          .executeTakeFirst(),
      )
      if (owner === undefined || owner.createdBy !== as.userId) {
        return yield* new FormulaFunctionNotFound()
      }
      const version = yield* query((k) => {
        const found = k
          .selectFrom('FormulaVersion')
          .select('id')
          .where('tenantId', '=', tenantId)
          .where('functionId', '=', functionId)
          .where('versionNo', '=', versionNo)
        return (lock === 'update' ? found.forUpdate() : found).executeTakeFirst()
      })
      if (version === undefined) return yield* new FormulaVersionNotFound()
      return version.id
    })

  /** the audience a version carries, with the names a screen shows */
  const scopesOf = (tenantId: string, versionId: string) =>
    query((k) =>
      k
        .selectFrom('FormulaShareScope as s')
        .innerJoin('OrgNode as n', (join) =>
          join.onRef('n.tenantId', '=', 's.tenantId').onRef('n.id', '=', 's.orgNodeId'),
        )
        .select(['s.orgNodeId as orgNodeId', 'n.name as name'])
        .where('s.tenantId', '=', tenantId)
        .where('s.versionId', '=', versionId)
        .orderBy('n.name')
        .execute(),
    )

  const sharingOf = (tenantId: string, versionId: string) =>
    Effect.map(scopesOf(tenantId, versionId), (scopes) => ({
      scopes,
      token: sharingToken(scopes.map((scope) => scope.orgNodeId)),
    }))

  return FormulaTemplateLibrary.of({
    listTemplates: (...asked) => database(listTemplates(...asked)),
    getTemplate: (...asked) => database(getTemplate(...asked)),
    listVersions: (...asked) => database(listTemplateVersions(...asked)),
    listCopies: (...asked) => database(listTemplateCopies(...asked)),

    copyTemplate: (tenantId, versionId, as, input) =>
      database(
        transaction(
          Effect.gen(function* () {
            yield* holdAuthor(as)
            // Placement changes use the same tenant lock. A node captured by
            // the handler before this transaction cannot authorize a copy.
            const viewer = yield* query((k) =>
              k
                .selectFrom('User')
                .select('primaryOrgNodeId')
                .where('tenantId', '=', tenantId)
                .where('id', '=', as.userId)
                .executeTakeFirst(),
            )
            const nodeId = viewer?.primaryOrgNodeId
            if (nodeId === null || nodeId === undefined) {
              return yield* new FormulaTemplateNotFound()
            }
            // After the tenant, the version is held FOR SHARE and the audience asked
            // afterwards in a STATEMENT OF ITS OWN - the same order every
            // writer of that audience takes, and the re-read is what makes
            // the order worth anything.
            //
            // Asking in the same statement as the lock does not work, and
            // was measured not to: a withdrawal holds this row FOR UPDATE
            // while it deletes the share rows, so this waits - and then
            // proceeds on the snapshot it began with, in which the audience
            // is still there. The row is locked rather than changed, so
            // nothing makes the statement look again; touching the version
            // row does not help either, because the re-check re-evaluates
            // the locked row and leaves the subquery on the old snapshot.
            // Under read committed the only thing that sees the withdrawal
            // is a new statement, which is why this is two.
            const locked = yield* query((k) =>
              k
                .selectFrom('FormulaVersion')
                .select(['language', 'source', 'parameters', 'examples'])
                .where('tenantId', '=', tenantId)
                .where('id', '=', versionId)
                .forShare()
                .executeTakeFirst(),
            )
            if (locked === undefined) return yield* new FormulaTemplateNotFound()
            // a version nobody may see and a version that is not there are
            // the same answer, so that a refusal never says which
            const offered = yield* query((k) =>
              offeredTo(k, tenantId, { userId: as.userId, nodeId })
                .select('v.id as versionId')
                .where('v.id', '=', versionId)
                .executeTakeFirst(),
            )
            if (offered === undefined) return yield* new FormulaTemplateNotFound()
            const content = contentOf(locked)
            const { id: functionId } = yield* query((k) =>
              k
                .insertInto('FormulaFunction')
                .values({
                  tenantId,
                  name: input.name,
                  description: input.description ?? null,
                  // what was published, whole, and no version of its own: its
                  // new author publishes it as theirs or it never runs
                  ...draftColumns(content),
                  createdBy: as.userId,
                  updatedBy: as.userId,
                  copiedFromVersionId: versionId,
                })
                .returning('id')
                .executeTakeFirstOrThrow(),
            )
            // the new draft's history starts with what it was copied from
            yield* appendRevision({
              tenantId,
              functionId,
              revisionNo: 1,
              content,
              savedBy: as.userId,
              origin: 'copied-from-template',
              sourceVersionId: versionId,
            })
            // one act, recorded once: this IS how the function came to
            // exist, so a separate creation entry beside it would say the
            // same thing twice
            yield* audit.record(FormulaTemplateCopied, {
              tenantId,
              actor: actorOf(as),
              target: { id: functionId, label: input.name },
              details: { sourceVersionId: versionId },
            })
            return { functionId }
          }),
        ),
      ),

    shareableNodes: (tenantId, as, options) =>
      Effect.gen(function* () {
        // this IS an rbac scope projection, unlike the audience above: the
        // question is what a permission reaches, which is rbac's own
        // vocabulary rather than a rule about where somebody stands
        const scope = yield* rbac.listAuthorizedScope(as, SHARE)
        if (!scope.tenantWide && scope.anchors.length === 0) {
          return { nodes: [], truncated: false }
        }
        // clamped at both ends. The handler asks through the kit's page
        // helper, and this is the floor under it: an unbounded limit let one
        // request select the whole org tree, and a picker never needs more
        // than a screenful at a time.
        const limit = Math.min(Math.max(1, options?.limit ?? 50), MOST_SHAREABLE_NODES)
        const search = options?.search?.trim() ?? ''
        const rows = yield* database(
          query((k) => {
            const reached = k
              .selectFrom('OrgNode as n')
              // the parent shape a picker needs, never the path: handing
              // over the materialized path publishes the shape of an
              // organization to whoever holds a leaf of it
              .select(['n.id', 'n.name', 'n.depth', 'n.parentId'])
              .where('n.tenantId', '=', tenantId)
              .where('n.deletedAt', 'is', null)
              .where((eb) =>
                scopeCoverage(scope, {
                  id: eb.ref('n.id'),
                  tenantId: eb.ref('n.tenantId'),
                  path: eb.ref('n.path'),
                }),
              )
            const found =
              search === '' ? reached : reached.where('n.name', 'ilike', likeContains(search))
            return found
              .orderBy(sql`path`)
              .limit(limit + 1)
              .execute()
          }),
        )
        return { nodes: rows.slice(0, limit), truncated: rows.length > limit }
      }),

    getSharing: (tenantId, functionId, versionNo, as) =>
      database(
        Effect.gen(function* () {
          const versionId = yield* ownedVersion(tenantId, functionId, versionNo, as, 'none')
          return yield* sharingOf(tenantId, versionId)
        }),
      ),

    replaceSharing: (tenantId, functionId, versionNo, input, as) =>
      database(
        transaction(
          Effect.gen(function* () {
            yield* holdAuthor(as)
            // After the tenant lock, hold the version, then its share rows.
            // A copy reads the version FOR SHARE, so the two linearize
            // instead of racing - the database runs read committed, where
            // each statement sees its own moment
            const versionId = yield* ownedVersion(tenantId, functionId, versionNo, as, 'update')
            const current = yield* scopesOf(tenantId, versionId)
            const held = current.map((scope) => scope.orgNodeId)
            if (sharingToken(held) !== input.expectedToken) {
              return yield* new FormulaSharingConflict()
            }

            // exact duplicates are a spelling, not a decision
            const desired = [...new Set(input.orgNodeIds)]
            // taking everything back names no units at all, and asking the
            // database about an empty list is a question, not an answer
            const found: readonly NodeRow[] =
              desired.length === 0
                ? []
                : yield* query((k) =>
                    k
                      .selectFrom('OrgNode')
                      .select(['id', sql<string>`path::text`.as('path')])
                      .where('tenantId', '=', tenantId)
                      .where('id', 'in', desired)
                      // a template is newly shared only with units still standing
                      .where('deletedAt', 'is', null)
                      .execute(),
                  )
            // Existence first, and on purpose: `canAt` answers false for a
            // node that does not exist, so asking it first would report
            // every typo and every other tenant's id as a permission
            // problem. What is wrong with the request is that it names
            // something that is not there.
            if (found.length !== desired.length) {
              return yield* new BadRequest({
                message: 'one of the units named is not part of this tenant',
              })
            }
            // Redundancy is judged on the FINAL set, never on what is held
            // plus what is added: replacing a college with one of its
            // classes removes the ancestor in the same breath, and reading
            // the union would refuse a request that leaves nothing
            // overlapping. It is a canonicalization at the moment of
            // writing, not an invariant the database keeps - units move,
            // and this plugin does not follow them around.
            for (const node of found) {
              for (const other of found) {
                if (node.id !== other.id && covers(other.path, node.path)) {
                  return yield* new BadRequest({
                    message: 'one unit named is already inside another',
                  })
                }
              }
            }

            const wanted = new Set(desired)
            const added = desired.filter((id) => !held.includes(id))
            const removed = held.filter((id) => !wanted.has(id))
            if (added.length === 0 && removed.length === 0) {
              // nothing was decided; the rows keep the instants they have
              return yield* sharingOf(tenantId, versionId)
            }

            // Widening needs the permission where it widens TO; narrowing
            // never does. An author whose share permission was revoked must
            // still be able to take back what they already offered.
            for (const orgNodeId of added) {
              const allowed = yield* rbac.canAt(as, SHARE, orgNodeId)
              if (!allowed) {
                return yield* new AccessDenied({ reason: 'cannot share formulas to this unit' })
              }
            }

            // A delta, not a rewrite: re-inserting an unchanged row would
            // move its `sharedAt` and `sharedBy` while the audit says
            // nothing about it changed.
            if (removed.length > 0) {
              yield* query((k) =>
                k
                  .deleteFrom('FormulaShareScope')
                  .where('tenantId', '=', tenantId)
                  .where('versionId', '=', versionId)
                  .where('orgNodeId', 'in', removed)
                  .execute(),
              )
            }
            if (added.length > 0) {
              yield* query((k) =>
                k
                  .insertInto('FormulaShareScope')
                  .values(
                    added.map((orgNodeId) => ({
                      tenantId,
                      versionId,
                      orgNodeId,
                      sharedBy: as.userId,
                    })),
                  )
                  .execute(),
              )
            }
            const named = yield* query((k) =>
              k
                .selectFrom('FormulaFunction as f')
                .innerJoin('FormulaVersion as v', (join) =>
                  join.onRef('v.tenantId', '=', 'f.tenantId').onRef('v.functionId', '=', 'f.id'),
                )
                .select(['f.name as formula', 'v.releaseName as release'])
                .where('v.tenantId', '=', tenantId)
                .where('v.id', '=', versionId)
                .executeTakeFirstOrThrow(),
            )
            const units = yield* query((k) =>
              k
                .selectFrom('OrgNode')
                .select(['id', 'name'])
                .where('tenantId', '=', tenantId)
                .where('id', 'in', [...added, ...removed])
                .execute(),
            )
            const nameOf = new Map(units.map(({ id, name }) => [id, name]))
            yield* audit.record(FormulaVersionSharingChanged, {
              tenantId,
              actor: actorOf(as),
              // both of them: a formula has many versions, and one may be called like another's
              target: { id: functionId, label: `${named.formula} ${named.release}` },
              details: {
                versionId,
                addedOrgNodeIds: added,
                removedOrgNodeIds: removed,
                // as the units were called then, whatever becomes of them
                changes: [
                  ...added.map((id) => ({
                    field: 'added',
                    from: null,
                    to: nameOf.get(id) ?? null,
                  })),
                  ...removed.map((id) => ({
                    field: 'removed',
                    from: null,
                    to: nameOf.get(id) ?? null,
                  })),
                ],
              },
            })
            return yield* sharingOf(tenantId, versionId)
          }),
        ),
      ),
  })
})

export const templateLibraryLayer = Layer.effect(FormulaTemplateLibrary, make())
