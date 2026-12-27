import * as stylex from '@stylexjs/stylex'
import { NavLink, useLocation } from 'react-router'
import { appNavigationBadge, type ResolvedNavigationItem } from '@qualy/ui-contract'
import { UiSlot } from '@qualy/web-runtime'
import { NamedIcon } from '@qualy/ui/named-icon'
import { Rail, RailEntry, RailFold, RailList } from '@qualy/ui/rail'
import { rail as at } from '@qualy/ui/rail/widths.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layoutPreferenceRoot } from '@qualy/ui/theme/layout-preference.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { SectionNavigation, useSectionNavigation } from './section-navigation.ts'
import { hasEntriesBelow, isHere } from './rail.ts'
import { shellRoot } from './shell.stylex.ts'
import type { SectionGroup } from './useAppNavigation.ts'
import * as m from '#messages'

// The open application's sections, down the side of a window wide enough to
// spare the column: the same rail a round has, under the headings its plugins
// file them by, and the page beside it a sheet of paper the open one is part
// of. A phone keeps them as a row under the page's own words.

const SLIM = '@media (min-width: 768px) and (max-width: 1279.98px)'
const REDUCE = '@media (prefers-reduced-motion: reduce)'

const styles = stylex.create({
  // folded with the rail of a round: it is the shell's rail wherever it stands
  rail: {
    height: '100%',
    // a page with contents beside it begins with them, set back from its sheet
    '--rail-paper': {
      default: tokens.surface,
      [stylex.when.ancestor(':has([data-slot="folio-contents"])', shellRoot)]: {
        default: null,
        [breakpoints.desktop]: tokens.surfaceInset,
      },
    },
    width: {
      default: 236,
      [SLIM]: 88,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 88,
    },
    transitionProperty: 'width',
    transitionDuration: { default: '220ms', [REDUCE]: '0ms' },
    transitionTimingFunction: 'cubic-bezier(0.3, 0.8, 0.2, 1)',
  },
  entries: {
    minHeight: 0,
    flexShrink: 1,
    gap: 2,
    overflowX: 'hidden',
    overflowY: 'auto',
    overscrollBehaviorY: 'none',
    scrollbarWidth: 'none',
    // for the first entry to turn into the paper as any other does
    paddingBlock: '26px 12px',
  },
  // slim, a group's name becomes the line between it and the group above
  heading: {
    margin: 0,
    marginBlock: { default: 0, [at.slim]: 8 },
    marginInline: { default: 0, [at.slim]: '10px 20px' },
    paddingBlock: { default: '16px 5px', ':first-child': '0 5px', [at.slim]: 0 },
    paddingInline: { default: 12, [at.slim]: 0 },
    fontSize: 12,
    lineHeight: { default: '16px', [at.slim]: '1px' },
    fontWeight: 500,
    color: { default: tokens.mutedForeground, [at.slim]: 'transparent' },
    backgroundColor: { default: 'transparent', [at.slim]: tokens.border },
  },
  icon: { width: '100%', height: '100%' },
  // nothing to fold where the window has folded it already
  fold: { display: { default: 'block', [SLIM]: 'none' } },
})

function SideLink({ item, exact }: { item: ResolvedNavigationItem; exact: boolean }) {
  const { pathname } = useLocation()
  const to = item.target.kind === 'page' ? item.target.path : ''
  const navigation = useSectionNavigation(to, exact)
  const chosen = navigation.selected(isHere(pathname, to, exact))
  return (
    <RailEntry
      id={item.id}
      icon={<NamedIcon name={item.icon} className={stylex.props(styles.icon).className} />}
      label={item.label}
      chosen={chosen}
      end={<UiSlot token={appNavigationBadge} context={{ navigationId: item.id }} />}
      rides
      link={(key) => (
        <NavLink
          to={to}
          end={exact}
          aria-busy={navigation.pending || undefined}
          data-pending={navigation.pending ? '' : undefined}
          {...key}
        />
      )}
    />
  )
}

export function SideNav({ groups, label }: { groups: readonly SectionGroup[]; label: string }) {
  const paths = groups.flatMap((group) =>
    group.items.flatMap((item) => (item.target.kind === 'page' ? [item.target.path] : [])),
  )
  return (
    <SectionNavigation value={paths}>
      <Rail label={label} testId="side-nav" xstyle={styles.rail}>
        <RailList label={label} xstyle={styles.entries}>
          {groups.flatMap((group) => [
            ...(group.label === undefined
              ? []
              : [
                  <p key={group.id} data-nav-group={group.id} {...stylex.props(styles.heading)}>
                    {group.label}
                  </p>,
                ]),
            ...group.items.map((item) =>
              item.target.kind === 'page' ? (
                <SideLink
                  key={item.id}
                  item={item}
                  exact={hasEntriesBelow(item.target.path, paths)}
                />
              ) : (
                <RailEntry
                  key={item.id}
                  id={item.id}
                  icon={
                    <NamedIcon name={item.icon} className={stylex.props(styles.icon).className} />
                  }
                  label={item.label}
                  chosen={false}
                  link={(key) => (
                    <a
                      href={item.target.kind === 'page' ? undefined : item.target.href}
                      {...(item.target.kind !== 'page' && item.target.newWindow
                        ? { target: '_blank', rel: 'noreferrer noopener' }
                        : {})}
                      {...key}
                    />
                  )}
                />
              ),
            ),
          ])}
        </RailList>
        <RailFold
          preference="workspace-rail-folded"
          label={m.shell_toggleSidebar()}
          xstyle={styles.fold}
        />
      </Rail>
    </SectionNavigation>
  )
}
