import { describe, expect, it } from 'vitest'
import { normalizeInputSchema, type AtomicSchema } from '@qualy/value-schema'
import type { ItemDto } from '../src/client/entry/model.ts'
import type { ItemOptions } from '../src/client/items/options.ts'
import { compareDrafts, type Change, type Naming } from '../src/client/items/editor/compare.ts'
import * as m from '#messages'
import {
  broughtBack,
  draftOf,
  type QuestionVersion,
} from '../src/client/items/editor/draft/reading.ts'
import { configOf } from '../src/client/items/editor/draft/writing.ts'
import type { Contract, Draft, FieldDraft } from '../src/client/items/editor/draft/shape.ts'
import type { EditorProblem } from '../src/client/items/editor/draft/problem.ts'
import {
  blankRecord,
  determinationsOf,
  determinedDrafts,
  movedFrom,
  payloadOf,
  recognitionOf,
  recordsMost,
  scoreBlocker,
  wantingOf,
} from '../src/client/items/preview/trial.ts'
import { fieldsOf } from '../src/client/entry/model.ts'
import { withTable } from '../src/client/items/table/conditions.ts'
import { LOOKUP_REF, type ScoreTable } from '../src/scoring/score-table.ts'

// Two compositions of one question told apart, setting by setting, and what
// is typed into one being tried out read against it.

const OPTIONS: ItemOptions = {
  orgTypes: [
    { id: 'class', code: 'class', name: 'Unit' },
    { id: 'college', code: 'college', name: 'Division' },
  ],
  roles: [
    { id: 'reviewer', name: 'Reviewer' },
    { id: 'lead', name: 'Lead' },
  ],
} as never

const LEVEL = {
  type: 'string',
  enum: ['national', 'provincial', 'municipal'],
  title: 'Level',
  'x-qualy-enumLabels': { national: 'National', provincial: 'Provincial', municipal: 'Municipal' },
} as unknown as AtomicSchema

/** the same choice with one of its options taken out */
const WITHOUT_MUNICIPAL = {
  type: 'string',
  enum: ['national', 'provincial'],
  'x-qualy-enumLabels': { national: 'National', provincial: 'Provincial' },
} as unknown as AtomicSchema

const contract = {
  inputSchema: normalizeInputSchema({
    type: 'object',
    properties: {
      level: LEVEL,
      rank: { type: 'integer', minimum: 1, maximum: 20, title: 'Rank' },
      step: {
        type: 'string',
        format: 'qualy-decimal',
        'x-qualy-maxScale': 2,
        title: 'Step',
      },
    },
    required: ['level', 'rank', 'step'],
    additionalProperties: false,
  } as never),
  form: { valid: true, issues: [] },
  bindableFields: [],
} as unknown as Contract

const naming: Naming = {
  locale: 'en-US',
  contract,
  group: (id) => `group ${id}`,
  method: (ref) => `method ${ref}`,
  options: OPTIONS,
}

const step = (id: string, label: string, roleIds: string[] = ['reviewer']) => ({
  id,
  label,
  selector: { kind: 'roleAt', nodeTypeId: 'class', roleIds },
  quorum: { type: 'any' },
})

