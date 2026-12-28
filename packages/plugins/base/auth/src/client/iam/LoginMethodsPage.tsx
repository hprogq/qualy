'use client'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import {
  ContentsGap,
  ContentsHeading,
  ContentsLine,
  ContentsWaits,
  FolioBody,
  FolioHead,
  FolioKey,
  FolioPage,
  FolioSheet,
  KeyWaits,
} from '@qualy/ui/folio'
import { Outline, Words } from '@qualy/ui/outline'
import { Dot, Status, Tag } from '@qualy/ui/screen'
import { actLog, type ActLogContext } from '@qualy/ui-contract'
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
  useSlotOffered,
  useWayBack,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useReaderZone } from '@qualy/web-runtime/when'
import { authApi } from '../api.ts'
import { ArrangeSheet, ArrangeWaits } from './methods/ArrangeSheet.tsx'
import { DoorActs } from './methods/DoorActs.tsx'
import { type Door, groupsOf, inService, triedOf } from './methods/doors.ts'
import { DoorSheet, DoorWaits } from './methods/DoorSheet.tsx'
import { DoorTrial } from './methods/DoorTrial.tsx'
import { NewDoor } from './methods/NewDoor.tsx'
import * as m from '#messages'

// The ways into the workspace: how the sign-in page has them, and each of them
// by itself. Whom a door takes lives on the door: "can a student sign in" has
// no answer until it is said through which.

const LOG = 'log'

const styles = stylex.create({
  told: { display: 'inline-flex', alignItems: 'center', gap: 9 },
})

