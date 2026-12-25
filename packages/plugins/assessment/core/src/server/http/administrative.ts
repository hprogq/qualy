import { Effect, Stream } from 'effect'
import { HttpServerResponse } from 'effect/http'
import { CurrentUser } from '@qualy/auth-contract/session'
import { presentAttachmentMetadata } from '@qualy/plugin-storage/server'
import { servedTypeOf } from '../../attachment/served-type.ts'
import { AttachmentUnavailable } from '../../errors.ts'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'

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
  describeAdministrativeImportColumns: Effect.fn(
    'assessment.describeAdministrativeImportColumns.handler',
  )(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.administrativeImportColumns(
      principal.tenantId,
      params.itemId,
      // in the words the workbook itself is headed with
      'zh-CN',
      principal,
    )
  }),

  administrativeImportTemplate: Effect.fn('assessment.administrativeImportTemplate.handler')(
    function* ({ params, query }) {
      const assessment = yield* Assessment
      const principal = yield* CurrentUser
      // the workbook's own headings are the product's Chinese ones; the
      // locale only chooses the words for enum choices inside it
      const template = yield* assessment.administrativeImportTemplate(
        principal.tenantId,
        params.itemId,
        'zh-CN',
        principal,
        query.people ?? 'none',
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
