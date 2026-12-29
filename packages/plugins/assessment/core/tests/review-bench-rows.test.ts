import { describe, expect, it } from 'vitest'
import { adviceOf, adviceSent, adviceWrong, advisable } from '../src/client/review/bench/advice.ts'
import { papersOf } from '../src/client/review/bench/papers.ts'
import { courseOf, recheckSteps, revisitOf, stepAfter } from '../src/client/review/bench/route.ts'
import { rowsOf } from '../src/client/review/bench/rows.ts'
import { whyHere } from '../src/client/review/bench/why-here.ts'
import type { HistoryDto } from '../src/client/claims/sheet/trail.ts'
import type { ReviewDto } from '../src/client/review/dto.ts'
import { speaks } from './support/speaks.ts'

// A claim as the bench lays it out: its fields, its files by number, what the
// reviewer determines beside them, and where it stands on its way.

speaks('en-US')

const stage = (id: string, index: number, skipped: string | null = null) => ({
  id,
  index,
  veiled: false,
  label: id,
  nodeName: null,
  roleNames: [],
  reviewers: null,
  skipped,
  opinions: null,
})

const review = (over: Record<string, unknown> = {}): ReviewDto =>
  ({
    state: 'active',
    revision: {
      revisionNo: 2,
      payload: { name: 'Contest', level: 'national', proof: ['file-1', 'file-2'], place: 3 },
      note: null,
      attachments: [
        { attachmentId: 'file-2', position: 1 },
        { attachmentId: 'file-9', position: 2 },
      ],
    },
    form: {
      itemType: 'evidence',
      formConfig: {
        fields: [
          { id: 'f-name', key: 'name', type: 'text', label: 'Name' },
          {
            id: 'f-level',
            key: 'level',
            type: 'choice',
            label: 'Level',
            options: [
              { value: 'national', label: 'National' },
              { value: 'local', label: 'Local' },
            ],
          },
          { id: 'f-proof', key: 'proof', type: 'attachment', label: 'Proof' },
          { id: 'f-place', key: 'place', type: 'integer', label: 'Place' },
        ],
      },
    },
    supplements: [],
    recognitionForm: null,
    chain: {
      route: 'normal',
      stageId: 'class',
      normal: [stage('class', 0), stage('nobody', 1, 'no-holder'), stage('college', 2)],
      escalation: [stage('panel', 0), stage('gone', 1, 'no-holder')],
    },
    events: [],
    ...over,
  }) as unknown as ReviewDto

describe('the files of a claim', () => {
  it('are numbered as the form asks for them, then what came later, each once', () => {
    const papers = papersOf(
      review({
        supplements: [
          {
            requirements: [{ key: 'list', label: 'List', kind: 'file', required: true }],
            response: {
              payload: { list: ['late'] },
              attachments: [{ attachmentId: 'late', position: 0 }],
            },
          },
          { requirements: [], response: null },
          {
            requirements: [],
            response: {
              attachments: [
                { attachmentId: 'late', position: 0 },
                { attachmentId: 'file-1', position: 1 },
              ],
            },
          },
        ],
      }),
    )
    // each with the field it answers, or what it was asked for as
    expect(papers.map(({ n, id, added, of }) => [n, id, added, of])).toEqual([
      [1, 'file-1', false, 'Proof'],
      [2, 'file-2', false, 'Proof'],
      // filed with the version though no field names it any more
      [3, 'file-9', false, null],
      [4, 'late', true, 'List'],
    ])
  })
})

describe('the fields of a claim', () => {
  const rows = (over: Record<string, unknown> = {}, before: unknown = null) => {
    const one = review(over)
    return rowsOf({
      review: one,
      papers: papersOf(one),
      before: before as never,
      locale: 'en-US',
    })
  }

  it('say what was answered in words, and what was left blank', () => {
    const said = rows({ revision: { ...review().revision, payload: { level: 'local' } } })
    expect(said.map((row) => [row.name, row.says])).toEqual([
      ['Name', ''],
      ['Level', 'Local'],
      ['Proof', ''],
      ['Place', ''],
    ])
  })

  it('have what is determined of them beside them, and a row for what no answer gives', () => {
    const said = rows({
      recognitionForm: {
        fields: [
          { id: 'r-level', schema: { type: 'string', title: 'Level found' } },
          { id: 'r-hours', schema: { type: 'string', format: 'qualy-decimal' } },
        ],
        seed: {},
        filed: {},
        sources: { 'r-level': 'level' },
        locked: null,
      },
    })
    expect(said[1]!.determined.map((one) => [one.id, one.name])).toEqual([
      ['r-level', 'Level found'],
    ])
    expect(said.at(-1)).toMatchObject({ key: 'determined:r-hours', reviewersOwn: true })
  })

  it('say what the version before said, by the field and not by what it was called', () => {
    const before = {
      revisionNo: 1,
      formConfig: {
        fields: [
          { id: 'f-name', key: 'old-name', type: 'text', label: 'Title' },
          { id: 'f-proof', key: 'proof', type: 'attachment', label: 'Proof' },
        ],
      },
      payload: { 'old-name': 'Contest', proof: ['file-0'] },
    }
    const said = rows({}, before)
    // the same answer under another key is no change
    expect(said[0]!.was).toBeNull()
    // a field the form did not have was not answered
    expect(said[1]!.was).toEqual({ says: '', files: null })
    expect(said[2]!.was).toEqual({ says: '', files: ['file-0'] })
  })
})