const item = (over: Partial<ItemDto> = {}, config: Record<string, unknown> = {}): ItemDto =>
  ({
    id: 'item',
    batchId: 'batch',
    itemType: 'evidence',
    title: 'Contest',
    scoreGroupId: 'first',
    maxEntries: 3,
    sortOrder: 0,
    status: 'active',
    voidReason: null,
    createdAt: '2026-02-01T00:00:00.000Z',
    ...over,
    currentRevision: {
      id: 'revision',
      revisionNo: 2,
      entryChannels: ['participant'],
      formConfig: {
        files: {},
        fields: [
          { id: 'name', key: 'name', label: 'Name', type: 'text', required: true, maxLength: 80 },
          {
            id: 'level',
            key: 'level',
            label: 'Level',
            type: 'choice',
            required: true,
            options: ['national', 'provincial', 'municipal'].map((value) => ({
              id: value,
              value,
              label: value,
              enabled: true,
            })),
          },
          {
            id: 'rank',
            key: 'rank',
            label: 'Rank',
            type: 'integer',
            required: true,
            min: 1,
            max: 20,
          },
        ],
      },
      scoringConfig: {
        version: 1,
        calculator: { ref: 'formula@1', config: { versionId: 'v1' } },
        aggregator: { ref: 'sum@1', config: {} },
        recognitions: {
          'r-level': { label: 'Level found', refinement: null, defaultFromFieldId: 'level' },
          'r-rank': { label: 'Rank found', refinement: null, defaultFromFieldId: 'rank' },
        },
        bindings: {
          level: { kind: 'recognition', recognitionId: 'r-level' },
          rank: { kind: 'recognition', recognitionId: 'r-rank' },
          step: { kind: 'constant', value: '0.2' },
        },
      },
      reviewPolicy: {
        normal: { stages: [step('s1', 'First check')] },
        escalation: { stages: [] },
      },
      displayConfig: {},
      reason: null,
      createdAt: '2026-02-01T00:00:00.000Z',
      ...config,
    },
  }) as unknown as ItemDto

const draft = (over?: Partial<ItemDto>, config?: Record<string, unknown>): Draft =>
  draftOf(item(over, config), [{ id: 'first' }, { id: 'second' }], OPTIONS)

const between = (was: Draft, now: Draft, over: Partial<Naming> = {}) =>
  compareDrafts(was, now, { ...naming, ...over })

/** the fields of a draft with one of them changed */
const withField = (from: Draft, id: string, over: Partial<FieldDraft>): Draft => ({
  ...from,
  fields: from.fields.map((field) => (field.id === id ? { ...field, ...over } : field)),
})

const withScoring = (
  from: Draft,
  next: (
    scoring: Extract<Draft['scoring'], { method: 'calculated' }>,
  ) => Partial<Extract<Draft['scoring'], { method: 'calculated' }>>,
): Draft => {
  if (from.scoring.method !== 'calculated') throw new Error('the fixture is scored by a formula')
  return { ...from, scoring: { ...from.scoring, ...next(from.scoring) } }
}

/** a field of the form, as every change of it names it */
const filed = (name: string) => m.items_changeOfField({ name })

const kinds = (changes: readonly Change[]) => changes.map((one) => [one.part, one.kind, one.name])

