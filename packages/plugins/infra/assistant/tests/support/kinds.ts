import { Effect, Layer } from 'effect'
import { sql } from 'kysely'
import { withDatabase } from '@qualy/plugin-database/server'
import { runSql } from '@qualy/plugin-database/testkit'
import {
  UiObjects,
  compileObjects,
  type ObjectDeclaration,
} from '@qualy/plugin-ui-registry/objects'
import type { PluginFeature } from '@qualy/plugin-kit'
import { Assistant, type DeclaredPlaces } from '../../src/capability.ts'
import { Places, compilePlaces } from '../../src/server/here.ts'
import { rooms, say } from './rooms.ts'

// What the made-up business says of its things without knowing that anybody
// asks, and what its ability offers on its pages.

export const NORTH = '0199a0b0-0000-7000-8000-00000000000a'
export const SOUTH = '0199a0b0-0000-7000-8000-00000000000b'
const OFFICES: Readonly<Record<string, string>> = { [NORTH]: '北楼', [SOUTH]: '南楼' }

const named = (names: Readonly<Record<string, string>>) =>
  Effect.succeed((id: string) =>
    Effect.succeed(names[id] === undefined ? undefined : { name: names[id] }),
  )

/** a booking is its owner's to see, and nobody else's */
const bookings: ObjectDeclaration<Effect.Services<typeof withDatabase>>['bind'] = Effect.map(
  withDatabase,
  (withDb) =>
    (id, { principal }) =>
      withDb(
        Effect.map(
          runSql(sql`select room, revision from test_bookings
            where id = ${id} and owner_id = ${principal.userId}`),
          (result) => {
            const [row] = (result as { rows: { room: string; revision: number }[] }).rows
            return row && { name: row.room, version: String(row.revision) }
          },
        ),
      ),
)

export const KINDS = [
  { type: 'room', label: say('room'), icon: 'building-2', bind: named({}) },
  {
    type: 'booking',
    label: say('booking'),
    icon: 'calendar-clock',
    version: (version: string) => say('version', version),
    bind: bookings,
  },
  { type: 'office', label: say('office'), icon: 'building-2', bind: named(OFFICES) },
  {
    type: 'person',
    label: say('person'),
    icon: 'user-round',
    person: true,
    bind: named({ [NORTH]: '周同事' }),
  },
] as const

export const kinds: UiObjects['Service']['kinds'] = new Map(
  KINDS.map(({ bind: _, ...kind }) => [kind.type, kind]),
)
export const kindsLayer = compileObjects<Effect.Services<typeof withDatabase>>(
  KINDS.map((value) => ({ pluginId: 'rooms', value })),
)

/** what a suite changes to have something on a page wait to be seen to */
export const waits = { late: false }
export const placesIn = (feature: PluginFeature) =>
  (feature as unknown as { readonly value: DeclaredPlaces<never> }).value
export const placesLayer = Layer.effect(
  Places,
  compilePlaces([
    placesIn(
      Assistant.here(rooms, {
        booking: {
          offers: (name) => say('hereBooking', name),
          asks: [
            { icon: 'scan-search', label: say('read') },
            { icon: 'pen-line', label: say('move'), wants: say('time') },
            {
              icon: 'clock-alert',
              label: say('late'),
              due: Effect.succeed(() => Effect.sync(() => waits.late)),
            },
          ],
        },
        'rooms/floor': {
          offers: () => say('offers'),
          asks: [{ icon: 'scan-search', label: say('search') }],
        },
      }),
    ),
  ]),
)
