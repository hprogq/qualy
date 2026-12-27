'use client'
import * as stylex from '@stylexjs/stylex'
import { AsyncSection } from '@qualy/ui/admin'
import { FolioBody, FolioHead, FolioPage, FolioPart, FolioSheet } from '@qualy/ui/folio'
import { OutlineForm } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { ScreenFill, useApiQuery, useLoadFailure, usePageTitle } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { type UnitStep, UnitSteps } from '@qualy/web-table/unit-steps'
import { permissionsOf } from './account/own-roles.ts'
import { RoleLine } from './account/RoleLine.tsx'
import { accessApi } from './api.ts'
import { GRANT_FRESH_MS } from './grant-presenter.ts'
import { GrantOrigin } from './GrantOrigin.tsx'
import * as m from '#messages'

// The reader's own roles, read only: where they stand with what they hold at
// each unit, what they hold inside one thing alone, and what all of the first
// lets them do. Who holds what is decided elsewhere, so it answers the one
// question somebody brings: why can I do this, or why can I not.

const styles = stylex.create({
  said: { margin: 0 },
  quiet: { color: tokens.mutedForeground },
  groups: { margin: 0 },
  group: {
    display: 'grid',
    gridTemplateColumns: {
      default: '132px minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 16,
    rowGap: 2,
    paddingBlock: 11,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  names: { margin: 0, textWrap: 'pretty' },
})

export default function AccountRolesPage() {
  usePageTitle(m.account_title())
  const query = useApiQuery(accessApi)
  const failures = useLoadFailure()
  const listed = useList()
  const read = useQuery({
    ...query.access.listSelfRoles.queryOptions({}),
    staleTime: GRANT_FRESH_MS,
  })
  const roles = read.data?.roles ?? []
  const units = read.data?.units ?? []
  const own = roles.filter(({ resource }) => resource === null)
  const within = roles.filter(({ resource }) => resource !== null)
  const at = (unitId: string) =>
    own.filter(({ target }) => target.kind === 'org-node' && target.orgNodeId === unitId)
  const whole = own.filter(({ target }) => target.kind === 'tenant')
  const known = new Set(units.map(({ id }) => id))
  const elsewhere = new Map(
    own.flatMap(({ target }) =>
      target.kind === 'org-node' && !known.has(target.orgNodeId)
        ? [[target.orgNodeId, target.orgNodeName] as const]
        : [],
    ),
  )
  const under = (of: typeof own) =>
    of.length === 0 ? {} : { under: of.map((role) => <RoleLine key={role.grantId} role={role} />) }
  const steps: readonly UnitStep[] = [
    ...(whole.length === 0 ? [] : [{ id: 'whole', name: m.role_wholeTenant(), ...under(whole) }]),
    ...units.map((unit, k) => ({
      ...unit,
      own: k === units.length - 1,
      apart: k === 0 && whole.length > 0,
      ...under(at(unit.id)),
    })),
    ...[...elsewhere].map(([id, name]) => ({ id, name, apart: true, ...under(at(id)) })),
  ]
  const everything = own.some(({ allPermissions }) => allPermissions)
  const permissions = permissionsOf(own)
  const many = permissions.reduce((sum, { names }) => sum + names.length, 0)
  return (
    <>
      <ScreenFill from="tablet" />
      <FolioPage title={m.account_title()} opened="">
        <FolioSheet>
          <FolioHead ruled page={m.account_title()} title={m.account_title()} />
          <FolioBody data-testid="account-roles">
            <AsyncSection
              pending={read.isPending}
              error={read.isError ? failures.of(read.error) : null}
              retrying={read.isFetching}
              headingLevel={3}
              loadingLabel={commonMessages.state_loading()}
              retryLabel={commonMessages.action_retry()}
              onRetry={() => void read.refetch()}
              skeleton={
                <FolioPart name={m.person_places()}>
                  <OutlineForm rows={4} />
                </FolioPart>
              }
            >
              <FolioPart name={m.person_places()} note={m.account_note()}>
                <UnitSteps steps={steps} />
              </FolioPart>
              {within.length > 0 && (
                <FolioPart ruled name={m.person_within()}>
                  {within.map((role) => (
                    <RoleLine
                      key={role.grantId}
                      role={role}
                      where={
                        <GrantOrigin
                          grant={{
                            id: role.grantId,
                            roleName: role.roleName,
                            resource: role.resource,
                            validFrom: role.validFrom,
                            validUntil: role.validUntil,
                          }}
                        />
                      }
                    />
                  ))}
                </FolioPart>
              )}
              <FolioPart
                ruled
                last
                name={m.account_permissions()}
                {...(everything || many === 0
                  ? {}
                  : { note: m.account_permissionsMany({ count: many }) })}
                data-testid="account-permissions"
              >
                {everything ? (
                  <p {...stylex.props(styles.said)}>{m.account_all()}</p>
                ) : permissions.length === 0 ? (
                  <p {...stylex.props(styles.said, styles.quiet)}>{m.account_empty()}</p>
                ) : (
                  <dl {...stylex.props(styles.groups)}>
                    {permissions.map(({ group, names }) => (
                      <div key={group} {...stylex.props(styles.group)}>
                        <dt {...stylex.props(styles.quiet)}>
                          {group === '' ? m.account_other() : group}
                        </dt>
                        <dd {...stylex.props(styles.names)}>{listed(names)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </FolioPart>
            </AsyncSection>
          </FolioBody>
        </FolioSheet>
      </FolioPage>
    </>
  )
}
