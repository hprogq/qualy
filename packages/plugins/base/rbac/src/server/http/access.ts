import { HttpApiBuilder } from 'effect/http-api'
import { grantHandlers } from './grants.ts'
import { local } from './handler.ts'
import { roleHandlers } from './roles.ts'

export const accessApiHandlers = HttpApiBuilder.group(local, 'access', (handlers) =>
  handlers.handleAll({ ...roleHandlers, ...grantHandlers }),
)
