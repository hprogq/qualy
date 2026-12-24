import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  CardEmpty,
  CardFoot,
  CardHint,
  Spacer,
  Tick,
  TickGrid,
  UnsavedMark,
} from '@qualy/ui/screen'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import * as m from '#messages'
import { accessApi } from '../api.ts'
import type { RoleRow, TabRead } from './model.ts'
import type { RoleDraft } from './use-role-draft.ts'

/**
 * Which offices this one appoints: the WHAT of granting, beside
 * iam.grant.manage's WHERE. Nothing ticked means it appoints nobody.
 */
export function AppointmentTab({
  role,
  draft,
  editable,
  allRoles,
  grantable,
  saving,
  onSave,
}: {
  role: RoleRow
  draft: RoleDraft
  editable: boolean
  allRoles: TabRead<ApiResult<typeof accessApi, 'access', 'listRoles'>>
  grantable: TabRead<ApiResult<typeof accessApi, 'access', 'getRoleGrantableRoles'>>
  saving: boolean
  onSave: () => void
}) {
  const describe = useLoadFailure()
  const { permissions, grantableIds, setGrantableIds } = draft
  return (
    <AsyncSection
      pending={allRoles.isPending || grantable.isPending}
      error={
        allRoles.isError
          ? describe.of(allRoles.error)
          : grantable.isError
            ? describe.of(grantable.error)
            : null
      }
      retrying={allRoles.isFetching || grantable.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => {
        void allRoles.refetch()
        void grantable.refetch()
      }}
    >
      {permissions.includes(
        role.kind === 'tenant' ? 'iam.tenant-grant.manage' : 'iam.grant.manage',
      ) ? (
        <>
          <TickGrid columns={3} label={m.roles_grantableLegend()}>
            {(allRoles.data?.roles ?? [])
              .filter(
                (candidate) =>
                  candidate.systemKey === null &&
                  candidate.id !== role.id &&
                  candidate.kind === role.kind,
              )
              .map((candidate) => (
                <Tick
                  key={candidate.id}
                  label={candidate.name}
                  checked={grantableIds.includes(candidate.id)}
                  disabled={!editable}
                  onChange={(next) =>
                    setGrantableIds(
                      next
                        ? [...grantableIds, candidate.id]
                        : grantableIds.filter((id) => id !== candidate.id),
                    )
                  }
                />
              ))}
          </TickGrid>
          <CardHint>{m.roles_grantableHint()}</CardHint>
          {editable && (
            <CardFoot inset>
              {draft.dirty.appointment && <UnsavedMark>{m.state_unsaved()}</UnsavedMark>}
              <Spacer />
              <Button
                variant="ghost"
                size="sm"
                disabled={!draft.dirty.appointment}
                onClick={() => draft.discard('appointment')}
              >
                {m.action_discard()}
              </Button>
              <Button size="sm" disabled={!draft.dirty.appointment || saving} onClick={onSave}>
                {m.action_save()}
              </Button>
            </CardFoot>
          )}
        </>
      ) : (
        <CardEmpty>{m.roles_grantableNeedsManage()}</CardEmpty>
      )}
    </AsyncSection>
  )
}
