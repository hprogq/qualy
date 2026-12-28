import { readApiExit } from '@qualy/web-rsc/request'
import { settingsApi } from './api.ts'
import { TERMINOLOGY_KEY } from './terminology-key.ts'

/** every term with its words, for its own page and for the one that leads there */
export const terminologyRead = () => ({
  key: TERMINOLOGY_KEY,
  exit: readApiExit(settingsApi, (client) => client.settings.getTerminology({}), {
    key: TERMINOLOGY_KEY,
  }),
})
