'use client'
import * as stylex from '@stylexjs/stylex'
import { AsidePart, AsideWaits } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import type { PersonContext } from '@qualy/ui-contract'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { SIGN_INS_SIDE } from '../../../sides.ts'
import { authApi } from '../../api.ts'
import { LatestAttempts } from '../../records/LatestAttempts.tsx'
import { personRead } from './reads.ts'
import { signInsRead } from './SignInsSide.tsx'
import * as m from '#messages'

/** as many of the latest as are told beside who they are */
const LATEST = 4

/** how somebody last came in, for whoever administers their account */
export default function SignInsAside({
  context: { userId, onSection },
}: {
  context: PersonContext
}) {
  const query = useApiQuery(authApi)
  const person = useQuery(query.identity.getUser.queryOptions(personRead(userId)))
  const allowed = person.data?.accountManageable === true
  const latest = useQuery({
    ...query.identity.listUserSignIns.queryOptions(signInsRead(userId, 1, LATEST)),
    enabled: allowed,
  })
  const items = latest.data?.items
  if (person.data !== undefined && !allowed) return null
  if (items === undefined && (latest.isError || person.isError)) return null
  return (
    <AsidePart
      name={m.activity_signIns()}
      {...(items === undefined || items.length === 0
        ? {}
        : {
            tools: (
              <button
                type="button"
                onClick={() => onSection(SIGN_INS_SIDE)}
                {...stylex.props(linkStyles.link)}
              >
                {m.panel_all()}
              </button>
            ),
          })}
    >
      {items === undefined ? <AsideWaits rows={3} /> : <LatestAttempts items={items} />}
    </AsidePart>
  )
}
