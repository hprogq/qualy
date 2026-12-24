import * as stylex from '@stylexjs/stylex'
import { useEffect, useState } from 'react'
import { ConfirmDialog, Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { BandBack, Card, CardEmpty, Screen, Tag } from '@qualy/ui/screen'
import { Tabs, TabsList, TabsTrigger } from '@qualy/ui/tabs'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { RoleHolders } from './RoleHolders.tsx'
import { accessApi } from './api.ts'
import { AppointmentTab } from './role/AppointmentTab.tsx'
import { EligibilityTab } from './role/EligibilityTab.tsx'
import { PermissionCount, PermissionsTab } from './role/PermissionsTab.tsx'
import { RenameDialog } from './role/RenameDialog.tsx'
import { RoleFacts } from './role/RoleFacts.tsx'
import { StandingBar } from './role/StandingBar.tsx'
import type { RoleRow, Tab } from './role/model.ts'
import { useRoleDraft } from './role/use-role-draft.ts'
import { useRoleWrites } from './role/use-role-writes.ts'

// One role, on a page of its own.
//
// The two switches that matter most - whether it is in force, whether it may
// still be handed out - stand first, with what each means said beside them
// and the way to remove the role at the far end of the same bar. Under them,
// one strip of facts that summarises the three things a role is configured
// in, and those three as tabs of one card: what it may do, who may hold it,
// which offices it appoints. Tabs rather than columns because the three are
// wildly different heights, and side by side two of them are always mostly
// empty.

const styles = stylex.create({
  tabsRow: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    paddingInline: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    overflowX: 'auto',
  },
  tabList: { gap: 0 },
  tab: { height: 42, paddingInline: 12, fontSize: 13 },
})

