import { Schema } from 'effect'
import { TextSchema, type Rendered, type Text } from '@qualy/text'
import { NAMESPACED_ID, type NamespacedId } from './ids.ts'

export type LayoutContractId = NamespacedId

/**
 * The shell every ordinary screen lives in: the applications across the top,
 * the sections of the current one under them, the page below.
 *
 * It was called the admin shell, which was never true - a student reading
 * their own result is in the same frame - and the name was quietly deciding
 * who the product was for.
 */
export const APP_SHELL: LayoutContractId = 'app-shell/v1'

/**
 * The shell for working inside one thing for a while: the same applications
 * across the top, then a bar naming what is being worked on and a rail of
 * everything that can be done to it.
 *
 * The distinction is not decoration. A rail of batch pages on a screen that
 * is not about a batch has nowhere to point, and a batch that is only ever a
 * path segment gives the reader nothing to hold on to.
 */
export const WORKSPACE_SHELL: LayoutContractId = 'workspace-shell/v1'

export const BLANK_SHELL: LayoutContractId = 'blank-shell/v1'

/**
 * The shell for the signed-in person's own things: the same applications
 * across the top, then who they are and a rail of what the product keeps
 * about them, one page each. On a phone the application's first page is that
 * rail, and every other page has the way back to it.
 *
 * It is only ever about the reader. A page filed here shows the current user's
 * own data or lets them act on their own account, and nothing else - never
 * another person, never an administrative control - so it asks for no
 * permission beyond being signed in.
 */
export const ACCOUNT_SHELL: LayoutContractId = 'account-shell/v1'

// collection surfaces carry structured data rendered by the layout itself
// (navigation, breadcrumbs, ...); slot surfaces carry contributed renderers
// a collection surface distinguishes what a plugin contributes from what
// the browser receives: the registry may resolve references (a navigation
// page id becomes the mounted path) before the item leaves the server
// what reaches the browser is the item with every Text said in the reader's
// language, so the resolved shape defaults to the rendered contribution
export interface UiCollectionToken<TContribution, TResolved = Rendered<TContribution>> {
  readonly kind: 'collection'
  readonly key: NamespacedId
  // The item's runtime schema, decoded by the registry when a plugin
  // contributes: a malformed item fails at its plugin, at boot, not in the
  // browser once the manifest has carried it there. A contribution names
  // the token, not the key, so the schema travels with it.
  //
  // Required. It was optional, and the one token that left it out was the one
  // a third-party plugin contributes to - so the single place where the item
  // comes from outside this repository was the single place nothing checked
  // what it looked like.
  readonly schema: Schema.Top & { readonly Type: TContribution }
  // phantom members so both types survive inference; never assigned
  readonly __item?: TContribution
  readonly __resolved?: TResolved
}

/** Plugins augment this map for the slots whose context they own. */
export interface UiSlotContextTypes {
  'app-shell/header-actions': undefined
  'app-shell/dock': undefined
  'app-shell/over-page': undefined
  'assistant/card': AssistantCardContext
  'assistant/material': AssistantMaterialContext
  'app-shell/user-menu': undefined
  'app-shell/drawer-identity': undefined
  'app-shell/drawer-account': undefined
  'app-shell/drawer-sign-out': DrawerSignOutContext | undefined
  'workspace-shell/context': WorkspaceContextForms
  'app-shell/navigation-badge': NavigationBadgeContext
  'workspace-shell/navigation-badge': NavigationBadgeContext
  'account-shell/header': undefined
  'account-shell/navigation-figure': NavigationBadgeContext
  'app-front/navigation-figure': NavigationBadgeContext
  'iam/account-aside': undefined
  'iam/resource-grant-renderer': ResourceGrantContext
  'iam/person-section': PersonContext
  'iam/person-aside': PersonContext
  'iam/person-end': PersonContext
  'iam/person-places': PersonPlacesContext
  'iam/people-acts': PeopleActsContext
  'iam/people-view': PeopleViewContext
  'iam/people-view-figure': PeopleViewFigureContext
  'audit/act-log': ActLogContext
  'audit/act-log-figure': ActLogContext
  'org/unit-aside': UnitAsideContext
  'auth/user-type-part': UserTypePartContext
  'iam/people-picker': PeoplePickerContext
  'iam/people-picker-view': PeoplePickerViewContext
  'iam/users-actions': UsersPageActionsContext
  'iam/org-node-picker': OrgNodePickerContext
}
export type UiSlotKey = Extract<keyof UiSlotContextTypes, NamespacedId>
export type UiSlotContext<K extends UiSlotKey> = UiSlotContextTypes[K]

