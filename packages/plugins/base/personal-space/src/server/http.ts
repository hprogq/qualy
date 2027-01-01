import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { Api } from '@qualy/api-kit/plugin'
import { pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Storage } from '@qualy/plugin-storage/server'
import { personalSpaceApiGroup } from '../api.ts'

const PAGE = 20

/** storage, and whose files it is asked about: always those of whoever asks */
const own = Effect.gen(function* () {
  const { tenantId, userId } = yield* CurrentUser
  return { storage: yield* Storage, owner: { tenantId, ownerUserId: userId } }
})

export const personalSpaceApiHandlers = HttpApiBuilder.group(
  Api.local(personalSpaceApiGroup),
  'personalSpace',
  (handlers) =>
    handlers
      .handle(
        'getOwnSpace',
        Effect.fn('personalSpace.get.handler')(function* () {
          const { storage, owner } = yield* own
          const { used, room, uploaded, uploads, days } = yield* storage.personalSpace(owner)
          return {
            used: Number(used),
            room: Number(room),
            uploaded: Number(uploaded),
            uploads: Number(uploads),
            days,
          }
        }),
      )
      .handle(
        'listOwnFiles',
        Effect.fn('personalSpace.list.handler')(function* ({ query }) {
          const { storage, owner } = yield* own
          const size = pageSize(query.limit, PAGE)
          const { files, total, page } = yield* storage.personalFiles(owner, {
            search: query.q,
            order: query.order ?? 'latest',
            page: pageNumber(query.page),
            pageSize: size,
          })
          return {
            items: files.map(({ id, filename, size, createdAt }) => ({
              id,
              name: filename,
              size: Number(size),
              uploadedAt: new Date(createdAt).toISOString(),
            })),
            total,
            page,
            pageSize: size,
          }
        }),
      )
      .handle(
        'removeOwnFiles',
        Effect.fn('personalSpace.remove.handler')(function* ({ payload }) {
          const { storage, owner } = yield* own
          const { files, bytes } = yield* storage.release(owner, payload.ids)
          return { files, bytes: Number(bytes) }
        }),
      ),
)
