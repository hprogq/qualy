'use client'
import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { PlusIcon } from 'lucide-react'
import { ConfirmDialog } from '@qualy/ui/admin'
import {
  ContentsGap,
  ContentsHeading,
  ContentsLine,
  FolioBody,
  FolioHead,
  FolioKey,
  FolioLine,
  FolioPage,
  FolioSheet,
  FolioTabs,
  SaveFoot,
} from '@qualy/ui/folio'
import { Segmented, Status, Tag } from '@qualy/ui/screen'
import { Tabs } from '@qualy/ui/tabs'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { actLog, type ActLogContext, peoplePicker } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  LoadFailure,
  ScreenFill,
  UiSlot,
  useApiQuery,
  useLoadFailure,
  usePageQueryState,
  usePageQueryUpdate,
  usePageTitle,
  useSheetDrafts,
  useSlotOffered,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { accessApi } from './api.ts'
import { AllRoles, type AllTab } from './roles/AllRoles.tsx'
import { GiveRole } from './roles/GiveRole.tsx'
import { NewRole } from './roles/NewRole.tsx'
import { permissionsRead } from './roles/reads.ts'
import { RoleActs } from './roles/RoleActs.tsx'
import { RoleSheet, type RoleTab } from './roles/RoleSheet.tsx'
import { useRolesBack } from './roles/use-roles-back.ts'
import { RolesWaiting } from './roles/RolesWaiting.tsx'
import { useStanding } from './roles/use-standing.ts'
import { kindWords } from './roles/words.ts'
import type { Permission, Role, RoleKind, RoleRules } from './rules/role-rules.ts'
import { useRoleDrafts } from './rules/use-role-drafts.ts'
import * as m from '#messages'

// The roles there are: all of them at once by what they may do, whom they may
// appoint and who may hold them, and one by one.

const LOG = 'log'
const KINDS: readonly RoleKind[] = ['tenant', 'org']
const ROLE_TABS: readonly RoleTab[] = ['codes', 'people', 'who', 'appoint']

