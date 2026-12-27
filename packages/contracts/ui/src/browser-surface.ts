// What a browser addresses, and what it says when one of them fails.
//
// A surface is a product fact: the page `assessment/review`, the shell
// `workspace-shell/v1`, the item a plugin files under `layout/header-actions`.
// The module that implements it is a build fact, and the two used to be one
// string - `assessment/ReviewPage`, derived from the package name and the
// source file - which put the implementation on the wire, in the browser
// registry and in the console, and made two plugins of the same basename
// collide for no product reason.
//
// So the browser holds addresses and the build holds modules. Everything a
// browser resolves, reports or prints is one of these four; where the module
// behind one is genuinely wanted, the build writes the map beside the output
// (it never ships).

/**
 * The ids are plain strings on purpose.
 *
 * A page id and a layout contract are namespaced and the api schema checks
 * that where they enter - but an address is usually built FROM a manifest a
 * browser just decoded, and narrowing there would be a cast at every call
 * site that proves nothing the server did not already prove. A login
 * driver's type (`local`) is not namespaced at all.
 */
export type BrowserSurface =
  | { readonly kind: 'page'; readonly id: string }
  | { readonly kind: 'layout'; readonly id: string }
  | { readonly kind: 'slot'; readonly slot: string; readonly id: string }
  | { readonly kind: 'login'; readonly id: string }

export type BrowserSurfaceKind = BrowserSurface['kind']

/**
 * One surface as one string, for a console line, a report field or a key.
 *
 * `page:assessment/review`, `slot:layout/header-actions:auth/account-menu`.
 * Stable enough to group by and readable enough to search for, and it says
 * nothing a reader of the manifest could not already see.
 */
export const surfaceLabel = (surface: BrowserSurface): string =>
  surface.kind === 'slot' ? `slot:${surface.slot}:${surface.id}` : `${surface.kind}:${surface.id}`

export const SLOT_REFERENCE_PATH = '/__qualy/surfaces'

export type SlotSurface = Extract<BrowserSurface, { readonly kind: 'slot' }>

/** as many as one request may name */
export const SLOT_REFERENCES_MAX = 24

/** where the components of some items are asked for: a `slot` and an `id` to each, in order */
export const slotReferenceHref = (...surfaces: readonly SlotSurface[]): string =>
  `${SLOT_REFERENCE_PATH}?${new URLSearchParams(
    surfaces.flatMap(({ slot, id }) => [
      ['slot', slot],
      ['id', id],
    ]),
  ).toString()}`

/** what is asked for there, or nothing where the address says something else */
export const slotSurfacesOf = (search: URLSearchParams): readonly SlotSurface[] | undefined => {
  const [slots, ids] = [search.getAll('slot'), search.getAll('id')]
  return slots.length === 0 ||
    slots.length > SLOT_REFERENCES_MAX ||
    slots.length !== ids.length ||
    search.size !== slots.length * 2
    ? undefined
    : slots.map((slot, at) => ({ kind: 'slot', slot, id: ids[at]! }))
}

/** how each of them was answered, in the order they were asked for */
export type SlotAnswer<Component> =
  | { readonly kind: 'found'; readonly component: Component }
  | { readonly kind: 'denied' }
  | { readonly kind: 'missing' }

/**
 * Where an open page asks for the pages its navigation leads to, before any of
 * them is pressed (docs/adr/0012-rsc-data-mode.md): each drawn as it is, with
 * nothing read for it, and beside it what it is going to read and the files its
 * code comes in. At the press it is put up from that, and reads for itself.
 */
export const PAGES_AHEAD_PATH = '/__qualy/pages'

/** as many as one request may name */
export const PAGES_AHEAD_MAX = 24

/** what one request may say about itself, besides the pages it names */
const DRAWN_FOR = 'for'

export interface PageAsked {
  /** the address of the page, without a query: what that says is the page's own to read */
  readonly pathname: string
  /** with the frames it stands in, where those are not the ones around the reader */
  readonly framed: boolean
}

/**
 * The address to ask for some pages at. `held` is the authorization the pages
 * already held were drawn for: where nothing about it has changed, there is
 * nothing to send again.
 */
export const pagesAheadHref = (pages: readonly PageAsked[], held?: string): string =>
  `${PAGES_AHEAD_PATH}?${new URLSearchParams([
    ...pages.map(({ pathname, framed }) => [framed ? 'framed' : 'page', pathname]),
    ...(held === undefined ? [] : [[DRAWN_FOR, held]]),
  ]).toString()}`

/** what is asked for there, or nothing where the address says something else */
export const pagesAskedOf = (
  search: URLSearchParams,
): { readonly pages: readonly PageAsked[]; readonly held: string | undefined } | undefined => {
  const pages: PageAsked[] = []
  for (const [name, pathname] of search) {
    if (name === DRAWN_FOR) continue
    if (name !== 'page' && name !== 'framed') return undefined
    // an address of this site and nothing else: `//host` names another
    if (!/^\/(?!\/)[^?#\\]*$/.test(pathname)) return undefined
    pages.push({ pathname, framed: name === 'framed' })
  }
  return pages.length === 0 || pages.length > PAGES_AHEAD_MAX || search.getAll(DRAWN_FOR).length > 1
    ? undefined
    : { pages, held: search.get(DRAWN_FOR) ?? undefined }
}

/** one read of a page, by the name it is held under in the page's own cache */
export interface ReadAhead {
  /** the group of an api, its endpoint and what it is asked with (@qualy/web-runtime/query-key) */
  readonly key: readonly unknown[]
  /** where the page reads a list one page after another: this is the first, and what it begins at */
  readonly first?: { readonly from?: unknown }
  /** where it holds a list whole: the field its rows are in (@qualy/web-runtime/whole-list) */
  readonly whole?: { readonly rows: string }
}

/** a page as it was drawn ahead of anybody going to it, one to a line of the answer */
export interface PageAhead extends PageAsked {
  /** what the reader could do when it was drawn, in a word (@qualy/web-runtime/authorized-as) */
  readonly stamp: string
  /** what the router would have been answered at the press */
  readonly flight: string
  readonly reads: readonly ReadAhead[]
  /** the files its parts come in: those it asks for by name, and all of them together */
  readonly code: { readonly named: readonly string[]; readonly files: readonly string[] }
}
