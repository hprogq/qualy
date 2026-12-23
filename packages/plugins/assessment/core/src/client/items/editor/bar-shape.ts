/**
 * The width the bar is down to one key in words at, the lesser one having
 * gone into its menu. The stylesheet folds the same bar by the same width
 * (`bar.narrow` in form.stylex.ts); the menu is drawn outside the bar and
 * has to be told.
 */
export const NARROW_BAR = 620

/**
 * The width from which the panel stands beside the form without being asked
 * for (`bar.single` in form.stylex.ts is the same line from its other side).
 * What the panel asks the server is asked only while it is on screen, so the
 * page has to know.
 */
export const BESIDE = 980

/** asked for, it takes room from the form down to this width, and is laid over it below (`bar.laid`) */
export const SQUEEZED = 860

/** what the list of questions takes beside the form (`column` in AsideFrame.tsx) */
export const LIST = 280