export interface UiSlotToken<K extends UiSlotKey = UiSlotKey> {
  readonly kind: 'slot'
  readonly key: K
  readonly cardinality: 'one' | 'many'
}

export function defineUiCollection<TContribution, TResolved = Rendered<TContribution>>(options: {
  key: NamespacedId
  schema: Schema.Top & { readonly Type: TContribution }
}): UiCollectionToken<TContribution, TResolved> {
  return { kind: 'collection', key: options.key, schema: options.schema }
}

export function defineUiSlot<K extends UiSlotKey>(options: {
  key: K
  cardinality: 'one' | 'many'
}): UiSlotToken<K> {
  return { kind: 'slot', key: options.key, cardinality: options.cardinality }
}

// --- app-shell/v1 and workspace-shell/v1 surfaces ---

// where a navigation entry leads. A page target names a page and the
// registry resolves it, so navigation never repeats a path and an entry
// whose page the viewer cannot see disappears with it. An external target
// leaves the app and never enters the router.
export type NavigationTarget =
  | { kind: 'page'; pageId: NamespacedId }
  | { kind: 'external'; href: string; newWindow?: boolean }

// A sidebar section is registered, not enumerated: any plugin may declare
// one through the navigation-groups collection, and entries name it by its
// namespaced id - the same loose coupling page links use. An entry whose
// group nobody registered falls back to a loose top-level item, so a broken
// reference stays visible instead of vanishing.
export interface NavigationGroup {
  id: NamespacedId
  label: Text
  order?: number
  // a group inside another group renders as a collapsible cluster under its
  // parent section; a top-level group is a plain section heading
  parent?: NamespacedId
  // an icon name from the layout's icon set, shown on cluster rows
  icon?: string
  /**
   * The front page of a top-level section: what is filed under it, as a page. A
   * phone has no room for that list beside a page, and begins there; the page is
   * offered to nobody who would find it empty (`ApplicationFront`).
   */
  home?: NamespacedId
}

export interface NavigationItem {
  id: NamespacedId
  // never a display string where it is declared: a plugin's own message,
  // rendered in the reader's language when the manifest is answered
  label: Text
  target: NavigationTarget
  icon?: string
  order?: number
  // which sidebar section the entry sits in; absent means a loose top-level
  // entry above the sections
  group?: NamespacedId
  /**
   * An opaque workspace-capability token (namespaced, e.g.
   * 'assessment/review'). An entry carrying one renders only while the open
   * workspace publishes that token; the shell matches strings and knows
   * nothing else. The manifest already decided per-principal visibility -
   * this narrows it to "in the thing currently open". Absent means the
   * entry is capability-free and renders as before.
   */
  capability?: string
}

// what the browser receives: a page target has been resolved to the path
// the router mounts, so the shell never resolves ids itself
export type ResolvedNavigationTarget =
  | { kind: 'page'; pageId: NamespacedId; path: string }
  | { kind: 'external'; href: string; newWindow?: boolean }

export interface ResolvedNavigationItem extends Omit<NavigationItem, 'target' | 'label'> {
  /** in the reader's language */
  label: string
  target: ResolvedNavigationTarget
}

/** a section heading as the browser receives it: in the reader's language */
export interface ResolvedNavigationGroup extends Omit<NavigationGroup, 'label' | 'home'> {
  label: string
  /** the address of its front page, where it has one */
  home?: string
}

// only same-document schemes may be linked; javascript: and data: are the
// classic injection vectors and never legitimate navigation
const EXTERNAL_HREF = /^(https?:\/\/|mailto:|tel:)/

const namespaced = Schema.TemplateLiteral([Schema.String, '/', Schema.String]).check(
  Schema.isPattern(NAMESPACED_ID),
)

const navigationItemSchema = Schema.Struct({
  id: namespaced,
  label: TextSchema,
  target: Schema.Union([
    Schema.Struct({ kind: Schema.Literal('page'), pageId: namespaced }),
    Schema.Struct({
      kind: Schema.Literal('external'),
      href: Schema.String.check(Schema.isPattern(EXTERNAL_HREF)),
      newWindow: Schema.optional(Schema.Boolean),
    }),
  ]),
  icon: Schema.optional(Schema.String),
  order: Schema.optional(Schema.Number),
  group: Schema.optional(namespaced),
  capability: Schema.optional(namespaced),
})

