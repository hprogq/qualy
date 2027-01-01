import { useQuery } from '@qualy/web-runtime/query'
import { loadFailureKind, useApiQuery } from '@qualy/web-runtime'
import { client } from './api.ts'
import { FEATURE } from './dock.ts'

// What the assistant can do for this reader here. With nothing open to them
// there is no assistant at all: no key, no panel (§32.111).
export function useAbilities() {
  const query = useApiQuery(client)
  return useQuery({
    ...query.assistant.listAbilities.queryOptions(),
    retry: false,
    refetchInterval: 60000,
  })
}
/** the server said no: one that was not reached has said nothing */
const refused = (error: unknown) =>
  error !== null && !['offline', 'unavailable'].includes(loadFailureKind(error))

/**
 * Whether there is an assistant for this reader. Until that is known it is
 * neither there nor gone: a panel somebody left open is not closed over an
 * answer that is late, or that a document on its way out never got.
 */
export function useNotice() {
  const query = useApiQuery(client)
  const abilities = useAbilities()
  const shut = abilities.data?.visible === false || refused(abilities.error)
  const visible = abilities.data?.visible === true && !shut
  const notice = useQuery({
    ...query.llmFeatures.notice.queryOptions({ params: { code: FEATURE } }),
    enabled: visible,
    retry: false,
    refetchInterval: 60000,
  })
  const gone = shut || (visible && refused(notice.error))
  return { ...notice, gone, available: visible && !!notice.data && !gone }
}
