import type { ReactNode } from 'react'
import { NavLink } from 'react-router'
import * as stylex from '@stylexjs/stylex'
import { appNavigationBadge } from '@qualy/ui-contract'
import { UiSlot } from '@qualy/web-runtime'
import { NamedIcon } from '@qualy/ui/named-icon'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { SectionNavigation, useSectionNavigation } from './section-navigation.ts'
import { hasEntriesBelow } from './rail.ts'
import { navigationInk } from './navigation-ink.styles.ts'
import type { SectionGroup } from './useAppNavigation.ts'

// The open application's sections, down the side of a window wide enough to
// spare the column.
//
// A row of tabs under the top bar held five or six sections and no more, and
// had no way to say that two of them belong together and a third does not.
// Down the side there is room for every section an application grows, under
// the headings its plugins file them by. A narrow window keeps the row: a
// column there would take a third of the page.

const styles = stylex.create({
  nav: {
    display: 'flex',
    flexDirection: 'column',
    gap: 18,
    paddingInline: 12,
    paddingBlock: 16,
  },
  group: { display: 'flex', flexDirection: 'column', gap: 3 },
  heading: {
    margin: 0,
    paddingInline: 10,
    paddingBottom: 4,
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: '0.06em',
    color: tokens.mutedForeground,
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 3,
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
  link: {
    fontWeight: 400,
    display: 'flex',
    height: 34,
    minWidth: 0,
    alignItems: 'center',
    gap: 10,
    paddingInline: 10,
    borderRadius: 6,
    fontSize: 14,
    textDecoration: 'none',
    transitionProperty: 'color',
    transitionDuration: { default: '150ms', '@media (prefers-reduced-motion: reduce)': '0ms' },
  },
  idle: {
    transitionDuration: '0ms',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 70%, transparent)`,
    },
  },
  lit: { color: tokens.foreground, backgroundColor: tokens.surfaceMuted },
  icon: { width: 16, height: 16, flexShrink: 0 },
  // the far end of the row; a badge that answers nothing takes no room
  badge: { display: 'flex', flexShrink: 0, alignItems: 'center', marginInlineStart: 'auto' },
  word: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
})

function SideLink({
  id,
  to,
  icon,
  exact,
  children,
}: {
  id: string
  to: string
  icon: string | undefined
  exact: boolean
  children: ReactNode
}) {
  const navigation = useSectionNavigation(to, exact)
  return (
    <NavLink
      to={to}
      end={exact}
      aria-busy={navigation.pending || undefined}
      className={({ isActive }) =>
        stylex.props(styles.link, navigation.selected(isActive) ? styles.lit : styles.idle)
          .className ?? ''
      }
    >
      {({ isActive }) => (
        <>
          <NamedIcon name={icon} className={stylex.props(styles.icon).className} />
          <span
            {...stylex.props(
              styles.word,
              navigationInk.label,
              navigation.selected(isActive) && navigationInk.selected,
            )}
          >
            {children}
          </span>
          <span {...stylex.props(styles.badge)}>
            <UiSlot token={appNavigationBadge} context={{ navigationId: id }} />
          </span>
        </>
      )}
    </NavLink>
  )
}

export function SideNav({ groups, label }: { groups: readonly SectionGroup[]; label: string }) {
  const paths = groups.flatMap((group) =>
    group.items.flatMap((item) => (item.target.kind === 'page' ? [item.target.path] : [])),
  )
  return (
    <SectionNavigation value={paths}>
      <nav aria-label={label} data-testid="side-nav" {...stylex.props(styles.nav)}>
        {groups.map((group) => (
          <section key={group.id} data-nav-group={group.id} {...stylex.props(styles.group)}>
            {group.label !== undefined && <p {...stylex.props(styles.heading)}>{group.label}</p>}
            <ul {...stylex.props(styles.list)}>
              {group.items.map((item) => (
                <li key={item.id}>
                  {item.target.kind === 'page' ? (
                    <SideLink
                      id={item.id}
                      to={item.target.path}
                      icon={item.icon}
                      exact={hasEntriesBelow(item.target.path, paths)}
                    >
                      {item.label}
                    </SideLink>
                  ) : (
                    <a
                      {...stylex.props(styles.link, styles.idle)}
                      href={item.target.href}
                      {...(item.target.newWindow
                        ? { target: '_blank', rel: 'noreferrer noopener' }
                        : {})}
                    >
                      <NamedIcon name={item.icon} className={stylex.props(styles.icon).className} />
                      <span {...stylex.props(styles.word)}>{item.label}</span>
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
    </SectionNavigation>
  )
}
