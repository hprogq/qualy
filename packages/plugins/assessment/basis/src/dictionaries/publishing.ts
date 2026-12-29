import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import {
  DictionaryDropped,
  DictionaryReinstated,
  DictionarySharingChange,
  DictionaryWithdrawn,
} from '../actions.ts'
import { actorOf, shelf } from '../charters/access.ts'
import type { LibraryContext } from '../charters/context.ts'
import { db } from '../charters/db.ts'
import { DictionaryChanged, type DictionaryNotFound, DictionaryRefused } from '../errors.ts'
import { makeOffering, type Offer } from '../offering/sharing.ts'
import type { DictionaryAccess } from './access.ts'
import {
  changeDictionary,
  changeEdition,
  countOffered,
  dictionaryOf,
  dropFilesOf,
  dropRowsOf,
  editionOf,
} from './db.ts'

// An edition of a dictionary becoming what is in force, or being let go of;
// and what is in force being withdrawn, or offered to others.

type Refusal = AccessDenied | DictionaryNotFound | DictionaryRefused

export interface PublishingMethods {
  /** everything that was saved is in force from now on, under a name of its own */
  readonly publish: (
    as: Principal,
    id: string,
    input: {
      readonly label: string
      /** what was looked at before it was published: one that was saved since is another */
      readonly editionId: string
      readonly revision: number
    },
  ) => Effect.Effect<{ readonly number: number }, Refusal | DictionaryChanged>
  /** nothing of what was changed is kept; one that was never published goes with it */
  readonly discard: (as: Principal, id: string) => Effect.Effect<void, Refusal>
  readonly withdraw: (as: Principal, id: string, withdrawn: boolean) => Effect.Effect<void, Refusal>
  readonly sharing: (as: Principal, id: string) => Effect.Effect<Offer, DictionaryNotFound>
  readonly share: ReturnType<typeof makeOffering<DictionaryNotFound, DictionaryChanged>>['share']
}

