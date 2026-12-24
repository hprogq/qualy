import { Api } from '@qualy/api-kit/plugin'
import { assessmentApiGroup } from '../../api.ts'

export const local = Api.local(assessmentApiGroup)

export const { handlersOf, rawHandler } = Api.handlersIn(local, 'assessment')
