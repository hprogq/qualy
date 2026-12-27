import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Checkbox } from '@qualy/ui/checkbox'
import { AsidePart, FolioAside, FolioBody, FolioNote, FolioPart, FolioSplit } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Nothing } from '@qualy/ui/nothing'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Marked } from '@qualy/web-table/marked'
import { Seek } from '@qualy/web-table/seek'
import { accessApi } from '../api.ts'
import {
  carries,
  isKept,
  type Permission,
  permissionsFor,
  type Role,
  type RoleRules,
} from '../rules/role-rules.ts'
import type { RoleDrafts } from '../rules/use-role-drafts.ts'
import { holdersRead } from './reads.ts'
import * as m from '#messages'

// What one role may do, group by group; beside it who gains and loses by a
// change of it, and the roles that are nearly the same.

/** as many of its holders as are named beside it */
const NAMED = 6
/** as many roles as are said to be like it */
const NEAR = 3

const styles = stylex.create({
  seek: {
    paddingBlockStart: 14,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
  },
  one: {
    display: 'grid',
    gridTemplateColumns: '18px minmax(0, 1fr) auto',
    alignItems: 'start',
    columnGap: 12,
    minHeight: 44,
    paddingBlock: 11,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '21px',
  },
  presses: { cursor: 'pointer' },
  box: { marginBlockStart: 2 },
  on: { fontWeight: 600 },
  says: { display: 'block', fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  moved: { fontSize: 13 },
  fresh: { color: tokens.successForeground },
  gone: { color: tokens.warningForeground },
  act: { fontSize: 13 },
  person: {
    display: 'flex',
    minHeight: 30,
    alignItems: 'baseline',
    gap: 8,
    fontSize: 14,
    lineHeight: '30px',
  },
  strong: { flexShrink: 0, fontWeight: 500 },
  quiet: { color: tokens.mutedForeground },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  bones: { display: 'flex', flexDirection: 'column', gap: 12 },
})

/** the first few who hold it */
function Holders({ role }: { role: Role }) {
  const query = useApiQuery(accessApi)
  const read = useQuery({
    ...query.access.listRoleGrants.queryOptions(holdersRead(role.id)),
    enabled: role.people > 0,
  })
  if (role.people === 0) return <span {...stylex.props(styles.quiet)}>{m.role_nobody()}</span>
  if (read.data === undefined) {
    return read.isError ? null : (
      <div {...stylex.props(styles.bones)}>
        <Skeleton height={16} width="70%" />
        <Skeleton height={16} width="56%" />
      </div>
    )
  }
  const people = new Map(read.data.items.map((grant) => [grant.userId, grant]))
  const named = [...people.values()].slice(0, NAMED)
  return (
    <>
      {named.map((grant) => (
        <div key={grant.id} {...stylex.props(styles.person)}>
          <span {...stylex.props(styles.strong)}>{grant.userDisplayName}</span>
          <span {...stylex.props(styles.quiet, styles.cut)}>
            {grant.target.kind === 'tenant' ? m.role_wholeTenant() : grant.target.orgNodeName}
          </span>
        </div>
      ))}
      {role.people > named.length && (
        <span {...stylex.props(styles.quiet)}>{m.role_peopleInAll({ count: role.people })}</span>
      )}
    </>
  )
}

export function RolePermissions({
  role,
  rules,
  permissions,
  drafts,
  onOpen,
}: {
  role: Role
  rules: RoleRules
  permissions: readonly Permission[]
  drafts: RoleDrafts
  onOpen: (roleId: string) => void
}) {
  const [words, setWords] = useState('')
  const all = useMemo(() => permissionsFor(permissions, role.kind), [permissions, role.kind])
  const mayTurn = rules.capabilities.canManage && !isKept(role)
  const sought = words.trim().toLowerCase()
  const shown = all.filter((one) =>
    `${one.name} ${one.description ?? ''} ${one.code}`.toLowerCase().includes(sought),
  )
  const groups = [...new Set(shown.map((one) => one.group ?? m.roles_groupOther()))]
  const holds = (code: string) => drafts.holdsCode(role, code)
  const codes = all.flatMap(({ code }) => (holds(code) ? [code] : []))
  const near = rules.roles
    .filter((one) => one.kind === role.kind && one.id !== role.id && !isKept(one))
    .map((one) => {
      const same = one.permissions.filter((code) => holds(code)).length
      return { one, same, apart: one.permissions.length + codes.length - 2 * same }
    })
    // more alike than not
    .filter(({ same, apart }) => same > 0 && apart <= same)
    .toSorted((a, b) => a.apart - b.apart)
    .slice(0, NEAR)
  return (
    <FolioSplit>
      <FolioBody
        data-testid="role-permissions"
        {...(role.holdsEveryPermission ? { tabIndex: 0 } : {})}
      >
        {role.holdsEveryPermission ? (
          <FolioNote>{m.role_carriesAllSays()}</FolioNote>
        ) : (
          <div {...stylex.props(styles.seek)}>
            <Seek label={m.role_seekPermission()} sought={words} onSeek={setWords} />
          </div>
        )}
        {role.unavailablePermissions.length > 0 && (
          <FolioNote>{m.role_unavailable({ count: role.unavailablePermissions.length })}</FolioNote>
        )}
        {shown.length === 0 && (
          <Nothing state="narrowed" title={m.role_noPermission({ words: words.trim() })} />
        )}
        {groups.map((group, at) => {
          const mine = shown.filter((one) => (one.group ?? m.roles_groupOther()) === group)
          const on = mine.filter(({ code }) => holds(code)).length
          const whole = on === mine.length
          return (
            <FolioPart
              key={group}
              ruled={at > 0}
              last={at === groups.length - 1}
              name={group}
              note={m.roles_pickedOf({ picked: on, total: mine.length })}
              data-testid="permission-group"
              {...(mayTurn
                ? {
                    tools: (
                      <button
                        type="button"
                        aria-label={
                          whole
                            ? m.role_dropGroup({ name: group })
                            : m.role_takeGroup({ name: group })
                        }
                        onClick={() => {
                          for (const { code } of mine)
                            if (holds(code) === whole) drafts.codes.turn(role.id, code)
                        }}
                        {...stylex.props(linkStyles.link, styles.act)}
                      >
                        {whole ? m.action_selectNone() : m.action_selectAll()}
                      </button>
                    ),
                  }
                : {})}
            >
              {mine.map((one) => {
                const held = holds(one.code)
                const moved = held !== carries(role, one.code)
                return (
                  <label
                    key={one.code}
                    data-permission={one.code}
                    {...stylex.props(styles.one, mayTurn && styles.presses)}
                  >
                    <span {...stylex.props(styles.box)}>
                      <Checkbox
                        aria-label={one.name}
                        checked={held}
                        disabled={!mayTurn}
                        onCheckedChange={() => drafts.codes.turn(role.id, one.code)}
                      />
                    </span>
                    <span>
                      <span {...stylex.props(held && styles.on)}>
                        <Marked text={one.name} sought={words} />
                      </span>
                      {one.description !== null && (
                        <span {...stylex.props(styles.says)}>
                          <Marked text={one.description} sought={words} />
                        </span>
                      )}
                    </span>
                    {moved && (
                      <span {...stylex.props(styles.moved, held ? styles.fresh : styles.gone)}>
                        {held ? m.audit_added() : m.audit_removed()}
                      </span>
                    )}
                  </label>
                )
              })}
            </FolioPart>
          )
        })}
      </FolioBody>
      <FolioAside label={m.role_about()}>
        <AsidePart first name={m.role_holders()}>
          <Holders role={role} />
        </AsidePart>
        {near.length > 0 && (
          <AsidePart name={m.role_near()}>
            {near.map(({ one, apart }) => (
              <div key={one.id} {...stylex.props(styles.person)}>
                <button
                  type="button"
                  onClick={() => onOpen(one.id)}
                  {...stylex.props(linkStyles.link, styles.cut)}
                >
                  {one.name}
                </button>
                <span {...stylex.props(styles.quiet)}>
                  {apart === 0 ? m.role_nearSame() : m.role_nearApart({ count: apart })}
                </span>
              </div>
            ))}
          </AsidePart>
        )}
      </FolioAside>
    </FolioSplit>
  )
}
