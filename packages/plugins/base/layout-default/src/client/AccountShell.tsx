import { type ReactNode, useMemo } from 'react'
import { NavLink, useLocation } from 'react-router'
import * as stylex from '@stylexjs/stylex'
import {
  accountHeader,
  accountNavigation,
  accountNavigationFigure,
  filedEntries,
  navigationGroups,
} from '@qualy/ui-contract'
import { FolioBack } from '@qualy/ui/folio'
import { rail as at } from '@qualy/ui/rail/widths.stylex'
import { Skeleton } from '@qualy/ui/skeleton'
import { UiSlot, usePagesAhead, useUiCollection } from '@qualy/web-runtime'
import { AppFrame } from './AppFrame.tsx'
import { SideNav } from './SideNav.tsx'
import { leadsTo, pathsOf, useAppNavigation } from './useAppNavigation.ts'
import * as m from '#messages'

// account-shell/v1 provider: the frame of any other application, with the
// reader at the head of the column at its side and, under them, every part of
// the product that keeps something of theirs. A phone has the column as a page
// of its own, the first of the application, and the way back to it on every
// other one.

const styles = stylex.create({
  // as high as who the reader is will stand, for the sections to stay where they are
  head: {
    display: 'flex',
    height: 96,
    boxSizing: 'border-box',
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: { default: 'flex-start', [at.slim]: 'center' },
    gap: 12,
    paddingBlock: '24px 10px',
    paddingInlineStart: { default: 20, [at.slim]: 0 },
  },
  words: { display: { default: 'grid', [at.slim]: 'none' }, gap: 8 },
})

/** who the reader is, while whoever says it is on the way */
const HEAD = (
  <div aria-hidden data-testid="account-head-bones" {...stylex.props(styles.head)}>
    <Skeleton height={44} width={44} radius={22} />
    <span {...stylex.props(styles.words)}>
      <Skeleton height={15} width={72} radius={4} />
      <Skeleton height={11} width={116} radius={4} />
    </span>
  </div>
)

export default function AccountShell() {
  const { apps, activeApp } = useAppNavigation()
  const { pathname } = useLocation()
  const entries = useUiCollection(accountNavigation)
  const groups = useUiCollection(navigationGroups)
  const sections = useMemo(() => filedEntries(entries, groups), [entries, groups])
  usePagesAhead(leadsTo(pathsOf(sections.flatMap(({ items }) => items)), apps))
  const home = apps.find(({ id }) => id === activeApp)?.path
  const atHome = home === undefined || pathname === home
  const first = sections[0]?.items[0]
  const back = useMemo(
    () =>
      atHome
        ? null
        : (key: { readonly className: string; readonly children: ReactNode }) => (
            <NavLink to={home} aria-label={m.account_back()} {...key} />
          ),
    [atHome, home],
  )
  return (
    <FolioBack value={back}>
      <AppFrame
        apps={apps}
        activeApp={activeApp}
        under={!atHome}
        side={
          <SideNav
            groups={sections}
            label={m.account_sections()}
            head={<UiSlot token={accountHeader} loading={HEAD} />}
            // the first page of the application is the first section, wherever
            // the sections stand beside it
            {...(atHome && first?.target.kind === 'page' ? { here: first.target.path } : {})}
            end={(id) => <UiSlot token={accountNavigationFigure} context={{ navigationId: id }} />}
          />
        }
      />
    </FolioBack>
  )
}
