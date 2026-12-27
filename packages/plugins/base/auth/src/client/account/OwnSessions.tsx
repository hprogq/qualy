import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { AsyncSection, ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioPart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { OutlineForm } from '@qualy/ui/outline'
import { toast } from '@qualy/ui/toast'
import { assertNever } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  cursorPages,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  useRunApi,
} from '@qualy/web-runtime'
import { useInfiniteQuery } from '@qualy/web-runtime/query'
import { authApi } from '../api.ts'
import { SessionLine } from '../records/SessionLine.tsx'
import * as m from '#messages'

// Where the reader is signed in now, this browser among them. Any other can be
// signed out from here, or all of them at once.

export function OwnSessions() {
  const api = useApi(authApi)
  const run = useRunApi()
  const query = useApiQuery(authApi)
  const queries = useQueryClient()
  const failures = useLoadFailure()
  const [asking, setAsking] = useState(false)
  const read = useInfiniteQuery({
    queryKey: [...query.self.listSelfSessions.key({ query: {} }), 'infinite'],
    queryFn: ({ pageParam }) =>
      run(
        api.self.listSelfSessions({ query: pageParam === undefined ? {} : { cursor: pageParam } }),
      ),
    ...cursorPages,
  })
  const items = read.data?.pages.flatMap((page) => page.items) ?? []
  const others = items.filter(({ current }) => !current).length
  const refresh = () => queries.invalidateQueries({ queryKey: query.self.key() })
  const endOne = useApiMutation({
    mutationFn: (sessionId: string) => api.self.deleteSelfSession({ params: { sessionId } }),
    onSuccess: () => toast.success(m.account_deviceEnded()),
    onError: (error) => {
      switch (error._tag) {
        case 'AUTH_SESSION_NOT_FOUND':
          return void toast.error(m.error_sessionNotFound())
        case 'USER_NOT_FOUND':
          return void toast.error(m.error_userNotFound())
        default:
          assertNever(error)
      }
    },
    onSettled: refresh,
  })
  const endOthers = useApiMutation({
    mutationFn: () => api.self.deleteSelfSessions({}),
    onSuccess: ({ ended }) => toast.success(m.account_devicesEnded({ count: ended })),
    onError: () => toast.error(m.error_userNotFound()),
    onSettled: refresh,
  })
  return (
    <FolioPart
      ruled
      last
      name={m.account_devices()}
      {...(others > 0
        ? {
            tools: (
              <Button
                variant="outline"
                size="sm"
                disabled={endOthers.isPending}
                onClick={() => setAsking(true)}
              >
                {m.account_devicesEnd()}
              </Button>
            ),
          }
        : {})}
      data-testid="account-devices"
    >
      <AsyncSection
        pending={read.isPending}
        error={read.isError ? failures.of(read.error) : null}
        retrying={read.isFetching}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void read.refetch()}
        skeleton={<OutlineForm rows={2} />}
      >
        {items.map((session) => (
          <SessionLine
            key={session.id}
            session={session}
            here={m.account_deviceHere()}
            act={
              <button
                type="button"
                disabled={endOne.isPending}
                onClick={() => endOne.mutate(session.id)}
                {...stylex.props(linkStyles.link)}
              >
                {m.sessions_end()}
              </button>
            }
          />
        ))}
        {read.hasNextPage && (
          <Button
            variant="ghost"
            size="sm"
            disabled={read.isFetchingNextPage}
            onClick={() => void read.fetchNextPage()}
          >
            {m.sessions_more()}
          </Button>
        )}
      </AsyncSection>
      <ConfirmDialog
        open={asking}
        tone="destructive"
        title={m.account_devicesEndTitle()}
        description={m.account_devicesEndSays()}
        confirmLabel={m.account_devicesEnd()}
        cancelLabel={commonMessages.action_cancel()}
        pending={endOthers.isPending}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false)
          endOthers.mutate()
        }}
      />
    </FolioPart>
  )
}
