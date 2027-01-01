import type { ManifestPage } from '@qualy/plugin-ui-registry/service'

/**
 * Whether what is being written is going to be a link: to a page of the
 * reader's, with everything that page needs named or known from where they
 * are. The server says so for certain once the reply is whole (`links.ts`
 * there); until then nothing is to look like a link that will not be one.
 */
export const mayLead = (
  pages: readonly Pick<ManifestPage, 'id' | 'path' | 'object' | 'within'>[],
  here: Readonly<Record<string, string>> | undefined,
  address: string,
): boolean => {
  if (!address.startsWith('page:')) return false
  const [id, query] = address.slice('page:'.length).split('?')
  const page = pages.find((one) => one.id === id)
  if (!page) return false
  const named = new URLSearchParams(query)
  const known = new Set(Object.keys(here ?? {}))
  if (page.object && named.has('id')) known.add(page.object.param)
  if (page.within && (named.has('within') || (!page.object && named.has('id'))))
    known.add(page.within.param)
  return page.path.split('/').every((part) => part[0] !== ':' || known.has(part.slice(1)))
}