const navigationGroupSchema = Schema.Struct({
  id: namespaced,
  label: TextSchema,
  order: Schema.optional(Schema.Number),
  parent: Schema.optional(namespaced),
  icon: Schema.optional(Schema.String),
  home: Schema.optional(namespaced),
})

/** what the whole product offers: applications, and the sections inside one */
export const primaryNavigation = defineUiCollection<NavigationItem, ResolvedNavigationItem>({
  key: 'app-shell/navigation-primary',
  schema: navigationItemSchema,
})

/**
 * Everything that can be done to the thing currently being worked on.
 *
 * A separate surface from the primary one because it answers a different
 * question - not "where in the product am I" but "what can I do here" - and
 * because its entries only mean anything while something is open: their paths
 * carry the parameters of the route the workspace is mounted at, which the
 * shell fills in from where the reader actually is.
 */
export const workspaceNavigation = defineUiCollection<NavigationItem, ResolvedNavigationItem>({
  key: 'workspace-shell/navigation',
  schema: navigationItemSchema,
})

/**
 * The sections of the reader's own account.
 *
 * Whoever owns sessions files the profile and the ways in; a plugin that
 * keeps something of the reader's own (their entries in a round, their
 * uploaded material) files a page of its own here. Only pages about the
 * signed-in person belong in it.
 */
export const accountNavigation = defineUiCollection<NavigationItem, ResolvedNavigationItem>({
  key: 'account-shell/navigation',
  schema: navigationItemSchema,
})

/** the sections every navigation files its entries under */
export const navigationGroups = defineUiCollection<NavigationGroup, ResolvedNavigationGroup>({
  key: 'app-shell/navigation-groups',
  schema: navigationGroupSchema,
})

/**
 * Collections whose entries name a page rather than a path.
 *
 * The registry resolves those to the path the router mounts, and drops an
 * entry whose page the viewer cannot see. Stated once here so a new
 * navigation surface cannot be added without the resolution following it.
 */
export const navigationCollections: readonly NamespacedId[] = [
  primaryNavigation.key,
  workspaceNavigation.key,
  accountNavigation.key,
]

export const headerActions = defineUiSlot({
  key: 'app-shell/header-actions',
  cardinality: 'many',
})

// the end of the top bar: whoever owns sessions contributes the signed-in
// user card here, so the shell can place an account surface it knows nothing
// about
export const sidebarUser = defineUiSlot({
  key: 'app-shell/user-menu',
  cardinality: 'one',
})

/**
 * Who is signed in, at the head of the narrow shell's navigation drawer.
 *
 * The drawer is the shell's, the person is not: whoever owns sessions
 * contributes the identity block here, the same way the top bar's account
 * corner works, and a build without an identity owner simply has no header.
 */
export const drawerIdentity = defineUiSlot({
  key: 'app-shell/drawer-identity',
  cardinality: 'one',
})

/** account preferences on the drawer's foot: appearance, language */
export const drawerAccount = defineUiSlot({
  key: 'app-shell/drawer-account',
  cardinality: 'one',
})

/**
 * The way out, standing at the end of the drawer's last row. The host also
 * offers it, alone, on the screens it draws when a signed-in reader has no
 * page to open at all, where there is no shell and so no drawer; there it
 * says so in the context (`DrawerSignOutContext`).
 */
export const drawerSignOut = defineUiSlot({
  key: 'app-shell/drawer-sign-out',
  cardinality: 'one',
})

/**
 * What the host hands the way out. Absent in the drawer. `standalone` when it
 * is the one action of a screen that has nothing else to offer, drawn as that
 * screen's other ways out are: a button, across the column on a phone.
 */
export interface DrawerSignOutContext {
  readonly standalone?: boolean
}

/**
 * What is being worked on, said by whoever knows: the workspace shell renders
 * this at the head of its rail, and in a hand as the head of the window, and
 * knows nothing about batches, courses or whatever else a workspace turns out
 * to be about.
 *
 * It stands in three shapes, and which of them is seen is the stylesheet's to
 * say, before any script has run: so the contribution draws all it has in one
 * go, each shape under the class the shell hands it for that
 * (`WorkspaceContextForms`).
 *
 * Whoever says it is also the one who knows when it is not there: the
 * contribution speaks for the record's absence (web-runtime's
 * `SubjectAbsence`), and the shell folds what is bound to the record away.
 */
