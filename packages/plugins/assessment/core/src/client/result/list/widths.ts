/**
 * The width from which the unit tree stands beside the list rather than
 * folding into one control in the toolbar.
 *
 * Counted from what the table needs, not from where two columns first fit:
 * a laptop's 1280 less the rail (224), a scrollbar's gutter (17), the page's
 * margins (48), the tree (312) and the gap (20) leaves the list 659 pixels.
 * The row takes its padding (32) and gaps (64), the number (104), a name
 * with its unit (144 at least), the waiting counts (144 at most), a total
 * (120) and a menu (32): 640. An inch narrower and the name is what gives.
 */
export const TWO_COLUMNS = 1280 as const
