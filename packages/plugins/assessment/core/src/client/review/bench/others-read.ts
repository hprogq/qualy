import type { OtherOrder } from '../../../review/other-states.ts'

// What the bench asks for of a person's other claims. A module of its own,
// for the server that reads the first of them on its behalf: the input is
// part of the key the page finds them by.

export const othersRead = (
  instanceId: string,
  search: string,
  order: OtherOrder,
  batchId: string | null = null,
) => ({
  params: { instanceId },
  query: {
    ...(search.trim() === '' ? {} : { search: search.trim() }),
    ...(order === 'near' ? {} : { order }),
    ...(batchId === null ? {} : { batchId }),
  },
})

/** what a server reads for the desk, under the key the desk finds it by */
export const firstOthers = (instanceId: string) => othersRead(instanceId, '', 'near')
