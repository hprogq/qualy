import { PLACE_KEYS, placeOf, requestAt, type TablePlace } from '@qualy/web-table/place'

// Which claims a reviewer goes through one after another: the ones the list
// was narrowed to, in the order it stood in. Carried in the address of the
// claim that is open, so the way back, the next one and a page a server draws
// all mean the same claims.

export interface Run {
  readonly itemId: string | null
  readonly table: TablePlace
}

/** the parts of a place that say which claims and in what order; the page and the fields do not */
const SAID = PLACE_KEYS.filter((key) => key !== 'page' && key !== 'cols')

/** the run that begins at a place of the list, as the address of a claim carries it */
export const runFrom = (
  read: (key: string) => string | null | undefined,
  itemId: string | null,
): string => {
  const run = new URLSearchParams()
  if (itemId !== null) run.set('item', itemId)
  for (const key of SAID) {
    const said = read(key) ?? ''
    if (said !== '') run.set(key, said)
  }
  return run.toString()
}

export const runOf = (said: string): Run => {
  const run = new URLSearchParams(said)
  return { itemId: run.get('item'), table: placeOf((key) => run.get(key)) }
}

/** the way back: the list as the run left it, as the parameters of its address */
export const listOf = (said: string): Record<string, string> =>
  Object.fromEntries(new URLSearchParams(said))

/** the stretch of the run around a claim, and what comes before and after it */
export const runRead = (
  batchId: string,
  said: string,
  around: { readonly focus: string; readonly exclude: readonly string[]; readonly limit: number },
) => {
  const { itemId, table } = runOf(said)
  const { page: _, ...asked } = requestAt(table, around.limit)
  return {
    params: { batchId },
    query: {
      ...asked,
      ...(itemId === null ? {} : { itemId }),
      focus: around.focus,
      ...(around.exclude.length === 0 ? {} : { exclude: around.exclude }),
    },
  }
}
