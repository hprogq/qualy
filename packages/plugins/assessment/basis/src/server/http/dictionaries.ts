import { Effect } from 'effect'
import { HttpServerResponse } from 'effect/http'
import { CurrentUser } from '@qualy/auth-contract/session'
import type { BoundDictionary } from '../../dictionaries/binding.ts'
import { Dictionaries } from '../../dictionaries/service.ts'
import type { EditionView } from '../../dictionaries/viewing.ts'
import { handlersOf } from './handler.ts'

const editionDto = (edition: EditionView) => ({
  ...edition,
  createdAt: new Date(edition.createdAt).toISOString(),
  updatedAt: new Date(edition.updatedAt).toISOString(),
  publishedAt: edition.publishedAt === null ? null : new Date(edition.publishedAt).toISOString(),
})

const at = (time: Date | null) => time?.toISOString() ?? null

const boundDto = ({ later, ...one }: BoundDictionary) => ({
  ...one,
  publishedAt: at(one.publishedAt),
  later: later === null ? null : { ...later, publishedAt: at(later.publishedAt) },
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
      items: items.map((one) => ({
        ...one,
        publishedAt: new Date(one.publishedAt).toISOString(),
      })),
    }
  }),

  listPendingDictionaries: Effect.fn('assessmentBasis.listPendingDictionaries.handler')(function* ({
    query,
  }) {
    const { items, ...page } = yield* (yield* Dictionaries).pending(yield* CurrentUser, query)
    return {
      ...page,
      items: items.map((one) => ({ ...one, broughtAt: new Date(one.broughtAt).toISOString() })),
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

  getDictionarySheet: Effect.fn('assessmentBasis.getDictionarySheet.handler')(function* ({
    params,
    query,
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.sheet(yield* CurrentUser, params.dictionaryId, {
      edition: query.edition,
      from: Number(query.from ?? 0),
    })
  }),

  getDictionarySource: Effect.fn('assessmentBasis.getDictionarySource.handler')(function* ({
    params,
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.source(yield* CurrentUser, params.dictionaryId, params.attachmentId)
  }),

  exportDictionary: Effect.fn('assessmentBasis.exportDictionary.handler')(function* ({
    params,
    query,
  }) {
    const dictionaries = yield* Dictionaries
    const { bytes } = yield* dictionaries.workbook(
      yield* CurrentUser,
      params.dictionaryId,
      query.edition,
    )
    return HttpServerResponse.uint8Array(bytes, {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      headers: { 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
    })
  }),

  putDictionarySheet: Effect.fn('assessmentBasis.putDictionarySheet.handler')(function* ({
    params,
    payload,
  }) {
    return yield* (yield* Dictionaries).save(yield* CurrentUser, params.dictionaryId, payload)
  }),

  copyDictionary: Effect.fn('assessmentBasis.copyDictionary.handler')(function* ({
    params,
    payload,
  }) {
    return yield* (yield* Dictionaries).copy(yield* CurrentUser, params.dictionaryId, payload)
  }),

  prepareDictionaryUpload: Effect.fn('assessmentBasis.prepareDictionaryUpload.handler')(function* ({
    payload,
  }) {
    const dictionaries = yield* Dictionaries
    const ticket = yield* dictionaries.prepareUpload(yield* CurrentUser, {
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
    payload,
  }) {
    return yield* (yield* Dictionaries).open(yield* CurrentUser, payload.reservationId)
  }),

  listDictionaryImportRows: Effect.fn('assessmentBasis.listDictionaryImportRows.handler')(
    function* ({ params, query }) {
      return yield* (yield* Dictionaries).importRows(yield* CurrentUser, {
        importId: params.importId,
        tables: query.tables.split(',').map(Number),
        from: Number(query.from ?? 0),
      })
    },
  ),

  createDictionariesFromFiles: Effect.fn('assessmentBasis.createDictionariesFromFiles.handler')(
    function* ({ payload }) {
      return yield* (yield* Dictionaries).make(yield* CurrentUser, payload)
    },
  ),

  publishDictionary: Effect.fn('assessmentBasis.publishDictionary.handler')(function* ({
    params,
    payload,
  }) {
    return yield* (yield* Dictionaries).publish(yield* CurrentUser, params.dictionaryId, payload)
  }),

  readDictionaryImportAgain: Effect.fn('assessmentBasis.readDictionaryImportAgain.handler')(
    function* ({ params }) {
      yield* (yield* Dictionaries).readAgain(yield* CurrentUser, params.importId)
    },
  ),

  dropDictionaryImport: Effect.fn('assessmentBasis.dropDictionaryImport.handler')(function* ({
    params,
  }) {
    yield* (yield* Dictionaries).dropImport(yield* CurrentUser, params.importId)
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
    return yield* (yield* Dictionaries).uses(yield* CurrentUser, params.dictionaryId)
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

  listRoundDictionaryRows: Effect.fn('assessmentBasis.listRoundDictionaryRows.handler')(function* ({
    params,
    query: { edition, ...asked },
  }) {
    const dictionaries = yield* Dictionaries
    return yield* dictionaries.rowsFor(yield* CurrentUser, params.batchId, params.dictionaryId, {
      ...asked,
      editionId: edition,
    })
  }),

  listRoundDictionaryChanges: Effect.fn('assessmentBasis.listRoundDictionaryChanges.handler')(
    function* ({ params, query }) {
      const dictionaries = yield* Dictionaries
      return yield* dictionaries.changesFor(
        yield* CurrentUser,
        params.batchId,
        params.dictionaryId,
        query,
      )
    },
  ),

  describeDictionaries: Effect.fn('assessmentBasis.describeDictionaries.handler')(function* ({
    params,
    query,
  }) {
    const dictionaries = yield* Dictionaries
    const named = yield* dictionaries.named(
      yield* CurrentUser,
      params.batchId,
      query.ids.split(',').map((one) => {
        const [id = '', editionId] = one.split(':')
        return { id, editionId }
      }),
    )
    return { dictionaries: named.map(boundDto) }
  }),

  listQuestionDictionaries: Effect.fn('assessmentBasis.listQuestionDictionaries.handler')(
    function* ({ params }) {
      const questions = yield* (yield* Dictionaries).bound(yield* CurrentUser, params.batchId)
      return {
        questions: questions.map(({ itemId, dictionaries }) => ({
          itemId,
          dictionaries: dictionaries.map(boundDto),
        })),
      }
    },
  ),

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
