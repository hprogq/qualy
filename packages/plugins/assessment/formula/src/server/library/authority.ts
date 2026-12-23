import { Effect } from 'effect'
import type { ExpressionBuilder } from 'kysely'
import type { Orm } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { db, type Schema } from '../db.ts'
import { FormulaFunctionNotFound } from '../errors.ts'
import type { FunctionRow } from './rows.ts'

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

/** one function with its newest publication, whoever wrote it */
export const foundRow = (
  tenantId: string,
  functionId: string,
): Effect.Effect<FunctionRow, FormulaFunctionNotFound, Orm> =>
  db
    .query((k) =>
      k
        .selectFrom('FormulaFunction')
        .selectAll()
        .select(latestOf)
        .where('tenantId', '=', tenantId)
        .where('id', '=', functionId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.orDie,
      Effect.flatMap((row) =>
        row === undefined
          ? Effect.fail(new FormulaFunctionNotFound())
          : Effect.succeed(row as unknown as FunctionRow),
      ),
    )

/** whose formula it is, and whether they may write one at all */
export const makeAuthority = Effect.gen(function* () {
  const rbac = yield* Rbac

  /**
   * Whether this person may author formulas at all.
   *
   * A tenant-wide capability, so `hasPermission` rather than `canAt`. It
   * guards the WHOLE authoring plane - reading, editing, testing,
   * publishing, archiving - not merely creating: a capability that can be
   * revoked while every URL still works is not a capability.
   */
  const requireAuthor = (as: Principal) =>
    Effect.flatMap(rbac.hasPermission(as, AUTHOR), (allowed) =>
      allowed
        ? Effect.void
        : Effect.fail(new AccessDenied({ reason: 'cannot author scoring formulas' })),
    )

  /** Serialize authoring writes with role and account changes, then recheck on this connection. */
  const holdAuthor = (as: Principal) =>
    Effect.gen(function* () {
      yield* db
        .query((k) =>
          k.selectFrom('Tenant').select('id').where('id', '=', as.tenantId).forUpdate().execute(),
        )
        .pipe(Effect.orDie)
      yield* requireAuthor(as)
    })

  /** one function of this author's own; somebody else's reads as absent */
  const ownedRow = (tenantId: string, functionId: string, as: Principal) =>
    foundRow(tenantId, functionId).pipe(
      Effect.tap((row) =>
        row.createdBy === as.userId ? Effect.void : Effect.fail(new FormulaFunctionNotFound()),
      ),
    )

  /** the gate every authoring road goes through: the capability, then the
   *  ownership - unknown and not-mine read the same */
  const authoringRow = (tenantId: string, functionId: string, as: Principal) =>
    requireAuthor(as).pipe(Effect.andThen(ownedRow(tenantId, functionId, as)))

  return { requireAuthor, holdAuthor, ownedRow, authoringRow }
})

export type Authority = Effect.Success<typeof makeAuthority>
