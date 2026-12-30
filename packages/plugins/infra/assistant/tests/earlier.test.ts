import { describe, expect, it } from 'vitest'
import { earlierIn } from '../src/server/earlier.ts'
import { answers, asks, calls, kept, written, writes, type Row } from './support/rows.ts'

// What an ability is told of the calls before the one it is asked now.

const catalog = {
  tools: new Map(
    Object.entries({
      book_room: 'rooms.booking',
      search_rooms: 'rooms.booking',
      find_person: 'people.directory',
    }).map(([tool, ability]) => [tool, { definition: { ability } }]),
  ),
}
const earlier = (...rows: readonly Row[]) => earlierIn(written(...rows), catalog, 'rooms.booking')()

describe('what was asked earlier', () => {
  it('is each call of the ability’s own with its answer, the oldest first', () => {
    const taken = { error: 'taken', details: { until: '10:00' } }
    expect(
      earlier(
        { says: asks('订二楼小会议室，周四') },
        { says: calls('search_rooms', { query: '二楼' }) },
        { says: answers('search_rooms', { rooms: [] }) },
        // an ability is told nothing of what another one was asked
        { says: calls('find_person', { name: '林知远' }) },
        { says: answers('find_person', { phone: '1' }) },
        { says: calls('open_ability', { code: 'rooms.booking' }) },
        { says: answers('open_ability', { ability: 'rooms.booking' }) },
        { says: calls('book_room', { time: '周四' }, 'first') },
        { says: answers('book_room', taken, 'first', true) },
        { says: writes('周四已被占用。') },
      ),
    ).toEqual([
      { tool: 'search_rooms', parameters: { query: '二楼' }, result: { rooms: [] } },
      { tool: 'book_room', parameters: { time: '周四' }, result: taken },
    ])
  })

  it('leaves out a call that has no answer, and counts one that was held once', () => {
    const held = calls('book_room', { time: '周五' }, 'held')
    const gate = { gate: true, requiresCapability: 'rooms.booking', conditions: '', name: '会议室' }
    expect(earlier({ says: held, artifact: gate })).toEqual([])
    expect(
      earlier(
        { says: held, artifact: gate },
        { says: held },
        {
          says: answers('book_room', { status: 'pending', change: 3 }, 'held'),
          artifact: kept(),
          status: 'pending',
        },
      ),
    ).toEqual([
      {
        tool: 'book_room',
        parameters: { time: '周五' },
        result: { status: 'pending', change: 3 },
      },
    ])
  })

  it('tells calls apart that go by the same id', () => {
    expect(
      earlier(
        { says: calls('book_room', { time: '周四' }, 'call-0') },
        { says: answers('book_room', { error: 'taken' }, 'call-0', true) },
        { says: calls('book_room', { time: '周五' }, 'call-0') },
        { says: answers('book_room', { status: 'pending', change: 4 }, 'call-0') },
      ).map(({ parameters }) => parameters),
    ).toEqual([{ time: '周四' }, { time: '周五' }])
  })
})
