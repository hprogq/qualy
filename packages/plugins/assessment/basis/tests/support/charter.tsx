import { Effect } from 'effect'
import { placed } from '../../src/charters/places.ts'
import type { Charter, Clause, Content, Doubt, Edition, PageOfPaper } from '../../src/client/api.ts'

// One charter on a server that is only there in name: it answers with what it
// was given, keeps what it is sent, and a test may put anything in between.

export const CHARTER = '01920000-0000-7000-8000-0000000000c1'
export const EDITION = '01920000-0000-7000-8000-0000000000e1'
export const BEFORE = '01920000-0000-7000-8000-0000000000e0'
export const idOf = (kind: string, at: number) =>
  `01920000-0000-7000-${kind}-${String(at).padStart(12, '0')}`

export const clause = (at: number, more: Partial<Clause> = {}): Clause => ({
  id: idOf('9000', at),
  key: idOf('a000', at),
  kind: 'clause',
  depth: 1,
  label: `第${String(at)}条`,
  path: '',
  seat: null,
  topic: '',
  topicDrafted: false,
  body: `第 ${String(at)} 条的内容。`,
  readBody: null,
  readLabel: null,
  lines: [`1-${String(at)}`],
  origin: 'file',
  gap: false,
  uses: 0,
  ...more,
})

export const section = (at: number, label: string, topic: string): Clause =>
  clause(at, { kind: 'section', depth: 0, label, topic, body: '' })

export const doubt = (
  at: number,
  readings: readonly string[],
  more: Partial<Doubt> = {},
): Doubt => ({
  id: idOf('b000', at),
  page: 1,
  line: `1-${String(at)}`,
  before: '不少于 ',
  after: ' 小时',
  readings,
  settled: null,
  ...more,
})

export const edition = (more: Partial<Edition> = {}): Edition => ({
  id: EDITION,
  number: 1,
  state: 'proofreading',
  reason: null,
  fileName: '记录办法.pdf',
  originalId: null,
  paged: true,
  pagesRead: 1,
  pagesTotal: 1,
  title: '记录办法',
  code: null,
  issuer: null,
  effectiveOn: null,
  summary: null,
  drafted: [],
  remarks: [],
  tidying: null,
  revision: 3,
  createdAt: '2026-09-01T02:00:00.000Z',
  publishedAt: null,
  ...more,
})

export const pageOf = (number: number, lines: readonly string[]): PageOfPaper => ({
  number,
  lines: lines.map((text, at) => ({
    id: `${String(number)}-${String(at + 1)}`,
    text,
    place: [100, 100 + at * 40, 900, 130 + at * 40],
  })),
})

export const contentOf = (more: Partial<Content> = {}): Content => ({
  edition: more.edition ?? edition(),
  drafts: null,
  clauses: [clause(1), clause(2)],
  doubts: [],
  dropped: [],
  pages: [{ number: 1, width: 595, height: 842, read: false, unclear: false, confirmed: false }],
  ...more,
})

const revised = (content: Content): Content => ({
  ...content,
  edition: { ...content.edition, revision: content.edition.revision + 1 },
})

