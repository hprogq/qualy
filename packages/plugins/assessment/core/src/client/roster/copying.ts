import { MAX_PAGE_SIZE } from '@qualy/api-kit'
import { useApi, useRunApi } from '@qualy/web-runtime'
import { toast } from '@qualy/ui/toast'
import { assessmentApi } from '../api.ts'
import { requestAt } from '@qualy/web-table/place'
import type { RosterPlace } from './reads.ts'
import type { PersonDto } from './use-roster.ts'
import * as m from '#messages'

/** as many people as are read again to be copied; a longer list is what a file is for */
export const COPIED_MOST = 2_000

/** everybody a list finds, a page after another, less the ones let go of */
export const useEverybody = (batchId: string, place: RosterPlace) => {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  return async (total: number, except: ReadonlySet<string>): Promise<readonly PersonDto[]> => {
    const { page: _, limit: __, ...asked } = requestAt(place.table, 1)
    const pages = Math.ceil(total / MAX_PAGE_SIZE)
    const people: PersonDto[] = []
    for (let page = 1; page <= pages; page += 1) {
      const read = await run(
        api.assessment.listRoster({
          params: { batchId },
          query: {
            ...asked,
            ...(place.numbers.length === 0 ? {} : { numbers: place.numbers.join(',') }),
            page: String(page),
            limit: String(MAX_PAGE_SIZE),
          },
        }),
      )
      people.push(...read.items.filter((one) => !except.has(one.participantId)))
    }
    return people
  }
}

/**
 * Puts words on the clipboard that may have to be read first. A browser lets
 * a page write there only while somebody's press is being answered, and one of
 * them forgets the press while the words are fetched: it is given the promise
 * of them instead.
 */
export const copyWhenRead = async (words: Promise<string>, done: () => string): Promise<void> => {
  try {
    if (typeof ClipboardItem === 'function')
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': words.then((text) => new Blob([text], { type: 'text/plain' })),
        }),
      ])
    else await navigator.clipboard.writeText(await words)
    toast.success(done())
  } catch {
    toast.error(m.people_copyFailed())
  }
}
