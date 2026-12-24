import { Api } from '@qualy/api-kit/plugin'
import { identityApiGroup } from '../../api.ts'
import { selfApiGroup } from '../../api/self.ts'
import { sessionApiGroup } from '../../api/session.ts'

export const local = Api.local(identityApiGroup, sessionApiGroup, selfApiGroup)

export const { handlersOf } = Api.handlersIn(local, 'identity')
