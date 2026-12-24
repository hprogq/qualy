import { Api } from '@qualy/api-kit/plugin'
import { accessApiGroup } from '../../api.ts'

export const local = Api.local(accessApiGroup)

export const { handlersOf } = Api.handlersIn(local, 'access')
