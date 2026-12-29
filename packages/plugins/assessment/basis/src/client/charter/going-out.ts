import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type Charter, type Content } from '../api.ts'
import { sumsOf } from './change-sums.ts'
import { comparisonRead } from './reads.ts'
import * as m from '#messages'

// What there is to say of an edition as it goes out: what it may be called,
// and what is different in it.

const DAY = /(\d{4})\s*(?:年|[-./])\s*(\d{1,2})/u

/** what an edition may be called: by the month it was sent out in, or from which it holds */
export const labelOf = (
  { edition, dropped }: Pick<Content, 'edition' | 'dropped'>,
  locale: string,
): string => {
  const said = (why: string) => dropped.find((one) => one.why === why)?.text ?? ''
  const found =
    DAY.exec(said('closing')) ?? DAY.exec(said('letter')) ?? DAY.exec(edition.effectiveOn ?? '')
  if (found === null) return ''
  const month = new Date(Number(found[1]), Number(found[2]) - 1, 15)
  const when = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' }).format(month)
  return m.version_ofMonth({ when })
}

/** what is different in the next edition of a charter, as it is said when that is published */
export const useSums = (charter: Charter, asked: boolean): readonly string[] => {
  const { current, draft } = charter
  const query = useApiQuery(basisApi).assessmentBasis
  const { data } = useQuery({
    ...query.compareCharterEditions.queryOptions(
      comparisonRead(charter.id, { from: current?.id ?? '', to: draft?.id ?? '' }),
    ),
    enabled: asked && current !== null && draft !== null,
  })
  if (data === undefined) return []
  const { changed, added, removed } = sumsOf(data.changes)
  return [
    ...(changed === 0 ? [] : [m.publish_clausesChanged({ count: changed })]),
    ...(added === 0 ? [] : [m.publish_clausesAdded({ count: added })]),
    ...(removed === 0 ? [] : [m.publish_clausesRemoved({ count: removed })]),
  ]
}
