import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { UserXIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { DetailFace, DetailFrame } from '@qualy/ui/drawer'
import { MoreMenu } from '@qualy/ui/more-menu'
import { Nothing } from '@qualy/ui/nothing'
import { OutlineForm } from '@qualy/ui/outline'
import { initialsOf } from '@qualy/ui/initials'
import { ResourceState } from '@qualy/ui/resource-state'
import { Tag } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { personAside, type PersonContext, personSection, personSections } from '@qualy/ui-contract'
import { isApiErrorCode } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  PluginSurface,
  UiSlot,
  useApiQuery,
  useLoadFailure,
  useUiCollection,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { authApi } from '../../api.ts'
import type { PersonState } from '../state-words.ts'
import type { PeopleFrame, PersonLine } from './frame.ts'
import type { PeopleAct } from './PeopleDialogs.tsx'
import { PersonGlance } from './PersonGlance.tsx'
import { personRead } from './reads.ts'
import { StateMark } from './StateMark.tsx'
import type { Directory } from './use-directory.ts'
import { letsIn } from './ways.ts'
import * as m from '#messages'

// Somebody beside the list they stand in: who they are, and as many sides more
// as there are plugins that keep something about them.

const styles = stylex.create({
  face: {
    display: 'grid',
    width: { default: 44, [breakpoints.phone]: 40 },
    height: { default: 44, [breakpoints.phone]: 40 },
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: '50%',
    fontSize: 14,
    fontWeight: 600,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
  soft: { color: tokens.surfaceMutedForeground },
  waits: { paddingBlockStart: 20 },
})

/** a side another plugin files, drawn by it and nobody else */
function Side({ id, context }: { id: string; context: PersonContext }) {
  const none = <ResourceState kind="unavailable" size="section" title={m.panel_unavailable()} />
  return (
    <PluginSurface
      surface={{ kind: 'slot', slot: personSection.key, id }}
      props={{ context }}
      loading={
        <div {...stylex.props(styles.waits)}>
          <OutlineForm rows={4} />
        </div>
      }
      fallback={() => none}
      missing={none}
    />
  )
}

export function PersonPanel({
  directory,
  frame,
  onAct,
}: {
  directory: Directory
  frame: PeopleFrame
  onAct: (act: PeopleAct) => void
}) {
  const { place, seat, close, onSide, refresh } = directory
  const open = place.personId !== ''
  // who it was stays in it while it goes away
  const userId = useLingering(open ? place.personId : null)
  return (
    <DetailFrame open={open} onClose={close} rises data-testid="person-panel">
      {userId !== null && (
        <PersonFace
          userId={userId}
          row={directory.list.data?.items.find(({ id }) => id === userId)}
          side={place.side}
          seat={seat}
          frame={frame}
          onAct={onAct}
          onSide={onSide}
          onChanged={refresh}
          onClose={close}
        />
      )}
    </DetailFrame>
  )
}

function PersonFace({
  userId,
  row,
  side,
  seat,
  frame,
  onAct,
  onSide,
  onChanged,
  onClose,
}: {
  userId: string
  /** as the list has them, for their name to be there at once */
  row: PersonLine | undefined
  side: string
  seat: Directory['seat']
  frame: PeopleFrame
  onAct: (act: PeopleAct) => void
  onSide: (id: string | null) => void
  onChanged: () => Promise<unknown>
  onClose: () => void
}) {
  const query = useApiQuery(authApi)
  const failures = useLoadFailure()
  const when = useWhen()
  const number = useTerm(authTerms.businessNumber)
  const sections = useUiCollection(personSections)
  const person = useQuery(query.identity.getUser.queryOptions(personRead(userId)))
  const ways = useQuery(query.identity.listUserEntrances.queryOptions(personRead(userId)))
  const detail = person.data
  const user = detail?.user
  const gone = person.isError && isApiErrorCode(person.error, 'USER_NOT_FOUND')
  const name = user?.displayName ?? row?.displayName ?? ''
  const open = ways.data?.entrances.filter(
    (entrance) => user !== undefined && letsIn(entrance, user),
  ).length
  const last = detail === undefined ? row?.lastSignInAt : detail.lastSignInAt
  const state: PersonState | undefined =
    row?.state ??
    (user === undefined
      ? undefined
      : user.status === 'disabled'
        ? 'disabled'
        : open === undefined
          ? undefined
          : open === 0
            ? 'shut'
            : last === null
              ? 'never'
              : 'active')
  const context: PersonContext = {
    userId,
    name,
    onSection: onSide,
    onChanged: () => void onChanged(),
  }
  const act = (kind: PeopleAct['kind']) => {
    const unit = detail?.orgPath.at(-1)
    if (user === undefined) return
    onAct({
      kind,
      people: [
        {
          id: user.id,
          displayName: user.displayName,
          unit: { id: user.primaryOrgNode?.id ?? unit?.id ?? '', name: unit?.name ?? '' },
          userType: user.userType,
          roles: (detail?.roles ?? []).map(({ roleId, roleName }) => ({
            id: roleId,
            name: roleName,
          })),
        },
      ],
    })
  }
  const system = detail?.placement.mode === 'tenant-root'
  const mayAccount = detail?.accountManageable === true && !system
  const body: ReactNode =
    detail === undefined ? (
      gone ? (
        <Nothing icon={UserXIcon} title={m.person_goneTitle()} says={m.person_gone()} />
      ) : (
        <AsyncSection
          pending={person.isPending}
          error={person.isError ? failures.of(person.error) : null}
          retrying={person.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void person.refetch()}
          skeleton={
            <div {...stylex.props(styles.waits)}>
              <OutlineForm rows={5} />
            </div>
          }
        >
          {null}
        </AsyncSection>
      )
    ) : (
      <PersonGlance
        key={userId}
        detail={detail}
        state={state}
        ways={ways.data}
        frame={frame}
        context={context}
        onAct={act}
        onChanged={onChanged}
      />
    )
  return (
    <DetailFace
      id={userId}
      label={m.users_title()}
      path={
        detail?.orgPath.map((unit) => unit.name).join(' / ') ?? row?.unit.name ?? m.users_title()
      }
      title={name}
      ring={
        <span aria-hidden {...stylex.props(styles.face)}>
          {initialsOf(name)}
        </span>
      }
      standing={
        <>
          {state !== undefined && <StateMark state={state} />}
          {(user ?? row) !== undefined && (
            <span {...stylex.props(styles.soft)}>
              {(user ?? row)!.businessNo ?? m.people_noNumber({ number })}
            </span>
          )}
          {(user ?? row) !== undefined && <Tag>{(user ?? row)!.userType.name}</Tag>}
        </>
      }
      facts={
        detail === undefined
          ? []
          : [
              { name: m.users_roles(), value: m.panel_roles({ count: detail.roles.length }) },
              ...(open === undefined
                ? []
                : [
                    {
                      name: m.panel_ways(),
                      value: m.panel_waysMany({ count: open }),
                      ...(open === 0 ? { tone: 'due' as const } : {}),
                    },
                  ]),
              {
                name: m.users_lastSignIn(),
                value: last == null ? m.panel_never() : when.lately(Date.parse(last)),
              },
            ]
      }
      place={seat}
      walk={{ previous: m.panel_previous(), next: m.panel_next() }}
      main={{ name: m.panel_glance(), content: body }}
      aside={
        detail === undefined
          ? null
          : {
              name: m.panel_records(),
              content: <UiSlot token={personAside} context={context} />,
            }
      }
      sides={
        gone
          ? []
          : sections
              .toSorted((one, other) => one.order - other.order)
              .map(({ id, label }) => ({
                id,
                name: label,
                content: <Side id={id} context={context} />,
              }))
      }
      side={side}
      onSide={onSide}
      footLabel="person-foot"
      foot={
        mayAccount && (
          <>
            <Button
              variant="outline"
              onClick={() => act(user?.status === 'disabled' ? 'on' : 'off')}
            >
              {user?.status === 'disabled' ? m.people_enable() : m.people_disable()}
            </Button>
            <MoreMenu
              outlined
              label={m.panel_more()}
              testId="person-more"
              groups={[[{ name: m.panel_delete(), danger: true, onAct: () => act('delete') }]]}
            />
          </>
        )
      }
      onClose={onClose}
    />
  )
}