export const workspaceContext = defineUiSlot({
  key: 'workspace-shell/context',
  cardinality: 'one',
})

/** one of the reader's applications, as a shell names it wherever it offers it */
export interface OfferedApplication {
  readonly id: string
  readonly label: ResolvedNavigationItem['label']
  readonly icon?: string
  /** its first page */
  readonly path: string
}

/**
 * What the shell hands whoever fills `workspaceContext`: a class for each
 * shape, which shows it where the shell stands that way and nowhere else.
 */
export interface WorkspaceContextForms {
  /** across the rail, over its entries: the way out of the workspace, and two or three short lines */
  readonly rail: string
  /** the same over a rail folded to its icons: no wider than one of them with its name */
  readonly folded: string
  /**
   * the head of the window on a phone: one row, which begins with the way out of
   * the workspace, for the bar at the foot holds its sections and nothing else
   */
  readonly head: string
  /**
   * The other applications the reader has. A phone has no room for them around a
   * workspace, so what opens from its head offers them as well.
   */
  readonly elsewhere: readonly OfferedApplication[]
}

/**
 * A live count beside a rail entry.
 *
 * The number cannot come with the entry: navigation is a manifest projection
 * computed once per reader, and "how many are waiting for me" changes while
 * they work. So the shell renders a slot next to each entry and passes it the
 * entry's id; whoever owns that page answers for its own count and nothing
 * else, and an entry nobody answers for simply has no badge.
 */
export const workspaceNavigationBadge = defineUiSlot({
  key: 'workspace-shell/navigation-badge',
  cardinality: 'many',
})

/**
 * The same, beside a section of the open application: something its owner
 * has waiting there. Only ever a mark - these entries lead to settings, and
 * a settings page that is as it should be has nothing to say.
 */
export const appNavigationBadge = defineUiSlot({
  key: 'app-shell/navigation-badge',
  cardinality: 'many',
})

/** what the shell hands a badge: which rail entry it is standing beside */
export interface NavigationBadgeContext {
  readonly navigationId: string
}

/**
 * How it stands with a section of an application, at the end of its line on the
 * front page of that: how many there are of what it holds, or what waits there for
 * somebody (`HandDue`). Whoever owns the section answers for it and for no other.
 */
export const applicationFigure = defineUiSlot({
  key: 'app-front/navigation-figure',
  cardinality: 'many',
})

/** who the reader is, at the head of the account's rail, said by whoever owns sessions */
export const accountHeader = defineUiSlot({
  key: 'account-shell/header',
  cardinality: 'one',
})

/**
 * How many there are of what a section of the account holds, at the end of its
 * line: a plain figure, and nothing where there are none.
 */
export const accountNavigationFigure = defineUiSlot({
  key: 'account-shell/navigation-figure',
  cardinality: 'many',
})

/**
 * What a plugin keeps of the reader, in short, beside who they are: a part
 * under a name of its own (`AsidePart`), which leads to its page.
 */
export const accountAside = defineUiSlot({
  key: 'iam/account-aside',
  cardinality: 'many',
})

/**
 * Explaining a grant that is confined to one object.
 *
 * Authorization knows such a grant names a `namespace/type/id` and nothing
 * more; only the plugin that owns that kind of object knows what it is
 * called, where it is administered and how the grant comes to be withdrawn.
 * A presenter is that plugin's answer, keyed by the kind it speaks for. The
 * screen that lists grants looks the kind up here and renders exactly the
 * one renderer it names - not every renderer in the slot - and falls back to
 * its own plain words when nobody has registered one.
 */
export interface ResourceGrantPresenter {
  id: NamespacedId
  namespace: string
  type: string
  /** the item id of this presenter's renderer in the resource-grant-renderer slot */
  renderer: NamespacedId
}

export const resourceGrantPresenters = defineUiCollection<ResourceGrantPresenter>({
  key: 'iam/resource-grant-presenters',
  schema: Schema.Struct({
    id: namespaced,
    namespace: Schema.String.check(Schema.isMinLength(1)),
    type: Schema.String.check(Schema.isMinLength(1)),
    renderer: namespaced,
  }),
})

