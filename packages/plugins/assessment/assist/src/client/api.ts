import { Api } from '@qualy/api-kit/local'
import { assistApiGroup } from '../api.ts'

// this plugin's typed client surface: exactly the groups its screens call
export const assistApi = Api.local(assistApiGroup)
