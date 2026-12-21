import { Api } from '@qualy/api-kit/local'
import { featuresApi, llmApiGroup } from '../api.ts'

// this plugin's typed client surface: exactly the groups its screens call
export const llmApi = Api.local(llmApiGroup, featuresApi)
