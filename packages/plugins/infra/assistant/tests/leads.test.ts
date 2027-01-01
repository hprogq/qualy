import { expect, it } from 'vitest'
import { mayLead } from '../src/client/leads.ts'

// What looks like a link while it is written has to be one once it is whole:
// the same pages, and the same that each of them needs, as the server goes by.

const pages = [
  { id: 'rooms/list', path: '/bookings' },
  {
    id: 'rooms/booking',
    path: '/bookings/:bookingId',
    object: { type: 'booking', param: 'bookingId' },
  },
  {
    id: 'rooms/office',
    path: '/offices/:officeId/rooms',
    object: { type: 'room', param: 'room', in: 'query' },
    within: { type: 'office', param: 'officeId' },
  },
  {
    id: 'rooms/rules',
    path: '/offices/:officeId/rules',
    within: { type: 'office', param: 'officeId' },
  },
] as Parameters<typeof mayLead>[0]

it.each([
  ['page:rooms/list', undefined, true],
  ['page:rooms/list', {}, true],
  ['page:rooms/nowhere', {}, false],
  ['https://example.test/a', {}, false],
  ['page:rooms/booking', {}, false],
  ['page:rooms/booking?id=b-1', {}, true],
  ['page:rooms/booking', { bookingId: 'b-1' }, true],
  ['page:rooms/rules', {}, false],
  ['page:rooms/rules', { officeId: 'north' }, true],
  ['page:rooms/rules?within=north', {}, true],
  // it is about nothing in particular, so its one id is the office
  ['page:rooms/rules?id=north', {}, true],
  // here that would be a room, and the office is still not known
  ['page:rooms/office?id=room-7', {}, false],
  ['page:rooms/office?id=room-7&within=north', {}, true],
])('tells whether %s leads anywhere from %o: %s', (address, here, leads) => {
  expect(mayLead(pages, here as Record<string, string> | undefined, address)).toBe(leads)
})
