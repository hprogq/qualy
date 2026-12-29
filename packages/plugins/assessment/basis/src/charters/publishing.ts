import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import { enqueue } from '@qualy/plugin-tasks/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { CharterOpened, CharterReinstated, CharterWithdrawn } from '../actions.ts'
import { CharterChanged, CharterNotFound, CharterRefused } from '../errors.ts'
import { PLACE, writePassages } from '../search/indexing.ts'
import { actorOf } from './access.ts'
import type { LibraryContext } from './context.ts'
import { callClauses, changeEdition, clausesIn, db, doubtsOf, editionOf } from './db.ts'
import { placed } from './places.ts'
import { aboveOf, wholeOf } from './tree.ts'
import type { Stand } from './writing.ts'

// An edition becoming what is in force, and a charter going out of force and
// back into it.

type Refusal = AccessDenied | CharterNotFound | CharterRefused

export interface PublishingMethods {
  readonly publish: (
    as: Principal,
    charterId: string,
    stand: Stand,
    /** what this edition is called among all of them */
    label: string,
  ) => Effect.Effect<{ readonly number: number }, Refusal | CharterChanged>
  readonly withdraw: (
    as: Principal,
    charterId: string,
    withdrawn: boolean,
  ) => Effect.Effect<void, Refusal>
  readonly openOriginal: (
    as: Principal,
    charterId: string,
    open: boolean,
  ) => Effect.Effect<void, Refusal>
}

export const makePublishing = ({
  withDb,
  by,
  access,
  holdDraft,
  audit,
}: LibraryContext): PublishingMethods => {
  const setOriginal = Effect.fnUntraced(function* (
    as: Principal,
    charter: { readonly id: string; readonly openOriginal: boolean },
    title: string,
    open: boolean,
  ) {
    if (charter.openOriginal === open) return
    const { at } = yield* by(as)
    yield* db.query((k) =>
      k
        .updateTable('Charter')
        .set({ openOriginal: open, updatedAt: at })
        .where('tenantId', '=', as.tenantId)
        .where('id', '=', charter.id)
        .execute(),
    )
    yield* audit.record(CharterOpened, {
      tenantId: as.tenantId,
      actor: actorOf(as),
      target: { id: charter.id, label: title },
      details: { open },
    })
  })

  return {
    publish: Effect.fn('Library.publish')((as, charterId, stand, label) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            const { charter, edition } = yield* holdDraft(as, charterId)
            if (edition.id !== stand.editionId || edition.revision !== stand.revision) {
              return yield* new CharterChanged()
            }
            const doubts = yield* doubtsOf(tenantId, edition.id)
            if (doubts.some(({ settled }) => settled === null)) {
              return yield* new CharterRefused({ reason: 'doubts-left' })
            }
            const clauses = yield* clausesIn(tenantId, edition.id)
            if (!clauses.some(({ kind }) => kind === 'clause')) {
              return yield* new CharterRefused({ reason: 'empty' })
            }
            const { at, userId } = yield* by(as)
            if (charter.currentEditionId !== null) {
              yield* changeEdition(tenantId, charter.currentEditionId, { state: 'replaced' })
            }
            yield* changeEdition(
              tenantId,
              edition.id,
              {
                state: 'published',
                label,
                publishedAt: at,
                publishedBy: userId,
                likeness: null,
                likelyOf: null,
              },
              { at, userId },
            )
            yield* db.query((k) =>
              k
                .updateTable('Charter')
                .set({
                  currentEditionId: edition.id,
                  draftEditionId: null,
                  withdrawnAt: null,
                  withdrawnBy: null,
                  updatedAt: at,
                })
                .where('tenantId', '=', tenantId)
                .where('id', '=', charterId)
                .execute(),
            )
            yield* callClauses(
              tenantId,
              edition.id,
              placed(clauses).map((clause, at) => ({
                ...clause,
                whole: wholeOf(clauses, at),
                above: aboveOf(clauses, at),
              })),
            )
            // found by its letters from this moment, and by its meaning a little later
            yield* writePassages(tenantId, edition.id, edition.title, clauses)
            yield* enqueue({ tenantId, kind: PLACE, subject: edition.id })
            return { number: edition.number }
          }),
        ),
      ),
    ),

    withdraw: Effect.fn('Library.withdraw')((as, charterId, withdrawn) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const charter = yield* access.hold(as, charterId)
            const current =
              charter.currentEditionId === null
                ? null
                : yield* editionOf(as.tenantId, charter.currentEditionId)
            if (current === null) return yield* new CharterRefused({ reason: 'not-published' })
            if ((charter.withdrawnAt !== null) === withdrawn) return
            const { at, userId } = yield* by(as)
            yield* db.query((k) =>
              k
                .updateTable('Charter')
                .set({
                  withdrawnAt: withdrawn ? at : null,
                  withdrawnBy: withdrawn ? userId : null,
                  updatedAt: at,
                })
                .where('tenantId', '=', as.tenantId)
                .where('id', '=', charterId)
                .execute(),
            )
            yield* audit.record(withdrawn ? CharterWithdrawn : CharterReinstated, {
              tenantId: as.tenantId,
              actor: actorOf(as),
              target: { id: charterId, label: current.title },
              details: {},
            })
          }),
        ),
      ),
    ),

    openOriginal: Effect.fn('Library.openOriginal')((as, charterId, open) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const charter = yield* access.hold(as, charterId)
            const edition = yield* editionOf(
              as.tenantId,
              charter.currentEditionId ?? charter.draftEditionId ?? '',
            )
            if (edition === null) return yield* new CharterRefused({ reason: 'not-published' })
            yield* setOriginal(as, charter, edition.title, open)
          }),
        ),
      ),
    ),
  }
}
