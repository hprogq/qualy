import type { Text } from '@qualy/text'
import type { ClientComponentRef } from './components.ts'
import type { NamespacedId } from './ids.ts'
import type { UiCollectionToken, LayoutContractId } from './surfaces.ts'
import type { PageRef } from './pages.ts'
import type { UiVisibility } from './visibility.ts'

// What a plugin contributes to the shell, said once and read without running.
//
// Under cordis every surface was pushed: a plugin called ctx.ui.addPage from
// its own constructor, so the registry had to be built before every
// contributor and complete after all of them. That is the same inversion the
// permission catalog and the login drivers already went through, and it has
// the same answer. A surface is a descriptor, not an effect: nothing here runs
// or reads a database, so the assembly can collect the declarations without
// constructing anything.
//
// The one genuine registration is the authorizer, which is a live function
// rbac supplies and the manifest calls per request. It stays a service.

/** a thing an address names: its kind, and the path parameter that says which */
export interface PagePlace {
  readonly type: string
  readonly param: string
}

/**
 * What a page is about. One that lists many things and opens one of them
 * beside or over the rest names it in the query, where changing it does not
 * leave the page; without that key it is about none of them.
 */
export interface PageObject extends PagePlace {
  readonly in?: 'query'
  /** it also shows one that is not there yet, which whoever proposes it brings (`proposedAs`) */
  readonly proposed?: true
}

/**
 * What a thing goes by for as long as it is only proposed: a name of whoever
 * proposes it, which no id looks like. In the address of a page that shows
 * such things it stands where the id would.
 */
const PROPOSED = '~'
export const proposedAs = (name: string): string => `${PROPOSED}${name}`
export const isProposed = (id: string): boolean => id.startsWith(PROPOSED)

/**
 * One routable screen.
 *
 * The page reference says which screen it is, the component implements it, and
 * the layout CONTRACT (never a concrete implementation) frames it. Visibility
 * is required: a surface cannot become public by forgetting a field.
 */
export interface PageDeclaration {
  /**
   * The one thing the page is about, where it is about one: its type, and
   * the parameter that holds its id. Said here, it is known from the address
   * alone - by the server drawing the document as much as by the browser -
   * and the page is also where a link to such a thing leads.
   */
  readonly object?: PageObject
  /**
   * What the page is a part of, for one of several screens of the same
   * thing: a round's roster, its schedule. It says where a reader is, and is
   * what a link to something kept inside needs to be complete; a link to the
   * thing itself leads to the page that is about it.
   */
  readonly within?: PagePlace
  /**
   * The slots it renders, by key. What other plugins file under them is a part
   * of the page to whoever looks at it, so it is told of with the page.
   */
  readonly slots?: readonly NamespacedId[]
  readonly views?: PageViews
  readonly page: PageRef
  readonly component: ClientComponentRef
  readonly layout: LayoutContractId
  readonly visibility: UiVisibility
  /**
   * What the browser calls this page: its tab, its history entry, the name a
   * bookmark takes.
   *
   * A page that declares a navigation entry needs no title of its own - the
   * words in the menu are the words somebody would look for in a tab, and two
   * declarations of the same thing drift. This is for the pages with no menu
   * entry, and for the ones a tab should name differently.
   */
  readonly title?: Text
  /**
   * Sugar for the primary navigation entry most pages also want.
   *
   * It inherits the page's visibility and disappears with it, so a page and
   * its menu item cannot drift into disagreeing about who may see them.
   */
  readonly navigation?: {
    readonly label: Text
    readonly icon?: string
    readonly order?: number
    readonly group?: NamespacedId
  }
}

/**
 * A concrete implementation of a layout contract, shipped by a layout plugin.
 *
 * It names the contract it satisfies and the module that does it, and not
 * itself: who provides a layout is the assembly's answer - the registry
 * already records the declaring plugin - and a second copy written by hand
 * could disagree with it. Nothing ever read the declared one but the error
 * message for declaring a contract twice, which now names real owners.
 */
export interface LayoutDeclaration {
  readonly contract: LayoutContractId
  readonly component: ClientComponentRef
  /**
   * The slots it renders, by key. The runtime starts fetching what the
   * viewer's manifest files under them while it fetches the layout, rather
   * than once the layout has drawn and asked. A slot left out still renders,
   * a moment later.
   */
  readonly slots?: readonly NamespacedId[]
}

/**
 * One item of a collection surface. It names the collection by its token,
 * not by its key: the token carries the item's schema, and the registry
 * decodes the value against it when the plugin contributes, so a malformed
 * item stops the boot at its plugin rather than reaching the browser.
 */
export interface CollectionDeclaration<TContribution = unknown> {
  readonly collection: UiCollectionToken<TContribution, unknown>
  readonly id: NamespacedId
  readonly value: TContribution
  readonly visibility: UiVisibility
  readonly order?: number
}

/** the parts of a page of which one is open at a time, as its address tells them apart */
export interface PageViews {
  /** the word of the query that says which; without it the first one is open */
  readonly param: string
  /** what each is called on the screen, by its value; the first is the first */
  readonly names: Readonly<Record<string, Text>>
}

/** a text with the words of the screen in it, put in when it is read */
export interface HelpText {
  readonly parts: readonly string[]
  readonly words: readonly (Text | string | HelpPart)[]
}
/** a part of one that is told only to somebody with one of these permissions */
export interface HelpPart {
  readonly permissions: readonly string[]
  readonly text: HelpText
}

export interface SlotDeclaration {
  readonly key: string
  readonly id: NamespacedId
  readonly component: ClientComponentRef
  /** who sees it, and is told what it is for */
  readonly visibility: UiVisibility
  /** what somebody can do with it, told along with the page it stands on */
  readonly help?: HelpText
  readonly order?: number
}

/** everything one plugin adds to the shell */
export interface UiSurfaces {
  readonly pages?: readonly PageDeclaration[]
  readonly layouts?: readonly LayoutDeclaration[]
  readonly collections?: readonly CollectionDeclaration[]
  readonly slots?: readonly SlotDeclaration[]
}

/** declares a plugin's surfaces, typed at the declaration site */
export const defineSurfaces = (surfaces: UiSurfaces): UiSurfaces => surfaces
