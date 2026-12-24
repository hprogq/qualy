import { Effect, Stream } from 'effect'
import { HttpServerResponse } from 'effect/http'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { presentAttachmentMetadata } from '@qualy/plugin-storage/server'
import { listed } from '../../api/shared.ts'
import { servedTypeOf } from '../../attachment/served-type.ts'
import { AttachmentUnavailable } from '../../errors.ts'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'

/** the wire's target, with its id lists normalised to arrays */
const targetOf = (
  target:
    | { readonly kind: 'people'; readonly participantIds: string | readonly string[] }
    | {
        readonly kind: 'organization'
        readonly orgNodeIds: string | readonly string[]
        readonly userTypeIds: string | readonly string[]
      },
) =>
  target.kind === 'people'
    ? ({ kind: 'people', participantIds: listed(target.participantIds) } as const)
    : ({
        kind: 'organization',
        orgNodeIds: listed(target.orgNodeIds),
        userTypeIds: listed(target.userTypeIds),
      } as const)

/**
 * An opened file as a download.
 *
 * The response wears the file's own name: the url ends in /content, and
 * without a disposition every save would be called "content" with no
 * extension. A download, never a document, and never in the uploader's own
 * words about the type (§19) - a cited file is written by whoever is being
 * reviewed, and a workbook by whoever filled it in. Previewing does not need
 * the door to relax: a picture draws through `<img>`, which ignores the
 * disposition, and the document viewer fetches the bytes and types the blob
 * itself.
 */
