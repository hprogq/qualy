import { readsOf } from '@qualy/web-rsc/reads'
import { assessmentApi } from '../api.ts'

const reads = readsOf(assessmentApi, 'assessment')

// The reader's own filings in one round, every one of them, read on the
// server as the page's own query reads them (my-entries.ts): the same
// pages, joined the same way, under the same key - so the page finds the
// whole list it would have walked itself.

export const readMyEntries = (batchId: string) => {
  const params = { batchId }
  return reads.whole('listMyEntries', { params, query: {} }, 'entries', (client, query) =>
    client.assessment.listMyEntries({ params, query }),
  )
}