export const makePublishing = (
  context: LibraryContext,
  rbac: Rbac['Service'],
  { hold, seen }: DictionaryAccess,
): PublishingMethods => {
  const { withDb, by, audit, storage } = context

  const offering = makeOffering<DictionaryNotFound, DictionaryChanged>(context, rbac, {
    seen,
    hold,
    changed: () => new DictionaryChanged(),
    unitsOf: (tenantId, id) =>
      shelf.query((k) =>
        k
          .selectFrom('DictionaryShare as s')
          .innerJoin('OrgNode as n', (join) =>
            join.onRef('n.tenantId', '=', 's.tenantId').onRef('n.id', '=', 's.orgNodeId'),
          )
          .select(['n.id', 'n.name'])
          .where('s.tenantId', '=', tenantId)
          .where('s.dictionaryId', '=', id)
          .orderBy('n.path')
          .execute(),
      ),
    write: (as, id, { at, by: userId, added, removed }) =>
      Effect.gen(function* () {
        const { tenantId } = as
        const idsOf = (units: typeof added) => units.map((unit) => unit.id)
        if (removed.length > 0) {
          yield* db.query((k) =>
            k
              .deleteFrom('DictionaryShare')
              .where('tenantId', '=', tenantId)
              .where('dictionaryId', '=', id)
              .where('orgNodeId', 'in', idsOf(removed))
              .execute(),
          )
        }
        if (added.length > 0) {
          yield* db.query((k) =>
            k
              .insertInto('DictionaryShare')
              .values(
                added.map((unit) => ({
                  tenantId,
                  dictionaryId: id,
                  orgNodeId: unit.id,
                  sharedAt: at,
                  sharedBy: userId,
                })),
              )
              .execute(),
          )
        }
        const dictionary = yield* dictionaryOf(tenantId, id)
        yield* audit.record(DictionarySharingChange, {
          tenantId,
          actor: actorOf(as),
          target: { id, label: dictionary?.name ?? id },
          details: {
            addedOrgNodeIds: idsOf(added),
            removedOrgNodeIds: idsOf(removed),
            // as the units were called then, whatever becomes of them
            changes: [
              ...added.map(({ name }) => ({ field: 'added', from: null, to: name })),
              ...removed.map(({ name }) => ({ field: 'removed', from: null, to: name })),
            ],
          },
        })
      }),
  })

  return {
    publish: Effect.fn('Dictionaries.publish')((as, id, { label, editionId, revision }) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            const dictionary = yield* hold(as, id)
            const draft =
              dictionary.draftEditionId === null
                ? null
                : yield* editionOf(tenantId, dictionary.draftEditionId)
            if (draft === null || (draft.number > 1 && draft.changes === 0)) {
              return yield* new DictionaryRefused({ reason: 'nothing-new' })
            }
            if (draft.id !== editionId || draft.revision !== revision) {
              return yield* new DictionaryChanged()
            }
            if (draft.rows === 0) return yield* new DictionaryRefused({ reason: 'empty' })
            if ((yield* countOffered(tenantId, draft)) > 0) {
              return yield* new DictionaryRefused({ reason: 'undecided' })
            }
            const who = yield* by(as)
            if (dictionary.currentEditionId !== null) {
              yield* changeEdition(
                tenantId,
                dictionary.currentEditionId,
                { state: 'replaced' },
                who,
              )
            }
            yield* changeEdition(
              tenantId,
              draft.id,
              {
                state: 'published',
                name: dictionary.name,
                label: label.trim(),
                publishedAt: who.at,
                publishedBy: who.userId,
              },
              who,
            )
            yield* changeDictionary(
              tenantId,
              id,
              {
                currentEditionId: draft.id,
                draftEditionId: null,
                withdrawnAt: null,
                withdrawnBy: null,
              },
              who,
            )
            return { number: draft.number }
          }),
        ),
      ),
    ),

    discard: Effect.fn('Dictionaries.discard')((as, id) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            const dictionary = yield* hold(as, id)
            const draft =
              dictionary.draftEditionId === null
                ? null
                : yield* editionOf(tenantId, dictionary.draftEditionId)
            if (draft === null) return yield* new DictionaryRefused({ reason: 'nothing-new' })
            yield* Effect.forEach(
              yield* dropFilesOf(tenantId, draft),
              (attachmentId) => storage.retire({ tenantId, attachmentId }).pipe(Effect.ignore),
              { discard: true },
            )
            if (dictionary.currentEditionId === null) {
              // its rows and its edition go with it
              yield* db.query((k) =>
                k
                  .deleteFrom('Dictionary')
                  .where('tenantId', '=', tenantId)
                  .where('id', '=', id)
                  .execute(),
              )
              yield* audit.record(DictionaryDropped, {
                tenantId,
                actor: actorOf(as),
                target: { id, label: dictionary.name },
                details: { rows: draft.rows },
              })
              return
            }
            yield* dropRowsOf(tenantId, draft)
            yield* db.query((k) =>
              k
                .deleteFrom('DictionaryEdition')
                .where('tenantId', '=', tenantId)
                .where('id', '=', draft.id)
                .execute(),
            )
            yield* changeDictionary(tenantId, id, { draftEditionId: null }, yield* by(as))
          }),
        ),
      ),
    ),

    withdraw: Effect.fn('Dictionaries.withdraw')((as, id, withdrawn) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const dictionary = yield* hold(as, id)
            if (dictionary.currentEditionId === null) {
              return yield* new DictionaryRefused({ reason: 'not-published' })
            }
            if ((dictionary.withdrawnAt !== null) === withdrawn) return
            const who = yield* by(as)
            yield* changeDictionary(
              as.tenantId,
              id,
              {
                withdrawnAt: withdrawn ? who.at : null,
                withdrawnBy: withdrawn ? who.userId : null,
              },
              who,
            )
            yield* audit.record(withdrawn ? DictionaryWithdrawn : DictionaryReinstated, {
              tenantId: as.tenantId,
              actor: actorOf(as),
              target: { id, label: dictionary.name },
              details: {},
            })
          }),
        ),
      ),
    ),

    sharing: Effect.fn('Dictionaries.sharing')(offering.sharing),
    share: Effect.fn('Dictionaries.share')(offering.share),
  }
}
