import { Dock } from './Dock.tsx'
import { styles } from './workspace-shell.styles.ts'
import { SectionNavigation, useSectionNavigation } from './section-navigation.ts'
import { type ReactNode, useMemo, useRef } from 'react'
import { NavLink, Outlet, useLocation, useNavigation, useParams } from 'react-router'
import { NamedIcon } from '@qualy/ui/named-icon'
import { railOpen, turnRail, useRailList } from '@qualy/ui/rail'
import { PanelLeftIcon } from 'lucide-react'
import * as stylex from '@stylexjs/stylex'
import { a11yStyles } from '@qualy/ui/visually-hidden'
import { shellRoot } from './shell.stylex.ts'
import {
  drawerAccount,
  drawerIdentity,
  drawerSignOut,
  headerActions,
  navigationGroups,
  workspaceContext,
  workspaceNavigation,
  workspaceNavigationBadge,
  type ResolvedNavigationItem,
  type WorkspaceContextForms,
} from '@qualy/ui-contract'
import {
  ScreenFootScope,
  SubjectScope,
  UiSlot,
  useHydrating,
  usePagesAhead,
  useUiCollection,
  useScreenFootClaimed,
  useSubjectAbsenceSeat,
  WorkspaceCapabilityScope,
  useWorkspaceCapabilities,
} from '@qualy/web-runtime'
import { LevelTools } from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { Sheet, SheetContent, SheetTitle } from '@qualy/ui/sheet'
import { useEnters } from '@qualy/ui/use-enters'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { setLayoutPreference, useLayoutPreference } from '@qualy/ui/layout-preferences'
import { TopBar } from './TopBar.tsx'
import { AppsBar, BottomBar, MOST_CELLS } from './BottomBar.tsx'
import { navigationInk } from './navigation-ink.styles.ts'
import { frontOf, leadsTo, useAppNavigation } from './useAppNavigation.ts'
import { byOrder, fill, hasEntriesBelow, isHere, useNavDrawer } from './rail.ts'
import * as m from '#messages'

// workspace-shell/v1 provider: the same applications across the top, what is
// open, and everything that can be done to it or known about it.
//
// The entries name pages whose paths carry parameters - a round, whatever the
// workspace turns out to be around - and it fills them from the route it is
// mounted at. It knows nothing else about them: what is open is a slot, filled
// by whoever does know.
//
// Around a workspace there is one ground and paper laid on it. The rail lies on
// the ground, with what is open at its head; the page is a sheet beside it, and
// the entry of the page that is open is part of that sheet. A page with contents
// of its own lays a second sheet on the first in the same way (@qualy/ui/folio),
// so the two levels say what is chosen in one language.
//
// Below the width where two columns fit, the shell changes shape rather than
// stacking: what is at the head of the rail becomes the head of the window, and
// the rail the bar at the foot. For as long as the reader is inside one round,
// every move they make is a move between its sections, so that is what the
// easiest place on the screen should hold - not the modules, which the bar at
// the top still carries. What does not fit across becomes one cell at the end
// that opens the rest, together with the account and the way back out.

/** where the shell stops being two columns: a hand, and nothing wider than one */
const SHELL_BREAKPOINT = 768

// The scroll model, stated once: the body never scrolls (the root is the
// viewport), the main column owns the page scroll, the rail and the drawer's
// entry list each scroll themselves.
function RailEntry({
  id,
  label,
  icon,
  to,
  exact,
}: {
  /** the entry's own id, so whoever counts for it can find its badge */
  id: string
  label: ResolvedNavigationItem['label']
  icon?: string
  to: string
  /**
   * Whether only this exact path counts as being here.
   *
   * A section that opens one of its own rows navigates deeper - a queue to
   * one submission, a list to one record - and the rail must stay lit while
   * the reader is down there, or the workspace looks like it was left. So
   * matching is by prefix, except for an entry that another entry lives
   * underneath: the workspace root would otherwise be lit on every page.
   */
  exact: boolean
}) {
  const navigation = useSectionNavigation(to, exact)
  return (
    <li>
      <NavLink
        end={exact}
        to={to}
        // the name on hover, for the rail that has folded to its icons
        title={label}
        aria-busy={navigation.pending || undefined}
        data-pending={navigation.pending ? '' : undefined}
        className={({ isActive }) =>
          stylex.props(
            styles.entry,
            navigation.selected(isActive) ? styles.entryActive : styles.entryIdle,
          ).className ?? ''
        }
      >
        {({ isActive }) => (
          <>
            {navigation.selected(isActive) && <span hidden data-lit="" />}
            {navigation.selected(isActive) && (
              <span aria-hidden data-rail-mark="" {...stylex.props(styles.entryMark, railOpen)} />
            )}
            <span aria-hidden data-rail-part="" {...stylex.props(styles.entryIcon)}>
              <NamedIcon name={icon} className={stylex.props(styles.entryGlyph).className} />
            </span>
            <span
              data-rail-part="name"
              {...stylex.props(
                styles.entryLabel,
                navigationInk.label,
                navigation.selected(isActive) && navigationInk.selected,
              )}
            >
              {label}
            </span>
            {/* a live number the manifest cannot carry: whoever owns the page
                answers for it, and an entry nobody answers for shows nothing */}
            <span data-rail-part="" {...stylex.props(styles.badgeSeat)}>
              <UiSlot token={workspaceNavigationBadge} context={{ navigationId: id }} />
            </span>
          </>
        )}
      </NavLink>
    </li>
  )
}

