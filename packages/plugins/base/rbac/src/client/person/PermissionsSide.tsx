'use client'
import * as stylex from '@stylexjs/stylex'
import { ShieldOffIcon } from 'lucide-react'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioBody, FolioPart, HandLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PersonContext } from '@qualy/ui-contract'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { PlainTable } from '@qualy/web-table/plain-table'
import { WaitingPlain } from '@qualy/web-table/waiting'
import { accessApi } from '../api.ts'
import { GRANT_FRESH_MS } from '../grant-presenter.ts'
import { GrantOrigin } from '../GrantOrigin.tsx'
import * as m from '#messages'

// What somebody may do, and which of their roles lets them: a line to each
// permission. What they hold inside one thing alone is told before it, since
// it lets them do nothing anywhere else.

type Permission = ApiResult<
  typeof accessApi,
  'access',
  'getUserEffectivePermissions'
>['permissions'][number]

const styles = stylex.create({
  within: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 14,
    rowGap: 2,
    paddingBlock: 9,
    fontSize: 14,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  strong: { fontWeight: 600 },
  over: { paddingBlockEnd: 20 },
  soft: { color: tokens.surfaceMutedForeground },
  from: { display: 'block' },
  where: { color: tokens.mutedForeground },
})

export default function PermissionsSide({ context: { userId } }: { context: PersonContext }) {
  const query = useApiQuery(accessApi)
  const failures = useLoadFailure()
  const listed = useList()
  const read = useQuery(
    query.access.getUserEffectivePermissions.queryOptions({ params: { userId }, query: {} }),
  )
  const grants = useQuery({
    ...query.access.getUserRoleGrants.queryOptions({ params: { userId } }),
    staleTime: GRANT_FRESH_MS,
  })
  const within = (grants.data?.grants ?? []).filter(({ resource }) => resource !== null)
  const rows = read.data?.permissions ?? []
  const place = ({ target }: Permission['sources'][number]) =>
    target.kind === 'tenant'
      ? m.role_wholeTenant()
      : target.coverage === 'subtree'
        ? m.person_atWithBelow({ unit: target.orgNodeName })
        : target.orgNodeName
  /** a role once, with everywhere it is held */
  const sources = ({ sources: all }: Permission) => {
    const byRole = new Map<string, { name: string; places: string[] }>()
    for (const source of all) {
      const role = byRole.get(source.roleId)
      if (role === undefined)
        byRole.set(source.roleId, { name: source.roleName, places: [place(source)] })
      else role.places.push(place(source))
    }
    return [...byRole.values()]
  }
  const columns = [
    { key: 'name', name: m.person_permission(), width: 260 },
    { key: 'group', name: m.person_permissionGroup(), width: 132 },
    { key: 'from', name: m.person_permissionFrom() },
  ]
  return (
    <FolioBody data-testid="person-permissions">
      {within.length > 0 && (
        <FolioPart name={m.person_within()}>
          <div {...stylex.props(styles.over)}>
            {within.map((grant) => (
              <div key={grant.id} {...stylex.props(styles.within)}>
                <span {...stylex.props(styles.strong)}>{grant.roleName}</span>
                {grant.target.kind === 'org-node' && (
                  <span {...stylex.props(styles.soft)}>{grant.target.orgNodeName}</span>
                )}
                <GrantOrigin grant={grant} />
              </div>
            ))}
          </div>
        </FolioPart>
      )}
      <AsyncSection
        pending={read.isPending}
        error={read.isError ? failures.of(read.error) : null}
        retrying={read.isFetching}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void read.refetch()}
        skeleton={<WaitingPlain columns={columns} />}
      >
        {rows.length === 0 ? (
          <Nothing icon={ShieldOffIcon} title={m.person_noPermissions()} />
        ) : (
          <>
            <AtWidth from={768}>
              <PlainTable
                label={m.person_permissions()}
                width={640}
                rows={rows}
                rowKey={({ code }) => code}
                columns={columns}
                cell={(row, column) => {
                  switch (column) {
                    case 'name':
                      return <span {...stylex.props(styles.strong)}>{row.name}</span>
                    case 'group':
                      return <span {...stylex.props(styles.soft)}>{row.group}</span>
                    default:
                      return sources(row).map(({ name, places }) => (
                        <span key={name} {...stylex.props(styles.from)}>
                          {name} <span {...stylex.props(styles.where)}>{listed(places)}</span>
                        </span>
                      ))
                  }
                }}
              />
            </AtWidth>
            <AtWidth below={768}>
              {rows.map((row) => (
                <HandLine
                  key={row.code}
                  name={row.name}
                  under={listed(sources(row).map(({ name }) => name))}
                  end={row.group}
                />
              ))}
            </AtWidth>
          </>
        )}
      </AsyncSection>
    </FolioBody>
  )
}