/** where the renderers a presenter names are registered, by item id */
export const resourceGrantRenderer = defineUiSlot({
  key: 'iam/resource-grant-renderer',
  cardinality: 'many',
})

/** what the grants screen hands a renderer: the grant, as far as authorization knows it */
export interface ResourceGrantContext {
  readonly grant: {
    readonly id: string
    readonly roleName: string
    readonly resource: { readonly namespace: string; readonly type: string; readonly id: string }
    readonly validFrom: string | null
    readonly validUntil: string | null
  }
}

/**
 * One more side of somebody, under a tab of its own where they are opened:
 * whoever keeps something per person - the rounds they took part in, what was
 * done to their account - files one here, and draws it at the slot below under
 * the same id. There may be as many as there are plugins with something to say.
 */
export interface PersonSection {
  readonly id: NamespacedId
  readonly label: Text
  readonly order: number
}
const filedSchema = Schema.Struct({ id: namespaced, label: TextSchema, order: Schema.Number })
export const personSections = defineUiCollection<PersonSection>({
  key: 'iam/person-sections',
  schema: filedSchema,
})
export const personSection = defineUiSlot({ key: 'iam/person-section', cardinality: 'many' })

/** somebody who is open, as whatever another plugin keeps about them is told it */
export interface PersonContext {
  readonly userId: string
  readonly name: string
  /** leads to one of their sides, by its id */
  readonly onSection: (id: NamespacedId) => void
  /** something about them has changed, and is to be read again wherever it is told */
  readonly onChanged: () => void
}

/**
 * A few lines of what another plugin keeps about somebody, in the column beside
 * who they are: a part under a name of its own, which leads to the side with
 * all of it. Nothing where there is nothing to say.
 */
export const personAside = defineUiSlot({ key: 'iam/person-aside', cardinality: 'many' })

/**
 * What stands in that column and has no side with all of it. A phone leaves the
 * column out for the sides it leads to, so it has this under who they are.
 */
export const personEnd = defineUiSlot({ key: 'iam/person-end', cardinality: 'many' })

/**
 * Where somebody stands and what they hold there. The units are the
 * directory's, and what is held at one is told by whoever gives it; with
 * nobody to give anything, the directory tells the units by themselves.
 */
export const personPlaces = defineUiSlot({ key: 'iam/person-places', cardinality: 'one' })
export interface PersonPlacesContext extends PersonContext {
  /** the way down to where they stand, as far as the reader sees it, each with the kind of unit it is */
  readonly units: readonly { readonly id: string; readonly name: string; readonly kind: string }[]
  /** puts them at another unit; left out where the reader may not */
  readonly onMove?: (() => void) | undefined
}

/**
 * What else may be done with the people taken together in the list, a key to
 * each at its foot. They are judged again, one by one, by whatever does it.
 */
export const peopleActs = defineUiSlot({ key: 'iam/people-acts', cardinality: 'many' })
export interface PeopleActsContext {
  readonly people: readonly { readonly id: string; readonly name: string }[]
  /** it was done: they are let go of, and the list is read again */
  readonly onDone: () => void
}

/**
 * Another list about people as a whole, among the contents of their page: the
 * files they came in, for one. It is drawn at the slot below under the same
 * id, with a head of its own.
 */
export const peopleViews = defineUiCollection<PersonSection>({
  key: 'iam/people-views',
  schema: filedSchema,
})
export const peopleView = defineUiSlot({ key: 'iam/people-view', cardinality: 'many' })
export interface PeopleViewContext {
  /** the page it is on */
  readonly page: string
  readonly title: string
  /** what a phone calls the way to the contents */
  readonly contentsLabel: string
}
/** how many there are of what such a list holds, under its name among the contents in the hand */
export const peopleViewFigure = defineUiSlot({
  key: 'iam/people-view-figure',
  cardinality: 'many',
})
export interface PeopleViewFigureContext {
  readonly view: string
}

/**
 * What was done to the things a page is about, told on that page.
 *
 * The plugin that keeps the trail owns this, and it is there for whoever may
 * read the trail and nobody else: a page asks whether it is offered before it
 * makes room for it (`useSlotOffered`), and never learns what an event is.
 */
export const actLog = defineUiSlot({
  key: 'audit/act-log',
  cardinality: 'one',
})

