import { HttpApiClient } from 'effect/http-api'
import { Api } from '@qualy/api-kit/local'
import { accessApiGroup } from '@qualy/plugin-rbac/api'
import { identityApiGroup } from '../api.ts'
import { loginIconApiGroup } from '../api/login-icons.ts'
import { selfApiGroup } from '../api/self.ts'
import { sessionApiGroup } from '../api/session.ts'

// This plugin's typed client surface: its own groups plus the one neighbour
// contract its screens call - the user screens grant roles, which is rbac's
// api. Importing the GROUP is the whole point of the contract leaf: the
// client types come from the neighbour's schema without a runtime edge.
export const authApi = Api.local(
  identityApiGroup,
  sessionApiGroup,
  selfApiGroup,
  loginIconApiGroup,
  accessApiGroup,
)

// the same contract where an address is needed rather than a call: a door's
// uploaded icon is an <img src>
export const authUrls = HttpApiClient.urlBuilder(authApi)
