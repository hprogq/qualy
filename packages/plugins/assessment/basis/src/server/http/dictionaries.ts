import { Effect } from 'effect'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Dictionaries } from '../../dictionaries/service.ts'
import type { EditionView } from '../../dictionaries/viewing.ts'
import { handlersOf } from './handler.ts'

const editionDto = (edition: EditionView) => ({
  ...edition,
  createdAt: new Date(edition.createdAt).toISOString(),
  updatedAt: new Date(edition.updatedAt).toISOString(),
  publishedAt: edition.publishedAt === null ? null : new Date(edition.publishedAt).toISOString(),
})

export const dictionaryHandlers = handlersOf({
  dictionaryOverview: Effect.fn('assessmentBasis.dictionaryOverview.handler')(function* () {
    return yield* (yield* Dictionaries).overview(yield* CurrentUser)
  }),

  listDictionaries: Effect.fn('assessmentBasis.listDictionaries.handler')(function* ({ query }) {
    const { offered, ...asked } = query
    const { items, ...page } = yield* (yield* Dictionaries).list(yield* CurrentUser, {
      ...asked,
      offered: offered === 'true',
    })
    return {
      ...page,
      items: items.map((one) => ({ ...one, updatedAt: new Date(one.updatedAt).toISOString() })),
    }
  }),

  createDictionary: Effect.fn('assessmentBasis.createDictionary.handler')(function* ({ payload }) {
    return yield* (yield* Dictionaries).create(yield* CurrentUser, payload)
  }),

  createDictionaryFromClause: Effect.fn('assessmentBasis.createDictionaryFromClause.handler')(
    function* ({ params, payload }) {
      const dictionaries = yield* Dictionaries
      return yield* dictionaries.createFromClause(yield* CurrentUser, { ...params, ...payload })
    },
  ),

  getDictionary: Effect.fn('assessmentBasis.getDictionary.handler')(function* ({ params }) {
    const { dictionary, current, draft, editions, ...detail } = yield* (yield* Dictionaries).detail(
      yield* CurrentUser,
      params.dictionaryId,
    )
    return {
      ...detail,
      id: dictionary.id,
      name: dictionary.name,
      withdrawn: dictionary.withdrawnAt !== null,
      updatedAt: new Date(dictionary.updatedAt).toISOString(),
      current: current === null ? null : editionDto(current),
      draft: draft === null ? null : editionDto(draft),
      editions: editions.map(editionDto),
    }
  }),

  renameDictionary: Effect.fn('assessmentBasis.renameDictionary.handler')(function* ({
    params,
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    yield* dictionaries.rename(yield* CurrentUser, params.dictionaryId, payload.name)
  }),

  putDictionaryColumns: Effect.fn('assessmentBasis.putDictionaryColumns.handler')(function* ({
    params,
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.setColumns(
      yield* CurrentUser,
      params.dictionaryId,
      payload.revision,
      payload.columns,
    )
  }),

  listDictionaryRows: Effect.fn('assessmentBasis.listDictionaryRows.handler')(function* ({
    params,
    query,
  }) {
    return yield* (yield* Dictionaries).rows(yield* CurrentUser, params.dictionaryId, query)
  }),

  addDictionaryRows: Effect.fn('assessmentBasis.addDictionaryRows.handler')(function* ({
    params,
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.addRows(yield* CurrentUser, params.dictionaryId, payload.rows)
  }),

  changeDictionaryRow: Effect.fn('assessmentBasis.changeDictionaryRow.handler')(function* ({
    params,
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.changeRow(
      yield* CurrentUser,
      params.dictionaryId,
      params.key,
      payload,
    )
  }),

  removeDictionaryRows: Effect.fn('assessmentBasis.removeDictionaryRows.handler')(function* ({
    params,
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.removeRows(yield* CurrentUser, params.dictionaryId, payload.keys)
  }),

  mergeDictionaryRows: Effect.fn('assessmentBasis.mergeDictionaryRows.handler')(function* ({
    params,
    payload,
  }) {
    return yield* (yield* Dictionaries).mergeRows(yield* CurrentUser, params.dictionaryId, payload)
  }),

  listRepeatedNames: Effect.fn('assessmentBasis.listRepeatedNames.handler')(function* ({
    params,
    query,
  }) {
    return yield* (yield* Dictionaries).repeated(yield* CurrentUser, params.dictionaryId, query)
  }),

  prepareDictionaryUpload: Effect.fn('assessmentBasis.prepareDictionaryUpload.handler')(function* ({
    params,
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    const ticket = yield* dictionaries.prepareUpload(yield* CurrentUser, params.dictionaryId, {
      ...payload,
      size: BigInt(payload.size),
    })
    return {
      reservationId: ticket.reservationId,
      attachmentId: ticket.attachmentId,
      grant: { driver: ticket.grant.driver, payload: ticket.grant.payload as never },
      expiresAt: new Date(ticket.expiresAt).toISOString(),
    }
  }),

  openDictionaryImport: Effect.fn('assessmentBasis.openDictionaryImport.handler')(function* ({
    params,
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.open(yield* CurrentUser, params.dictionaryId, payload.reservationId)
  }),

  previewDictionaryImport: Effect.fn('assessmentBasis.previewDictionaryImport.handler')(function* ({
    params,
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.preview(
      yield* CurrentUser,
      params.dictionaryId,
      params.importId,
      payload,
    )
  }),

  applyDictionaryImport: Effect.fn('assessmentBasis.applyDictionaryImport.handler')(function* ({
    params,
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.apply(
      yield* CurrentUser,
      params.dictionaryId,
      params.importId,
      payload,
    )
  }),

  publishDictionary: Effect.fn('assessmentBasis.publishDictionary.handler')(function* ({ params }) {
    return yield* (yield* Dictionaries).publish(yield* CurrentUser, params.dictionaryId)
  }),

  discardDictionaryDraft: Effect.fn('assessmentBasis.discardDictionaryDraft.handler')(function* ({
    params,
  }) {
    yield* (yield* Dictionaries).discard(yield* CurrentUser, params.dictionaryId)
  }),

  withdrawDictionary: Effect.fn('assessmentBasis.withdrawDictionary.handler')(function* ({
    params,
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    yield* dictionaries.withdraw(yield* CurrentUser, params.dictionaryId, payload.withdrawn)
  }),

  compareDictionaryEditions: Effect.fn('assessmentBasis.compareDictionaryEditions.handler')(
    function* ({ params, query }) {
      return yield* (yield* Dictionaries).compare(yield* CurrentUser, params.dictionaryId, query)
    },
  ),

  listDictionaryUses: Effect.fn('assessmentBasis.listDictionaryUses.handler')(function* ({
    params,
  }) {
    return { uses: yield* (yield* Dictionaries).uses(yield* CurrentUser, params.dictionaryId) }
  }),

  getDictionarySharing: Effect.fn('assessmentBasis.getDictionarySharing.handler')(function* ({
    params,
  }) {
    return yield* (yield* Dictionaries).sharing(yield* CurrentUser, params.dictionaryId)
  }),

  putDictionarySharing: Effect.fn('assessmentBasis.putDictionarySharing.handler')(function* ({
    params,
    payload,
  }) {
    return yield* (yield* Dictionaries).share(yield* CurrentUser, params.dictionaryId, payload)
  }),

  listRoundDictionaries: Effect.fn('assessmentBasis.listRoundDictionaries.handler')(function* ({
    params,
  }) {
    const dictionaries = yield* Dictionaries
    return { dictionaries: yield* dictionaries.choices(yield* CurrentUser, params.batchId) }
  }),

  listQuestionDictionaries: Effect.fn('assessmentBasis.listQuestionDictionaries.handler')(
    function* ({ params }) {
      return { questions: yield* (yield* Dictionaries).bound(yield* CurrentUser, params.batchId) }
    },
  ),

  putQuestionDictionaries: Effect.fn('assessmentBasis.putQuestionDictionaries.handler')(function* ({
    params,
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.bind(yield* CurrentUser, params.batchId, params.itemId, payload)
  }),

  followDictionaryEdition: Effect.fn('assessmentBasis.followDictionaryEdition.handler')(function* ({
    params,
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.follow(yield* CurrentUser, params.batchId, params.itemId, payload)
  }),

  findDictionaryRows: Effect.fn('assessmentBasis.findDictionaryRows.handler')(function* ({
    params,
    query,
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.tryLookup(yield* CurrentUser, params.batchId, params.itemId, [
      query.q,
    ])
  }),
})
