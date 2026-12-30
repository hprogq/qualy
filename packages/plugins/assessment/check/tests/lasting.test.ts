import { describe, expect, it } from 'vitest'
import { lastedAs, lengthOf } from '../src/server/lasting.ts'

// A length of time, worked out from two days somebody else read.

const says = (span: string | null, least: string | null, most: string | null = null) =>
  lastedAs({ spans: span === null ? null : span.split('、'), least, most })?.says ?? null

describe('a length as a rule asks for it', () => {
  it('is a number and what it counts', () => {
    expect(lengthOf('4个月')).toEqual({ count: 4, unit: 'month' })
    expect(lengthOf('不少于 ３０ 天')).toEqual({ count: 30, unit: 'day' })
    expect(lengthOf('2年')).toEqual({ count: 2, unit: 'year' })
    expect(lengthOf('6周以上')).toEqual({ count: 6, unit: 'week' })
  })

  it('may be put together from two that go into each other', () => {
    expect(lengthOf('1年6个月')).toEqual({ count: 18, unit: 'month' })
    expect(lengthOf('2周3天')).toEqual({ count: 17, unit: 'day' })
    // nobody can say how many days a month has
    expect(lengthOf('1个月15天')).toBeNull()
  })

  it('is none where nothing is counted that two days have between them', () => {
    for (const said of [null, undefined, '', '90 学时', '8小时', '一个学期', '0天']) {
      expect(lengthOf(said)).toBeNull()
    }
  })
})

describe('how long something lasted', () => {
  it('is as long as it has to be from its first day to its last, both of them in it', () => {
    // four months and five days, which was called less than four months
    expect(says('2025-09-10/2026-01-15', '4个月')).toBe('yes')
    expect(says('2025-09-10/2026-01-15', '5个月')).toBe('no')
    // to the day
    expect(says('2025-02-17/2025-05-16', '3个月')).toBe('yes')
    expect(says('2025-02-17/2025-05-15', '3个月')).toBe('no')
    // the same time is three months and is not ninety days
    expect(says('2025-02-17/2025-05-16', '90天')).toBe('no')
    expect(says('2025-02-17/2025-05-17', '90天')).toBe('yes')
    expect(says('2025-04-01/2025-09-30', '26周')).toBe('yes')
    expect(says('2024-02-29/2025-02-27', '1年')).toBe('yes')
  })

  it('goes by the last day of a month that has no such day', () => {
    expect(says('2025-10-31/2026-02-27', '4个月')).toBe('yes')
    expect(says('2025-10-31/2026-02-26', '4个月')).toBe('no')
  })

  it('may be no longer than it is allowed to', () => {
    expect(says('2025-04-01/2025-09-30', null, '6个月')).toBe('yes')
    expect(says('2025-04-01/2025-10-01', null, '6个月')).toBe('no')
  })

  it('has first what it is not kept in, where a rule asks for both', () => {
    const both = (span: string) => lastedAs({ spans: [span], least: '3个月', most: '6个月' })
    expect(both('2025-01-01/2025-08-31')).toMatchObject({ limit: 'most', says: 'no' })
    expect(both('2025-01-01/2025-01-31')).toMatchObject({ limit: 'least', says: 'no' })
    expect(both('2025-01-01/2025-04-30')).toMatchObject({ says: 'yes' })
  })

  it('is told of months only where any of their days would do', () => {
    // from the 30th of September to the 1st of August it is ten months still
    expect(says('2024-09/2025-08', '10个月')).toBe('yes')
    expect(says('2024-09/2025-08', '1年')).toBe('unclear')
    expect(says('2024-09/2025-08', '13个月')).toBe('no')
    expect(says('2025-09-10/2026-01', '4个月')).toBe('unclear')
    expect(says('2023/2025', '1年')).toBe('yes')
  })

  it('is all of its stretches together, and none of them twice', () => {
    // two months, and three more after a summer
    const twice = '2025-03-01/2025-04-30、2025-09-01/2025-11-30'
    expect(says(twice, '5个月')).toBe('yes')
    expect(says(twice, '6个月')).toBe('no')
    expect(says(twice, null, '5个月')).toBe('yes')
    expect(says(twice, '152天')).toBe('yes')
    expect(says(twice, '153天')).toBe('no')
    // the second lies in the first, and one that begins the day after another ends goes on with it
    expect(says('2025-03-01/2025-06-30、2025-04-01/2025-05-31', '5个月')).toBe('no')
    expect(says('2025-01-31/2025-02-27、2025-02-28/2025-03-30', '2个月')).toBe('yes')
    // half a month and half a month: a month of 28 days it is, and none of 31
    const halves = '2025-03-01/2025-03-15、2025-05-01/2025-05-15'
    expect(says(halves, '1个月')).toBe('unclear')
    expect(says(halves, null, '1个月')).toBe('unclear')
    expect(says('2025-03-01/2025-03-15、2025-05-01/2025-05-16', '1个月')).toBe('yes')
    expect(says('2025-03-01/2025-03-15、2025-05-01/2025-05-12', '1个月')).toBe('no')
    expect(lastedAs({ spans: twice.split('、'), least: '6个月', most: null })?.spans).toHaveLength(
      2,
    )
    // one that cannot be read leaves the sum open
    expect(says('2025-03-01/2025-04-30、2025-09-01/至今', '1个月')).toBeNull()
  })

  it('says nothing where there are no two days, or none there could be', () => {
    for (const span of [
      null,
      '',
      '2025-09-10',
      '2025-09-10/',
      '2025-09-10/至今',
      '2025-02-30/2025-08-01',
      '2026-01-15/2025-09-10',
    ]) {
      expect(says(span, '4个月')).toBeNull()
    }
    expect(says('2025-09-10/2026-01-15', null)).toBeNull()
    expect(says('2025-09-10/2026-01-15', '90学时')).toBeNull()
  })
})
