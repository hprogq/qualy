import { Api } from '@qualy/api-kit/plugin'
import { basisApiGroup } from '../../api.ts'

export const local = Api.local(basisApiGroup)

export const { handlersOf } = Api.handlersIn(local, 'assessmentBasis')
