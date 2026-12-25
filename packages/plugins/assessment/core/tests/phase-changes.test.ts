import { describe, expect, it } from 'vitest'
import { type NotedStage, stageEdits, type StageMove } from '../src/phase/changes.ts'

// What an act made of the stages, told from what each of them was before it.

const DAY = 86_400_000
const stage = (over: Partial<NotedStage> = {}): NotedStage => ({
  order: 0,
  name: 'Filing',
  description: '',
  entryNote: '',
  planned: null,
  entered: null,
  opens: [],
  items: 0,
  people: 0,
  ...over,
})
const move = (
  before: NotedStage | null,
  after: NotedStage | null,
  more: Partial<StageMove> = {},
): StageMove => ({ before, after, itemsMoved: false, peopleMoved: false, ...more })

describe('what an act made different', () => {
  it('says nothing where a stage was only written again', () => {
    expect(stageEdits([move(stage(), stage())])).toEqual([])
  })

  it('says a time that moved, was set and was taken back', () => {
    expect(
      stageEdits([
        move(stage({ planned: DAY }), stage({ planned: 2 * DAY })),
        move(stage({ order: 1, name: 'Review' }), stage({ order: 1, name: 'Review', planned: 5 })),
        move(stage({ order: 2, name: 'Appeal', planned: 9 }), stage({ order: 2, name: 'Appeal' })),
      ]),
    ).toEqual([
      { of: 'time', stage: 'Filing', from: DAY, to: 2 * DAY },
      { of: 'time', stage: 'Review', from: null, to: 5 },
      { of: 'time', stage: 'Appeal', from: 9, to: null },
    ])
  })

  it('says when one began, and when it was to', () => {
    expect(
      stageEdits([move(stage({ planned: DAY }), stage({ planned: DAY, entered: 7 }))]),
    ).toEqual([{ of: 'entered', stage: 'Filing', at: 7, due: DAY }])
  })

  it('does not take one more or one less for a new order', () => {
    const [review, appeal] = [
      stage({ order: 1, name: 'Review' }),
      stage({ order: 2, name: 'Appeal' }),
    ]
    expect(
      stageEdits([
        move(null, stage({ order: 1, name: 'Supplement', planned: DAY })),
        move(review, { ...review, order: 2 }),
        move(appeal, { ...appeal, order: 3 }),
      ]),
    ).toEqual([{ of: 'added', stage: 'Supplement', at: DAY }])
    expect(stageEdits([move(review, null), move(appeal, { ...appeal, order: 1 })])).toEqual([
      { of: 'removed', stage: 'Review', at: null },
    ])
  })

  it('names the stages that changed places, as they stand now', () => {
    const [review, appeal] = [
      stage({ order: 1, name: 'Review' }),
      stage({ order: 2, name: 'Appeal' }),
    ]
    expect(
      stageEdits([move(review, { ...review, order: 2 }), move(appeal, { ...appeal, order: 1 })]),
    ).toEqual([{ of: 'order', stages: ['Appeal', 'Review'] }])
  })

  it('says what a stage opens and closes, and to how many', () => {
    expect(
      stageEdits([
        move(
          stage({ opens: ['a', 'b'], people: 3, items: 2 }),
          stage({ opens: ['b', 'c'], people: 3, items: 0 }),
          { itemsMoved: true, peopleMoved: true },
        ),
      ]),
    ).toEqual([
      { of: 'opens', stage: 'Filing', opened: ['c'], closed: ['a'] },
      { of: 'items', stage: 'Filing', from: 2, to: 0 },
      // as many as before, and others
      { of: 'people', stage: 'Filing', from: 3, to: 3 },
    ])
  })

  it('says what one is called now by what it was called', () => {
    expect(
      stageEdits([
        move(
          stage({ entryNote: 'later' }),
          stage({ name: 'Entry', description: 'x', entryNote: '' }),
        ),
      ]),
    ).toEqual([
      { of: 'name', stage: 'Entry', from: 'Filing' },
      { of: 'description', stage: 'Entry' },
      { of: 'entryNote', stage: 'Entry', from: 'later', to: '' },
    ])
  })
})