describe('what is different between two compositions of a question', () => {
  it('finds nothing between a question and itself', () => {
    expect(between(draft(), draft())).toEqual([])
  })

  it('names each setting as its page does, with what it said and says', () => {
    const now: Draft = {
      ...draft(),
      title: 'Subject contest',
      scoreGroupId: 'second',
      administrative: true,
      basis: 'Clause 12',
      maxEntries: '',
      folding: 'max',
    }
    expect(between(draft(), now)).toEqual([
      {
        part: 'basics',
        kind: 'changed',
        name: m.setup_name(),
        from: 'Contest',
        to: 'Subject contest',
      },
      {
        part: 'basics',
        kind: 'changed',
        name: m.items_channels(),
        from: m.items_channelParticipant(),
        to: [m.items_channelParticipant(), m.items_channelAdministrative()].join(
          m.items_listSeparator(),
        ),
      },
      // where its points go is set with how it is scored
      {
        part: 'scoring',
        kind: 'changed',
        name: m.items_fieldGroup(),
        from: 'group first',
        to: 'group second',
      },
      {
        part: 'scoring',
        kind: 'changed',
        name: m.items_fieldMax(),
        from: m.items_entriesCount({ count: 3 }),
        to: m.items_maxEntriesAny(),
      },
      {
        part: 'scoring',
        kind: 'changed',
        name: m.setup_folding(),
        from: m.items_foldingSum(),
        to: m.items_foldingMax(),
      },
      // words that were not there before have come, rather than changed
      { part: 'basis', kind: 'added', name: m.items_basis(), to: 'Clause 12' },
    ])
  })

  it('follows a field by its identity, so one renamed is not one gone and another come', () => {
    const was = draft()
    const renamed = withField(was, 'name', { label: 'Contest name', required: false })
    expect(between(was, renamed)).toEqual([
      {
        part: 'fields',
        kind: 'changed',
        name: m.items_changeFieldName(),
        from: 'Name',
        to: 'Contest name',
      },
      {
        part: 'fields',
        kind: 'changed',
        name: m.items_changeAspect({ name: filed('Contest name'), what: m.items_changeNeed() }),
        from: m.items_fieldRequired(),
        to: m.items_optional(),
      },
    ])
    const [name, level, rank] = was.fields
    expect(kinds(between(was, { ...was, fields: [level!, rank!] }))).toEqual([
      ['fields', 'removed', filed('Name')],
    ])
    expect(kinds(between(was, { ...was, fields: [level!, name!, rank!] }))).toEqual([
      ['fields', 'changed', m.items_changeFieldOrder()],
    ])
  })

  it('says a narrowed determination once, where it is set, and not again on its field', () => {
    const was = draft()
    const now = withScoring(
      withField(was, 'level', {
        options: was.fields[1]!.options.filter((one) => one.value !== 'municipal'),
      }),
      (scoring) => ({
        recognitions: {
          ...scoring.recognitions,
          'r-level': {
            ...scoring.recognitions['r-level']!,
            refinement: WITHOUT_MUNICIPAL,
          },
        },
      }),
    )
    const changes = between(was, now)
    expect(kinds(changes)).toEqual([
      [
        'fields',
        'changed',
        m.items_changeAspect({
          name: m.items_changeOfJudged({ name: 'Level found' }),
          what: m.items_range(),
        }),
      ],
    ])
    expect(changes[0]!.from).toContain('Municipal')
    expect(changes[0]!.to).not.toContain('Municipal')
  })

  it('goes through the parameters only while the rule is the same one', () => {
    const was = draft()
    const stepped = withScoring(was, (scoring) => ({
      bindings: { ...scoring.bindings, step: { kind: 'constant', value: '0.5' } },
    }))
    expect(between(was, stepped)).toEqual([
      {
        part: 'fields',
        kind: 'changed',
        name: m.items_changeOfParameter({ name: 'Step' }),
        from: '0.2',
        to: '0.5',
      },
    ])
    // another version of the rule is another set of parameters altogether
    const replaced = withScoring(stepped, (scoring) => ({
      calculator: { ...scoring.calculator, config: { versionId: 'v2' } },
    }))
    expect(between(was, replaced)).toEqual([
      { part: 'scoring', kind: 'changed', name: m.items_scoringMethod() },
    ])
    // and one whose rule nobody holds any more goes by what it was called
    const renamed = withScoring(was, (scoring) => ({
      recognitions: {
        ...scoring.recognitions,
        'r-rank': { ...scoring.recognitions['r-rank']!, label: 'Place' },
      },
    }))
    expect(between(was, renamed, { contract: null }).map((one) => [one.from, one.to])).toEqual([
      ['Rank found', 'Place'],
    ])
  })

  // ---- score tables ----------------------------------------------------

  const TABLE: ScoreTable = {
    axes: [
      {
        key: 'level',
        title: 'Level',
        options: [
          { value: 'national', label: 'National' },
          { value: 'provincial', label: 'Provincial' },
        ],
      },
      {
        key: 'place',
        title: 'Place',
        options: [
          { value: 'first', label: 'First' },
          { value: 'second', label: 'Second' },
        ],
      },
    ],
    amounts: [
      ['10', '8'],
      ['8', '6'],
    ],
  }
  const tabled = (table: ScoreTable = TABLE): Draft =>
    draft(
      {},
      {
        scoringConfig: {
          version: 1,
          calculator: { ref: LOOKUP_REF, config: table },
          aggregator: { ref: 'sum@1', config: {} },
          recognitions: {
            'r-level': { label: 'Level', refinement: null, defaultFromFieldId: 'level' },
            'r-place': { label: 'Place', refinement: null, defaultFromFieldId: null },
          },
          bindings: Object.fromEntries(
            table.axes.map(({ key }) => [key, { kind: 'recognition', recognitionId: `r-${key}` }]),
          ),
        },
      },
    )
  const amount = (value: string) => m.items_ceilingAmount({ value })

  it('tells two tables apart cell by cell, under the names the cells go by', () => {
    const now = tabled({
      ...TABLE,
      amounts: [
        ['10', '8.00'],
        ['8', '5'],
      ],
    })
    expect(between(tabled(), now)).toEqual([
      {
        part: 'scoring',
        kind: 'changed',
        name: ['Provincial', 'Second'].join(m.items_listSeparator()),
        from: amount('6'),
        to: amount('5'),
      },
    ])
  })

  it('says a condition that was renamed once, with what goes by its name', () => {
    const was = tabled()
    const now = withTable(was, {
      ...TABLE,
      axes: [{ ...TABLE.axes[0]!, title: 'Rank of the contest' }, TABLE.axes[1]!],
    })
    expect(between(was, now)).toEqual([
      {
        part: 'scoring',
        kind: 'changed',
        name: m.items_changeConditionName(),
        from: 'Level',
        to: 'Rank of the contest',
      },
      {
        part: 'fields',
        kind: 'changed',
        name: m.items_changeFieldName(),
        from: 'Level',
        to: 'Rank of the contest',
      },
    ])
  })

  it('names the amounts of an option that came, and the options there were and are', () => {
    const was = tabled()
    const now = tabled({
      axes: [
        {
          ...TABLE.axes[0]!,
          options: [...TABLE.axes[0]!.options, { value: 'city', label: 'City' }],
        },
        TABLE.axes[1]!,
      ],
      amounts: [...TABLE.amounts, ['4', '3']],
    })
    const list = (names: string[]) => names.join(m.items_listSeparator())
    expect(between(was, now)).toEqual([
      {
        part: 'scoring',
        kind: 'changed',
        name: m.items_changeAspect({ name: 'Level', what: m.items_options() }),
        from: list(['National', 'Provincial']),
        to: list(['National', 'Provincial', 'City']),
      },
      { part: 'scoring', kind: 'added', name: list(['City', 'First']), to: amount('4') },
      { part: 'scoring', kind: 'added', name: list(['City', 'Second']), to: amount('3') },
    ])
  })

  it('compares no cells of tables told apart by different things', () => {
    const changes = between(tabled(), tabled({ axes: [TABLE.axes[0]!], amounts: [['10'], ['8']] }))
    expect(kinds(changes)).toEqual([
      ['scoring', 'changed', m.items_calculatorTable()],
      ['scoring', 'removed', 'Place'],
    ])
  })

  it('counts what is left of a table that changed all over', () => {
    const wide = (by: number): ScoreTable => ({
      axes: [
        {
          key: 'level',
          title: 'Level',
          options: Array.from({ length: 20 }, (_, at) => ({ value: `o${at}`, label: `No ${at}` })),
        },
      ],
      amounts: Array.from({ length: 20 }, (_, at) => [String(at + by)]),
    })
    const changes = between(tabled(wide(1)), tabled(wide(2)))
    expect(changes).toHaveLength(13)
    expect(changes.at(-1)!.name).toBe(m.items_changeMoreCells({ count: 8 }))
  })

  it('says what a record is worth by the method that came instead', () => {
    const changes = between(draft(), tabled())
    expect(changes.slice(0, 2)).toEqual([
      {
        part: 'scoring',
        kind: 'changed',
        name: m.items_scoringMethod(),
        from: 'method formula@1',
        to: `method ${LOOKUP_REF}`,
      },
      {
        part: 'scoring',
        kind: 'added',
        name: m.items_structureColEach(),
        to: amount(m.items_rangeBetween({ min: '6', max: '10' })),
      },
    ])
  })

  it('says what a record was worth before, wherever the method had it to say', () => {
    const fixed = {
      ...draft(),
      scoring: { ...tabled().scoring, calculator: { ref: 'fixed@1', config: { value: '8' } } },
    } as Draft
    const each = (was: Draft, now: Draft) =>
      between(was, now).find(({ name }) => name === m.items_structureColEach())
    const range = amount(m.items_rangeBetween({ min: '6', max: '10' }))
    expect(each(fixed, tabled())).toMatchObject({ kind: 'changed', from: amount('8'), to: range })
    expect(each(tabled(), fixed)).toMatchObject({ kind: 'changed', from: range, to: amount('8') })
    // a formula comes to whatever it is given
    expect(each(fixed, draft())).toMatchObject({ kind: 'removed', from: amount('8') })
  })

  it('follows a step by its identity, and says who is asked', () => {
    const was = draft()
    const now = draft(
      {},
      {
        reviewPolicy: {
          normal: {
            stages: [
              step('s0', 'Early check', ['lead']),
              step('s1', 'First check', ['reviewer', 'lead']),
            ],
          },
          escalation: { stages: [] },
        },
      },
    )
    const taking = (...roles: string[]) =>
      m.setup_stepWhere({ level: 'Unit' }) + roles.join(m.items_listSeparator())
    expect(between(was, now)).toEqual([
      {
        part: 'review',
        kind: 'added',
        name: m.items_changeOfStep({ name: 'Early check' }),
        to: taking('Lead'),
      },
      {
        part: 'review',
        kind: 'changed',
        name: m.items_changeAspect({
          name: m.items_changeOfStep({ name: 'First check' }),
          what: m.items_changeReviewers(),
        }),
        from: taking('Reviewer'),
        to: taking('Reviewer', 'Lead'),
      },
    ])
  })

  it('says only the handling of a question that became one granted to everybody', () => {
    const was = draft()
    expect(kinds(between(was, { ...was, mode: 'automatic' }))).toEqual([
      ['basics', 'changed', m.items_mode()],
    ])
    // and all of what came with one that stopped being so
    expect(
      kinds(between({ ...was, mode: 'automatic' }, was)).filter(([part]) => part === 'fields'),
    ).toEqual([
      ['fields', 'added', filed('Name')],
      ['fields', 'added', filed('Level')],
      ['fields', 'added', filed('Rank')],
    ])
  })
})

