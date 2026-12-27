'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { AsyncSection, ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioPart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Status } from '@qualy/ui/screen'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useLingering } from '@qualy/ui/use-lingering'
import type { PersonPlacesContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { type UnitStep, UnitSteps } from '@qualy/web-table/unit-steps'
import { accessApi } from '../api.ts'
import { GRANT_FRESH_MS } from '../grant-presenter.ts'
import { TermDialog } from '../roles/HolderActs.tsx'
import { grantRefusalWords } from '../rules/grant-words.ts'
import { GivePeople } from './GivePeople.tsx'
import * as m from '#messages'

// Where somebody stands and the roles they hold there: the ones of the whole
// institution first, then down to their own unit, then wherever else they hold
// one. What is held inside something else - a round, say - is not of the
// organization, and is told with their permissions.

type Grant = ApiResult<typeof accessApi, 'access', 'getUserRoleGrants'>['grants'][number]

const styles = stylex.create({
  tools: { display: 'inline-flex', gap: 8 },
  held: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 42,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 2,
    marginBlockStart: 7,
    paddingBlock: 8,
    paddingInline: 12,
    borderRadius: 9,
    fontSize: 14,
    lineHeight: '20px',
    backgroundColor: tokens.surfaceInset,
  },
  name: { fontWeight: 600 },
  facts: { display: 'inline-flex', flexWrap: 'wrap', columnGap: 12, color: tokens.mutedForeground },
  acts: {
    display: 'inline-flex',
    gap: 14,
    marginInlineStart: 'auto',
    fontSize: 13,
  },
})

export default function PersonRoles({ context }: { context: PersonPlacesContext }) {
  const { userId, name, units, onMove, onChanged } = context
  const api = useApi(accessApi)
  const query = useApiQuery(accessApi)
  const queries = useQueryClient()
  const failures = useLoadFailure()
  const when = useWhen()
  const [giving, setGiving] = useState(false)
  const [revoking, setRevoking] = useState<Grant | null>(null)
  const [dating, setDating] = useState<Grant | null>(null)
  const read = useQuery({
    ...query.access.getUserRoleGrants.queryOptions({ params: { userId } }),
    staleTime: GRANT_FRESH_MS,
  })
  const grants = (read.data?.grants ?? []).filter(({ resource }) => resource === null)
  const mayGive = read.data?.grantable.tenant === true || read.data?.grantable.organization === true
  const refresh = async () => {
    await queries.invalidateQueries({ queryKey: query.access.key() })
    onChanged()
  }
  const revoke = useApiMutation({
    mutationFn: (grantId: string) => api.access.takeRolesBack({ payload: { grantIds: [grantId] } }),
    onSuccess: () => {
      toast.success(m.person_revoked())
      setRevoking(null)
    },
    onError: (error) => {
      toast.error(grantRefusalWords(error))
      setRevoking(null)
    },
    onSettled: refresh,
  })
  const line = (grant: Grant) => (
    <div key={grant.id} data-grant={grant.id} {...stylex.props(styles.held)}>
      <span {...stylex.props(styles.name)}>{grant.roleName}</span>
      <span {...stylex.props(styles.facts)}>
        {grant.target.kind === 'org-node' && (
          <span>
            {grant.target.coverage === 'subtree' ? m.role_withBelow() : m.role_unitOnly()}
          </span>
        )}
        {grant.validUntil !== null && (
          <span>{m.role_untilDayOf({ day: when.dayUntil(Date.parse(grant.validUntil)) })}</span>
        )}
      </span>
      {grant.roleStatus === 'disabled' && <Status tone="bad">{m.role_disabled()}</Status>}
      {grant.manageable && (
        <span {...stylex.props(styles.acts)}>
          <button type="button" onClick={() => setDating(grant)} {...stylex.props(linkStyles.link)}>
            {m.role_date()}
          </button>
          <button
            type="button"
            onClick={() => setRevoking(grant)}
            {...stylex.props(linkStyles.link)}
          >
            {m.role_revoke()}
          </button>
        </span>
      )}
    </div>
  )
  const at = (unitId: string) =>
    grants.filter(({ target }) => target.kind === 'org-node' && target.orgNodeId === unitId)
  const whole = grants.filter(({ target }) => target.kind === 'tenant')
  const known = new Set(units.map(({ id }) => id))
  const elsewhere = new Map(
    grants.flatMap(({ target }) =>
      target.kind === 'org-node' && !known.has(target.orgNodeId)
        ? [[target.orgNodeId, target.orgNodeName] as const]
        : [],
    ),
  )
  const under = (of: readonly Grant[]) => (of.length === 0 ? {} : { under: of.map(line) })
  const steps: readonly UnitStep[] = [
    ...(whole.length === 0 ? [] : [{ id: 'whole', name: m.role_wholeTenant(), ...under(whole) }]),
    ...units.map((unit, k) => ({
      ...unit,
      own: k === units.length - 1,
      apart: k === 0 && whole.length > 0,
      ...under(at(unit.id)),
    })),
    ...[...elsewhere].map(([id, unitName]) => ({
      id,
      name: unitName,
      apart: true,
      ...under(at(id)),
    })),
  ]
  // what is asked stays on the window while it goes away
  const asked = useLingering(revoking)
  const askedAt =
    asked?.target.kind === 'org-node' ? asked.target.orgNodeName : m.role_wholeTenant()
  return (
    <FolioPart
      ruled
      name={m.person_places()}
      tools={
        <span {...stylex.props(styles.tools)}>
          {onMove !== undefined && (
            <Button variant="outline" size="sm" onClick={onMove}>
              {m.person_move()}
            </Button>
          )}
          {mayGive && (
            <Button variant="outline" size="sm" onClick={() => setGiving(true)}>
              {m.person_give()}
            </Button>
          )}
        </span>
      }
      data-testid="person-roles"
    >
      <UnitSteps steps={steps} />
      {read.isError && read.data === undefined && (
        <AsyncSection
          pending={false}
          error={failures.of(read.error)}
          retrying={read.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void read.refetch()}
        >
          {null}
        </AsyncSection>
      )}
      {giving && (
        <GivePeople
          open
          people={[{ id: userId, name }]}
          onDone={refresh}
          onClose={() => setGiving(false)}
        />
      )}
      {dating !== null && (
        <TermDialog
          grantIds={[dating.id]}
          until={dating.validUntil}
          onDone={refresh}
          onClose={() => setDating(null)}
        />
      )}
      <ConfirmDialog
        open={revoking !== null}
        tone="destructive"
        title={m.person_revokeTitle({ name, role: asked?.roleName ?? '' })}
        description={m.person_revokeSays({ unit: askedAt })}
        confirmLabel={m.role_revoke()}
        cancelLabel={commonMessages.action_cancel()}
        pending={revoke.isPending}
        onCancel={() => setRevoking(null)}
        onConfirm={() => revoking !== null && revoke.mutate(revoking.id)}
      />
    </FolioPart>
  )
}