const styles = stylex.create({
  says: {
    margin: 0,
    maxWidth: 720,
    fontSize: 14,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  marks: { display: 'inline-flex', alignItems: 'center', gap: 10 },
})

/** the head of one role, with what may be done with it */
function RoleHead({
  role,
  rules,
  refresh,
  standing,
  onOpen,
  onGone,
  onGive,
}: {
  role: Role
  rules: RoleRules
  refresh: () => Promise<unknown>
  standing: ReturnType<typeof useStanding>
  onOpen: (roleId: string) => void
  onGone: () => void
  onGive: (() => void) | undefined
}) {
  const { canManage } = rules.capabilities
  return (
    <FolioHead
      page={m.roles_title()}
      title={role.name}
      contentsLabel={m.role_choose()}
      note={
        <span {...stylex.props(styles.marks)}>
          <Tag>{kindWords(role.kind)}</Tag>
          {role.status !== 'active' && (
            <Status tone={role.status === 'draft' ? 'warn' : 'bad'}>
              {role.status === 'draft' ? m.role_draft() : m.role_disabled()}
            </Status>
          )}
        </span>
      }
      keys={
        <>
          {role.status === 'draft'
            ? canManage && (
                <FolioKey
                  label={m.role_enable()}
                  disabled={standing.isPending}
                  onClick={() => standing.setStatus('active')}
                />
              )
            : onGive !== undefined && (
                <FolioKey
                  data-testid="role-give"
                  icon={PlusIcon}
                  label={m.role_give()}
                  onClick={onGive}
                />
              )}
          {canManage && (
            <RoleActs
              key={role.id}
              role={role}
              rules={rules}
              standing={standing}
              refresh={refresh}
              onOpen={onOpen}
              onGone={onGone}
            />
          )}
        </>
      }
    >
      {role.description !== null && <p {...stylex.props(styles.says)}>{role.description}</p>}
    </FolioHead>
  )
}

function OneRole({
  role,
  rules,
  permissions,
  drafts,
  refresh,
  tab,
  onTab,
  onOpen,
  onGone,
  onHeld,
}: {
  role: Role
  rules: RoleRules
  permissions: readonly Permission[]
  drafts: ReturnType<typeof useRoleDrafts>
  refresh: () => Promise<unknown>
  tab: RoleTab
  onTab: (tab: RoleTab) => void
  onOpen: (roleId: string) => void
  onGone: () => void
  onHeld: (role: Role, what: { readonly name: string; readonly people: number }) => void
}) {
  const standing = useStanding(role, refresh)
  const [giving, setGiving] = useState(false)
  // whom to give it to is chosen out of the directory: without it there is nobody
  const choosesPeople = useSlotOffered(peoplePicker)
  const mayGive = choosesPeople && role.grantable && role.status === 'active' && role.assignable
  const onGive = mayGive ? () => setGiving(true) : undefined
  return (
    <>
      <RoleHead
        role={role}
        rules={rules}
        refresh={refresh}
        standing={standing}
        onOpen={onOpen}
        onGone={onGone}
        onGive={onGive}
      />
      <RoleSheet
        role={role}
        rules={rules}
        permissions={permissions}
        drafts={drafts}
        standing={standing}
        tab={tab}
        onTab={onTab}
        onOpen={onOpen}
        onHeld={onHeld}
        onGive={onGive}
      />
      {giving && <GiveRole open role={role} onDone={refresh} onClose={() => setGiving(false)} />}
    </>
  )
}

function Roles({
  rules,
  permissions,
  refresh,
}: {
  rules: RoleRules
  permissions: readonly Permission[]
  refresh: () => Promise<unknown>
}) {
  const readable = useSlotOffered(actLog)
  const [view] = usePageQueryState('view', '', { history: 'push' })
  const [roleId] = usePageQueryState('role', '', { history: 'push' })
  const [tab] = usePageQueryState('tab')
  const [kind, setKind] = usePageQueryState('kind')
  const write = usePageQueryUpdate()
  const drafts = useRoleDrafts(rules, refresh)
  const { count, says, saving, save, drop } = useSheetDrafts(drafts.draft)
  const [held, setHeld] = useState<{ role: Role; name: string; people: number } | null>(null)
  const [making, setMaking] = useState(false)
  const log = view === LOG && readable
  const role = log ? undefined : rules.roles.find((one) => one.id === roleId)
  const show = (next: { role?: string; view?: string; tab?: string }) =>
    write({ role: '', view: '', q: '', ...next }, { history: 'push' })
  // the same side of another role, where there is one
  const side = ROLE_TABS.find((one) => one === tab) ?? 'codes'
  const allTab: AllTab = side === 'people' ? 'codes' : side
  const shownKind: RoleKind = kind === 'tenant' ? 'tenant' : 'org'
  const openRole = (id: string) => show({ role: id })
  const onTab = (next: string) => write({ tab: next === 'codes' ? '' : next, q: '' })
  const { canManage } = rules.capabilities
  const back = useRolesBack()
  return (
    <>
      <FolioPage
        title={m.roles_title()}
        note={m.role_peopleNote()}
        opened={log ? LOG : (role?.id ?? '')}
        back={back}
        lines={
          <>
            <ContentsLine
              id="all"
              tall
              strong
              name={m.role_all()}
              figure={rules.roles.length}
              chosen={!log && role === undefined}
              onPick={() => show({})}
            />
            {readable && (
              <ContentsLine
                id={LOG}
                name={m.role_log()}
                chosen={log}
                onPick={() => show({ view: LOG })}
              />
            )}
            <ContentsGap />
            {KINDS.map((one) => {
              const mine = rules.roles.filter((each) => each.kind === one)
              return (
                mine.length > 0 && (
                  <div key={one}>
                    <ContentsHeading>{kindWords(one)}</ContentsHeading>
                    {mine.map((each) => (
                      <ContentsLine
                        key={each.id}
                        id={each.id}
                        name={each.name}
                        quiet={each.status === 'disabled'}
                        {...(each.people === 0
                          ? {}
                          : { figure: m.role_figure({ count: each.people }) })}
                        {...(each.status === 'draft'
                          ? { mark: <Tag outline>{m.role_draft()}</Tag> }
                          : {})}
                        chosen={role?.id === each.id}
                        onPick={() => openRole(each.id)}
                      />
                    ))}
                  </div>
                )
              )
            })}
          </>
        }
      >
        <FolioSheet>
          {role !== undefined ? (
            <OneRole
              key={role.id}
              role={role}
              rules={rules}
              permissions={permissions}
              drafts={drafts}
              refresh={refresh}
              tab={side}
              onTab={onTab}
              onOpen={openRole}
              onGone={() => show({})}
              onHeld={(of, what) => setHeld({ role: of, ...what })}
            />
          ) : log ? (
            <>
              <FolioHead
                ruled
                page={m.roles_title()}
                title={m.role_log()}
                contentsLabel={m.role_choose()}
              />
              <FolioBody>
                <UiSlot
                  token={actLog}
                  context={{ kinds: ['iam.role', 'iam.role-grant'] } satisfies ActLogContext}
                />
              </FolioBody>
            </>
          ) : (
            <>
              <FolioHead
                page={m.roles_title()}
                title={m.role_all()}
                contentsLabel={m.role_choose()}
                {...(readable
                  ? {
                      handKeys: (
                        <FolioKey label={m.role_log()} onClick={() => show({ view: LOG })} />
                      ),
                    }
                  : {})}
                {...(canManage
                  ? {
                      keys: (
                        <FolioKey
                          data-testid="role-new"
                          icon={PlusIcon}
                          label={m.role_new()}
                          onClick={() => setMaking(true)}
                        />
                      ),
                    }
                  : {})}
              />
              <Tabs value={allTab} onValueChange={onTab} variant="line">
                <FolioLine
                  tail={
                    allTab === 'codes' ? (
                      <Segmented
                        label={m.role_reach()}
                        value={shownKind}
                        onChange={(next) => setKind(next === 'org' ? '' : next)}
                        options={[
                          { value: 'org', label: m.roles_orgGroup() },
                          { value: 'tenant', label: m.roles_tenantGroup() },
                        ]}
                      />
                    ) : undefined
                  }
                >
                  <FolioTabs
                    label={m.role_all()}
                    chosen={allTab}
                    tabs={[
                      { value: 'codes', name: m.role_tabCodes() },
                      { value: 'appoint', name: m.role_tabAppoint() },
                      { value: 'who', name: m.role_tabWho() },
                    ]}
                  />
                </FolioLine>
              </Tabs>
              <AllRoles
                rules={rules}
                permissions={permissions}
                drafts={drafts}
                tab={allTab}
                kind={shownKind}
                gone={roleId !== ''}
                onOpen={openRole}
                onHeld={(of, what) => setHeld({ role: of, ...what })}
              />
            </>
          )}
          {count > 0 && !log && (
            <SaveFoot
              says={m.unsaved({ count })}
              {...(says[0] === undefined ? {} : { note: says[0] })}
              dropLabel={m.drop()}
              saveLabel={m.save()}
              saving={saving}
              onDrop={drop}
              onSave={() => void save()}
            />
          )}
        </FolioSheet>
      </FolioPage>
      <ConfirmDialog
        open={held !== null}
        title={held === null ? '' : m.rules_heldTitle({ name: held.name })}
        description={
          held === null
            ? ''
            : m.role_heldSays({ count: held.people, name: held.name, role: held.role.name })
        }
        confirmLabel={m.rules_seePeople()}
        cancelLabel={commonMessages.action_cancel()}
        onCancel={() => setHeld(null)}
        onConfirm={() => {
          if (held === null) return
          setHeld(null)
          show({ role: held.role.id, tab: 'people' })
        }}
      />
      {making && (
        <NewRole
          rules={rules}
          kind={allTab === 'codes' ? shownKind : 'org'}
          refresh={refresh}
          onMade={(id) => show({ role: id, tab: '' })}
          onClose={() => setMaking(false)}
        />
      )}
    </>
  )
}

export default function RolesPage() {
  usePageTitle(m.roles_title())
  const query = useApiQuery(accessApi)
  const queries = useQueryClient()
  const failures = useLoadFailure()
  const rules = useQuery(query.access.getRoleRules.queryOptions())
  const permissions = useQuery(query.access.listPermissions.queryOptions(permissionsRead))
  const refresh = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: query.access.key() }),
      queries.invalidateQueries({ queryKey: ['audit'] }),
    ])
  const failed = rules.isError ? rules : permissions
  // one order wherever they are listed: the ones of the whole institution first
  const ordered = useMemo(
    () =>
      rules.data && {
        ...rules.data,
        roles: KINDS.flatMap((kind) => rules.data.roles.filter((role) => role.kind === kind)),
      },
    [rules.data],
  )
  return (
    <>
      <ScreenFill />
      {ordered !== undefined && permissions.data !== undefined ? (
        <Roles rules={ordered} permissions={permissions.data.permissions} refresh={refresh} />
      ) : !failed.isError ? (
        <RolesWaiting />
      ) : (
        <FolioPage title={m.roles_title()} opened="">
          <FolioSheet>
            <FolioHead ruled page={m.roles_title()} title={m.roles_title()} />
            <FolioBody inset>
              <LoadFailure
                failure={failures.of(failed.error)}
                retrying={failed.isFetching}
                onRetry={() => void failed.refetch()}
              />
            </FolioBody>
          </FolioSheet>
        </FolioPage>
      )}
    </>
  )
}
