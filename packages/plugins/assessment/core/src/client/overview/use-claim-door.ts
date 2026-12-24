import { usePageNavigate } from '@qualy/web-runtime'

/** the way to one of the reader's claims, on their own list */
export const useClaimDoor = (batchId: string) => {
  const navigate = usePageNavigate()
  return (itemId: string, entryId: string, layer: 'detail' | 'entry') =>
    navigate('assessment/batch-my-entries', {
      params: { batchId },
      search:
        layer === 'detail' ? { open: itemId, detail: entryId } : { open: itemId, entry: entryId },
    })
}