/** the entries; the piece of paper under the open one goes over to the next as it is pressed */
function RailLines({ children }: { children: ReactNode }) {
  const list = useRef<HTMLElement>(null)
  // drawn again as a navigation begins and as it lands, which is when an entry changes
  useNavigation()
  const worn = useRailList(list, { chosen: 'a:has([data-lit])', scrolls: true })
  return (
    <nav ref={list} data-testid="rail-entries" {...stylex.props(styles.railNav, worn)}>
      {children}
    </nav>
  )
}

/** one cell of the drawer's grid: the same entry, sized for a thumb */
function DrawerEntry({
  id,
  label,
  to,
  exact,
}: {
  id: string
  label: ResolvedNavigationItem['label']
  to: string
  exact: boolean
}) {
  const navigation = useSectionNavigation(to, exact)
  return (
    <NavLink
      end={exact}
      to={to}
      aria-busy={navigation.pending || undefined}
      data-pending={navigation.pending ? '' : undefined}
      className={({ isActive }) =>
        stylex.props(styles.drawerEntry, navigation.selected(isActive) && styles.drawerEntryActive)
          .className ?? ''
      }
    >
      <span {...stylex.props(styles.entryLabel)}>{label}</span>
      <UiSlot token={workspaceNavigationBadge} context={{ navigationId: id }} />
    </NavLink>
  )
}

/** what is at hand on every page, for a page with a head of its own in a hand */
const TOOLS = <UiSlot token={headerActions} waitForFirstPaint />

/** which class shows what is open in which shape */
const FORMS = {
  rail: stylex.props(styles.headRail).className ?? '',
  folded: stylex.props(styles.headFolded).className ?? '',
  head: stylex.props(styles.headPhone).className ?? '',
}

