import { Effect } from 'effect'
import { sql } from 'kysely'
import { db } from '../db/sql.ts'
import type { ResponseWithin } from '../review/terms.ts'
import type { ChangeEffects, ChangeImpact, FormEffect, ReviewEffect } from './impact.ts'

// What became of the claims there were when a question was saved.
//
// Whoever saves it chooses, and what they chose and what came of it is noted
// in the round's own log, beside every other change of it. A version of the
// question tells it from there.

/** how many claims somebody chose for, and what; no number where it was not noted */
export interface Handling<Choice> {
  readonly claims: number | null
  readonly choice: Choice
}

export interface Handled {
  /** the claims the form as it is now cannot be read by */
  readonly form: {
    readonly inReview: Handling<FormEffect>
    readonly approved: Handling<FormEffect>
    /** until when whoever has to put one right may do so; null for no deadline */
    readonly within: ResponseWithin | null
  } | null
  /** the claims that were being reviewed as the steps changed */
  readonly review:
    | (Handling<ReviewEffect> & {
        readonly landing: 'current-stage' | 'route-start'
        /** how many went over to the new steps */
        readonly moved: number
      })
    | null
  /** the claims that had passed, whose points were worked out anew */
  readonly scoring: { readonly claims: number; readonly changed: number } | null
}

/** what the log of a round notes of it, beside the change itself */
export const handlingNote = (
  { form, review }: Pick<ChangeImpact, 'form' | 'review'>,
  effects: ChangeEffects,
  result: Readonly<Record<string, number>>,
) => ({
  propagation: { form: effects.form ?? null, review: effects.review ?? null },
  propagationResult: result,
  /** how many each choice was about */
  propagationOf: {
    inReview: form.inReview.incompatible,
    approved: form.approved.incompatible,
    open: effects.review?.open === 'reroute-blocked' ? review.blocked : review.open,
  },
})

interface Noted {
  readonly propagation?: {
    readonly form: NonNullable<ChangeEffects['form']> | null
    readonly review: NonNullable<ChangeEffects['review']> | null
  }
  readonly propagationOf?: {
    readonly inReview: number
    readonly approved: number
    readonly open: number
  }
  readonly propagationResult?: { readonly rerouted?: number }
  readonly scoringImpact?: {
    readonly approved: { readonly total: number; readonly amountChanged: number }
  }
}

export const handledOf = (noted: Noted): Handled | null => {
  const { propagation, propagationOf: of, propagationResult: result, scoringImpact } = noted
  const form = propagation?.form ?? null
  const review = propagation?.review ?? null
  // the numbers come with the choice, and a choice about none was no choice
  const chosen = {
    form: form !== null && (of === undefined || of.inReview + of.approved > 0) ? form : null,
    review: review !== null && (of === undefined || of.open > 0) ? review : null,
  }
  const scoring =
    scoringImpact === undefined || scoringImpact.approved.total === 0
      ? null
      : {
          claims: scoringImpact.approved.total,
          changed: scoringImpact.approved.amountChanged,
        }
  if (chosen.form === null && chosen.review === null && scoring === null) return null
  return {
    form:
      chosen.form === null
        ? null
        : {
            inReview: { claims: of?.inReview ?? null, choice: chosen.form.inReview },
            approved: { claims: of?.approved ?? null, choice: chosen.form.approved },
            within: chosen.form.within ?? null,
          },
    review:
      chosen.review === null
        ? null
        : {
            claims: of?.open ?? null,
            choice: chosen.review.open,
            landing: chosen.review.landing ?? 'current-stage',
            moved: result?.rerouted ?? 0,
          },
    scoring,
  }
}

/** by the version it was saved as, for those of these versions there is anything to say of */
export const handledBy = (tenantId: string, batchId: string, revisionIds: readonly string[]) =>
  revisionIds.length === 0
    ? Effect.succeed<ReadonlyMap<string, Handled>>(new Map())
    : db
        .query((k) =>
          sql<{ revision: string; diff: Noted }>`
            select r.diff->'config'->>'newRevisionId' as revision,
              jsonb_build_object('propagation', r.diff->'propagation',
                'propagationOf', r.diff->'propagationOf',
                'propagationResult', r.diff->'propagationResult',
                'scoringImpact', r.diff->'scoringImpact') as diff
            from batch_config_revisions r
            where r.tenant_id = ${tenantId} and r.batch_id = ${batchId}
              and r.diff->'config'->>'newRevisionId' = any(${[...revisionIds]})
          `.execute(k),
        )
        .pipe(
          Effect.map(
            ({ rows }): ReadonlyMap<string, Handled> =>
              new Map(
                rows.flatMap(({ revision, diff }) => {
                  const handled = handledOf(present(diff))
                  return handled === null ? [] : [[revision, handled] as const]
                }),
              ),
          ),
        )

/** what was not noted is null in the row, and absent to whoever reads it */
const present = (noted: Noted): Noted =>
  Object.fromEntries(Object.entries(noted).filter(([, value]) => value !== null)) as Noted
