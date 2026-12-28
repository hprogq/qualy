import { Effect } from 'effect'
import { sql } from 'kysely'
import { transaction } from '@qualy/plugin-database/server'
import { enqueue } from '@qualy/plugin-tasks/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { CharterOpened, CharterReinstated, CharterWithdrawn } from '../actions.ts'
import { CharterChanged, CharterNotFound, CharterRefused } from '../errors.ts'
import { PLACE, writePassages } from '../search/indexing.ts'
import { actorOf } from './access.ts'
import type { LibraryContext } from './context.ts'
import {
  addClauses,
  callClauses,
  changeEdition,
  clausesIn,
  db,
  doubtsOf,
  editionOf,
  pagesOf,
} from './db.ts'
import { placed } from './places.ts'

// An edition becoming what is in force, and what is in force being taken up
// again to be revised.

type Refusal = AccessDenied | CharterNotFound | CharterRefused

export interface PublishingMethods {
  readonly publish: (
    as: Principal,
    charterId: string,
    revision: number,
    openOriginal: boolean,
  ) => Effect.Effect<{ readonly number: number }, Refusal | CharterChanged>
  /** the edition in force once more, to be put right without another file */
  readonly revise: (
    as: Principal,
    charterId: string,
  ) => Effect.Effect<{ readonly editionId: string }, Refusal>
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
    publish: Effect.fn('Library.publish')((as, charterId, revision, openOriginal) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            const { charter, edition } = yield* holdDraft(as, charterId)
            if (edition.revision !== revision) return yield* new CharterChanged()
            const doubts = yield* doubtsOf(tenantId, edition.id)
            if (doubts.some(({ settled }) => settled === null)) {
              return yield* new CharterRefused({ reason: 'doubts-left' })
            }
            const pages = yield* pagesOf(tenantId, edition.id)
            if (pages.some(({ seen, confirmedAt }) => seen !== null && confirmedAt === null)) {
              return yield* new CharterRefused({ reason: 'pages-left' })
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
            yield* setOriginal(as, charter, edition.title, openOriginal)
            yield* callClauses(tenantId, edition.id, placed(clauses))
            // found by its letters from this moment, and by its meaning a little later
            yield* writePassages(tenantId, edition.id, edition.title, clauses)
            yield* enqueue({ tenantId, kind: PLACE, subject: edition.id })
            return { number: edition.number }
          }),
        ),
      ),
    ),

    revise: Effect.fn('Library.revise')((as, charterId) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            const charter = yield* access.hold(as, charterId)
            if (charter.draftEditionId !== null) {
              return yield* new CharterRefused({ reason: 'draft-there' })
            }
            const current =
              charter.currentEditionId === null
                ? null
                : yield* editionOf(tenantId, charter.currentEditionId)
            if (current === null) return yield* new CharterRefused({ reason: 'not-published' })
            const { at, userId } = yield* by(as)
            const editionId = yield* db.query((k) =>
              sql<{ id: string }>`
                insert into charter_editions (
                  tenant_id, charter_id, number, state, attachment_id, file_name, digest,
                  pages_total, pages_read, paged, title, code, issuer, effective_on, summary,
                  remarks, dropped, reader, created_at, created_by, updated_at, updated_by)
                select tenant_id, charter_id,
                  (select max(o.number) + 1 from charter_editions o
                    where o.tenant_id = e.tenant_id and o.charter_id = e.charter_id),
                  'proofreading', attachment_id, file_name, digest,
                  pages_total, pages_read, paged, title, code, issuer, effective_on, summary,
                  remarks, dropped, reader, ${at}, ${userId}, ${at}, ${userId}
                from charter_editions e
                where e.tenant_id = ${tenantId} and e.id = ${current.id}
                returning id
              `
                .execute(k as never)
                .then(({ rows }) => rows[0]!.id),
            )
            yield* db.query((k) =>
              sql`
                insert into charter_pages (
                  tenant_id, edition_id, number, width, height, lines, seen, unclear,
                  confirmed_at, confirmed_by)
                select tenant_id, ${editionId}, number, width, height, lines, seen, unclear,
                  confirmed_at, confirmed_by
                from charter_pages where tenant_id = ${tenantId} and edition_id = ${current.id}
              `.execute(k as never),
            )
            yield* addClauses(tenantId, editionId, yield* clausesIn(tenantId, current.id))
            yield* db.query((k) =>
              k
                .updateTable('Charter')
                .set({ draftEditionId: editionId, updatedAt: at })
                .where('tenantId', '=', tenantId)
                .where('id', '=', charterId)
                .execute(),
            )
            return { editionId }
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
