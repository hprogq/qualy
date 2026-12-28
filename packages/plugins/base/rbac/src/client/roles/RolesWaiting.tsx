import {
  ContentsGap,
  ContentsLine,
  ContentsWaits,
  FolioBody,
  FolioHead,
  FolioKey,
  FolioLine,
  FolioPage,
  FolioPart,
  FolioSheet,
  FolioTabs,
  HandWaits,
  KeyWaits,
} from '@qualy/ui/folio'
import { AtWidth } from '@qualy/ui/at-width'
import { Outline, Words } from '@qualy/ui/outline'
import { Tabs } from '@qualy/ui/tabs'
import { actLog, type ActLogContext } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot, usePageQueryState, useSlotOffered } from '@qualy/web-runtime'
import { TickWaits } from '@qualy/web-table/tick-table'
import { useRolesBack } from './use-roles-back.ts'
import * as m from '#messages'

// The roles before they are here, all of them or the one that is open: the
// tabs by their names, and the ticks as they are going to stand.

const nothing = () => {}

export function RolesWaiting() {
  const readable = useSlotOffered(actLog)
  const [roleId] = usePageQueryState('role')
  const [view, setView] = usePageQueryState('view', '', { history: 'push' })
  const [tab] = usePageQueryState('tab')
  const log = view === 'log' && readable
  const one = !log && roleId !== ''
  const tabs = one
    ? [
        { value: 'codes', name: m.roles_tabPermissions() },
        { value: 'people', name: m.role_holders() },
        { value: 'who', name: m.role_tabWho() },
        { value: 'appoint', name: m.role_tabAppoint() },
      ]
    : [
        { value: 'codes', name: m.role_tabCodes() },
        { value: 'appoint', name: m.role_tabAppoint() },
        { value: 'who', name: m.role_tabWho() },
      ]
  const chosen = tabs.find(({ value }) => value === tab)?.value ?? 'codes'
  const back = useRolesBack()
  return (
    <FolioPage
      title={m.roles_title()}
      note={m.role_peopleNote()}
      opened={log ? view : roleId}
      back={back}
      lines={
        <>
          <ContentsLine
            id="all"
            tall
            strong
            name={m.role_all()}
            chosen={!log && !one}
            onPick={nothing}
          />
          {readable && <ContentsLine id="log" name={m.role_log()} chosen={log} onPick={nothing} />}
          <ContentsGap />
          <ContentsWaits depths={[0, 0, 0, 0, 0, 0, 0, 0, 0]} />
        </>
      }
    >
      <FolioSheet>
        <Outline label={commonMessages.state_loading()}>
          <FolioHead
            ruled={log}
            page={m.roles_title()}
            title={one ? <Words w={88} h={16} /> : log ? m.role_log() : m.role_all()}
            contentsLabel={m.role_choose()}
            {...(log || one || !readable
              ? {}
              : { handKeys: <FolioKey label={m.role_log()} onClick={() => setView('log')} /> })}
            {...(log ? {} : { keys: <KeyWaits w={104} /> })}
          />
          {log ? (
            <FolioBody>
              <UiSlot
                token={actLog}
                context={{ kinds: ['iam.role', 'iam.role-grant'] } satisfies ActLogContext}
              />
            </FolioBody>
          ) : (
            <>
              <Tabs value={chosen} variant="line">
                <FolioLine>
                  <FolioTabs label={m.role_all()} chosen={chosen} tabs={tabs} />
                </FolioLine>
              </Tabs>
              <FolioBody>
                {one ? (
                  <HandWaits rows={9} {...(chosen === 'codes' ? { lead: 'box' as const } : {})} />
                ) : (
                  <>
                    <AtWidth from={768}>
                      <FolioPart last>
                        <TickWaits
                          under
                          corner={chosen === 'codes' ? m.role_permission() : m.role_giver()}
                          first={190}
                          least={62}
                          rows={12}
                          cols={9}
                        />
                      </FolioPart>
                    </AtWidth>
                    <AtWidth below={768}>
                      <HandWaits rows={9} />
                    </AtWidth>
                  </>
                )}
              </FolioBody>
            </>
          )}
        </Outline>
      </FolioSheet>
    </FolioPage>
  )
}
