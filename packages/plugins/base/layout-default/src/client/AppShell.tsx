import { useLocation } from 'react-router'
import { appNavigationBadge } from '@qualy/ui-contract'
import { FolioBack } from '@qualy/ui/folio'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { action_backTo } from '@qualy/web-i18n/messages'
import { UiSlot, useBackTo, usePagesAhead } from '@qualy/web-runtime'
import { AppFrame } from './AppFrame.tsx'
import { SideNav } from './SideNav.tsx'
import { frontOf, leadsTo, pathsOf, useAppNavigation } from './useAppNavigation.ts'
import * as m from '#messages'

// app-shell/v1 provider: applications across the top, the sections of the
// open one beside the page, and the page.
//
// A phone has no room for the sections beside a page. They are a page of their
// own there, the first of the application, and every other page of it begins with
// the way back to that. An application that declares no such page has them in a
// row over the page instead.

export default function AppShell() {
  const { apps, activeApp, sections, sectionGroups } = useAppNavigation()
  const { pathname } = useLocation()
  const hand = useIsBelow(768)
  usePagesAhead(leadsTo(pathsOf(sections), apps, hand))
  const app = apps.find(({ id }) => id === activeApp)
  const front = app?.home !== undefined ? frontOf(app) : undefined
  // the only page of an application has no page over it
  const under = front !== undefined && front !== app?.path && pathname !== front
  const back = useBackTo(front ?? '/', action_backTo({ name: app?.label ?? '' }))
  return (
    <FolioBack value={under ? back : null}>
      <AppFrame
        apps={apps}
        activeApp={activeApp}
        under={under}
        {...(front === undefined ? { sections } : {})}
        {...(sections.length < 2
          ? {}
          : {
              side: (
                <SideNav
                  groups={sectionGroups}
                  label={m.shell_sideNav()}
                  end={(id) => <UiSlot token={appNavigationBadge} context={{ navigationId: id }} />}
                  rides
                />
              ),
            })}
      />
    </FolioBack>
  )
}