/** how much of it there is, for a page that has the way to it among its contents */
export const actLogFigure = defineUiSlot({
  key: 'audit/act-log-figure',
  cardinality: 'one',
})

/**
 * What another plugin keeps about a unit of the organization, beside the unit
 * on its own page: the duties held there, for one. A part of the column at the
 * side, under a heading of its own; nothing where it has nothing to say.
 */
export interface UnitAsideContext {
  readonly unitId: string
  readonly name: string
  /** whether the reader may change the unit itself */
  readonly manageable: boolean
}
export const unitAside = defineUiSlot({ key: 'org/unit-aside', cardinality: 'many' })

/**
 * Changes one part of a page holds until they are saved. The parts of a page
 * may be several plugins', and its one bar saves them together: a part hands
 * its changes to the page, and the page never learns what they are.
 */
export interface SheetDraft {
  /** how many; none is no draft */
  readonly count: number
  /** what they come to, in a few words, for whoever is about to save them */
  readonly says?: string
  /** whether it went through; what was refused is told by the part itself */
  readonly save: () => Promise<boolean>
  readonly drop: () => void
}

/**
 * What another plugin keeps about a kind of person, on that kind's own page:
 * the roles it may hold, for one.
 */
export interface UserTypePartContext {
  readonly userTypeId: string
  readonly name: string
  /** takes the part's unsaved changes, by the part's own id; null for none */
  readonly hold: (part: string, draft: SheetDraft | null) => void
}
export const userTypePart = defineUiSlot({ key: 'auth/user-type-part', cardinality: 'many' })

/** which acts: upon some kinds of thing, upon one thing, or by one person */
export type ActLogContext = (
  | { readonly kinds: readonly string[] }
  | { readonly kind: string; readonly id: string }
  | { readonly by: string }
) & {
  /** it stands in a part of a page rather than on a sheet of its own */
  readonly inset?: boolean
  /** what each act was done to is left out: the page is about that one thing */
  readonly unnamed?: boolean
  /** what is said where nothing was done yet */
  readonly none?: string
}

/**
 * Choosing people, wherever a page needs some: by the units they stand at, by
 * name, or by a list of numbers.
 *
 * The plugin that owns people owns the picker: which people a reader may even
 * see is its question, not the asking page's, and a page that built its own
 * would be a second answer to it. What comes back is user ids, which the
 * write is expected to judge all over again.
 */
export const peoplePicker = defineUiSlot({
  key: 'iam/people-picker',
  cardinality: 'one',
})

export interface PeoplePickerContext {
  /** what the people are chosen for, over the column */
  readonly title: string
  /** only people of these kinds can be chosen; left out, of any */
  readonly userTypeIds?: readonly string[]
  /** told as soon as somebody else is chosen or let go of */
  readonly onChange: (chosen: ChosenPeople) => void
}

export interface ChosenPeople {
  readonly count: number
  /**
   * Who they are, asked for once it is wanted: a unit is chosen as the unit,
   * and only the directory knows who stands there. Null where it could not be
   * read, which the picker has said by then.
   */
  readonly people: () => Promise<readonly string[] | null>
}

/**
 * The picker's shell, with nobody in it.
 *
 * `peoplePicker` above is bound to the directory. A screen choosing within a narrower population than
 * the directory (this round's participants, say) must not be: its population
 * is the one it may act on, which is a smaller and differently-authorized set.
 *
 * So this surface is the drawing alone. It fetches nothing, decides nothing
 * about who may be seen, and is therefore visible to anyone signed in; the
 * screen that mounts it has already asked its own server for a page of
 * people it is allowed to show, and hands it over. Choosing here never
 * authorizes anything - what comes back is a list of ids that the write is
 * expected to prove all over again.
 */
export const peoplePickerView = defineUiSlot({
  key: 'iam/people-picker-view',
  cardinality: 'one',
})

export interface PeoplePickerViewContext {
  /** the units this reader may look in, however the caller found them */
  nodes: readonly {
    id: string
    name: string
    parentId: string | null
    sortOrder?: number | undefined
  }[]
  /** the tree is only part of what exists, and says so */
  nodesTruncated?: boolean
  /** the kinds of people the list may be narrowed to */
  userTypes: readonly { id: string; name: string }[]
  /** the page standing where the reader is looking, already authorized */
  rows: readonly {
    id: string
    displayName: string
    businessNo: string | null
    userTypeName: string | null
    /**
     * The unit they stand at, when the caller knows it. The picker spells
     * the way down to it from `nodes`, from under the unit being looked at.
     */
    unitId?: string | null
    /** its name, for a unit `nodes` does not hold */
    unitName?: string | null
  }[]