describe('advice to whoever filed a claim', () => {
  it('is the whole filing with those fields changed, each in its own kind', () => {
    const one = review()
    const fields = advisable(one)
    expect(fields.map((field) => field.key)).toEqual(['name', 'level', 'place'])
    expect(adviceSent(one, fields, {})).toEqual({})
    expect(adviceSent(one, fields, { place: ' ' })).toEqual({})
    const sent = adviceSent(one, fields, { place: '1', level: 'local' })
    expect(sent).toEqual({
      suggestedPayload: {
        name: 'Contest',
        level: 'local',
        proof: ['file-1', 'file-2'],
        place: 1,
      },
    })
    // and comes back to the same boxes when it did not go through
    expect(adviceOf(one, sent.suggestedPayload)).toMatchObject({ place: '1', level: 'local' })
    expect(adviceWrong(fields, { place: '1x' })).toBe(true)
    expect(adviceWrong(fields, { place: '1' })).toBe(false)
  })
})

describe('where a claim stands on its way', () => {
  it('goes on to the next step anybody stands at', () => {
    expect(stepAfter(review())?.id).toBe('college')
    expect(recheckSteps(review()).map(({ id }) => id)).toEqual(['panel'])
    expect(courseOf(review())).toEqual({ done: 0, total: 2 })
  })

  it('counts what was judged before it was handed on, too', () => {
    const at = (kind: string, when: string) => ({ kind, at: when })
    const raised = review({
      chain: { ...review().chain, route: 'escalation', stageId: 'panel' },
      events: [at('submitted', '1'), at('approved', '2'), at('escalated', '3')],
    })
    expect(courseOf(raised)).toEqual({ done: 2, total: 3 })
    expect(stepAfter(raised)).toBeUndefined()
    expect(revisitOf(raised)).toBeNull()
    expect(revisitOf(review({ origin: 'appeal' }))).toBe('appeal')
    expect(revisitOf(review({ origin: 'reopen' }))).toBe('reopen')
  })
})

describe('why a claim stands here again', () => {
  const said = (kind: string, comment: string | null, at = '1') => ({
    kind,
    comment,
    reason: null,
    actorName: 'Chen',
    at,
  })
  const round = (roundNo: number, outcome: string | null, events: readonly object[]) => ({
    roundNo,
    outcome,
    revisionId: 'one',
    events,
  })
  const why = (over: Record<string, unknown>, rounds: readonly object[]) =>
    whyHere(
      review(over),
      { rounds, revisions: [] } as unknown as HistoryDto,
      (items) => items.join(', '),
      (at) => at,
    )

  it('is what its owner disputes, also once its route was changed under way', () => {
    const refused = round(1, 'rejected', [said('rejected', 'not theirs')])
    const appealed = [said('appealed', 'it is mine')]
    const now = { roundNo: 2, origin: 'appeal', events: appealed }
    expect(why(now, [refused])).toMatchObject({ kind: 'appeal', says: ['it is mine'] })
    const moved = { roundNo: 4, origin: 'appeal', events: [] }
    const rounds = [
      refused,
      round(2, 'superseded', [...appealed, said('rerouted', null)]),
      round(3, 'superseded', [said('rerouted', null)]),
    ]
    expect(why(moved, rounds)).toEqual(why(now, [refused]))
  })

  it('is why it was handed on, whichever of the rounds it went on from said so', () => {
    const chain = { ...review().chain, route: 'escalation', stageId: 'panel' }
    const before = round(1, 'superseded', [said('escalated', 'is it genuine?')])
    expect(why({ roundNo: 2, origin: 'reroute', chain, events: [] }, [before])).toMatchObject({
      kind: 'raised',
      says: ['is it genuine?'],
    })
  })

  it('is what the last round refused it for, and nothing where only its route was changed', () => {
    const refused = round(1, 'rejected', [said('rejected', 'no seal')])
    const moved = round(2, 'superseded', [said('rerouted', null)])
    expect(why({ roundNo: 3, origin: 'reroute', events: [] }, [refused, moved])).toMatchObject({
      kind: 'again',
      says: ['no seal'],
    })
    expect(why({ roundNo: 2, origin: 'reroute', events: [] }, [moved])).toBeNull()
  })
})
