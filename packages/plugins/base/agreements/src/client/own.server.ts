import { readsOf } from '@qualy/web-rsc/reads'
import { agreementsApi } from './api.ts'

const reads = readsOf(agreementsApi, 'agreements')

/** everything the reader is or was asked, for a page that begins with it */
export const ownRead = () =>
  reads.one('listSelfAgreements', undefined, (client) => client.agreements.listSelfAgreements())
