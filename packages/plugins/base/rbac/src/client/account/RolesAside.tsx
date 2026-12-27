'use client'
import * as stylex from '@stylexjs/stylex'
import { AsidePart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { accessApi } from '../api.ts'
import { GRANT_FRESH_MS } from '../grant-presenter.ts'
import * as m from '#messages'

/** as many of them as are told beside who the reader is */
const FIRST = 6

const styles = stylex.create({
  line: { display: 'flex', flexWrap: 'wrap', columnGap: 9, paddingBlock: 3 },
  quiet: { color: tokens.mutedForeground },
})

/** the roles the reader holds in the organization, in short; nothing where there are none */
export default function RolesAside() {
  const query = useApiQuery(accessApi)
  const read = useQuery({
    ...query.access.listSelfRoles.queryOptions({}),
    staleTime: GRANT_FRESH_MS,
  })
  const held = (read.data?.roles ?? []).filter(({ resource }) => resource === null)
  if (held.length === 0) return null
  return (
    <AsidePart
      name={m.account_roles()}
      tools={
        <PageLink
          page="rbac/account-roles"
          unavailable={null}
          className={stylex.props(linkStyles.link).className}
        >
          {m.account_look()}
        </PageLink>
      }
    >
      {held.slice(0, FIRST).map(({ grantId, roleName, target }) => (
        <div key={grantId} {...stylex.props(styles.line)}>
          <span>{roleName}</span>
          <span {...stylex.props(styles.quiet)}>
            {target.kind === 'tenant' ? m.role_wholeTenant() : target.orgNodeName}
          </span>
        </div>
      ))}
    </AsidePart>
  )
}
