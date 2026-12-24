import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Card, Segmented, Tag } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { UseCaseApiFailure } from '@qualy/web-i18n'
import { useApi, useApiMutation, usePageNavigate } from '@qualy/web-runtime'
import * as m from '#messages'
import { accessApi } from '../api.ts'
import type { RoleRow } from './model.ts'
import { type RoleFailure, sayRoleFailure } from './refusals.ts'
import { useAccessRefresh } from './use-role-writes.ts'

const styles = stylex.create({
  // the switches, what they mean, and the way out - one bar
  statusBar: {
    display: 'flex',
    alignItems: 'center',
    columnGap: 24,
    rowGap: 12,
    paddingInline: 16,
    paddingBlock: 12,
    flexWrap: 'wrap',
  },
  switch: { display: 'inline-flex', alignItems: 'center', gap: 10 },
  switchLabel: { fontSize: 13, fontWeight: 600 },
  rule: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    width: 1,
    height: 10,
    flexShrink: 0,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)`,
  },
  meaning: {
    minWidth: 0,
    flexGrow: 1,
    flexBasis: '16rem',
    fontSize: 12,
    lineHeight: 1.5,
    color: tokens.mutedForeground,
  },
  removal: { display: 'inline-flex', alignItems: 'center', gap: 10 },
  removalWhy: { fontSize: 12, color: tokens.mutedForeground },
})

/**
 * The two switches that matter most - whether the role is in force, whether
 * it may still be handed out - with what each means said beside them, and
 * the way to remove the role at the far end of the same bar.
 */
export function StandingBar({
  role,
  editable,
  onRefused,
}: {
  role: RoleRow
  editable: boolean
  onRefused: (said: string | null) => void
}) {
  const api = useApi(accessApi)
  const navigate = usePageNavigate()
  const refresh = useAccessRefresh()
  const [standing, setStanding] = useState<
    { status: 'active' | 'disabled' } | { assignable: boolean } | null
  >(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const common = {
    onMutate: () => onRefused(null),
    onSuccess: async () => {
      await refresh()
    },
    onError: (error: UseCaseApiFailure<RoleFailure>) => onRefused(sayRoleFailure(error)),
  }
  const params = { roleId: role.id }
  const setAssignable = useApiMutation({
    ...common,
    mutationFn: (assignable: boolean) =>
      api.access.updateRole({ params, payload: { version: role.version, assignable } }),
  })
  const setStatus = useApiMutation({
    ...common,
    mutationFn: (status: 'active' | 'disabled') =>
      api.access.setRoleStatus({ params, payload: { version: role.version, status } }),
  })
  const remove = useApiMutation({
    ...common,
    mutationFn: () => api.access.deleteRole({ params, query: { version: String(role.version) } }),
    onSuccess: async () => {
      setConfirmingDelete(false)
      await refresh()
      // the page of a role that is gone is a page about nothing
      navigate('rbac/roles')
    },
  })
  return (
    <>
      <Card data-testid="role-standing" data-status={role.status} data-assignable={role.assignable}>
        <div {...stylex.props(styles.statusBar)}>
          <span {...stylex.props(styles.switch)}>
            <span {...stylex.props(styles.switchLabel)}>{m.roles_statusLegend()}</span>
            {editable ? (
              <Segmented
                label={m.roles_statusLegend()}
                value={role.status === 'active' ? 'on' : 'off'}
                onChange={(next) => {
                  if (setStatus.isPending) return
                  // asked about first: everybody holding the role gains or
                  // loses what it grants the moment this lands
                  if (next === 'on' && role.status !== 'active') setStanding({ status: 'active' })
                  if (next === 'off' && role.status === 'active')
                    setStanding({ status: 'disabled' })
                }}
                options={[
                  { value: 'on', label: m.roles_statusOn() },
                  {
                    value: 'off',
                    // a draft has never been in force, which is not the same as switched off
                    label: (role.status === 'draft' ? m.badge_draft : m.roles_statusOff)(),
                  },
                ]}
              />
            ) : (
              <Tag>
                {(role.status === 'active'
                  ? m.roles_statusOn
                  : role.status === 'draft'
                    ? m.badge_draft
                    : m.badge_disabled)()}
              </Tag>
            )}
          </span>
          <span aria-hidden {...stylex.props(styles.rule)} />
          <span {...stylex.props(styles.switch)}>
            <span {...stylex.props(styles.switchLabel)}>{m.roles_assignableLegend()}</span>
            {editable ? (
              <Segmented
                label={m.roles_assignableLegend()}
                value={role.assignable ? 'yes' : 'no'}
                onChange={(next) => {
                  if (setAssignable.isPending) return
                  if ((next === 'yes') !== role.assignable)
                    setStanding({ assignable: next === 'yes' })
                }}
                options={[
                  { value: 'yes', label: m.roles_assignableOn() },
                  { value: 'no', label: m.roles_assignableOff() },
                ]}
              />
            ) : (
              <Tag>{(role.assignable ? m.roles_assignableOn : m.roles_assignableOff)()}</Tag>
            )}
          </span>
          <span {...stylex.props(styles.meaning)}>{m.roles_standingMeaning()}</span>
          {editable && (
            <span
              data-testid="role-removal"
              data-deletable={!role.everGranted}
              {...stylex.props(styles.removal)}
            >
              {/* a role anybody was ever granted, withdrawn or not, only
                  goes by being switched off; once it is, there is nothing
                  left to point at */}
              {role.everGranted && (
                <span
                  data-testid="role-removal-why"
                  data-suggests={role.status === 'disabled' ? 'nothing' : 'disable'}
                  {...stylex.props(styles.removalWhy)}
                >
                  {(role.status === 'disabled'
                    ? m.roles_grantedBeforeDisabled
                    : m.roles_grantedBefore)()}
                </span>
              )}
              <Button
                size="xs"
                variant="outline"
                disabled={role.everGranted}
                onClick={() => setConfirmingDelete(true)}
              >
                {m.roles_delete()}
              </Button>
            </span>
          )}
        </div>
      </Card>
      <ConfirmDialog
        open={confirmingDelete}
        title={m.confirm_deleteTitle()}
        description={m.confirm_deleteBody()}
        confirmLabel={m.action_delete()}
        cancelLabel={m.action_cancel()}
        pending={remove.isPending}
        onConfirm={() => remove.mutate(undefined)}
        onCancel={() => setConfirmingDelete(false)}
      />
      <ConfirmDialog
        open={standing !== null}
        {...(standing !== null && 'status' in standing && standing.status === 'disabled'
          ? { tone: 'destructive' as const }
          : {})}
        title={(standing === null
          ? m.roles_askOn
          : 'status' in standing
            ? standing.status === 'active'
              ? m.roles_askOn
              : m.roles_askOff
            : standing.assignable
              ? m.roles_askGrantable
              : m.roles_askNotGrantable)({ name: role.name })}
        description={
          standing !== null && 'status' in standing
            ? m.roles_askStatusBody({ count: role.grantCount })
            : m.roles_askGrantBody()
        }
        confirmLabel={m.action_confirm()}
        cancelLabel={m.action_cancel()}
        pending={setStatus.isPending || setAssignable.isPending}
        onCancel={() => setStanding(null)}
        onConfirm={() => {
          const asked = standing
          setStanding(null)
          if (asked === null) return
          if ('status' in asked) setStatus.mutate(asked.status)
          else setAssignable.mutate(asked.assignable)
        }}
      />
    </>
  )
}
