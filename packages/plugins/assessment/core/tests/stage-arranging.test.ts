import { describe, expect, it } from 'vitest'
import {
  outcomeOf,
  type Placed,
  swapped,
  timed,
  undatedFrom,
  withOne,
  without,
} from '../src/client/stages/arranging.ts'
import {
  type PhaseDto,
  shapeOf,
  type Stage,
  stagesOf,
  takesTime,
} from '../src/client/stages/plan.ts'
import { momentOf, wallOf } from '../src/client/stages/wall.ts'

// What a plan becomes when what has not begun is put somewhere else: shown
// first, and sent as it was shown.

const ZONE = 'Asia/Shanghai'
/** when a wall in Shanghai shows this */
const on = (said: string, zone = ZONE) =>
  momentOf(Date.parse(`2024-${said.replace(' ', 'T')}:00Z`), zone)

const phase = (id: string, at: string | null, over: Partial<PhaseDto> = {}): PhaseDto => ({
  id,
  ordinal: 0,
  phaseKey: id,
  displayName: id.toUpperCase(),
  description: '',
  entryNote: '',
  plannedEntryAt: at === null ? null : new Date(on(at)).toISOString(),
  actualEntryAt: null,
  permissionProfile: [],
  itemScope: [],
  admits: null,
  sourceTemplateId: null,
  sourceTemplateVersion: null,
  ...over,
})

/** one in force, three to come and one nobody has set a time for */
const STAGES = stagesOf(
  [
    phase('a', '03-01 08:00', { actualEntryAt: new Date(on('03-01 08:00')).toISOString() }),
    phase('b', '03-06 00:00'),
    phase('c', '03-10 09:00'),
    phase('d', '03-12 17:00'),
    phase('e', null),
  ],
  'a',
)

const said = (placed: readonly Placed[], zone = ZONE) =>
  placed.map(({ id, name, at }) => [
    id ?? name,
    at === null ? null : new Date(wallOf(at, zone)).toISOString().slice(5, 16).replace('T', ' '),
  ])

describe('the stages as they are read', () => {
  it('stand by which one the server has in force', () => {
    expect(STAGES.map(({ standing }) => standing)).toEqual([
      'now',
      'later',
      'later',
      'later',
      'undated',
    ])
    expect(STAGES[0]!.until).toBe(STAGES[1]!.at)
    expect(STAGES[3]!.until).toBeNull()
    expect(shapeOf(STAGES)).toEqual({ now: 0, ahead: 1, undated: 4 })
  })

  it('are over or to come where none is in force', () => {
    const over = stagesOf(
      [phase('a', '03-01 08:00', { actualEntryAt: '2024-03-01T00:00:00.000Z' }), phase('b', null)],
      null,
    )
    expect(over.map(({ standing }) => standing)).toEqual(['over', 'undated'])
  })

  it('take a time where one is still to come, and the first of those without', () => {
    const two = [...STAGES, ...stagesOf([phase('f', null)], null)]
    expect(two.map((_, index) => takesTime(two, index))).toEqual([
      false,
      true,
      true,
      true,
      true,
      false,
    ])
  })
})

describe('moving a time', () => {
  it('moves only that one, or the ones behind it as far', () => {
    const at = on('03-08 00:00')
    expect(said(timed(STAGES, 1, at, false, ZONE)).slice(1)).toEqual([
      ['b', '03-08 00:00'],
      ['c', '03-10 09:00'],
      ['d', '03-12 17:00'],
      ['e', null],
    ])
    expect(said(timed(STAGES, 1, at, true, ZONE)).slice(1)).toEqual([
      ['b', '03-08 00:00'],
      ['c', '03-12 09:00'],
      ['d', '03-14 17:00'],
      ['e', null],
    ])
  })

  it('keeps the hour of the wall where the clocks change in between', () => {
    // clocks in Berlin go forward on the 31st of March
    const zone = 'Europe/Berlin'
    const berlin: readonly Stage[] = [
      { ...STAGES[1]!, id: 'x', at: on('03-29 09:00', zone), until: on('03-30 09:00', zone) },
      { ...STAGES[2]!, id: 'y', at: on('03-30 09:00', zone), until: null },
    ]
    expect(said(timed(berlin, 0, on('03-31 09:00', zone), true, zone), zone)).toEqual([
      ['x', '03-31 09:00'],
      ['y', '04-01 09:00'],
    ])
  })

  it('takes times back from one on', () => {
    expect(said(undatedFrom(STAGES, 2)).slice(1)).toEqual([
      ['b', '03-06 00:00'],
      ['c', null],
      ['d', null],
      ['e', null],
    ])
  })
})

describe('changing the order', () => {
  it('leaves each as long as it was', () => {
    expect(said(swapped(STAGES, 1, ZONE)).slice(1, 4)).toEqual([
      ['c', '03-06 00:00'],
      ['b', '03-08 08:00'],
      ['d', '03-12 17:00'],
    ])
  })

  it('gives the last one, which has no end, as long as the other had', () => {
    expect(said(swapped(STAGES, 2, ZONE)).slice(2, 4)).toEqual([
      ['d', '03-10 09:00'],
      ['c', '03-12 17:00'],
    ])
  })

  it('moves two without a time by their places alone', () => {
    const loose = [...STAGES, { ...STAGES[4]!, id: 'f' }]
    expect(said(swapped(loose, 4, ZONE)).slice(4)).toEqual([
      ['f', null],
      ['e', null],
    ])
  })
})

describe('one less and one more', () => {
  it('moves the ones behind up, or leaves them and the one before longer', () => {
    expect(said(without(STAGES, 2, true, ZONE)).slice(1)).toEqual([
      ['b', '03-06 00:00'],
      ['d', '03-10 09:00'],
      ['e', null],
    ])
    expect(said(without(STAGES, 2, false, ZONE)).slice(1)).toEqual([
      ['b', '03-06 00:00'],
      ['d', '03-12 17:00'],
      ['e', null],
    ])
  })

  it('makes room for one behind another, or puts it at the end without a time', () => {
    expect(said(withOne(STAGES, 'New', { index: 1, days: 2 }, ZONE)).slice(1)).toEqual([
      ['b', '03-06 00:00'],
      ['New', '03-10 09:00'],
      ['c', '03-12 09:00'],
      ['d', '03-14 17:00'],
      ['e', null],
    ])
    expect(said(withOne(STAGES, 'New', null, ZONE)).at(-1)).toEqual(['New', null])
    // behind the last one with a time there is none to begin at
    expect(said(withOne(STAGES, 'New', { index: 3, days: 2 }, ZONE)).at(-1)).toEqual(['New', null])
  })
})

describe('what is shown before it is done', () => {
  const names = (next: readonly Placed[]) =>
    outcomeOf(STAGES, next).map(({ name, moved }) => [name, moved])

  it('begins with the stage whose end moves', () => {
    expect(names(timed(STAGES, 1, on('03-08 00:00'), true, ZONE))).toEqual([
      ['A', false],
      ['B', true],
      ['C', true],
      ['D', true],
    ])
  })

  it('has the one before beside those that change places', () => {
    expect(names(swapped(STAGES, 2, ZONE))).toEqual([
      ['B', false],
      ['D', true],
      ['C', true],
    ])
  })

  it('says how long each was and will be', () => {
    const [first, second] = outcomeOf(STAGES, timed(STAGES, 1, on('03-08 00:00'), false, ZONE))
    expect((first!.long! - first!.wasLong!) / 86_400_000).toBe(2)
    expect((second!.long! - second!.wasLong!) / 86_400_000).toBe(-2)
  })
})
