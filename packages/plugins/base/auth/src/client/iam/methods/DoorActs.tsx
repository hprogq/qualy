import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ConfirmDialog, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { ToldNote, useInLevel } from '@qualy/ui/folio'
import { MoreMenu } from '@qualy/ui/more-menu'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { authApi } from '../../api.ts'
import type { Door, DoorDetail } from './doors.ts'
import { doorRefusalWords } from './refusal-words.ts'
import * as m from '#messages'

// What may be done with a door itself: put in service or taken out of it, and
// deleted, each after saying what that does to the people who use it.

const styles = stylex.create({
  says: { margin: 0, fontSize: 14, lineHeight: '22px', color: tokens.surfaceMutedForeground },
})

export function DoorActs({
  door,
  detail,
  refresh,
  onGone,
}: {
  door: Door
  detail: DoorDetail | undefined
  refresh: () => Promise<unknown>
  onGone: () => void
}) {
  const api = useApi(authApi)
  const [asking, setAsking] = useState<'off' | 'delete' | null>(null)
  const close = () => setAsking(null)
  const params = { providerId: door.id }
  const level = useInLevel()
  const stand = useApiMutation({
    mutationFn: (status: 'active' | 'disabled') =>
      api.identity.setAuthProviderStatus({ params, payload: { version: door.version, status } }),
    onSuccess: (_, status) => {
      toast.success(
        status === 'active'
          ? m.doors_enabled({ name: door.name })
          : m.doors_disabled({ name: door.name }),
      )
      close()
    },
    onError: (error) => {
      toast.error(doorRefusalWords(error))
      close()
    },
    onSettled: refresh,
  })
  const mayServe = door.setup === 'complete' && !stand.isPending
  const remove = useApiMutation({
    mutationFn: () =>
      api.identity.deleteAuthProvider({ params, query: { version: String(door.version) } }),
    onSuccess: async () => {
      toast.success(m.doors_deleted({ name: door.name }))
      onGone()
      await refresh()
    },
    onError: async (error) => {
      toast.error(doorRefusalWords(error))
      close()
      await refresh()
    },
  })
  const on = door.status === 'active'
  const { sessions = 0, onlyWay = 0, bindings = 0 } = detail?.usage ?? {}
  return (
    <>
      {/* what is not finished says so on its sheet, and cannot be put in service */}
      {!level &&
        (on ? (
          <Button variant="outline" onClick={() => setAsking('off')}>
            {m.types_disable()}
          </Button>
        ) : (
          <Button disabled={!mayServe} onClick={() => stand.mutate('active')}>
            {m.types_enable()}
          </Button>
        ))}
      {/* the platform's own door can be closed, never taken away */}
      <MoreMenu
        outlined
        testId="door-more"
        label={m.doors_more({ name: door.name })}
        groups={[
          [
            level &&
              (on
                ? { name: m.types_disable(), onAct: () => setAsking('off') }
                : {
                    name: m.types_enable(),
                    disabled: !mayServe,
                    onAct: () => stand.mutate('active'),
                  }),
          ],
          [
            !door.isSystem && {
              name: m.types_delete(),
              danger: true,
              onAct: () => setAsking('delete'),
            },
          ],
        ]}
      />
      <FormDialog
        open={asking === 'off'}
        // how many it would leave outside is said before it is pressed
        waits={detail === undefined}
        title={m.doors_disableTitle({ name: door.name })}
        onClose={close}
        footer={
          <>
            <Button variant="outline" onClick={close}>
              {commonMessages.action_cancel()}
            </Button>
            <Button
              disabled={stand.isPending || detail === undefined}
              onClick={() => stand.mutate('disabled')}
            >
              {m.types_disable()}
            </Button>
          </>
        }
      >
        <p {...stylex.props(styles.says)}>{m.doors_disableSays()}</p>
        {onlyWay > 0 && (
          <ToldNote due data-testid="door-only-way">
            {m.doors_onlyWay({ count: onlyWay })}
          </ToldNote>
        )}
        {sessions > 0 && (
          <p {...stylex.props(styles.says)}>{m.doors_disableEnds({ count: sessions })}</p>
        )}
      </FormDialog>
      <ConfirmDialog
        open={asking === 'delete'}
        tone="destructive"
        title={m.doors_deleteTitle({ name: door.name })}
        description={bindings > 0 ? m.doors_deleteBound({ count: bindings }) : m.doors_deleteSays()}
        confirmLabel={m.types_delete()}
        cancelLabel={commonMessages.action_cancel()}
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={close}
      />
    </>
  )
}