describe('an earlier version put back into the pen', () => {
  const current = item()
  const older = item(
    {},
    {
      id: 'older',
      revisionNo: 1,
      displayConfig: { description: 'As it was' },
      scoringConfig: {
        ...(current.currentRevision!.scoringConfig as object),
        recognitions: {
          'r-level': { label: 'Level found', refinement: null, defaultFromFieldId: 'level' },
          'r-gone': { label: 'Place', refinement: null, defaultFromFieldId: 'rank' },
        },
        bindings: {
          level: { kind: 'recognition', recognitionId: 'r-level' },
          rank: { kind: 'recognition', recognitionId: 'r-gone' },
          step: { kind: 'constant', value: '0.1' },
        },
      },
    },
  ).currentRevision as QuestionVersion

  it('keeps what no version holds, and the identities that are still the question’s', () => {
    const typed: Draft = { ...draft(), title: 'Typed since', maxEntries: '9' }
    const back = broughtBack(typed, current, older, [{ id: 'first' }], OPTIONS)
    expect(back).toMatchObject({
      title: 'Typed since',
      maxEntries: '9',
      scoreGroupId: 'first',
      description: 'As it was',
    })
    const { scoringConfig } = configOf(back, item(), contract, 'en-US') as unknown as {
      scoringConfig: { recognitions: { id?: string | null; handle: string; label: string }[] }
    }
    const byLabel = new Map(scoringConfig.recognitions.map((one) => [one.label, one]))
    expect(byLabel.get('Level found')?.id).toBe('r-level')
    // one the question let go of is asked for anew
    expect(byLabel.get('Place')?.id ?? null).toBeNull()
    expect(byLabel.get('Place')?.handle).not.toBe('r-gone')
  })
})

