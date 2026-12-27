import { Effect } from 'effect'
import { type ExpressionBuilder, sql } from 'kysely'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { query, type Schema } from '../db.ts'
import { FormulaFunctionNotFound } from '../errors.ts'

/**
 * The capability to write scoring formulas at all - tenant-wide, because
 * what somebody authors belongs to them rather than to a unit.
 *
 * Two orthogonal questions, and they must not be merged: this one is
 * whether a person may author formulas; `createdBy` is which formulas are
 * theirs. Holding it grants nothing over anybody else's work, and losing it
 * closes the whole authoring plane - not just the create button.
 */
const AUTHOR = 'assessment.formula.author'

/** who did it, as the audit trail names them */
export const actorOf = (as: Principal) => ({ kind: 'user', userId: as.userId }) as const

/** a function's newest version number and release name, beside the function row */
export const latestOf = (eb: ExpressionBuilder<Schema, 'FormulaFunction'>) => {
  const versions = () =>
    eb
      .selectFrom('FormulaVersion as v')
      .whereRef('v.tenantId', '=', 'FormulaFunction.tenantId')
      .whereRef('v.functionId', '=', 'FormulaFunction.id')
  return [
    versions()
      .select((q) => q.fn.max('v.versionNo').as('n'))
      .as('latestVersionNo'),
    versions()
      .select('v.releaseName')
      .orderBy('v.versionNo', 'desc')
      .limit(1)
      .as('latestReleaseName'),
  ] as const
}

/**
 * Whether the draft says something else than the newest publication; null where
 * there is none. Asked of what both say and not of their numbers: a draft that
 * was put back is another revision of the same.
 */
export const aheadOf = (eb: ExpressionBuilder<Schema, 'FormulaFunction'>) =>
  eb
    .selectFrom('FormulaVersion as v')
    .whereRef('v.tenantId', '=', 'FormulaFunction.tenantId')
    .whereRef('v.functionId', '=', 'FormulaFunction.id')
    .orderBy('v.versionNo', 'desc')
    .limit(1)
    .select(
      sql<boolean>`(${eb.ref('v.source' as never)}, ${eb.ref('v.parameters' as never)}, ${eb.ref('v.examples' as never)})
        is distinct from
        (${eb.ref('FormulaFunction.draftSource')}, ${eb.ref('FormulaFunction.draftParameters')}, ${eb.ref('FormulaFunction.draftExamples')})`.as(
        'ahead',
      ),
    )
    .as('ahead')

/** one function with its newest publication, whoever wrote it */
export const foundRow = (tenantId: string, functionId: string) =>
  query((k) =>
    k
      .selectFrom('FormulaFunction')
      .selectAll()
      .select(latestOf)
      .where('tenantId', '=', tenantId)
      .where('id', '=', functionId)
      .executeTakeFirst(),
  ).pipe(
    Effect.flatMap((row) =>
      row === undefined ? Effect.fail(new FormulaFunctionNotFound()) : Effect.succeed(row),
    ),
  )

/** whose formula it is, and whether they may write one at all */
export const makeAuthority = Effect.gen(function* () {
  const rbac = yield* Rbac

  /**
   * Whether this person may author formulas at all.
   *
   * A tenant-wide capability, so `hasPermission` rather than `canAt`. It
   * guards the WHOLE authoring plane - reading, editing, trying,
   * publishing, archiving - not merely creating: a capability that can be
   * revoked while every URL still works is not a capability.
   */
  const requireAuthor = (as: Principal) =>
    Effect.flatMap(rbac.hasPermission(as, AUTHOR), (allowed) =>
      allowed
        ? Effect.void
        : Effect.fail(new AccessDenied({ reason: 'cannot author scoring formulas' })),
    )

  /** serializes a write with role and account changes, then asks again on this connection */
  const holdAuthor = (as: Principal) =>
    query((k) =>
      k.selectFrom('Tenant').select('id').where('id', '=', as.tenantId).forUpdate().execute(),
    ).pipe(Effect.andThen(requireAuthor(as)))

  /** the gate every authoring road goes through: the capability, then the
   *  ownership - unknown and not-mine read the same */
  const authoringRow = Effect.fnUntraced(function* (functionId: string, as: Principal) {
    yield* requireAuthor(as)
    const row = yield* foundRow(as.tenantId, functionId)
    if (row.createdBy !== as.userId) return yield* new FormulaFunctionNotFound()
    return row
  })

  /**
   * The same row held for writing, in the transaction that writes. Whatever
   * was read before is asked again of it: a save, an archiving or a deletion
   * may have come in between, and the capability may be gone.
   */
  const heldRow = Effect.fnUntraced(function* (functionId: string, as: Principal) {
    yield* holdAuthor(as)
    const row = yield* query((k) =>
      k
        .selectFrom('FormulaFunction')
        .selectAll()
        .where('tenantId', '=', as.tenantId)
        .where('id', '=', functionId)
        .forUpdate()
        .executeTakeFirst(),
    )
    if (row === undefined || row.createdBy !== as.userId) {
      return yield* new FormulaFunctionNotFound()
    }
    return row
  })

  return { requireAuthor, holdAuthor, authoringRow, heldRow }
})

export type Authority = Effect.Success<typeof makeAuthority>