function Workspace() {
  const { apps, activeApp } = useAppNavigation()
  const entries = useUiCollection(workspaceNavigation)
  const groups = useUiCollection(navigationGroups)
  const capabilities = useWorkspaceCapabilities()
  const params = useParams()
  const { pathname } = useLocation()

  const narrow = useIsBelow(SHELL_BREAKPOINT)
  const drawer = useNavDrawer()
  // a screen whose own bar ends at the bottom edge has asked for that corner
  // a screen that has something to stand beside its work has asked for the
  // rail's column, and draws there instead of the rail
  // The record the shell is drawn around, gone: its owner said so from the
  // band, and handed over what to show instead. Everything bound to the
  // record folds away - the band, the rail, the sections at the foot - and
  // the product's own bar stays as the way out, whatever the width.
  const subject = useSubjectAbsenceSeat()
  const absent = subject.absent
  // said again only where it has changed: a slot is drawn anew on another object
  const others = JSON.stringify(
    apps
      .filter(({ id }) => id !== activeApp)
      .map((app) => ({ id: app.id, label: app.label, icon: app.icon, path: frontOf(app) })),
  )
  const context = useMemo(
    (): WorkspaceContextForms => ({
      ...FORMS,
      elsewhere: JSON.parse(others) as WorkspaceContextForms['elsewhere'],
    }),
    [others],
  )
  const railFolded = useLayoutPreference('workspace-rail-folded')
  const hydrating = useHydrating()
  const enters = useEnters()

  // an entry carrying a capability token waits for the open workspace to
  // publish its set, and renders only while the set holds it; a gated entry
  // must never flash in and be taken away, so "not published yet" hides it
  const admitted = entries.filter(
    (item) =>
      item.capability === undefined ||
      (capabilities.status === 'ready' && capabilities.values.has(item.capability)),
  )
  // how many entries are still waiting to hear whether they may be shown
  const awaited =
    capabilities.status === 'ready'
      ? 0
      : entries.filter((item) => item.capability !== undefined).length
  const addressable = admitted.flatMap((item) => {
    const to = item.target.kind === 'page' ? fill(item.target.path, params) : item.target.href
    return to === undefined ? [] : [{ ...item, to }]
  })
  const registered = new Set(groups.map((group) => group.id))
  // The page stands under this list's provider. A new list that says the same
  // would be a change to it all the same, and one whose script is still on
  // its way gives up what the server drew for its outline on any.
  const written = addressable.map((item) => item.to).join('\n')
  const paths = useMemo(() => (written === '' ? [] : written.split('\n')), [written])
  const loose = addressable
    .filter((item) => item.group === undefined || !registered.has(item.group))
    .sort(byOrder)
  const sections = [...groups]
    .sort(byOrder)
    .map((group) => ({
      ...group,
      items: addressable.filter((item) => item.group === group.id).sort(byOrder),
    }))
    .filter((group) => group.items.length > 0)

  // the rail's entries as one run, in the order the rail draws them: what
  // the chips carry across, and what the bar at the foot keeps the first few
  // of. The headings are the rail's and the drawer's; neither of the narrow
  // shapes has room for them.
  const run = [...loose, ...sections.flatMap((section) => section.items)]
  usePagesAhead(
    leadsTo(
      run.map((item) => item.to),
      apps,
    ),
  )
  // A workspace keeps its own sections at the foot; a record keeps the
  // modules there, because reading somebody's file is not somewhere the
  // product disappears from. A screen that has claimed the foot for its own
  // decision bar gets it - the stylesheet stands this bar down for it - two
  // bars stacked there being one too many, and that screen a task with a
  // way back of its own.
  const footTaken = useScreenFootClaimed()
  const sectionsAtFoot = !footTaken && !absent
  const exactly = (to: string) => hasEntriesBelow(to, paths)

  const toggle = (label: string) => (
    <button
      type="button"
      aria-label={label}
      aria-expanded={hydrating ? undefined : !railFolded}
      disabled={hydrating}
      {...stylex.props(styles.toggleButton)}
      onClick={({ currentTarget }) => {
        turnRail(currentTarget.closest('aside'))
        setLayoutPreference('workspace-rail-folded', !railFolded)
      }}
    >
      <PanelLeftIcon aria-hidden data-rail-part="icon" {...stylex.props(styles.toggleGlyph)} />
    </button>
  )

  // Folded, every entry keeps its name, under its icon: a rail of bare icons
  // was one people had to learn. The column narrows, and the entries go over
  // into their other shape rather than being squeezed into it.
  const rail = (
    <RailLines>
      <div {...stylex.props(styles.groups)}>
        {loose.length > 0 && (
          <ul {...stylex.props(styles.entryList)}>
            {loose.map((item) => (
              <RailEntry
                key={item.id}
                id={item.id}
                label={item.label}
                icon={item.icon}
                to={item.to}
                exact={hasEntriesBelow(item.to, paths)}
              />
            ))}
          </ul>
        )}
        {/* Entries that wait on what the open workspace may do are not drawn
            until it says: drawn and then taken away is worse than late. While
            it has not said, their places are held, so the rail does not stand
            as one entry over an empty column. */}
        {awaited > 0 && (
          <div {...stylex.props(styles.railBones)} aria-hidden data-testid="rail-bones">
            {Array.from({ length: Math.min(awaited, 8) }, (_, index) => (
              <Skeleton
                key={index}
                height={14}
                width={`${String([62, 48, 70, 54][index % 4])}%`}
                radius={4}
              />
            ))}
          </div>
        )}
        {sections.map((section) => (
          <section key={section.id}>
            <p {...stylex.props(styles.sectionLabel)}>{section.label}</p>
            <ul {...stylex.props(styles.entryList)}>
              {section.items.map((item) => (
                <RailEntry
                  key={item.id}
                  id={item.id}
                  label={item.label}
                  icon={item.icon}
                  to={item.to}
                  exact={hasEntriesBelow(item.to, paths)}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </RailLines>
  )

  const shell = (
    <div {...stylex.props(styles.root, shellRoot)}>
      {/* On a phone the bar goes: the band below already names what is open and
          has the way out before it, and two bars would leave the page a third
          of the screen - unless the band has folded away with the record it
          named, and the bar is the only way out left. */}
      <div {...stylex.props(styles.topFold, !absent && styles.workspaceTop)}>
        <TopBar apps={apps} activeApp={activeApp} />
      </div>
      <div {...stylex.props(styles.body)}>
        {/* What is open and the ways through it. One column, whatever the
              width: on a desk it stands beside the page, and in a hand its head
              becomes the head of the window and its entries the bar at the
              foot. A page opened from one of the entries has a head of its own
              in a hand, and this one goes for it (`FolioLevel`). What is open is
              mounted here once for all three, since it is also what says that
              there is no such thing (`SubjectAbsence`) - so the column is folded
              away then, and never taken out. */}
        <aside
          data-testid="workspace-rail"
          data-folded={absent || undefined}
          {...stylex.props(styles.aside, enters && styles.asideComes, absent && styles.folded)}
        >
          <div data-testid="shell-context" data-rail-heads="" {...stylex.props(styles.railHead)}>
            <UiSlot
              token={workspaceContext}
              context={context}
              loading={
                <>
                  <div {...stylex.props(styles.headRail)} aria-hidden>
                    <div {...stylex.props(styles.headBonesOut)}>
                      <Skeleton height={12} width={72} radius={4} />
                    </div>
                    <div {...stylex.props(styles.headBones)}>
                      <Skeleton height={14} width="92%" radius={4} />
                      <Skeleton height={14} width="58%" radius={4} />
                      <Skeleton height={13} width="100%" radius={3} />
                      <Skeleton height={12} width="74%" radius={4} />
                    </div>
                  </div>
                  <div {...stylex.props(styles.headFolded)} aria-hidden>
                    <div {...stylex.props(styles.headBonesOutFolded)}>
                      <Skeleton height={12} width={44} radius={4} />
                    </div>
                    <div {...stylex.props(styles.headBonesFolded)}>
                      <Skeleton height={46} width={46} radius={23} />
                      <Skeleton height={10} width={44} radius={3} />
                    </div>
                  </div>
                  <div {...stylex.props(styles.headPhone)} aria-hidden data-testid="head-bones">
                    <div {...stylex.props(styles.headBonesPhone)}>
                      <Skeleton height={15} width="78%" radius={4} />
                      <Skeleton height={11} width="8rem" radius={3} />
                    </div>
                  </div>
                </>
              }
            />
          </div>
          {/* the corner the head of a phone holds open for what is at hand on
                every page; who the reader is stays where the way out leads */}
          <div {...stylex.props(styles.headActions)}>
            <UiSlot token={headerActions} />
          </div>
          {!absent && rail}
          {!absent && (
            <div {...stylex.props(styles.toggleSeat)}>{toggle(m.shell_toggleSidebar())}</div>
          )}
        </aside>
        {/* auto, not scroll: the screens that fill the viewport - the review
            workbench, my filings - then carry a scrollbar that can never
            move, which reads as a page with somewhere to go. */}
        <main
          {...stylex.props(
            styles.main,
            // one bar or the other at the foot, never both
            absent && styles.mainApps,
            absent && styles.mainBare,
            sectionsAtFoot && styles.mainFoot,
          )}
        >
          {absent ? (
            <div
              ref={subject.seat}
              data-testid="subject-absence"
              {...stylex.props(styles.absence)}
            />
          ) : (
            <LevelTools value={TOOLS}>
              <Outlet />
            </LevelTools>
          )}
        </main>
      </div>

      {/* One bar at the foot: the workspace's own sections, or the modules,
          which are all it has left once what it was around is gone. */}
      {absent ? (
        <AppsBar apps={apps} activeApp={activeApp} />
      ) : (
        sectionsAtFoot && (
          <BottomBar
            label={m.workspace_sections()}
            // Held open rather than drawn early. Entries gated on what the
            // open workspace may do are not known until it says, and a bar
            // that drew the two ungated ones first and the rest a beat later
            // read as the navigation having been lost and found.
            pending={awaited > 0 ? MOST_CELLS : 0}
            // as many as the window has room for, the stylesheet deciding
            items={run.slice(0, MOST_CELLS).map((item) => ({
              id: item.id,
              label: item.label,
              icon: item.icon,
              to: item.to,
              exact: exactly(item.to),
              badge: (
                <UiSlot token={workspaceNavigationBadge} context={{ navigationId: item.id }} />
              ),
            }))}
            folding={{
              total: run.length,
              label: m.shell_allSections(),
              // lit while what is open is one of the ones it holds, so the
              // bar never reads as though the reader is nowhere
              active: (shown) =>
                drawer.open ||
                !run.slice(0, shown).some((item) => isHere(pathname, item.to, exactly(item.to))),
              onPress: drawer.show,
            }}
          />
        )
      )}

      {/* The drawer's seats are separate chunks, and fetched only when the
          drawer first opened they arrived one by one - the drawer visibly
          assembled itself. Mounted here out of sight as soon as the shell
          is narrow, the chunks and the session behind the identity are
          already warm when the last cell is first pressed. */}
      {narrow && sectionsAtFoot && (
        <div hidden aria-hidden>
          <UiSlot token={drawerIdentity} />
          <UiSlot token={drawerAccount} />
          <UiSlot token={drawerSignOut} />
        </div>
      )}

      <Sheet
        open={!absent && narrow && drawer.open}
        onOpenChange={(next) => {
          if (!next) drawer.hide()
        }}
      >
        {/* the drawer's own shape, merged into the sheet's rather than
            racing it: same properties, one compiled rule */}
        <SheetContent
          side="bottom"
          showCloseButton={false}
          xstyle={styles.drawerPanel}
          onClickCapture={drawer.follow}
        >
          <SheetTitle {...stylex.props(a11yStyles.visuallyHidden)}>{m.shell_nav()}</SheetTitle>
          {/* the person at the head, the pages in the middle, the account at
              the foot - and the shell owns none of the head or the foot's
              controls: whoever owns sessions fills those seats */}
          <div data-sheet-grab="" {...stylex.props(styles.drawerHead)}>
            <span aria-hidden data-sheet-grab="" {...stylex.props(styles.grabber)} />
            <UiSlot
              token={drawerIdentity}
              loading={<Skeleton className={stylex.props(styles.headSkeleton).className} />}
            />
          </div>
          {/* the same entries the rail carries, two to a row because a
              phone-wide column of 46px bars wastes the little height a
              drawer has */}
          <nav {...stylex.props(styles.drawerNav)}>
            {loose.length > 0 && (
              <div {...stylex.props(styles.drawerGrid)}>
                {loose.map((item) => (
                  <DrawerEntry
                    key={item.id}
                    id={item.id}
                    label={item.label}
                    to={item.to}
                    exact={exactly(item.to)}
                  />
                ))}
              </div>
            )}
            {sections.map((section) => (
              <section key={section.id} {...stylex.props(styles.drawerSection)}>
                <p {...stylex.props(styles.drawerSectionLabel)}>{section.label}</p>
                <div {...stylex.props(styles.drawerGrid)}>
                  {section.items.map((item) => (
                    <DrawerEntry
                      key={item.id}
                      id={item.id}
                      label={item.label}
                      to={item.to}
                      exact={exactly(item.to)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </nav>
          <div {...stylex.props(styles.drawerFoot)}>
            <UiSlot
              token={drawerAccount}
              loading={<Skeleton className={stylex.props(styles.footSkeleton).className} />}
            />
            {/* the modules the bar at the foot gave up its cells for -
                destinations, not tabs - with the way out at the row's end */}
            <div data-testid="drawer-modules" {...stylex.props(styles.modulesRow)}>
              <span {...stylex.props(styles.modulesLabel)}>{m.shell_otherModules()}</span>
              <div {...stylex.props(styles.modulesWrap)}>
                {apps.map((app) => (
                  <NavLink
                    key={app.id}
                    to={app.path}
                    className={stylex.props(styles.moduleLink).className}
                  >
                    <NamedIcon
                      name={app.icon}
                      className={stylex.props(styles.moduleIcon).className}
                    />
                    <span {...stylex.props(styles.moduleWord)}>{app.label}</span>
                  </NavLink>
                ))}
              </div>
              <span {...stylex.props(styles.spacer)} />
              <UiSlot token={drawerSignOut} />
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
  return <SectionNavigation value={paths}>{shell}</SectionNavigation>
}

export default function WorkspaceShell() {
  const { pathname } = useLocation()
  const destination = useNavigation().location?.pathname
  return (
    <WorkspaceCapabilityScope
      pathname={pathname}
      navigating={destination !== undefined && destination !== pathname}
    >
      <SubjectScope>
        <ScreenFootScope>
          <Dock>
            <Workspace />
          </Dock>
        </ScreenFootScope>
      </SubjectScope>
    </WorkspaceCapabilityScope>
  )
}