export default function LoginMethodsPage() {
  usePageTitle(m.doors_title())
  const query = useApiQuery(authApi)
  const queries = useQueryClient()
  const failures = useLoadFailure()
  const readable = useSlotOffered(actLog)
  const zone = useReaderZone()
  const [view] = usePageQueryState('view', '', { history: 'push' })
  const [doorId] = usePageQueryState('provider', '', { history: 'push' })
  const [trialId] = usePageQueryState('trial', '')
  const write = usePageQueryUpdate()
  const doors = useQuery(query.identity.listAuthProviders.queryOptions())
  const log = view === LOG && readable
  const rows = doors.data?.providers ?? []
  const door = log ? undefined : rows.find((one) => one.id === doorId)
  // each may be refused by itself, and the page goes on without it
  const kinds = useQuery({ ...query.identity.listAuthProviderKinds.queryOptions(), retry: false })
  const types = useQuery({ ...query.identity.listUserTypes.queryOptions(), retry: false })
  const activity = useQuery({
    ...query.identity.getAuthProviderActivity.queryOptions({ query: { zone } }),
    retry: false,
  })
  const detail = useQuery({
    ...query.identity.getAuthProvider.queryOptions({ params: { providerId: door?.id ?? '' } }),
    enabled: door !== undefined,
  })
  const refresh = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: query.identity.key() }),
      queries.invalidateQueries({ queryKey: ['audit'] }),
    ])
  const show = (next: { provider?: string; view?: string }) =>
    write({ provider: '', view: '', trial: '', ...next }, { history: 'push' })
  const { canManage = false, canManageTrust = false } = doors.data?.capabilities ?? {}
  const { primary, secondary, resting } = groupsOf(rows)
  const back = useWayBack({
    page: 'auth/login-methods',
    by: ['provider', 'view'],
    label: commonMessages.action_backTo({ name: m.doors_title() }),
  })
  const lines = (some: readonly Door[]) =>
    some.map((one) => (
      <ContentsLine
        key={one.id}
        id={one.id}
        name={one.name}
        chosen={door?.id === one.id}
        {...(inService(one) && activity.data !== undefined
          ? {
              figure: m.figure({
                count: triedOf(activity.data.doors.find((row) => row.providerId === one.id)),
              }),
            }
          : {})}
        {...(one.setup === 'incomplete'
          ? { mark: <Dot tone="warn" label={m.doors_unfinished()} /> }
          : {})}
        onPick={() => show({ provider: one.id })}
      />
    ))
  return (
    <>
      <ScreenFill />
      <FolioPage
        title={m.doors_title()}
        {...(activity.data === undefined ? {} : { note: m.doors_lately() })}
        opened={log ? LOG : doors.data === undefined ? doorId : (door?.id ?? '')}
        back={back}
        {...(doors.isError && doors.data === undefined
          ? {}
          : {
              lines: (
                <>
                  <ContentsLine
                    id="page"
                    tall
                    strong
                    name={m.doors_page()}
                    chosen={!log && (doors.data === undefined ? doorId === '' : door === undefined)}
                    onPick={() => show({})}
                  />
                  {readable && (
                    <ContentsLine
                      id={LOG}
                      name={m.log()}
                      chosen={log}
                      onPick={() => show({ view: LOG })}
                    />
                  )}
                  <ContentsGap />
                  <ContentsHeading>{m.doors_serving()}</ContentsHeading>
                  {doors.data === undefined && <ContentsWaits depths={[0, 0, 0]} />}
                  {lines([...primary, ...secondary])}
                  {resting.length > 0 && (
                    <>
                      <ContentsHeading>{m.doors_resting()}</ContentsHeading>
                      {lines(resting)}
                    </>
                  )}
                </>
              ),
            })}
      >
        <FolioSheet>
          <FolioHead
            ruled
            page={m.doors_title()}
            title={
              log ? (
                m.log()
              ) : doors.data === undefined && doorId !== '' ? (
                <Words w={88} h={16} />
              ) : (
                (door?.name ?? m.doors_page())
              )
            }
            contentsLabel={m.doors_choose()}
            {...(door === undefined
              ? {}
              : {
                  standing: (
                    <span {...stylex.props(styles.told)}>
                      <Tag>{door.kindLabel ?? door.type}</Tag>
                      {inService(door) ? (
                        <Status tone="ok">{m.state_enabled()}</Status>
                      ) : door.setup === 'complete' ? (
                        <Status tone="bad">{m.state_disabled()}</Status>
                      ) : (
                        <Status tone="warn">{m.doors_unfinished()}</Status>
                      )}
                    </span>
                  ),
                })}
            {...(!log && door === undefined && doorId === '' && readable
              ? {
                  handKeys: <FolioKey label={m.log()} onClick={() => show({ view: LOG })} />,
                }
              : {})}
            {...(!log && doors.isPending
              ? { keys: <KeyWaits w={132} /> }
              : door !== undefined && (canManage || canManageTrust)
                ? {
                    keys: (
                      <>
                        {detail.data?.triable === true && (
                          <DoorTrial
                            key={`try:${door.id}`}
                            door={door}
                            trialId={trialId}
                            onClose={() => write({ trial: '' })}
                          />
                        )}
                        {canManage && (
                          <DoorActs
                            key={door.id}
                            door={door}
                            detail={detail.data}
                            refresh={refresh}
                            onGone={() => show({})}
                          />
                        )}
                      </>
                    ),
                  }
                : !log && canManageTrust && (kinds.data?.kinds.length ?? 0) > 0
                  ? {
                      keys: (
                        <NewDoor
                          kinds={kinds.data!.kinds}
                          refresh={refresh}
                          onMade={(id) => show({ provider: id })}
                        />
                      ),
                    }
                  : {})}
          />
          {doors.data === undefined && doors.isError ? (
            <FolioBody inset>
              <LoadFailure
                failure={failures.of(doors.error)}
                retrying={doors.isFetching}
                onRetry={() => void doors.refetch()}
              />
            </FolioBody>
          ) : log ? (
            <FolioBody>
              <UiSlot
                token={actLog}
                context={{ kinds: ['auth.provider'] } satisfies ActLogContext}
              />
            </FolioBody>
          ) : doors.data === undefined ? (
            <Outline label={commonMessages.state_loading()}>
              {doorId === '' ? <ArrangeWaits /> : <DoorWaits />}
            </Outline>
          ) : door === undefined ? (
            <ArrangeSheet
              doors={rows}
              types={types.data?.userTypes ?? []}
              canManage={canManage}
              refresh={refresh}
              onOpen={(id) => show({ provider: id })}
            />
          ) : (
            <DoorSheet
              key={door.id}
              door={door}
              detail={detail.data}
              kind={kinds.data?.kinds.find((kind) => kind.type === door.type)}
              types={types.data?.userTypes ?? []}
              activity={activity.isError ? null : activity.data}
              canManage={canManage}
              canManageTrust={canManageTrust}
              refresh={refresh}
            />
          )}
        </FolioSheet>
      </FolioPage>
    </>
  )
}