  /** where the reader is looking, and how the caller is querying it */
  nodeId: string | null
  scope: 'self' | 'subtree'
  userTypeId: string
  /** the search the caller is querying on, not what is being typed */
  search: string

  /** the ids chosen so far, across every page the caller has served */
  value: readonly string[]
  /** at most one person, for the places that admit only one */
  single?: boolean
  /** people who cannot be chosen, and the word shown beside them */
  disabled?: readonly string[]
  disabledLabel?: string

  pending: boolean
  /**
   * The rows on screen answer an earlier request while the next one is on
   * its way: another page of the same question (`page`), or a question since
   * changed (`question`), whose count no longer holds. The paging says the
   * page asked for, not the one on screen.
   */
  waiting?: 'page' | 'question'
  /** why the page could not be read, already in the reader's language */
  error?: string | null
  /**
   * The reading that failed, as the caller's client reported it: the picker
   * then says it the way readings are said (what kind of failure, whether
   * another try can help) and `error` is not needed.
   */
  failure?: unknown
  hasPrevious: boolean
  hasNext: boolean
  /** which page of a list walked forwards this is, counted from one */
  position?: number
  /**
   * The page by number, for a caller whose list is counted: the picker then
   * offers the page numbers and says how many there are. Without it, the
   * list is walked forwards and back.
   */
  paging?: {
    /** counted from one */
    page: number
    pageSize: number
    total: number
    onPage: (page: number) => void
  }

  onNodeChange: (nodeId: string) => void
  onScopeChange: (scope: 'self' | 'subtree') => void
  onUserTypeChange: (userTypeId: string) => void
  /** the caller is told once the typing has settled, not per keystroke */
  onSearchChange: (search: string) => void
  onToggle: (userId: string) => void
  /**
   * The whole choice at once, for taking a page in or letting everybody go.
   * A caller that does not give it gets neither control.
   */
  onChange?: (userIds: readonly string[]) => void
  onPrevious: () => void
  onNext: () => void
  onRetry: () => void
}

/**
 * Where the users screen offers whatever else can be done with people as a
 * whole: an import, an export. Rendered beside its own create button; a
 * contribution gets the unit the reader is looking at, when there is one.
 */
export const usersPageActions = defineUiSlot({
  key: 'iam/users-actions',
  cardinality: 'many',
})

export interface UsersPageActionsContext {
  /** the unit the list is anchored at, or null while none is chosen */
  readonly anchorNodeId: string | null
  /** there are other people now, and the list is to be read again */
  readonly onChanged: () => void
}

/**
 * Choosing units of the organization.
 *
 * The caller may pass the units it will accept - a batch offers the ones it
 * covers, not the whole tree - and gets the same tree rendering everywhere
 * either way.
 */
export const orgNodePicker = defineUiSlot({
  key: 'iam/org-node-picker',
  cardinality: 'one',
})

/** a unit as the picker hands it back: what it is called, and where it sits */
export interface PickedOrgNode {
  readonly id: string
  readonly name: string
  /** the names from the top down, joined the way the product writes a path */
  readonly path: string
}

