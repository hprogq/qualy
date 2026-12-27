import { useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ShieldCheckIcon } from 'lucide-react'
import { useList } from '@qualy/web-i18n'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioBody, FolioNote, FolioPart, HandLine } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { Status } from '@qualy/ui/screen'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LinkGraph } from '@qualy/web-table/link-graph'
import { type TickState, TickTable } from '@qualy/web-table/tick-table'
import {
  APPOINTS_BY,
  carries,
  isKept,
  type Permission,
  peopleOf,
  permissionsFor,
  type Role,
  type RoleKind,
  type RoleRules,
} from '../rules/role-rules.ts'
import type { RoleDrafts } from '../rules/use-role-drafts.ts'
import { kindWords, neverWords, standingWords } from './words.ts'
import * as m from '#messages'

// Every role at once, by one of the three things a role is: what it may do,
// whom its holders may appoint, and who may hold it and where.

export type AllTab = 'codes' | 'appoint' | 'who'
/** a tick that people stand on was pressed, and cannot be taken away */
export type OnHeld = (role: Role, what: { readonly name: string; readonly people: number }) => void

const TYPE = 'type:'
const UNIT = 'unit:'

const styles = stylex.create({
  // lines of the hand bring the page's margins themselves
  flush: { marginInline: `calc(${layout.pageGutter} * -1)`, marginBlockStart: -22 },
  quiet: { color: tokens.mutedForeground },
})

interface Whole {
  readonly rules: RoleRules
  readonly drafts: RoleDrafts
  readonly onOpen: (roleId: string) => void
}

function Codes({
  rules,
  drafts,
  permissions,
  kind,
  onOpen,
}: Whole & { permissions: readonly Permission[]; kind: RoleKind }) {
  const roles = rules.roles.filter((role) => role.kind === kind)
  const byId = new Map(roles.map((role) => [role.id, role]))
  const listed = useMemo(() => permissionsFor(permissions, kind), [permissions, kind])
  return (
    <FolioPart last>
      <TickTable
        label={m.role_tabCodes()}
        corner={m.role_permission()}
        first={190}
        least={62}
        cols={roles.map((role) => ({
          key: role.id,
          name: role.name,
          under: standingWords(role),
          onOpen: () => onOpen(role.id),
        }))}
        rows={listed.map((one) => ({
          key: one.code,
          name: one.name,
          title: one.description ?? undefined,
          group: one.group ?? m.roles_groupOther(),
          quiet: roles.every((role) => !drafts.holdsCode(role, one.code)),
        }))}
        at={(code, roleId) => {
          const role = byId.get(roleId)!
          return role.holdsEveryPermission ? 'quiet' : carries(role, code) ? 'yes' : 'no'
        }}
        why={(_, roleId) =>
          byId.get(roleId)!.holdsEveryPermission ? m.role_carriesAll() : undefined
        }
        turned={{ has: (code, roleId) => drafts.codes.has(roleId, code) }}
        {...(rules.capabilities.canManage
          ? { onTurn: (code: string, roleId: string) => drafts.codes.turn(roleId, code) }
          : {})}
      />
    </FolioPart>
  )
}