export function RoleEditor({ role, canManage }: { role: RoleRow; canManage: boolean }) {
  const query = useApiQuery(accessApi)
  const [tab, setTab] = useState<Tab>('permissions')
  const [feedback, setFeedback] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [leaving, setLeaving] = useState<Tab | null>(null)
  // an active role's duties change live under every holder and every future
  // appointment, so that save states its blast radius before it lands
  const [confirmingPermissions, setConfirmingPermissions] = useState(false)

  const options = useQuery(query.access.getRoleOptions.queryOptions())
  // the canonical administrator role is fixed wherever changing it would
  // lock a tenant out of its own administration; it also appoints everything
  // by being what it is, so it has no appointment list to edit
  const locked = role.systemKey !== null
  const editable = canManage && !locked
  // Who this office may appoint. Candidates are roles of the SAME kind
  // only - an org office held somewhere can never execute a tenant-wide
  // appointment, and the server refuses the edge - and the office must
  // itself carry the matching grant administration before it can appoint
  // anybody: an edge that waits for some other role of the holder's to make
  // it work is exactly what the model no longer allows.
  const allRoles = useQuery(query.access.listRoles.queryOptions({ query: {} }))
  const grantable = useQuery({
    ...query.access.getRoleGrantableRoles.queryOptions({ params: { roleId: role.id } }),
    enabled: !locked,
  })
  const appointers = grantable.data?.appointedBy.length ?? 0

  const draft = useRoleDraft(role, grantable.data?.roleIds)
  // a different record is a different form, and so is one a save brought back
  useEffect(() => setFeedback(null), [role])
  const writes = useRoleWrites(role, draft, {
    onRefused: setFeedback,
    onPermissionsSettled: () => setConfirmingPermissions(false),
  })
  /** saves the permissions, an active role's only once their reach was said out loud */
  const savePermissions = (then?: { readonly onSuccess: () => void }) => {
    // A draft is nobody's duty yet and saves quietly. An active role IS a
    // duty: everyone holding it changes the moment this lands, and every
    // office appointing it hands out the new shape from now on - said out
    // loud, with the real numbers.
    if (role.status === 'active') setConfirmingPermissions(true)
    else writes.permissions.mutate(undefined, then)
  }
  /** save the open tab the way its own button would, then go where the reader was going */
  const saveTabThen = (next: Tab) => {
    const go = { onSuccess: () => setTab(next) }
    // an active role's permissions are confirmed first; the reader moves on
    // from there
    if (tab === 'permissions') savePermissions(go)
    else if (tab === 'eligibility') writes.eligibility.mutate(undefined, go)
    else if (tab === 'appointment') writes.appointment.mutate(undefined, go)
  }

  return (
    <Screen
      back={
        <BandBack as={PageLink} page="rbac/roles">
          {m.roles_back()}
        </BandBack>
      }
      title={role.name}
      titleAside={
        <>
          <Tag>{(role.kind === 'tenant' ? m.roles_tenantGroup : m.roles_orgGroup)()}</Tag>
          {locked && <Tag>{m.badge_system()}</Tag>}
        </>
      }
      description={(locked
        ? m.roles_systemHint
        : role.kind === 'tenant'
          ? m.roles_tenantGroupHint
          : m.roles_orgGroupHint)()}
      actions={
        editable && (
          <Button variant="outline" size="sm" onClick={() => setRenaming(true)}>
            {m.action_rename()}
          </Button>
        )
      }
    >
      <Feedback message={feedback} />

      <StandingBar role={role} editable={editable} onRefused={setFeedback} />
      <RoleFacts
        role={role}
        locked={locked}
        userTypes={options.data?.userTypes ?? []}
        orgTypes={options.data?.orgTypes ?? []}
        roles={allRoles.data?.roles ?? []}
        appoints={grantable.data?.roleIds ?? []}
      />

      <Card data-testid="role-config" data-tab={tab}>
        <div {...stylex.props(styles.tabsRow)}>
          <Tabs
            value={tab}
            onValueChange={(next) => {
              // what is unsaved on the tab being left is asked about rather
              // than kept silently behind a tab nobody is looking at
              if (draft.dirty[tab]) setLeaving(next as Tab)
              else setTab(next as Tab)
            }}
          >
            <TabsList xstyle={styles.tabList}>
              <TabsTrigger value="permissions" xstyle={styles.tab}>
                {m.roles_tabPermissions()}
                <PermissionCount role={role} picked={draft.permissions.length} />
              </TabsTrigger>
              <TabsTrigger value="eligibility" xstyle={styles.tab}>
                {m.roles_tabEligibility()}
              </TabsTrigger>
              {!locked && (
                <TabsTrigger value="appointment" xstyle={styles.tab}>
                  {m.roles_tabAppointment()}
                </TabsTrigger>
              )}
              <TabsTrigger value="holders" xstyle={styles.tab}>
                {m.roles_factHolders()}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {tab === 'permissions' &&
          (role.holdsEveryPermission ? (
            <CardEmpty>{m.roles_everyPermission()}</CardEmpty>
          ) : (
            <PermissionsTab
              role={role}
              draft={draft}
              editable={editable}
              appointers={appointers}
              saving={writes.permissions.isPending}
              onSave={() => savePermissions()}
            />
          ))}
        {tab === 'eligibility' && locked && <CardEmpty>{m.roles_exemptHint()}</CardEmpty>}
        {tab === 'eligibility' && !locked && (
          <EligibilityTab
            role={role}
            draft={draft}
            editable={editable}
            options={options}
            saving={writes.eligibility.isPending}
            onSave={() => writes.eligibility.mutate(undefined)}
          />
        )}
        {tab === 'holders' && <RoleHolders roleId={role.id} />}
        {tab === 'appointment' && !locked && (
          <AppointmentTab
            role={role}
            draft={draft}
            editable={editable}
            allRoles={allRoles}
            grantable={grantable}
            saving={writes.appointment.isPending}
            onSave={() => writes.appointment.mutate(undefined)}
          />
        )}
      </Card>

      <RenameDialog role={role} open={renaming} onClose={() => setRenaming(false)} />
      <ConfirmDialog
        open={confirmingPermissions}
        title={m.roles_confirmPermissionsTitle()}
        description={m.roles_confirmPermissionsBody({ holders: role.grantCount, appointers })}
        confirmLabel={m.action_save()}
        cancelLabel={m.action_cancel()}
        pending={writes.permissions.isPending}
        onConfirm={() => writes.permissions.mutate(undefined)}
        onCancel={() => setConfirmingPermissions(false)}
      />
      <FormDialog
        open={leaving !== null}
        title={m.roles_leaveTabTitle()}
        description={m.roles_leaveTabBody()}
        onClose={() => setLeaving(null)}
        footer={
          <>
            <Button variant="outline" onClick={() => setLeaving(null)}>
              {m.action_cancel()}
            </Button>
            <Button
              variant="outline"
              data-testid="leave-discard"
              onClick={() => {
                const next = leaving
                setLeaving(null)
                draft.discard(tab)
                if (next !== null) setTab(next)
              }}
            >
              {m.action_discard()}
            </Button>
            <Button
              data-testid="leave-save"
              onClick={() => {
                const next = leaving
                setLeaving(null)
                if (next !== null) saveTabThen(next)
              }}
            >
              {m.action_save()}
            </Button>
          </>
        }
      >
        {null}
      </FormDialog>
    </Screen>
  )
}
