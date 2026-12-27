'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { Effect } from 'effect'
import { KeyRoundIcon } from 'lucide-react'
import { deviceWords } from '@qualy/auth-contract/user-agent'
import { AsyncSection, ConfirmDialog } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioPart, HandLine } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Nothing } from '@qualy/ui/nothing'
import { OutlineTable } from '@qualy/ui/outline'
import { ResourceState } from '@qualy/ui/resource-state'
import { Tag } from '@qualy/ui/screen'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import type { PersonContext } from '@qualy/ui-contract'
import { assertNever } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import type { ApiResult } from '@qualy/web-runtime/api'
import { useInfiniteQuery, useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { ListFoot } from '@qualy/web-table/list-foot'
import { PlainTable } from '@qualy/web-table/plain-table'
import { authApi } from '../../api.ts'
import { personRead } from './reads.ts'
import * as m from '#messages'

// Where somebody is signed in now, which can be ended for them, and every
// attempt to come in as them, the refused ones too.

/** as many attempts as a page of them has */
const ROWS = 20
export const signInsRead = (userId: string, page: number, limit: number) => ({
  params: { userId },
  query: { page: String(page), limit: String(limit) },
})

type Attempt = ApiResult<typeof authApi, 'identity', 'listUserSignIns'>['items'][number]

const styles = stylex.create({
  session: {
    display: 'flex',
    minHeight: 52,
    alignItems: 'center',
    gap: 14,
    paddingBlock: 8,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  words: { minWidth: 0, flexGrow: 1 },
  device: { display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 },
  under: { display: 'flex', flexWrap: 'wrap', columnGap: 14, fontSize: 13, lineHeight: '19px' },
  quiet: { color: tokens.mutedForeground },
  soft: { color: tokens.surfaceMutedForeground },
  bad: { color: tokens.warningForeground },
  none: { margin: 0, fontSize: 14, color: tokens.mutedForeground },
  // the table under it begins with a line of its own
  over: { paddingBlockEnd: 0 },
  cut: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
})

/** what an attempt came to */
export const attemptWords = (outcome: Attempt['outcome']): string =>
  outcome === 'success' ? m.signIn_success() : m.signIn_failure()

function Sessions({ userId, name }: { userId: string; name: string }) {
  const api = useApi(authApi)
  const run = useRunApi()
  const query = useApiQuery(authApi)
  const queries = useQueryClient()
  const failures = useLoadFailure()
  const when = useWhen()
  const [ending, setEnding] = useState<{ id: string | null; device: string } | null>(null)
  const sessions = useInfiniteQuery({
    queryKey: [
      ...query.identity.listUserSessions.key({ params: { userId }, query: {} }),
      'infinite',
    ],
    queryFn: ({ pageParam }: { pageParam: string | undefined }) =>
      run(
        api.identity.listUserSessions({
          params: { userId },
          query: pageParam === undefined ? {} : { cursor: pageParam },
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
  const items = sessions.data?.pages.flatMap((page) => page.items) ?? []
  const others = items.filter(({ current }) => !current)
  const refresh = () => queries.invalidateQueries({ queryKey: query.identity.key() })
  const end = useApiMutation({
    mutationFn: (sessionId: string | null) =>
      Effect.gen(function* () {
        return yield* sessionId === null
          ? api.identity.deleteUserSessions({ params: { userId } })
          : api.identity.deleteUserSession({ params: { userId, sessionId } })
      }),
    onSuccess: (answer) => {
      toast.success(
        'ended' in answer ? m.sessions_ended({ count: answer.ended }) : m.sessions_endDone(),
      )
    },
    onError: (error) => {
      switch (error._tag) {
        case 'AUTH_SESSION_NOT_FOUND':
          return void toast.error(m.error_sessionNotFound())
        default:
          assertNever(error._tag)
      }
    },
    onSettled: refresh,
  })
  return (
    <FolioPart
      name={m.signIns_now()}
      {...(others.length > 1
        ? {
            tools: (
              <Button
                variant="outline"
                size="sm"
                disabled={end.isPending}
                onClick={() => setEnding({ id: null, device: '' })}
              >
                {m.person_sessionsEndAll()}
              </Button>
            ),
          }
        : {})}
      data-testid="person-sessions"
    >
      <AsyncSection
        pending={sessions.isPending}
        error={sessions.isError ? failures.of(sessions.error) : null}
        retrying={sessions.isFetching}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void sessions.refetch()}
      >
        <div {...stylex.props(styles.over)}>
          {items.length === 0 && <p {...stylex.props(styles.none)}>{m.person_sessionsNone()}</p>}
          {items.map((session) => {
            const device = deviceWords(session.userAgent)
            return (
              <div key={session.id} data-session={session.id} {...stylex.props(styles.session)}>
                <span {...stylex.props(styles.words)}>
                  <span {...stylex.props(styles.device)}>
                    {device ?? m.sessions_unknownDevice()}
                    {session.current && <Tag>{m.sessions_current()}</Tag>}
                  </span>
                  <span {...stylex.props(styles.under, styles.quiet)}>
                    <span>{session.entrance?.name ?? m.sessions_entranceGone()}</span>
                    {session.clientIp !== null && <span>{session.clientIp}</span>}
                    <span>
                      {m.sessions_active({
                        when: when.lately(Date.parse(session.lastUsedAt ?? session.createdAt)),
                      })}
                    </span>
                  </span>
                </span>
                {!session.current && (
                  <button
                    type="button"
                    disabled={end.isPending}
                    onClick={() =>
                      setEnding({
                        id: session.id,
                        device: device ?? m.sessions_unknownDeviceInline(),
                      })
                    }
                    {...stylex.props(linkStyles.link)}
                  >
                    {m.person_sessionEnd()}
                  </button>
                )}
              </div>
            )
          })}
          {sessions.hasNextPage && (
            <Button
              variant="ghost"
              size="sm"
              disabled={sessions.isFetchingNextPage}
              onClick={() => void sessions.fetchNextPage()}
            >
              {m.sessions_more()}
            </Button>
          )}
        </div>
      </AsyncSection>
      <ConfirmDialog
        open={ending !== null}
        tone="destructive"
        title={
          ending?.id === null
            ? m.person_sessionsEndAllTitle({ name })
            : m.person_sessionEndTitle({ device: ending?.device ?? '' })
        }
        description={
          ending?.id === null ? m.person_sessionsEndAllBody() : m.person_sessionEndBody({ name })
        }
        confirmLabel={ending?.id === null ? m.person_sessionsEndAll() : m.person_sessionEnd()}
        cancelLabel={commonMessages.action_cancel()}
        pending={end.isPending}
        onCancel={() => setEnding(null)}
        onConfirm={() => {
          if (ending === null) return
          setEnding(null)
          end.mutate(ending.id)
        }}
      />
    </FolioPart>
  )
}

export default function SignInsSide({ context: { userId, name } }: { context: PersonContext }) {
  const query = useApiQuery(authApi)
  const failures = useLoadFailure()
  const when = useWhen()
  const [page, setPage] = useState(1)
  const person = useQuery(query.identity.getUser.queryOptions(personRead(userId)))
  // reading somebody is not reading how they come in
  const allowed = person.data?.accountManageable === true
  const attempts = useQuery({
    ...query.identity.listUserSignIns.queryOptions(signInsRead(userId, page, ROWS)),
    enabled: allowed,
    placeholderData: (before) => before,
  })
  if (person.data !== undefined && !allowed) {
    return (
      <FolioBody>
        <ResourceState
          kind="denied"
          size="section"
          data-testid="person-sign-ins-denied"
          title={m.person_activityDenied()}
          description={m.person_activityDeniedHint()}
        />
      </FolioBody>
    )
  }
  const rows = attempts.data?.items ?? []
  const total = attempts.data?.total ?? 0
  const columns = [
    { key: 'at', name: m.signIns_time(), width: 158 },
    { key: 'ended', name: m.signIns_outcome(), width: 84 },
    { key: 'door', name: m.loginMethods_title(), width: 160 },
    { key: 'device', name: m.signIns_device() },
    { key: 'ip', name: m.signIns_ip(), width: 148 },
  ]
  const ended = ({ outcome }: Attempt) => (
    <span {...stylex.props(outcome === 'success' ? styles.quiet : styles.bad)}>
      {attemptWords(outcome)}
    </span>
  )
  const door = ({ entrance }: Attempt) => entrance?.name ?? m.sessions_entranceGone()
  return (
    <>
      <FolioBody data-testid="person-sign-ins">
        {allowed && <Sessions userId={userId} name={name} />}
        {total > 0 && (
          <FolioPart ruled name={m.activity_signIns()}>
            {null}
          </FolioPart>
        )}
        <AsyncSection
          pending={attempts.isPending}
          error={
            attempts.isError && attempts.data === undefined ? failures.of(attempts.error) : null
          }
          retrying={attempts.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void attempts.refetch()}
          skeleton={<OutlineTable exact columns={columns} />}
        >
          {total === 0 ? (
            <Nothing icon={KeyRoundIcon} title={m.signIns_empty()} />
          ) : (
            <>
              <AtWidth from={768}>
                <PlainTable
                  label={m.activity_signIns()}
                  width={640}
                  rows={rows}
                  rowKey={({ id }) => id}
                  stale={attempts.isPlaceholderData}
                  columns={columns}
                  cell={(attempt, column) => {
                    switch (column) {
                      case 'at':
                        return when.lately(Date.parse(attempt.occurredAt))
                      case 'ended':
                        return ended(attempt)
                      case 'door':
                        return <span {...stylex.props(styles.cut)}>{door(attempt)}</span>
                      case 'device':
                        return (
                          <span
                            title={attempt.userAgent ?? undefined}
                            {...stylex.props(styles.cut, styles.soft)}
                          >
                            {deviceWords(attempt.userAgent) ?? m.sessions_unknownDevice()}
                          </span>
                        )
                      default:
                        return <span {...stylex.props(styles.soft)}>{attempt.clientIp}</span>
                    }
                  }}
                />
              </AtWidth>
              <AtWidth below={768}>
                {rows.map((attempt) => (
                  <HandLine
                    key={attempt.id}
                    name={door(attempt)}
                    under={deviceWords(attempt.userAgent) ?? m.sessions_unknownDevice()}
                    end={
                      <>
                        {when.lately(Date.parse(attempt.occurredAt))}
                        <br />
                        {ended(attempt)}
                      </>
                    }
                  />
                ))}
              </AtWidth>
            </>
          )}
        </AsyncSection>
      </FolioBody>
      <ListFoot
        page={attempts.data?.page ?? page}
        size={ROWS}
        total={total}
        moves={{ go: ({ page: next }) => setPage(next ?? 1) }}
        label={m.activity_signIns()}
        shown={m.signIns_shown}
        picked={null}
        onDrop={() => {}}
      />
    </>
  )
}