function Appointing({
  rules,
  drafts,
  permissions,
  onOpen,
}: Whole & { permissions: readonly Permission[] }) {
  const { roles, capabilities } = rules
  const byId = new Map(roles.map((role) => [role.id, role]))
  // whoever appoints everybody is drawn over the ones nobody else appoints
  const { nodes, links } = useMemo(() => {
    const said = roles.filter((role) => !isKept(role))
    const direct = said.flatMap((role) => role.appoints.map((target) => [role.id, target] as const))
    const reached = new Set(direct.map(([, target]) => target))
    const over = roles
      .filter(isKept)
      .flatMap((role) =>
        said.filter((one) => !reached.has(one.id)).map((one) => [role.id, one.id] as const),
      )
    return {
      nodes: roles.map((role) => ({ id: role.id, name: role.name, under: standingWords(role) })),
      // where nobody was told to appoint anybody there is nothing to draw
      links: direct.length === 0 ? [] : [...over, ...direct],
    }
  }, [roles])
  const givers = roles.filter((role) => drafts.mayAppoint(role) || role.appoints.length > 0)
  const targets = roles.filter((role) => !isKept(role))
  const nameOf = (kind: RoleKind) =>
    permissions.find(({ code }) => code === APPOINTS_BY[kind])?.name ?? ''
  const never = (from: string, to: string) => drafts.neverAppoints(byId.get(from)!, byId.get(to)!)
  return (
    <>
      {links.length > 0 && (
        <FolioPart name={m.role_levels()} note={m.role_levelsNote()}>
          <LinkGraph
            label={m.role_levels()}
            nodes={nodes}
            links={links}
            wide={148}
            gap={14}
            onPick={onOpen}
          />
        </FolioPart>
      )}
      <FolioPart
        ruled={links.length > 0}
        last
        name={m.role_appoints()}
        note={capabilities.canAppoint && !givers.every(isKept) ? m.role_appointsNote() : undefined}
      >
        {givers.every(isKept) ? (
          <span {...stylex.props(styles.quiet)}>
            {m.role_noGivers({ org: nameOf('org'), tenant: nameOf('tenant') })}
          </span>
        ) : (
          <TickTable
            label={m.role_appoints()}
            corner={m.role_giver()}
            first={148}
            least={62}
            rows={givers.map((role) => ({
              key: role.id,
              name: role.name,
              group: kindWords(role.kind),
              onOpen: () => onOpen(role.id),
            }))}
            cols={targets.map((role) => ({
              key: role.id,
              name: role.name,
              group: kindWords(role.kind),
            }))}
            at={(from, to): TickState => {
              const role = byId.get(from)!
              if (isKept(role)) return 'quiet'
              if (never(from, to) !== null || !drafts.mayAppoint(role)) return 'never'
              return role.appoints.includes(to) ? 'yes' : 'no'
            }}
            why={(from, to) => {
              const role = byId.get(from)!
              if (isKept(role)) return m.role_appointsAll()
              return neverWords(never(from, to), role, byId.get(to)!)
            }}
            turned={drafts.edges}
            {...(capabilities.canAppoint ? { onTurn: drafts.edges.turn } : {})}
          />
        )}
      </FolioPart>
    </>
  )
}

function Conditions({ rules, drafts, onOpen, onHeld }: Whole & { onHeld: OnHeld }) {
  const { roles, userTypes, orgTypes, capabilities } = rules
  const byId = new Map(roles.map((role) => [role.id, role]))
  const cols = [
    ...userTypes.map((one) => ({
      key: `${TYPE}${one.id}`,
      name: one.name,
      group: m.role_userTypes(),
    })),
    ...orgTypes.map((one) => ({
      key: `${UNIT}${one.id}`,
      name: one.name,
      group: m.role_orgTypes(),
    })),
  ]
  const idOf = (col: string) => col.slice(TYPE.length)
  const many = (row: string, col: string) => {
    const role = byId.get(row)!
    return peopleOf(col.startsWith(TYPE) ? role.byUserType : role.byOrgType, idOf(col))
  }
  const half = (col: string) => (col.startsWith(TYPE) ? drafts.kinds : drafts.places)
  return (
    <FolioPart last>
      <TickTable
        label={m.role_tabWho()}
        corner={m.roles_title()}
        first={148}
        least={56}
        cols={cols}
        rows={roles.map((role) => ({
          key: role.id,
          name: role.name,
          group: kindWords(role.kind),
          quiet: role.status !== 'active',
          onOpen: () => onOpen(role.id),
        }))}
        at={(row, col): TickState => {
          const role = byId.get(row)!
          if (col.startsWith(UNIT) && role.kind === 'tenant') return 'never'
          const saved = half(col).on(row, idOf(col)) !== half(col).moved(row, idOf(col))
          // the administrators are whoever they are
          if (isKept(role)) return 'quiet'
          return saved ? 'yes' : 'no'
        }}
        many={many}
        why={(row, col) => {
          const role = byId.get(row)!
          if (col.startsWith(UNIT) && role.kind === 'tenant') return m.role_wideAlready()
          if (isKept(role)) return m.role_keptConditions()
          const people = many(row, col)
          const name = cols.find(({ key }) => key === col)!.name
          return people === 0 ? undefined : m.role_heldBy({ count: people, name, role: role.name })
        }}
        turned={{ has: (row, col) => half(col).moved(row, idOf(col)) }}
        {...(capabilities.canManage
          ? {
              onTurn: (row: string, col: string) => {
                const people = many(row, col)
                if (people > 0 && half(col).on(row, idOf(col))) {
                  onHeld(byId.get(row)!, {
                    name: cols.find(({ key }) => key === col)!.name,
                    people,
                  })
                } else half(col).turn(row, idOf(col))
              },
            }
          : {})}
      />
    </FolioPart>
  )
}

