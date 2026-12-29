import { useWhen } from '@qualy/web-runtime/when'
import type { Listed } from './edition-name.ts'
import * as m from '#messages'

/** the day an edition went out and who published it; nothing for one that did not */
export const useEditionWords = (): ((
  edition: Pick<Listed, 'publishedAt' | 'publishedBy'>,
) => string) => {
  const when = useWhen()
  return ({ publishedAt, publishedBy }) =>
    [publishedAt === null ? null : when.day(Date.parse(publishedAt)), publishedBy]
      .filter((one) => one !== null)
      .join(m.dictionary_comma())
}
