import { EVERYTHING } from '../round-claims/reads.ts'

/** the claims of some of the people, on the page of claims, with the way back to this list as it is */
export const claimsOf = (batchId: string, people: readonly string[], left: string) => {
  // whoever is open over the list is not part of the list
  const back = new URLSearchParams(left)
  back.delete('claim')
  return {
    params: { batchId },
    search: {
      item: EVERYTHING,
      who: people.join(','),
      from: 'roster',
      ...(back.size === 0 ? {} : { back: back.toString() }),
    },
  }
}
