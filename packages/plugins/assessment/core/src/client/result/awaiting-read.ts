/** whose claims they are, as the queue finds them */
interface Named {
  readonly businessNo: string | null
  readonly displayName: string
}

/**
 * The claims of one person that wait for the reader's own decision: the
 * reader's queue, searched for whom they are of. A module of its own for the
 * server that reads it as well - the input is part of the key it is found by.
 */
export const awaitingRead = (batchId: string, person: Named) => ({
  params: { batchId },
  query: { limit: '100', search: person.businessNo ?? person.displayName },
})
