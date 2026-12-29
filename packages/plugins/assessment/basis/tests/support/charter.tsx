import { Effect } from 'effect'
import { placed } from '../../src/charters/places.ts'
import type { Charter, Clause, Content, Doubt, Edition, PageOfPaper } from '../../src/client/api.ts'
import { apiError } from './screen.tsx'

// One charter on a server that is only there in name: it answers with what it
// was given, keeps what it is sent, and a test may put anything in between.

export const CHARTER = '01920000-0000-7000-8000-0000000000c1'
export const EDITION = '01920000-0000-7000-8000-0000000000e1'
export const BEFORE = '01920000-0000-7000-8000-0000000000e0'
export const NEXT = '01920000-0000-7000-8000-0000000000e2'
export const COPY = '01920000-0000-7000-8000-0000000000c2'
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
  label: null,
  state: 'proofreading',
  reason: null,
  fileName: '记录办法.pdf',
  original: null,
  paged: true,
  pagesRead: 1,
  pagesTotal: 1,
  title: '记录办法',
  publishedBy: null,
  code: null,
  issuer: null,
  effectiveOn: null,
  summary: null,
  drafted: [],
  remarks: [],
  tidying: null,
  revision: 3,
  createdAt: '2026-09-01T02:00:00.000Z',
  // one that went out has done so on some day
  publishedAt:
    more.state === 'published' || more.state === 'replaced' ? '2026-01-05T02:00:00.000Z' : null,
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
  paragraphs: [],
  clauses: [clause(1), clause(2)],
  doubts: [],
  dropped: [],
  pages: [{ number: 1, width: 595, height: 842, read: false, unclear: false, pictureId: null }],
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
  /** what the editions said that have gone out of hand since */
  const before = new Map<string, Content>()
  let charter: Charter = {
    id: CHARTER,
    unit: { id: idOf('c000', 1), name: '记录委员会' },
    keeps: true,
    withdrawn: false,
    upcoming: false,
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
        const answered = answer(request)
        return Effect.isEffect(answered) ? answered : Effect.succeed(answered)
      })
  const revision = () => ({ revision: content.edition.revision })
  /** what is in force goes on to be, and the next of it is in hand from then on, with clauses of its own */
  const begin = (says: Partial<Content>) => {
    before.set(content.edition.id, content)
    const next: Edition = {
      ...content.edition,
      id: NEXT,
      number: content.edition.number + 1,
      state: 'proofreading',
      label: null,
      publishedAt: null,
    }
    const { clauses = content.clauses } = says
    content = {
      ...content,
      ...says,
      edition: next,
      clauses: clauses.map((one, at) => ({ ...one, id: idOf('9000', 900 + at) })),
    }
    charter = { ...charter, draft: next, editions: [next, ...charter.editions] }
  }
  return {
    sent,
    instead,
    change,
    begin,
    get content() {
      return content
    },
    answers: {
      getCharter: answers('getCharter', () => charter),
      getCharterContent: answers(
        'getCharterContent',
        (request: { params?: { editionId: string } } | undefined) => {
          const read = before.get(request?.params?.editionId ?? '') ?? content
          return { ...read, clauses: placed(read.clauses) }
        },
      ),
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
      saveCharterText: answers(
        'saveCharterText',
        ({
          payload,
        }: {
          payload: {
            editionId: string
            revision: number
            clauses: readonly Partial<Clause>[]
            dropped: Content['dropped']
            arranged?: boolean
          }
        }) => {
          const stands = charter.draft ?? charter.current!
          if (payload.editionId !== stands.id || payload.revision !== stands.revision) {
            return Effect.fail(apiError('ASSESSMENT_CHARTER_CHANGED'))
          }
          const known = new Map(content.clauses.map((one) => [one.id, one]))
          const clauses = payload.clauses.map((one, at): Clause => {
            const was = one.id == null ? undefined : known.get(one.id)
            return {
              ...clause(500 + at),
              uses: 0,
              ...was,
              ...one,
              id: was?.id ?? idOf('9000', 500 + at),
            }
          })
          if (charter.draft === null) begin({ clauses, dropped: payload.dropped })
          else change((was) => ({ ...revised(was), clauses, dropped: payload.dropped }))
          if (payload.arranged === true) {
            change((was) => ({
              ...was,
              drafts: null,
              edition: { ...was.edition, tidying: 'done' },
            }))
          }
          return {
            editionId: content.edition.id,
            ...revision(),
            ids: content.clauses.map(({ id }) => id),
          }
        },
      ),
      copyCharter: answers('copyCharter', () => ({ charterId: COPY, editionId: EDITION })),
      publishCharter: answers('publishCharter', ({ payload }: { payload: { label: string } }) => {
        change((before) => ({
          ...before,
          edition: { ...before.edition, state: 'published', label: payload.label },
        }))
        charter = { ...charter, current: content.edition, draft: null }
        return { number: content.edition.number }
      }),
      tidyCharter: answers('tidyCharter', () => {
        change((before) => ({
          ...before,
          drafts: null,
          edition: { ...before.edition, tidying: 'working' },
        }))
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
