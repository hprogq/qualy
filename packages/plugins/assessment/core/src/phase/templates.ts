import { Effect } from 'effect'
import { translateConstraints } from '@qualy/plugin-database/server/constraints'
import type { Principal } from '@qualy/rbac-contract'
import { AccessDenied } from '@qualy/rbac-contract/effect'
import { MAX_PLAN_PHASES } from '../api/limits.ts'
import type { BatchAuthority } from '../batch/authority.ts'
import { PlanInvalid, TemplateConflict, templateConstraints, TemplateNotFound } from '../errors.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import { reviewPlan } from './engine/edits.ts'
import {
  type PhaseSpecInput,
  phaseTemplateShapeRefusals,
  planTooLong,
  specToEngine,
  templateScopeRefusals,
} from './plan.ts'
import {
  deleteTemplateRow,
  insertTemplate,
  listTemplatesPage,
  oneTemplate,
  type TemplateRow,
  updateTemplateRow,
} from './template-db.ts'

export interface TemplateMethods {
  readonly listTemplates: (
    tenantId: string,
    filter: { kind?: 'timeline' | 'phase'; after?: { name: string; id: string }; limit: number },
    as: Principal,
  ) => Effect.Effect<readonly TemplateRow[], AccessDenied>
  readonly createTemplate: (
    tenantId: string,
    input: {
      name: string
      kind?: 'timeline' | 'phase'
      phases: readonly PhaseSpecInput[]
    },
    as: Principal,
  ) => Effect.Effect<TemplateRow, AccessDenied | TemplateConflict | PlanInvalid>
  readonly updateTemplate: (
    tenantId: string,
    templateId: string,
    input: { name?: string; phases?: readonly PhaseSpecInput[] },
    as: Principal,
  ) => Effect.Effect<TemplateRow, AccessDenied | TemplateConflict | TemplateNotFound | PlanInvalid>
  readonly deleteTemplate: (
    tenantId: string,
    templateId: string,
    as: Principal,
  ) => Effect.Effect<void, AccessDenied | TemplateNotFound>
}

export const makeTemplateMethods = (
  { withDb, rbac }: ServiceContext,
  { roundsHeld }: BatchAuthority,
): TemplateMethods => {
  /**
   * Who may write the tenant's timetable templates.
   *
   * A template belongs to the tenant, not to a unit: it has no owner column
   * and no organizational scope, and every round in the tenant can be built
   * from it. Held-anywhere was the wrong shape for that - one college's
   * batch administrator could edit, and delete, what every other college
   * builds from. Only authority over the whole tenant is wide enough for
   * something that is nobody's in particular, which is the same answer the
   * roster reach gives for a round whose units are gone.
   */
  const templatePermission = (as: Principal) =>
    Effect.flatMap(rbac.listAuthorizedScope(as, BATCH_MANAGE), (held) =>
      held.tenantWide
        ? Effect.void
        : Effect.fail(new AccessDenied({ reason: 'cannot manage assessment timetable templates' })),
    )

  return {
    listTemplates: Effect.fn('Assessment.listTemplates')(function* (tenantId, filter, as) {
      // reading what the tenant offers is part of building a round anywhere
      // in it; only writing one is the whole tenant's business
      yield* roundsHeld(as)
      return yield* dieQuery(withDb(listTemplatesPage(tenantId, filter)))
    }),

    createTemplate: Effect.fn('Assessment.createTemplate')(function* (tenantId, input, as) {
      yield* templatePermission(as)
      if (input.phases.length > MAX_PLAN_PHASES) return yield* planTooLong()
      const kind = input.kind ?? 'timeline'
      // structural rules only; the clock is judged at application. Scopes
      // name batch-local rows, so a tenant-level template cannot carry them.
      const review = reviewPlan(input.phases.map(specToEngine))
      const scoped = templateScopeRefusals(input.phases)
      const shaped = kind === 'phase' ? phaseTemplateShapeRefusals(input.phases) : []
      if (review.refusals.length + scoped.length + shaped.length > 0) {
        return yield* new PlanInvalid({
          refusals: [...review.refusals, ...scoped, ...shaped],
        })
      }
      return yield* withDb(
        insertTemplate({ tenantId, name: input.name, kind, phases: input.phases }),
      ).pipe(
        translateConstraints(templateConstraints),
        Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
      )
    }),

    updateTemplate: Effect.fn('Assessment.updateTemplate')(
      function* (tenantId, templateId, input, as) {
        yield* templatePermission(as)
        if (input.phases !== undefined) {
          if (input.phases.length > MAX_PLAN_PHASES) return yield* planTooLong()
          const existing = yield* dieQuery(withDb(oneTemplate(tenantId, templateId)))
          if (!existing) return yield* new TemplateNotFound()
          const review = reviewPlan(input.phases.map(specToEngine))
          const scoped = templateScopeRefusals(input.phases)
          const shaped = existing.kind === 'phase' ? phaseTemplateShapeRefusals(input.phases) : []
          if (review.refusals.length + scoped.length + shaped.length > 0) {
            return yield* new PlanInvalid({
              refusals: [...review.refusals, ...scoped, ...shaped],
            })
          }
        }
        const updated = yield* withDb(updateTemplateRow(tenantId, templateId, input)).pipe(
          translateConstraints(templateConstraints),
          Effect.catchTag('QueryFailed', (error) => Effect.die(error)),
        )
        if (!updated) return yield* new TemplateNotFound()
        return updated
      },
    ),

    deleteTemplate: Effect.fn('Assessment.deleteTemplate')(function* (tenantId, templateId, as) {
      yield* templatePermission(as)
      const deleted = yield* dieQuery(withDb(deleteTemplateRow(tenantId, templateId)))
      if (!deleted) return yield* new TemplateNotFound()
    }),
  }
}
