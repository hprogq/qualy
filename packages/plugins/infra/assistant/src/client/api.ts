import { Api } from '@qualy/api-kit/local'
import { featuresApi } from '@qualy/plugin-llm/api'
import { assistantApi } from '../api.ts'
export const client = Api.local(assistantApi, featuresApi)
