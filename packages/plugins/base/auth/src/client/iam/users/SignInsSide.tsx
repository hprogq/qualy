'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { Effect } from 'effect'
import { KeyRoundIcon } from 'lucide-react'
import { deviceWords } from '@qualy/auth-contract/user-agent'
import { AsyncSection, ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody, FolioPart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Nothing } from '@qualy/ui/nothing'
import { Words } from '@qualy/ui/outline'
import { ResourceState } from '@qualy/ui/resource-state'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import type { PersonContext } from '@qualy/ui-contract'
import { assertNever } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import { useInfiniteQuery, useQuery } from '@qualy/web-runtime/query'
import { ListFoot } from '@qualy/web-table/list-foot'
import { authApi } from '../../api.ts'
import { ATTEMPTS } from '../../records/attempts.ts'
import { AttemptsOutline, AttemptsTable } from '../../records/AttemptsTable.tsx'
import { SessionLine } from '../../records/SessionLine.tsx'
import { personRead } from './reads.ts'
import * as m from '#messages'

// Where somebody is signed in now, which can be ended for them, and every
// attempt to come in as them, the refused ones too.

export const signInsRead = (userId: string, page: number, limit: number) => ({
  params: { userId },
  query: { page: String(page), limit: String(limit) },
})

const styles = stylex.create({
  none: { margin: 0, fontSize: 14, color: tokens.mutedForeground },
})

function Sessions({ userId, name }: { userId: string; name: string }) {
  const api = useApi(authApi)
  const run = useRunApi()
  const query = useApiQuery(authApi)
  const queries = useQueryClient()
  const failures = useLoadFailure()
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
        skeleton={<Words w={168} />}
      >
        <div>
          {items.length === 0 && <p {...stylex.props(styles.none)}>{m.person_sessionsNone()}</p>}
          {items.map((session) => (
            <SessionLine
              key={session.id}
              session={session}
              here={m.sessions_current()}
              act={
                <button
                  type="button"
                  disabled={end.isPending}
                  onClick={() =>
                    setEnding({
                      id: session.id,
                      device: deviceWords(session.userAgent) ?? m.sessions_unknownDeviceInline(),
                    })
                  }
                  {...stylex.props(linkStyles.link)}
                >
                  {m.person_sessionEnd()}
                </button>
              }
            />
          ))}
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
  const [page, setPage] = useState(1)
  const person = useQuery(query.identity.getUser.queryOptions(personRead(userId)))
  // reading somebody is not reading how they come in
  const allowed = person.data?.accountManageable === true
  const attempts = useQuery({
    ...query.identity.listUserSignIns.queryOptions(signInsRead(userId, page, ATTEMPTS)),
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
  return (
    <>
      <FolioBody data-testid="person-sign-ins">
        {allowed ? (
          <Sessions userId={userId} name={name} />
        ) : (
          person.isPending && (
            <FolioPart name={m.signIns_now()}>
              <Words w={168} />
            </FolioPart>
          )
        )}
        {(attempts.isPending || total > 0) && (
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
          skeleton={<AttemptsOutline />}
        >
          {total === 0 ? (
            <Nothing icon={KeyRoundIcon} title={m.signIns_empty()} />
          ) : (
            <AttemptsTable rows={rows} stale={attempts.isPlaceholderData} />
          )}
        </AsyncSection>
      </FolioBody>
      <ListFoot
        page={attempts.data?.page ?? page}
        size={ATTEMPTS}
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
