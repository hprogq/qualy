import { Effect } from 'effect'
import type { PointList, PointWish } from '../../src/client/points/use-points.ts'
import type {
  BoundClause,
  FoundClause,
  RelatedClause,
  RoundCharter,
} from '../../src/client/question/use-bound.ts'
import type { BoundDictionary } from '../../src/client/question/use-dictionaries.ts'
import type { ApiResult } from '@qualy/web-runtime/api'
import type { basisApi } from '../../src/client/api.ts'
import { clause, idOf } from './charter.tsx'

// What a round and its questions are judged by, on a server that is only
// there in name: every list is kept as it was written last, under a token of
// its own, and a test may put anything in between.

export const BATCH = idOf('d000', 1)
export const ITEM = { id: idOf('d100', 1), title: '记录整理' }

export const charterOf = (at: number, title: string): RoundCharter => ({
  id: idOf('c100', at),
  editionId: idOf('c200', at),
  number: 1,
  label: null,
  title,
  code: null,
  unit: '记录委员会',
})
/** the day everything here went out, where nothing else is said */
export const PUBLISHED = '2026-01-05T02:00:00.000Z'

const HANDBOOK = charterOf(1, '记录办法')
export const CHARTERS = [HANDBOOK, charterOf(2, '归档细则')] as const

/** a clause as it stands in one of the charters */
export const found = (
  at: number,
  label: string,
  more: Partial<FoundClause> = {},
  charter: RoundCharter = HANDBOOK,
): FoundClause => {
  const { id, key, seat, origin, topic, body } = clause(at)
  return {
    id,
    key,
    label,
    path: label,
    seat,
    origin,
    topic,
    body,
    charterId: charter.id,
    charter: charter.title,
    ...more,
  }
}

export const bound = (of: FoundClause, more: Partial<BoundClause> = {}): BoundClause => ({
  ...of,
  editionId: idOf('c200', CHARTERS.findIndex(({ id }) => id === of.charterId) + 1),
  code: null,
  edition: { number: 1, label: null, publishedAt: PUBLISHED },
  withdrawn: false,
  open: false,
  later: null,
  ...more,
})

export const point = (at: number, text: string, kind: 'condition' | 'method' = 'condition') => ({
  id: idOf('d200', at),
  kind,
  text,
  changedAt: '2026-12-18T02:00:00.000Z',
  changedBy: '宋澄',
})

export const dictionary = (
  at: number,
  name: string,
  more: Partial<BoundDictionary> = {},
): BoundDictionary => ({
  id: idOf('d300', at),
  editionId: idOf('d400', at),
  number: 1,
  label: null,
  publishedAt: PUBLISHED,
  name,
  unit: '记录委员会',
  rows: 224,
  withdrawn: false,
  later: null,
  ...more,
})

interface Given {
  readonly round?: PointList['points']
  readonly points?: PointList['points']
  readonly clauses?: readonly BoundClause[]
  readonly dictionaries?: readonly BoundDictionary[]
  /** every clause of every charter, by the charter it stands in */
  readonly library?: readonly FoundClause[]
  readonly shelf?: readonly BoundDictionary[]
  readonly related?: readonly RelatedClause[]
  readonly drafted?: unknown
  readonly assisted?: boolean
  /** whoever reads what a claim is judged by does not run the round */
  readonly reads?: boolean
  /** the charters whose file is open to whoever goes by them */
  readonly open?: boolean
  /** what the lists have for some words, whatever they are */
  readonly rows?: readonly LookedUp[]
  /** and what stands in it altogether */
  readonly whole?: readonly LookedUp[]
  /** what is otherwise in the later edition of a dictionary */
  readonly rowChanges?: readonly RowChange[]
}
type RowChange = ApiResult<
  typeof basisApi,
  'assessmentBasis',
  'listRoundDictionaryChanges'
>['items'][number]
type LookedUp = ApiResult<typeof basisApi, 'assessmentBasis', 'lookUpForClaim'>['rows'][number]

/** the columns every list here has */
export const COLUMNS = [
  { key: 'n', name: '名称', kind: 'text', prime: true },
  { key: 'l', name: '级别', kind: 'choice', prime: false, options: ['甲类', '乙类'] },
] as const
export const row = (
  at: number,
  name: string,
  level: string,
  how: LookedUp['why']['how'],
): LookedUp => ({
  dictionaryId: idOf('d300', 1),
  key: idOf('d500', at),
  cells: { n: name, l: level },
  odd: [],
  near: 1 - at / 10,
  why: { word: name, name, column: 'n', how },
})

