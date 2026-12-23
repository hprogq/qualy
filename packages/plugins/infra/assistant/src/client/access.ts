import { useQuery } from '@qualy/web-runtime/query'
import { useApiQuery } from '@qualy/web-runtime'
import { client } from './api.ts'
import { FEATURE } from './dock.ts'

// What the assistant can do for this reader here. With nothing open to them
// there is no assistant at all: no key, no panel (§32.111).
export function useCapabilities() {
  const query = useApiQuery(client)
  return useQuery({
    ...query.assistant.listCapabilities.queryOptions(),
    retry: false,
    refetchInterval: 60000,
  })
}
export function useNotice() {
  const query = useApiQuery(client)
  const capabilities = useCapabilities()
  const visible = capabilities.data?.visible === true && !capabilities.isError
  const notice = useQuery({
    ...query.llmFeatures.notice.queryOptions({ params: { code: FEATURE } }),
    enabled: visible,
    retry: false,
    refetchInterval: 60000,
  })
  return { ...notice, available: visible && !!notice.data && !notice.isError }
}
