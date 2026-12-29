import { Api } from '@qualy/api-kit/local'
import { agreementsApiGroup } from '../api.ts'

export const agreementsApi = Api.local(agreementsApiGroup)

export type { OwnAgreement } from '../api.ts'