/** the same on a phone, a line to each role */
function Lines({
  rules,
  drafts,
  permissions,
  tab,
  roles,
  onOpen,
}: Whole & {
  permissions: readonly Permission[]
  tab: AllTab
  roles: readonly Role[]
}) {
  const listed = useList()
  const none = m.role_none()
  const said = (role: Role): string => {
    if (tab === 'codes') {
      if (role.holdsEveryPermission) return m.role_allPermissions()
      const names = permissions.filter(({ code }) => drafts.holdsCode(role, code))
      return names.length === 0 ? none : listed(names.map(({ name }) => name))
    }
    if (tab === 'appoint') {
      if (isKept(role)) return m.role_appointsAll()
      const targets = rules.roles.filter((one) => drafts.appoints(role, one.id))
      return targets.length === 0
        ? m.role_appointsNone()
        : m.role_appointsThese({ names: listed(targets.map(({ name }) => name)) })
    }
    if (isKept(role)) return m.role_unrestricted()
    const kinds = rules.userTypes.filter(({ id }) => drafts.kinds.on(role.id, id))
    return drafts.kinds.open(role.id)
      ? m.role_anyone()
      : kinds.length === 0
        ? none
        : listed(kinds.map(({ name }) => name))
  }
  return (
    <FolioPart last>
      <div data-testid="roles-lines" {...stylex.props(styles.flush)}>
        {roles.map((role) => (
          <HandLine
            key={role.id}
            name={role.name}
            beside={tab === 'codes' ? undefined : kindWords(role.kind)}
            under={said(role)}
            end={
              role.status === 'active' ? (
                m.role_people({ count: role.people })
              ) : (
                <Status tone={role.status === 'draft' ? 'warn' : 'bad'}>
                  {standingWords(role)}
                </Status>
              )
            }
            onOpen={() => onOpen(role.id)}
          />
        ))}
      </div>
    </FolioPart>
  )
}

export function AllRoles({
  tab,
  kind,
  gone,
  onHeld,
  ...whole
}: Whole & {
  permissions: readonly Permission[]
  tab: AllTab
  /** the address names a role that is not among them */
  gone: boolean
  /** the roles of which kind the permissions are of */
  kind: RoleKind
  onHeld: OnHeld
}) {
  const { roles } = whole.rules
  const shown = tab === 'codes' ? roles.filter((role) => role.kind === kind) : roles
  return (
    <FolioBody data-testid="roles-all">
      {gone && <FolioNote data-testid="role-gone">{m.role_gone()}</FolioNote>}
      {shown.length === 0 ? (
        <Nothing fills icon={ShieldCheckIcon} title={m.role_noneOf({ kind: kindWords(kind) })} />
      ) : (
        <>
          <AtWidth from={768}>
            {tab === 'codes' ? (
              <Codes {...whole} kind={kind} />
            ) : tab === 'appoint' ? (
              <Appointing {...whole} />
            ) : (
              <Conditions {...whole} onHeld={onHeld} />
            )}
          </AtWidth>
          <AtWidth below={768}>
            <Lines {...whole} tab={tab} roles={shown} />
          </AtWidth>
        </>
      )}
    </FolioBody>
  )
}