describe('what is typed into a question tried out', () => {
  const was = draft()
  const fields = () => fieldsOf(configOf(was, item(), contract, 'en-US').formConfig)

  it('sends what the form still asks for, and never a file', () => {
    const typed = {
      name: 'Autumn cup',
      level: 'municipal',
      rank: 2,
      gone: 'a field taken out since',
      proof: { attachments: ['a'] } as never,
    }
    expect(payloadOf(fields(), typed)).toEqual({ name: 'Autumn cup', level: 'municipal', rank: 2 })
    // an option switched off is not an answer any more, nor is another kind of value
    const narrowed = withScoring(was, (scoring) => ({
      recognitions: {
        ...scoring.recognitions,
        'r-level': { ...scoring.recognitions['r-level']!, refinement: WITHOUT_MUNICIPAL },
      },
    }))
    expect(
      payloadOf(fieldsOf(configOf(narrowed, item(), contract, 'en-US').formConfig), {
        ...typed,
        rank: 'second',
      }),
    ).toEqual({ name: 'Autumn cup' })
  })

  it('starts each determination from the filing, and leaves one said by hand alone', () => {
    const determinations = determinationsOf(was, contract)
    expect(determinations.map((one) => [one.parameter, one.schema.title])).toEqual([
      ['level', 'Level found'],
      ['rank', 'Rank found'],
    ])
    const payload = { level: 'municipal', rank: 2 }
    const untouched = { ...blankRecord(0), payload }
    expect(determinedDrafts(determinations, untouched, payload)).toEqual({
      'r-level': 'municipal',
      'r-rank': '2',
    })
    expect(recognitionOf(determinations, untouched)).toEqual({})

    const settled = { ...untouched, determined: { level: 'national', rank: '' } }
    expect(determinedDrafts(determinations, settled, payload)['r-level']).toBe('national')
    // emptied by hand is nothing, which is not the same as left alone
    expect(recognitionOf(determinations, settled)).toEqual({
      'r-level': 'national',
      'r-rank': null,
    })
    expect(determinations.map((one) => movedFrom(one, settled, payload))).toEqual([true, true])
    expect(determinations.map((one) => movedFrom(one, untouched, payload))).toEqual([false, false])
  })

  it('names what is missing as this screen asks for it', () => {
    const determinations = determinationsOf(was, contract)
    const drafts = { 'r-level': 'national' }
    expect(wantingOf(determinations, drafts, null)).toEqual({
      whole: false,
      missing: ['Rank found'],
    })
    const nameOf = (key: string) => (key === 'rank' ? 'Rank' : undefined)
    expect(wantingOf(determinations, drafts, nameOf).missing).toEqual(['Rank'])
    // a value out of bounds is there, and wrong: its own field says so
    expect(wantingOf(determinations, { ...drafts, 'r-rank': '40' }, null)).toEqual({
      whole: false,
      missing: [],
    })
    expect(wantingOf(determinations, { ...drafts, 'r-rank': '4' }, null).whole).toBe(true)
  })

  it('reads against the arithmetic itself while a narrowing is half typed', () => {
    const upsideDown = withScoring(was, (scoring) => ({
      recognitions: {
        ...scoring.recognitions,
        'r-rank': {
          ...scoring.recognitions['r-rank']!,
          refinement: { type: 'integer', minimum: 9, maximum: 2 },
        },
        'r-level': {
          ...scoring.recognitions['r-level']!,
          refinement: { type: 'string', enum: [] } as never,
        },
      },
    }))
    const determinations = determinationsOf(upsideDown, contract)
    expect(wantingOf(determinations, { 'r-level': 'national', 'r-rank': '4' }, null).whole).toBe(
      true,
    )
  })

  it('tries as many records as the question takes, up to a glanceful', () => {
    expect(recordsMost({ ...was, maxEntries: '3' })).toBe(3)
    expect(recordsMost({ ...was, maxEntries: '' })).toBe(10)
    expect(recordsMost({ ...was, maxEntries: '60' })).toBe(10)
    expect(recordsMost({ ...was, maxEntries: 'some' })).toBe(10)
    expect(recordsMost({ ...was, mode: 'automatic' })).toBe(1)
  })

  it('is held up only by what a score is made of', () => {
    const problem = (block: string, code: string): EditorProblem =>
      ({ block, code, tone: 'pending' }) as EditorProblem
    const idle = [
      problem('basics', 'title-required'),
      problem('review', 'review-needs-stage'),
      problem('method', 'max-entries-invalid'),
      problem('bindings', 'recognition-strands-standing'),
      problem('summary', 'summary-unknown'),
    ]
    expect(scoreBlocker(idle)).toBeNull()
    const waiting = problem('method', 'fixed-value-required')
    expect(scoreBlocker([...idle, waiting])).toBe(waiting)
  })
})
