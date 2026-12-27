/**
 * The ways rows stand in that a list says over itself: those some stand in,
 * and those it is narrowed to. All of them where nobody stands in any, so
 * that an empty list says that it is, in the place a full one says how much
 * it holds.
 */
export const partsShown = <P extends { readonly key: string; readonly many: number }>(
  parts: readonly P[],
  chosen: readonly string[],
): readonly P[] => {
  const shown = parts.filter(({ key, many }) => many > 0 || chosen.includes(key))
  return shown.length === 0 ? parts : shown
}
