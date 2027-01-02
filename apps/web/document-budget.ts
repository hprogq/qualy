import type { ScreenBudget } from '../../packages/build/web/src/chunk-graph.ts'

// What a server-drawn document loads (docs/adr/0012-rsc-data-mode.md): the
// entry and what it imports, the document's own client components, then
// the page and the one layout it stands in - the html names exactly those,
// where the page-rendered build waited for every layout the manifest named
// - then the slots that layout draws for this viewer.

/** the document's own client components, which every document's html asks for */
export const DOCUMENT_HOST_MODULES = [
  'apps/web/src/rsc/Document.tsx',
  'apps/web/src/rsc/html-document.tsx',
  'apps/web/src/rsc/route-error.tsx',
  'apps/web/src/rsc/frames.tsx',
]

const TOP_BAR_SLOTS = ['slot:app-shell/user-menu:auth/user-menu']
const RAIL_SLOTS = [
  'slot:app-shell/user-menu:auth/user-menu',
  'slot:app-shell/drawer-identity:auth/drawer-identity',
  'slot:app-shell/drawer-account:auth/drawer-account',
  'slot:app-shell/drawer-sign-out:auth/drawer-sign-out',
]
const BATCH_CONTEXT = 'slot:workspace-shell/context:assessment/batch-context'
/** how much waits on the reader, beside the round's front page in the rail */
const DESK_COUNT = 'slot:workspace-shell/navigation-badge:assessment/desk-waiting'
const STAFF_BADGES = [
  'slot:workspace-shell/navigation-badge:assessment/batch-admin-alerts',
  'slot:workspace-shell/navigation-badge:assessment/reviews-waiting',
]

// Brotli q11 per JS file. Measured on 2026-12-26, after the pages of a round
// had been rebuilt and the files of a page pooled by what is asked for
// together (chunk-pools.ts): login 42 / 410025, batches 60 / 497752,
// batch-overview 60 / 497616, my-entries 75 / 561846, org-tree 51 / 463843
// (JS requests / Brotli bytes). On 2026-11-08 the same five were 61 / 390345,
// 85 / 449342, 83 / 434414, 113 / 526976 and 75 / 421652: a third of the
// requests went, and part of the bytes that came are what a pool brings along.
// On 2026-12-27 org-tree was measured anew, 56 / 506755: the structure is drawn
// as a chart and as a table now, with whatever stands at a unit beside it.
// Later that day an animation library and the one that draws toasts stopped
// being part of every page: login 42 / 411090, batches 54 / 458370,
// batch-overview 56 / 465159, my-entries 64 / 491734, org-tree 54 / 460033.
// On 2026-12-29, with regulations and dictionaries in the library, hints at
// the review desk and a phone's own ways through the pages: login 43 / 418074,
// batches 58 / 473638, batch-overview 60 / 476379, my-entries 70 / 506429,
// org-tree 57 / 470305. Compared module by module, it is their icons, which
// share one file, the api of the hints and the names of more pages: a few
// hundred bytes each, and nothing that only one page uses.
// On 2026-12-30, with the sign-in page and the page of rounds drawn anew:
// login 46 / 425042, batches 57 / 480440, batch-overview 58 / 477027, my-entries
// 72 / 517046, org-tree 55 / 475334. What came with them is a handful of files of
// a few hundred bytes, eight requests of the largest page while they stood
// alone; most of them have a place in the pools now.
// On 2026-12-31 the page of a round's questions was drawn anew and is held to a
// budget as well. The pages a question is set up on and the preview it is tried
// out in come once the list stands: with them it had taken 109 files and 724
// kilobytes, without them 82 / 585421, and 82 / 634662 before it was drawn
// anew. The other five are where they were: login 46 / 425330, batches
// 56 / 479850, batch-overview 57 / 476436, my-entries 73 / 516226, org-tree
// 56 / 476853.
//
// On 2027-01-02 the root of each shell came to say what the open screen asks of
// it (layout-default, shell-says.styles.ts), which is a kilobyte to every page
// inside one and spares each of them the styles of the whole window being
// computed again with every element that comes or goes: my-entries 74 / 521387.
//
// Each is held to what it was measured at and a little: five requests, 3% of
// the bytes, four of the smallest files. A budget further off lets a page
// grow for months before anybody hears of it.
export const documentBudgets: readonly ScreenBudget[] = [
  {
    name: 'login',
    surfaces: ['page:auth/login', 'layout:blank-shell/v1', 'login:local'],
    requests: 48,
    brotli: 420 * 1024,
    small1: 12,
    small2: 17,
  },
  {
    name: 'batches',
    surfaces: ['page:assessment/batches', 'layout:app-shell/v1'],
    slots: TOP_BAR_SLOTS,
    requests: 63,
    brotli: 476 * 1024,
    small1: 12,
    small2: 21,
  },
  {
    name: 'batch-overview',
    surfaces: ['page:assessment/batch', 'layout:workspace-shell/v1'],
    slots: [BATCH_CONTEXT, DESK_COUNT, ...STAFF_BADGES, ...RAIL_SLOTS],
    requests: 65,
    brotli: 479 * 1024,
    small1: 12,
    small2: 20,
  },
  {
    name: 'my-entries',
    surfaces: ['page:assessment/batch-my-entries', 'layout:workspace-shell/v1'],
    slots: [BATCH_CONTEXT, DESK_COUNT, ...RAIL_SLOTS],
    requests: 75,
    brotli: 511 * 1024,
    small1: 14,
    small2: 23,
  },
  {
    name: 'batch-items',
    surfaces: ['page:assessment/batch-items', 'layout:workspace-shell/v1'],
    slots: [BATCH_CONTEXT, DESK_COUNT, ...STAFF_BADGES, ...RAIL_SLOTS],
    requests: 87,
    brotli: 589 * 1024,
    small1: 12,
    small2: 23,
  },
  {
    name: 'org-tree',
    surfaces: ['page:org/page', 'layout:app-shell/v1'],
    slots: [...TOP_BAR_SLOTS, 'slot:app-shell/navigation-badge:llm/attention'],
    requests: 62,
    brotli: 473 * 1024,
    small1: 13,
    small2: 19,
  },
]

// The entry alone, measured 2026-11-08 at 70184 Brotli bytes; +10% rounded up
// to 1 KiB.
export const documentEntryBrotliBudget = 76 * 1024
// Everything the entry imports, measured 2026-11-08 at 217370 and again on
// 2026-12-19 at 242301, after the product's own growth had taken it to 239079
// and the December upgrades (vite and react-router +1209, the vite react
// plugins +203, Mantine, TanStack Query and the rest +1658) carried it past
// 234 KiB; same rule from the newer measurement.
export const documentBootBrotliBudget = 261 * 1024
