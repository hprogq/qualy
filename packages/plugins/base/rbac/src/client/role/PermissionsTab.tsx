import * as stylex from '@stylexjs/stylex'
import { useEffect, useMemo, useState } from 'react'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  CardEmpty,
  CardFoot,
  FootNote,
  SearchField,
  Spacer,
  Tick,
  TickGrid,
} from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure } from '@qualy/web-runtime'
import * as m from '#messages'
import type { RoleRow } from './model.ts'
import { usePermissionCatalog } from './use-permission-catalog.ts'
import type { RoleDraft } from './use-role-draft.ts'

const styles = stylex.create({
  tabCount: {
    marginLeft: 6,
    fontSize: 11.5,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  toolbar: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    paddingInline: 16,
    paddingBlock: 10,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    flexWrap: 'wrap',
  },
  search: { width: { default: '14rem', [breakpoints.phone]: '100%' } },
  selectAll: {
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 12,
    fontWeight: 500,
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  toolbarNote: { fontSize: 12, color: tokens.mutedForeground },
  group: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    paddingInline: 16,
    paddingBlock: 12,
    borderBottomWidth: { default: 1, ':last-of-type': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  groupHead: { display: 'flex', alignItems: 'baseline', gap: 8 },
  groupTitle: { fontSize: 12, fontWeight: 600 },
  groupCount: { fontSize: 11, fontVariantNumeric: 'tabular-nums', color: tokens.mutedForeground },
  spacer: { flexGrow: 1 },
})

/** how many of the permissions there are the draft carries */
export function PermissionCount({ role, picked }: { role: RoleRow; picked: number }) {
  const catalog = usePermissionCatalog(role)
  return role.holdsEveryPermission ? null : (
    <span {...stylex.props(styles.tabCount)}>
      {m.roles_pickedOf({ picked, total: catalog.data?.permissions.length ?? 0 })}
    </span>
  )
}

/** what the role may do */
export function PermissionsTab({
  role,
  draft,
  editable,
  appointers,
  saving,
  onSave,
}: {
  role: RoleRow
  draft: RoleDraft
  editable: boolean
  /** how many offices appoint this one */
  appointers: number
  saving: boolean
  onSave: () => void
}) {
  const describe = useLoadFailure()
  const catalog = usePermissionCatalog(role)
  const { permissions, setPermissions } = draft
  const [search, setSearch] = useState('')
  useEffect(() => setSearch(''), [role])
  // permissions arrive sorted by code and grouped by whoever declared them;
  // the search narrows what is shown without touching what is ticked, so a
  // reader can find one box in a long catalog and leave the rest alone
  const groups = useMemo(() => {
    const needle = search.trim().toLowerCase()
    const buckets = new Map<
      string,
      { title: string; items: { code: string; label: string; note?: string }[] }
    >()
    for (const permission of catalog.data?.permissions ?? []) {
      const label = permission.name
      if (needle !== '' && !label.toLowerCase().includes(needle)) {
        if (!permission.code.toLowerCase().includes(needle)) continue
      }
      const key = permission.groupKey ?? permission.plugin
      const title = permission.group === null ? m.roles_groupOther() : permission.group
      const bucket = buckets.get(key) ?? { title, items: [] }
      // what the duty amounts to, where its owner wrote that down: a code says
      // nothing to whoever is deciding whether a counsellor should have it
      bucket.items.push({
        code: permission.code,
        label,
        ...(permission.description === null ? {} : { note: permission.description }),
      })
      buckets.set(key, bucket)
    }
    return [...buckets.values()].sort((a, b) => a.title.localeCompare(b.title))
  }, [catalog.data, search])

  const shownCodes = groups.flatMap((group) => group.items.map((item) => item.code))
  const allShownPicked =
    shownCodes.length > 0 && shownCodes.every((code) => permissions.includes(code))

  return (
    <AsyncSection
      pending={catalog.isPending}
      error={catalog.isError ? describe.of(catalog.error) : null}
      retrying={catalog.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void catalog.refetch()}
    >
      <div {...stylex.props(styles.toolbar)}>
        <SearchField
          value={search}
          onChange={setSearch}
          label={m.roles_searchPermissions()}
          xstyle={styles.search}
        />
        {editable && shownCodes.length > 0 && (
          <button
            type="button"
            {...stylex.props(styles.selectAll)}
            onClick={() =>
              setPermissions(
                allShownPicked
                  ? permissions.filter((code) => !shownCodes.includes(code))
                  : [...new Set([...permissions, ...shownCodes])],
              )
            }
          >
            {(allShownPicked ? m.action_selectNone : m.action_selectAll)()}
          </button>
        )}
        <span {...stylex.props(styles.spacer)} />
        <span {...stylex.props(styles.toolbarNote)}>
          {(role.kind === 'org' ? m.roles_catalogOrgOnly : m.roles_catalogTenantOnly)()}
        </span>
      </div>
      {groups.length === 0 ? (
        <CardEmpty>{m.roles_searchEmpty()}</CardEmpty>
      ) : (
        groups.map((group) => (
          <div key={group.title} {...stylex.props(styles.group)} data-testid="permission-group">
            <span {...stylex.props(styles.groupHead)}>
              <span {...stylex.props(styles.groupTitle)}>{group.title}</span>
              <span {...stylex.props(styles.groupCount)}>
                {m.roles_pickedOf({
                  picked: group.items.filter((item) => permissions.includes(item.code)).length,
                  total: group.items.length,
                })}
              </span>
            </span>
            <TickGrid columns={3} flush label={group.title}>
              {group.items.map((item) => (
                <Tick
                  key={item.code}
                  label={item.label}
                  {...(item.note === undefined ? {} : { note: item.note })}
                  checked={permissions.includes(item.code)}
                  disabled={!editable}
                  data-permission={item.code}
                  onChange={(next) =>
                    setPermissions(
                      next
                        ? [...permissions, item.code]
                        : permissions.filter((code) => code !== item.code),
                    )
                  }
                />
              ))}
            </TickGrid>
          </div>
        ))
      )}
      {editable && (
        <CardFoot inset>
          <FootNote>
            {m.roles_memberLine({
              holders: role.grantCount,
              appointers,
            })}
          </FootNote>
          <Spacer />
          <Button
            variant="ghost"
            size="sm"
            disabled={!draft.dirty.permissions}
            onClick={() => draft.discard('permissions')}
          >
            {m.action_discard()}
          </Button>
          <Button size="sm" disabled={!draft.dirty.permissions || saving} onClick={onSave}>
            {m.roles_savePermissions()}
          </Button>
        </CardFoot>
      )}
    </AsyncSection>
  )
}
