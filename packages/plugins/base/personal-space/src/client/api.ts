import { Api } from '@qualy/api-kit/local'
import { personalSpaceApiGroup } from '../api.ts'

export const spaceApi = Api.local(personalSpaceApiGroup)
export type { OwnFile } from '../api.ts'

export const ROWS = 20
export type Order = 'latest' | 'largest'
/** a page of the files, as the page asks for it and the server reads it ahead */
export const filesRead = (page: number, { q, order }: { q: string; order: Order }) => ({
  query: {
    page: String(page),
    limit: String(ROWS),
    ...(q === '' ? {} : { q }),
    ...(order === 'latest' ? {} : { order }),
  },
})