const downloadOf = (opened: {
  readonly meta: { readonly filename: string; readonly declaredMime: string; readonly size: bigint }
  readonly target:
    | { readonly kind: 'redirect'; readonly url: string }
    | { readonly kind: 'stream'; readonly body: AsyncIterable<Uint8Array> }
}) => {
  if (opened.target.kind === 'redirect') {
    return HttpServerResponse.redirect(opened.target.url, {
      status: 302,
      headers: { 'cache-control': 'private, no-store' },
    })
  }
  const filename = opened.meta.filename
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replaceAll('"', "'")
  // RFC 5987: percent-encode everything outside attr-char, including the
  // quote/paren/star set encodeURIComponent leaves alone
  const starred = encodeURIComponent(filename).replace(
    /['()*!]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  return HttpServerResponse.stream(
    Stream.fromAsyncIterable(opened.target.body, (error) => error),
    {
      contentType: servedTypeOf(opened.meta.declaredMime),
      contentLength: Number(opened.meta.size),
      headers: {
        'content-disposition': `attachment; filename="${fallback}"; filename*=UTF-8''${starred}`,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
      },
    },
  )
}

export const administrativeHandlers = handlersOf({
  administrativeImportTemplate: Effect.fn('assessment.administrativeImportTemplate.handler')(
    function* ({ params }) {
      const assessment = yield* Assessment
      const principal = yield* CurrentUser
      // the workbook's own headings are the product's Chinese ones; the
      // locale only chooses the words for enum choices inside it
      const template = yield* assessment.administrativeImportTemplate(
        principal.tenantId,
        params.itemId,
        'zh-CN',
        principal,
      )
      return downloadOf({
        meta: {
          filename: template.filename,
          declaredMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          size: BigInt(template.bytes.byteLength),
        },
        target: {
          kind: 'stream',
          body: (async function* () {
            yield template.bytes
          })(),
        },
      })
    },
  ),

  prepareAdministrativeImportUpload: Effect.fn(
    'assessment.prepareAdministrativeImportUpload.handler',
  )(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const ticket = yield* assessment.prepareAdministrativeImportUpload(
      principal.tenantId,
      params.batchId,
      payload,
      principal,
    )
    return {
      reservationId: ticket.reservationId,
      attachmentId: ticket.attachmentId,
      grant: { driver: ticket.grant.driver, payload: ticket.grant.payload },
      expiresAt: new Date(ticket.expiresAt).toISOString(),
    }
  }),

  completeAdministrativeImportUpload: Effect.fn(
    'assessment.completeAdministrativeImportUpload.handler',
  )(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.completeAdministrativeImportUpload(
      principal.tenantId,
      params.reservationId,
      principal,
    )
  }),

  commitAdministrativeImport: Effect.fn('assessment.commitAdministrativeImport.handler')(
    function* ({ params, payload }) {
      const assessment = yield* Assessment
      const principal = yield* CurrentUser
      return yield* assessment.commitAdministrativeImport(
        principal.tenantId,
        params.batchId,
        payload,
        principal,
      )
    },
  ),

  previewAdministrativeImport: Effect.fn('assessment.previewAdministrativeImport.handler')(
    function* ({ params, payload }) {
      const assessment = yield* Assessment
      const principal = yield* CurrentUser
      return yield* assessment.previewAdministrativeImport(
        principal.tenantId,
        params.batchId,
        payload,
        principal,
      )
    },
  ),

  listAdministrativeImports: Effect.fn('assessment.listAdministrativeImports.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
    return yield* assessment.listAdministrativeImports(
      principal.tenantId,
      params.batchId,
      {
        page: pageNumber(query.page),
        limit,
      },
      principal,
    )
  }),

  getAdministrativeImport: Effect.fn('assessment.getAdministrativeImport.handler')(function* ({
    params,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getAdministrativeImport(principal.tenantId, params.importId, principal)
  }),

  listAdministrativeImportRows: Effect.fn('assessment.listAdministrativeImportRows.handler')(
    function* ({ params, query }) {
      const assessment = yield* Assessment
      const principal = yield* CurrentUser
      const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
      return yield* assessment.listAdministrativeImportRows(
        principal.tenantId,
        params.importId,
        {
          page: pageNumber(query.page),
          limit,
        },
        principal,
      )
    },
  ),

  describeAdministrativeImportSource: Effect.fn(
    'assessment.describeAdministrativeImportSource.handler',
  )(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const id = yield* assessment.administrativeImportSourceId(
      principal.tenantId,
      params.importId,
      principal,
    )
    const files = yield* presentAttachmentMetadata(principal.tenantId, [id])
    const file = files[0]
    if (file === undefined) return yield* new AttachmentUnavailable()
    return file
  }),

  reverseAdministrativeImport: Effect.fn('assessment.reverseAdministrativeImport.handler')(
    function* ({ params, payload }) {
      const assessment = yield* Assessment
      const principal = yield* CurrentUser
      return yield* assessment.reverseAdministrativeImport(
        principal.tenantId,
        params.importId,
        payload,
        principal,
      )
    },
  ),

  listAdministrativeEntries: Effect.fn('assessment.listAdministrativeEntries.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
    const units = listed(query.orgNodeIds).sort()
    return yield* assessment.listAdministrativeEntries(
      principal.tenantId,
      params.batchId,
      {
        ...(query.q !== undefined ? { q: query.q } : {}),
        ...(query.entryId !== undefined ? { entryId: query.entryId } : {}),
        ...(query.itemId !== undefined ? { itemId: query.itemId } : {}),
        ...(query.source !== undefined ? { source: query.source } : {}),
        ...(query.status !== undefined ? { status: query.status } : {}),
        ...(units.length > 0 ? { orgNodeIds: units } : {}),
        ...(query.orgScope !== undefined ? { orgScope: query.orgScope } : {}),
        page: pageNumber(query.page),
        limit,
      },
      principal,
    )
  }),

  previewAdministrativeRecord: Effect.fn('assessment.previewAdministrativeRecord.handler')(
    function* ({ params, payload }) {
      const assessment = yield* Assessment
      const principal = yield* CurrentUser
      const seen = yield* assessment.previewAdministrativeRecord(
        principal.tenantId,
        params.batchId,
        {
          itemId: payload.itemId,
          expectedItemRevisionId: payload.expectedItemRevisionId,
          target: targetOf(payload.target),
          ...(payload.excludedParticipantIds === undefined
            ? {}
            : { excludedParticipantIds: listed(payload.excludedParticipantIds) }),
          payload: payload.payload,
          ...(payload.recognition === undefined ? {} : { recognition: payload.recognition }),
          basis: payload.basis,
        },
        principal,
      )
      return {
        item: seen.item,
        requestedCount: seen.requestedCount,
        eligibleCount: seen.eligibleCount,
        blocked: seen.blocked,
        targetFingerprint: seen.targetFingerprint,
      }
    },
  ),

  previewRecordDetermination: Effect.fn('assessment.previewRecordDetermination.handler')(
    function* ({ params, payload }) {
      const assessment = yield* Assessment
      const principal = yield* CurrentUser
      return yield* assessment.previewRecordDetermination(
        principal.tenantId,
        params.batchId,
        payload.itemId,
        payload.values,
        principal,
      )
    },
  ),

  recordAdministrativeBatch: Effect.fn('assessment.recordAdministrativeBatch.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.recordAdministrativeBatch(
      principal.tenantId,
      params.batchId,
      {
        itemId: payload.itemId,
        expectedItemRevisionId: payload.expectedItemRevisionId,
        target: targetOf(payload.target),
        ...(payload.excludedParticipantIds === undefined
          ? {}
          : { excludedParticipantIds: listed(payload.excludedParticipantIds) }),
        expectedTargetFingerprint: payload.expectedTargetFingerprint,
        idempotencyKey: payload.idempotencyKey,
        payload: payload.payload,
        ...(payload.recognition === undefined ? {} : { recognition: payload.recognition }),
        basis: payload.basis,
      },
      principal,
    )
  }),

  listAdministrativeRecords: Effect.fn('assessment.listAdministrativeRecords.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
    const found = yield* assessment.listAdministrativeRecords(
      principal.tenantId,
      params.batchId,
      {
        page: pageNumber(query.page),
        limit,
      },
      principal,
    )
    return { ...found, items: found.items.map(({ targetSpec: _targetSpec, ...row }) => row) }
  }),

  getAdministrativeRecord: Effect.fn('assessment.getAdministrativeRecord.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const act = yield* assessment.getAdministrativeRecord(
      principal.tenantId,
      params.operationId,
      principal,
      query.rowsCursor,
    )
    return {
      id: act.id,
      batchId: act.batchId,
      itemId: act.itemId,
      itemTitle: act.itemTitle,
      itemRevisionId: act.itemRevisionId,
      targetKind: act.targetKind,
      recordedCount: act.recordedCount,
      voidedCount: act.voidedCount,
      createdAt: act.createdAt,
      actorName: act.actorName,
      rowsNextCursor: act.rowsNextCursor,
      rows: act.rows,
      events: act.events,
    }
  }),

  reverseAdministrativeRecord: Effect.fn('assessment.reverseAdministrativeRecord.handler')(
    function* ({ params, payload }) {
      const assessment = yield* Assessment
      const principal = yield* CurrentUser
      return yield* assessment.reverseAdministrativeRecord(
        principal.tenantId,
        params.operationId,
        { reason: payload.reason },
        principal,
      )
    },
  ),
})
