import { answersOf } from '@qualy/web-rsc/queries'
import { readApiExit, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { settingsApi } from './api.ts'
import { TERMINOLOGY_KEY } from './terminology-key.ts'

export { default } from './TerminologyPage.tsx'

// every term with its words is the whole of the page, and there with it
export const prefetch: SurfacePrefetch = async () => {
  const { state, coming } = await answersOf([
    {
      key: TERMINOLOGY_KEY,
      exit: readApiExit(settingsApi, (client) => client.settings.getTerminology({}), {
        key: TERMINOLOGY_KEY,
      }),
    },
  ])
  return { hydration: state, coming }
}
