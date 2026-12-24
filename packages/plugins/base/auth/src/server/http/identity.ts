import { HttpApiBuilder } from 'effect/http-api'
import { local } from './handler.ts'
import { providerHandlers } from './providers.ts'
import { userTypeHandlers } from './user-types.ts'
import { userHandlers } from './users.ts'

export const identityApiHandlers = HttpApiBuilder.group(local, 'identity', (handlers) =>
  handlers.handleAll({
    ...providerHandlers,
    ...userTypeHandlers,
    ...userHandlers,
  }),
)
