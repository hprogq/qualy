import { appNavigationBadge } from '@qualy/ui-contract'
import { UiSlot, usePagesAhead } from '@qualy/web-runtime'
import { AppFrame } from './AppFrame.tsx'
import { SideNav } from './SideNav.tsx'
import { leadsTo, pathsOf, useAppNavigation } from './useAppNavigation.ts'
import * as m from '#messages'

// app-shell/v1 provider: applications across the top, the sections of the
// open one beside the page, and the page.

export default function AppShell() {
  const { apps, activeApp, sections, sectionGroups } = useAppNavigation()
  usePagesAhead(leadsTo(pathsOf(sections), apps))
  return (
    <AppFrame
      apps={apps}
      activeApp={activeApp}
      sections={sections}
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
  )
}
