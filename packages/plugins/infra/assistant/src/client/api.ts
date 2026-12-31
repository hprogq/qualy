import { HttpApiClient } from 'effect/http-api'
import { Api } from '@qualy/api-kit/local'
import { featuresApi } from '@qualy/plugin-llm/api'
import { assistantApi } from '../api.ts'
export const client = Api.local(assistantApi, featuresApi)
/** for a connection, which is dialled and not asked */
export const urls = HttpApiClient.urlBuilder(client)
