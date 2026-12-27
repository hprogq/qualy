import { answersOf } from '@qualy/web-rsc/queries'
import { readsOf } from '@qualy/web-rsc/reads'
import { renderRequest, type SurfacePrefetch } from '@qualy/web-rsc/request'
import { authApi } from '../api.ts'
import { ATTEMPTS } from '../records/attempts.ts'
import { changesRead, signInDaysRead, signInsRead } from './reads.ts'

export { default } from './AccountActivityPage.tsx'

const reads = readsOf(authApi, 'self')

export const prefetch: SurfacePrefetch = async () => {
  const { url, zone } = renderRequest()
  const changes = changesRead(1, ATTEMPTS)
  const signIns = signInsRead(1, ATTEMPTS)
  const { state, coming } = await answersOf(
    url.searchParams.get('tab') === 'changes'
      ? [
          reads.one('listSelfAccountChanges', changes, (client) =>
            client.self.listSelfAccountChanges(changes),
          ),
        ]
      : [
          reads.one('listSelfSignIns', signIns, (client) => client.self.listSelfSignIns(signIns)),
          // counted by the reader's own days, which a first visit has not said
          ...(zone === undefined
            ? []
            : [
                reads.one('getSelfSignInDays', signInDaysRead(zone), (client) =>
                  client.self.getSelfSignInDays(signInDaysRead(zone)),
                ),
              ]),
        ],
  )
  return { hydration: state, coming }
}
