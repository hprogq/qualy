import type { Message } from './db.ts'
import { saidOf, type Link } from './log.ts'
import type { PageFact } from './prompt.ts'

// The pages a reply leads to (docs/architecture/assistant.md, 3.4).
//
// A model writes `[its name](page:some/page?id=…&within=…)`, and only what
// this finds to be a page of the reader's, with everything it needs, becomes a
// link. Anything else is the words that stand there: a model that makes up a
// page or an id leads nobody anywhere.

const WRITTEN = /\]\((page:[^\s()]+)\)/gu
/** more of them in one reply lead nowhere */
const MOST = 40

const fields = (address: string) => {
  const [page = '', query = ''] = address.slice('page:'.length).split('?')
  const asked = new URLSearchParams(query)
  return {
    page,
    id: asked.get('id') ?? undefined,
    within: asked.get('within') ?? undefined,
  }
}

/** what the addresses in this text lead to, for the reader it was written to */
export const linksIn = (
  text: string,
  pages: readonly PageFact[],
  rows: readonly Pick<Message, 'role' | 'parts' | 'artifact'>[],
): Readonly<Record<string, Link>> => {
  const last = rows.findLast(({ role }) => role === 'user')
  const here = last && saidOf(last).page
  /** the one that was named, unless it never came up here: a model made that up */
  const cameUp = (one: string | undefined) =>
    one !== undefined &&
    rows.some(
      ({ role, parts, artifact }) =>
        role !== 'assistant' &&
        JSON.stringify([parts, artifact]).includes(JSON.stringify(one).slice(1, -1)),
    )
      ? one
      : undefined
  const found: Record<string, Link> = {}
  for (const [, address = ''] of [...text.matchAll(WRITTEN)].slice(0, MOST)) {
    if (Object.hasOwn(found, address)) continue
    const { page: wanted, id, within } = fields(address)
    const page = pages.find((one) => one.id === wanted)
    if (!page) continue
    const { object } = page
    const known: Record<string, string | undefined> = { ...here?.params }
    // a page that opens one of many is as good without it
    const optional = object?.in === 'query'
    const about = !object
      ? undefined
      : id !== undefined || optional
        ? cameUp(id)
        : here?.object?.type === object.type
          ? here.object.id
          : undefined
    if (object && !optional) known[object.param] = about
    if (page.within) {
      const { type, param } = page.within
      const at = [here?.within, here?.object].find((place) => place?.type === type)
      known[param] = within === undefined ? at?.id : cameUp(within)
    }
    if (page.needs.some((need) => known[need] === undefined)) continue
    const params = Object.fromEntries(page.needs.map((need) => [need, known[need]!]))
    // it is before their eyes already
    if (
      here?.id === page.id &&
      about === undefined &&
      page.needs.every((need) => here.params[need] === params[need])
    )
      continue
    found[address] = {
      page: page.id,
      params,
      ...(object && about ? { object: { type: object.type, id: about } } : {}),
    }
  }
  return found
}