export const charterServer = (
  given: {
    readonly charter?: Partial<Charter>
    readonly content?: Partial<Content>
    /** the units it is offered to, of those the reader may offer it to */
    readonly shared?: readonly { readonly id: string; readonly name: string }[]
  } = {},
) => {
  let content = contentOf(given.content)
  let charter: Charter = {
    id: CHARTER,
    unit: { id: idOf('c000', 1), name: '记录委员会' },
    keeps: true,
    withdrawn: false,
    openOriginal: false,
    current: null,
    draft: content.edition,
    editions: [content.edition],
    uses: 0,
    shares: 0,
    assisted: false,
    ...given.charter,
  }
  const known = given.shared ?? []
  let sharing = { units: known, token: 'first' }
  const sent: { readonly to: string; readonly payload: unknown }[] = []
  /** what answers in place of the server, once each */
  const instead = new Map<string, Effect.Effect<unknown, unknown>>()
  const change = (to: (content: Content) => Content) => {
    content = to(content)
    const { edition: own } = content
    charter = {
      ...charter,
      draft: charter.draft?.id === own.id ? own : charter.draft,
      editions: charter.editions.map((one) => (one.id === own.id ? own : one)),
    }
  }
  const answers =
    <Request,>(to: string, answer: (request: Request) => unknown) =>
    (request: Request) =>
      Effect.suspend(() => {
        // what asks for nothing in particular is asked without anything
        const { payload } = (request ?? {}) as { payload?: unknown }
        if (payload !== undefined || /^(put|drop|revise|tidy|leave)/.test(to)) {
          sent.push({ to, payload })
        }
        const other = instead.get(to)
        if (other !== undefined) {
          instead.delete(to)
          return other
        }
        return Effect.succeed(answer(request))
      })
  const revision = () => ({ revision: content.edition.revision })
  return {
    sent,
    instead,
    change,
    get content() {
      return content
    },
    answers: {
      getCharter: answers('getCharter', () => charter),
      getCharterContent: answers('getCharterContent', () => ({
        ...content,
        clauses: placed(content.clauses),
      })),
      getCharterPages: answers('getCharterPages', () => ({
        pages: [
          pageOf(
            1,
            content.clauses.map(({ body }) => body),
          ),
        ],
      })),
      compareCharterEditions: answers('compareCharterEditions', () => ({ changes: [] })),
      listCharterUses: answers('listCharterUses', () => ({ uses: [] })),
      listCharterUnits: answers('listCharterUnits', () => ({
        units: known.map((unit) => ({ ...unit, parentId: null, depth: 0 })),
      })),
      getCharterSharing: answers('getCharterSharing', () => sharing),
      putCharterSharing: answers(
        'putCharterSharing',
        ({ payload }: { payload: { unitIds: readonly string[] } }) => {
          sharing = {
            units: known.filter(({ id }) => payload.unitIds.includes(id)),
            token: 'second',
          }
          return sharing
        },
      ),
      openCharterOriginal: answers(
        'openCharterOriginal',
        ({ payload }: { payload: { open: boolean } }) => {
          charter = { ...charter, openOriginal: payload.open }
        },
      ),
      settleCharterDoubts: answers(
        'settleCharterDoubts',
        ({ payload }: { payload: { doubtIds: readonly string[]; settled: string } }) => {
          change((before) => ({
            ...revised(before),
            doubts: before.doubts.map((one) =>
              payload.doubtIds.includes(one.id) ? { ...one, settled: payload.settled } : one,
            ),
          }))
          return { ...revision(), placed: true }
        },
      ),
      confirmCharterPage: answers(
        'confirmCharterPage',
        ({ params, payload }: { params: { number: string }; payload: { confirmed: boolean } }) => {
          change((before) => ({
            ...before,
            pages: before.pages.map((one) =>
              String(one.number) === params.number ? { ...one, confirmed: payload.confirmed } : one,
            ),
          }))
          return {}
        },
      ),
      changeCharterClause: answers(
        'changeCharterClause',
        ({ payload }: { payload: { act: { kind: string } & Record<string, unknown> } }) => {
          const { act } = payload
          change((before) => ({
            ...revised(before),
            clauses:
              act.kind === 'write'
                ? before.clauses.map((one) =>
                    one.id === act['clauseId']
                      ? {
                          ...one,
                          label: String(act['label']),
                          topic: String(act['topic']),
                          body: String(act['body']),
                        }
                      : one,
                  )
                : before.clauses,
            dropped:
              act.kind === 'take'
                ? before.dropped.filter((_, at) => at !== act['dropped'])
                : before.dropped,
          }))
          return { ...revision(), clauseId: act['clauseId'] ?? idOf('9000', 99) }
        },
      ),
      takeCharterDrafts: answers('takeCharterDrafts', () => {
        change((before) => ({
          ...revised(before),
          drafts: null,
          edition: { ...before.edition, tidying: 'done', revision: before.edition.revision + 1 },
        }))
        return revision()
      }),
      leaveCharterDrafts: answers('leaveCharterDrafts', () => {
        change((before) => ({
          ...before,
          drafts: null,
          edition: { ...before.edition, tidying: 'declined' },
        }))
        return revision()
      }),
    },
  }
}