export interface OrgNodePickerContext {
  /** a set, because picking one unit and picking four is the same errand */
  value: readonly string[]
  /**
   * The chosen units, by id and named.
   *
   * The names come with them because only the picker knows them: a caller
   * outside the organization plugin holds an id and no way to read it back,
   * and a screen that has to echo what was chosen - "everyone goes under
   * 软件学院" - cannot do it from an id alone.
   */
  onChange: (orgNodeIds: string[], picked: readonly PickedOrgNode[]) => void
  /**
   * One unit at a time, drawn without checkboxes.
   *
   * For pointing at a unit rather than collecting several - narrowing a list,
   * say. The room a checkbox takes is room a name does not have, and five
   * levels down a name is what is left of the row.
   */
  single?: boolean
  /**
   * With `single`, a mark on every row that fills on the one chosen.
   *
   * For a form's own answer - where a grant applies, say - rather than for
   * pointing at a unit to narrow a list: a form reads as a question with one
   * answer, and a row that is merely highlighted does not read as answered.
   * Implied wherever some units are `disabled`.
   */
  radio?: boolean
  /**
   * As tall as the room it is in, rather than a box of its own size.
   *
   * For a picker standing beside something long - a filter next to a table -
   * where a short box leaves a column of nothing under it.
   */
  fill?: boolean
  /** shown as a toggle when given: this unit only, or everything under it */
  scope?: 'self' | 'subtree'
  onScopeChange?: (scope: 'self' | 'subtree') => void
  /**
   * Units that are shown and cannot be chosen, each with why in a word.
   *
   * For choosing where something may go: the tree is only readable whole, so
   * a place that is not allowed stays in it, saying why it is not, rather
   * than leaving a hole where the reader expected to find it.
   */
  disabled?: Readonly<Record<string, string>>
  /** when absent, the picker offers everything the reader may administer */
  nodes?: readonly {
    id: string
    name: string
    parentId: string | null
    orgTypeId?: string
    sortOrder?: number | undefined
  }[]
  /**
   * Whether the supplied units are still on their way.
   *
   * An empty list and a list that has not arrived look identical, and the
   * second one drawn as the first is a box that grows into a tree and shoves
   * everything below it.
   */
  loading?: boolean
}

/**
 * What is on a card of the assistant's: the contents of one change it asks
 * to make, drawn by the plugin that declared the operation.
 *
 * What stands around them - what is done to which thing, how it is taken
 * back, the keys that decide - is the assistant's, and the same for every
 * operation. The item's id is what the operation declared as its component,
 * and a card draws that one item.
 */
export const assistantCards = defineUiSlot({ key: 'assistant/card', cardinality: 'many' })

export interface AssistantCardContext {
  /**
   * Which part of it is wanted. A card asks for them apart, so that what it
   * says itself can stand between: `contents`, what the change comes to, asked
   * for while it is unfolded, and `keys`, what the reader can do with it. A
   * card about several things asks for each of them, folded: `summary` is
   * what somebody has to know of one to leave it on, in a line or two. While
   * a change is still being written there is no more of it than the text its
   * tool said is being written, and `forming` is that text as it grows.
   */
  readonly part: 'summary' | 'contents' | 'keys' | 'forming'
  /**
   * What there is to one thing, worked out by the server, in the shape its
   * operation declared; for `forming`, the text there is by now.
   */
  readonly card: unknown
  readonly object: {
    readonly type: string
    /** null while it does not exist yet */
    readonly id: string | null
    readonly name: string
  }
  /** it waits for the reader; it was carried out; or it is over and nothing came of it */
  readonly status: 'pending' | 'done' | 'closed'
  /**
   * Opens the whole of it on the page of what it changes. Null where there
   * is no more to it than the card, or no such page for this reader.
   */
  readonly review: (() => void) | null
  /** it is being looked at there: say how to go on instead of drawing the contents */
  readonly reviewing: boolean
}

/**
 * Something of the product's that can go along with a message, besides a file:
 * a window it is chosen in, of the plugin that has it. The item's id is what
 * it is declared under, and one of them is drawn at a time.
 */
export const assistantMaterials = defineUiSlot({ key: 'assistant/material', cardinality: 'many' })

/** a piece of it by what it is called there; what it says is read when it is sent */
export interface AssistantMaterial {
  readonly id: string
  readonly name: string
  /** what it was chosen in, where that is why the reader may have it */
  readonly within?: { readonly type: string; readonly id: string } | undefined
}
export interface AssistantMaterialContext {
  /** false while the window goes away */
  readonly open: boolean
  /** what goes along by now */
  readonly held: readonly AssistantMaterial[]
  /** what its key is called where it begins something at once; it adds to a message otherwise */
  readonly act: string | null
  readonly onTake: (chosen: readonly AssistantMaterial[]) => void
  readonly onClose: () => void
}

export const appDock = defineUiSlot({ key: 'app-shell/dock', cardinality: 'many' })

/**
 * What stands over whichever page is open until somebody has answered it, and
 * takes no room while there is nothing to ask. Every frame people work in
 * draws it, and the page under it stays as it is, with all that was typed.
 */
export const overPage = defineUiSlot({ key: 'app-shell/over-page', cardinality: 'many' })