export const questionServer = (given: Given = {}) => {
  const library = given.library ?? []
  const shelf = given.shelf ?? []
  let round = given.round ?? []
  let points = given.points ?? []
  const clauses = given.clauses ?? []
  const dictionaries = given.dictionaries ?? []
  let written = 0
  /** another word for every list that is not the one before */
  const tokenOf = (list: readonly unknown[]) =>
    list.length === 0 ? null : `list-${String(written)}`
  const sent: { readonly to: string; readonly payload: unknown }[] = []
  const instead = new Map<string, Effect.Effect<unknown, unknown>>()
  const answers =
    <Request,>(to: string, answer: (request: Request) => unknown) =>
    (request: Request) =>
      Effect.suspend(() => {
        const { payload } = request as { payload?: unknown }
        if (payload !== undefined || to.startsWith('propose')) sent.push({ to, payload })
        const other = instead.get(to)
        if (other !== undefined) {
          instead.delete(to)
          return other
        }
        return Effect.succeed(answer(request))
      })
  const kept = (before: PointList['points'], wishes: readonly PointWish[]): PointList['points'] => {
    written += 1
    return wishes.map(({ id, kind, text }, at) => ({
      ...(before.find((one) => one.id === id) ?? point(50 + written * 10 + at, text)),
      kind,
      text,
    }))
  }
  const listed = (own: PointList['points']) => ({ points: own, token: tokenOf(own) })
  type Points = { payload: { points: readonly PointWish[] } }
  const read = () =>
    clauses.map(({ edition: _, withdrawn: __, later: ___, ...clause }) => ({
      ...clause,
      opens: given.open ?? false,
    }))
  const original = () => ({
    charter: HANDBOOK.title,
    fileName: '记录办法.txt',
    pages: [],
    lines: [
      { text: '记录办法', level: 1, own: false },
      { text: '第三条 每次记录不少于 2 小时。', own: true },
      { text: '第四条 全年不超过 90 小时。', own: false },
    ],
  })
  const lists = () => dictionaries.map(({ id, name, rows }) => ({ id, name, rows }))
  const looksUp =
    (to: string) =>
    ({ query }: { query: { q: string; dictionary?: string } }) => {
      sent.push({ to, payload: query })
      return {
        dictionaries: lists().map((list) => ({ ...list, columns: COLUMNS })),
        rows: given.rows ?? [],
      }
    }
  return {
    sent,
    instead,
    answers: {
      listReviewPoints: answers('listReviewPoints', () => ({
        round: listed(round),
        questions: points.length === 0 ? [] : [{ itemId: ITEM.id, ...listed(points) }],
      })),
      putRoundReviewPoints: answers('putRoundReviewPoints', ({ payload }: Points) => {
        round = kept(round, payload.points)
        return listed(round)
      }),
      putQuestionReviewPoints: answers('putQuestionReviewPoints', ({ payload }: Points) => {
        points = kept(points, payload.points)
        return listed(points)
      }),
      getQuestionBasis: answers('getQuestionBasis', () => ({
        clauses: read(),
        dictionaries: lists(),
      })),
      getClauseOriginal: answers('getClauseOriginal', original),
      getRoundClauseOriginal: answers('getRoundClauseOriginal', original),
      getClaimBasis: answers('getClaimBasis', () => ({
        batchId: BATCH,
        itemId: ITEM.id,
        points: { question: listed(points), round: listed(round) },
        clauses: read(),
        dictionaries: lists(),
        manages: given.reads !== true,
        assisted: given.assisted ?? false,
      })),
      lookUpForClaim: answers('lookUpForClaim', looksUp('lookUpForClaim')),
      lookUpForQuestion: answers('lookUpForQuestion', looksUp('lookUpForQuestion')),
      listRowsForClaim: answers('listRowsForClaim', ({ query }: { query: { search?: string } }) => {
        const items = (given.whole ?? [])
          .filter(({ cells }) => (cells['n'] ?? '').includes(query.search ?? ''))
          .map(({ key, cells }, at) => ({ key, number: at + 1, cells }))
        return { items, total: items.length, page: 1, pageSize: 50, columns: COLUMNS }
      }),
      listRoundCharters: answers('listRoundCharters', () => ({
        charters: CHARTERS,
        assisted: given.assisted ?? false,
      })),
      listRoundCharterClauses: answers(
        'listRoundCharterClauses',
        ({ params }: { params: { charterId: string } }) => ({
          clauses: library
            .filter(({ charterId }) => charterId === params.charterId)
            .map(({ charterId: _, charter: __, ...said }, at) => {
              const { uses: ___, ...whole } = clause(at + 1)
              return { ...whole, ...said }
            }),
        }),
      ),
      findRoundClauses: answers('findRoundClauses', ({ query }: { query: { q: string } }) => ({
        clauses: library.filter(({ body }) => body.includes(query.q)),
      })),
      listRoundClauses: answers('listRoundClauses', () => ({
        questions: clauses.length === 0 ? [] : [{ itemId: ITEM.id, clauses }],
      })),
      // whatever is asked about by its name, as a question that goes by it has it
      describeClauses: answers('describeClauses', ({ query }: { query: { ids: string } }) => ({
        clauses: query.ids.split(',').map((id) => {
          const own = clauses.find((one) => one.id === id)
          if (own !== undefined) return own
          const over = clauses.find((one) => one.later?.now?.id === id)
          if (over?.later?.now) {
            const { now, number, label, publishedAt } = over.later
            return { ...over, ...now, edition: { number, label, publishedAt }, later: null }
          }
          return bound(library.find((one) => one.id === id)!)
        }),
      })),
      // of two clauses in different charters the one with the same number is the other
      listClauseCounterparts: answers(
        'listClauseCounterparts',
        ({ query }: { query: { ids: string; to: string } }) => ({
          counterparts: query.ids.split(',').map((id) => ({
            clauseId: id,
            counterpartId:
              library.find(
                (one) =>
                  one.charterId === query.to &&
                  one.label === clauses.find((clause) => clause.id === id)?.label,
              )?.id ?? null,
          })),
        }),
      ),
      proposeClauses: answers('proposeClauses', () => ({ clauses: given.related ?? [] })),
      proposeReviewPoints: answers(
        'proposeReviewPoints',
        () => given.drafted ?? { points: [], questions: [] },
      ),
      listRoundDictionaries: answers('listRoundDictionaries', () => ({
        dictionaries: shelf.map(({ id, name, unit, rows }) => ({ id, name, unit, rows })),
      })),
      listQuestionDictionaries: answers('listQuestionDictionaries', () => ({
        questions: dictionaries.length === 0 ? [] : [{ itemId: ITEM.id, dictionaries }],
      })),
      describeDictionaries: answers(
        'describeDictionaries',
        ({ query }: { query: { ids: string } }) => ({
          dictionaries: query.ids.split(',').map((one) => {
            const [id, editionId] = one.split(':')
            const known = [...dictionaries, ...shelf].find((each) => each.id === id)!
            const { later } = known
            if (later === null || later.editionId !== editionId) return known
            const { number, label, publishedAt } = later
            return { ...known, editionId, number, label, publishedAt, later: null }
          }),
        }),
      ),
      listRoundDictionaryRows: answers(
        'listRoundDictionaryRows',
        ({ query }: { query: { search?: string } }) => {
          const items = (given.whole ?? [])
            .filter(({ cells }) => (cells['n'] ?? '').includes(query.search ?? ''))
            .map(({ key, cells }, at) => ({ key, number: at + 1, cells }))
          return { items, total: items.length, page: 1, pageSize: 50, columns: COLUMNS }
        },
      ),
      listRoundDictionaryChanges: answers(
        'listRoundDictionaryChanges',
        ({ query }: { query: { how?: string } }) => {
          const items = (given.rowChanges ?? []).filter(
            ({ was, now }) =>
              query.how === undefined ||
              query.how === (was === null ? 'added' : now === null ? 'removed' : 'changed'),
          )
          return {
            items,
            total: items.length,
            page: 1,
            pageSize: 50,
            from: COLUMNS,
            to: COLUMNS,
          }
        },
      ),
    },
  }
}

export type QuestionServer = ReturnType<typeof questionServer>
