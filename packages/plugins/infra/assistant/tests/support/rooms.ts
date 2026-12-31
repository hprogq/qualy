import path from 'node:path'
import { Effect, Schema as S } from 'effect'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import { withDatabase } from '@qualy/plugin-database/server'
import { installMessageTable, text, type Text } from '@qualy/text'
import { loadMessageTable } from '@qualy/text/node'
import { Assistant, refused, type ToolContext } from '../../src/capability.ts'

// An ability nobody ships: booking meeting rooms. The suites of the platform
// use it and no other, so that what they prove holds for every ability
// (docs/architecture/assistant.md, the gates).
//
// It covers each way an operation can stand: `book` makes something new,
// `move` can be taken back and is done on a page as well, `release` cannot be
// taken back, and `invite` reaches other people.

/** what it says, in both languages, through a table of its own */
const WORDS = {
  ability: ['会议室预订', 'Room booking'],
  purpose: ['查询会议室，预订、改期和取消', 'Look for rooms, book, move and cancel'],
  data: ['会议室和本人的预订', 'Rooms and your own bookings'],
  offers: ['查会议室、预订和改期', 'find a room, book it and move a booking'],
  starter: ['明天下午哪间会议室有空？', 'Which room is free tomorrow afternoon?'],
  starterHint: ['查看空闲时间', 'See what is free'],
  hereBooking: ['查看和调整{}的预订', 'see and move the booking of {}'],
  late: ['处理已过期的预订', 'See to a booking that is over'],
  rules: ['会议室公约', 'House rules'],
  office: ['办公区', 'Office'],
  person: ['同事', 'Colleague'],
  room: ['会议室', 'Room'],
  booking: ['预订', 'Booking'],
  version: ['第 {} 版', 'version {}'],
  book: ['预订会议室', 'Book a room'],
  bookUndo: ['可以取消预订', 'You can cancel the booking'],
  bookSome: ['预订 {} 间', 'Book {}'],
  bookNot: ['不预订', 'Leave them'],
  booked: ['已预订', 'Booked'],
  notBooked: ['未预订', 'Not booked'],
  move: ['调整预订时间', 'Move a booking'],
  moveUndo: ['可以再改回来', 'You can move it back'],
  release: ['取消预订', 'Cancel a booking'],
  invite: ['邀请参会人', 'Invite people'],
  inviteUndo: ['可以撤回邀请', 'You can withdraw the invitations'],
  searching: ['正在查找会议室', 'Looking for rooms'],
  search: ['查找会议室', 'Look for rooms'],
  found: ['找到 {} 间', '{} found'],
  paused: ['会议室查询已暂停', 'Rooms cannot be looked up for now'],
  reading: ['正在读取预订', 'Reading a booking'],
  read: ['读取预订', 'Read a booking'],
  submitting: ['正在准备', 'Getting it ready'],
  booking1: ['正在准备预订', 'Preparing a booking'],
  taken: ['这个时间已被占用', 'Taken at that time'],
  time: ['时间', 'Time'],
  instead: ['原定时间', 'Asked for first'],
  guests: ['参会人', 'Guests'],
  seats: ['座位', 'Seats'],
} as const
export const say = (key: keyof typeof WORDS, value: string | number = ''): Text =>
  text({ namespace: 'rooms', key }, { value } as never)

/** the product's messages with these beside them; for a suite's `beforeAll` */
export const installWords = async () => {
  const product = await loadMessageTable(path.resolve(import.meta.dirname, '../../../../../..'))
  installMessageTable({
    lookup: (namespace, key) => {
      const own = namespace === 'rooms' ? WORDS[key as keyof typeof WORDS] : undefined
      if (!own) return product.lookup(namespace, key)
      return (inputs, { locale }) =>
        own[locale === 'zh-CN' ? 0 : 1].replace('{}', String((inputs as { value: unknown }).value))
    },
  })
}

export const rooms = Assistant.capability({
  code: 'rooms.booking',
  name: say('ability'),
  permission: 'llm.tenant.manage',
  purpose: { id: 'rooms.booking.handling', label: say('purpose') },
  data: [{ id: 'rooms.bookings', label: say('data'), class: 'synthetic' }],
  objects: ['room', 'booking'],
  operations: {
    book: {
      label: say('book'),
      undo: say('bookUndo'),
      reach: 'own',
      words: {
        allow: (count) => say('bookSome', count),
        decline: say('bookNot'),
        done: say('booked'),
        left: say('notBooked'),
      },
    },
    move: { label: say('move'), undo: say('moveUndo'), reach: 'own' },
    release: { label: say('release'), undo: null, reach: 'own' },
    invite: { label: say('invite'), undo: say('inviteUndo'), reach: 'shared' },
  },
  guide:
    'Look for a room before booking one. Keep times exactly as the person gave them. A booking is read before it is moved, released or shared.',
  terms: { room: say('room'), booking: say('booking') },
  offers: say('offers'),
  asks: [
    { icon: 'scan-search', label: say('starter'), hint: say('starterHint') },
    { icon: 'pen-line', label: say('book'), wants: say('time') },
  ],
})

const id = S.String.check(S.isUUID())
const revision = S.Int
const Booking = S.Struct({
  id: S.String,
  room: S.String,
  time: S.String,
  revision: S.Int,
  guests: S.Array(S.String),
})
const Kept = S.Struct({ id: S.String, revision: S.Int })

const search = rooms.read({
  name: 'search_rooms',
  description: 'Search the rooms of this institution by name. An empty query lists all of them.',
  parameters: { query: S.String },
  result: S.Struct({ rooms: S.Array(S.Struct({ id: S.String, name: S.String })) }),
  object: 'room',
  say: (_, outcome) => ({
    doing: say('searching'),
    label: say('search'),
    outcome:
      outcome?.kind === 'done'
        ? say('found', outcome.result.rooms.length)
        : outcome?.code === 'paused'
          ? say('paused')
          : undefined,
  }),
})
const read = rooms.read({
  name: 'read_booking',
  description: 'Read one of my bookings with its current revision.',
  parameters: { id },
  result: Booking,
  object: 'booking',
  cites: ({ id, room, time, guests }) => [
    {
      name: `${room}的预订`,
      text: `${time}，**${String(guests.length)}** 人参加`,
      object: { type: 'booking', id, name: room },
    },
  ],
  say: (given, outcome) => ({
    doing: say('reading'),
    label: say('read'),
    object: { id: given.id, name: outcome?.kind === 'done' ? outcome.result.room : undefined },
  }),
})
const refusal = (outcome?: { readonly kind: string; readonly code?: string }) =>
  outcome?.code === 'taken' ? say('taken') : undefined
const book = rooms.operation('book', {
  name: 'book_room',
  description: 'Submit a booking of one room.',
  parameters: { room: S.String, time: S.String },
  result: Kept,
  object: 'booking',
  card: S.Struct({ time: S.String, seats: S.Int, instead: S.optionalKey(S.String) }),
  facts: (card) => [
    { label: say('time'), value: card.time },
    { label: say('seats'), value: card.seats },
    ...(card.instead === undefined ? [] : [{ label: say('instead'), value: card.instead }]),
  ],
  say: ({ room }, outcome) => ({
    doing: say('submitting'),
    label: say('book'),
    outcome: refusal(outcome),
    object: { name: room },
  }),
  forming: ({ room, time }) => ({
    doing: say('booking1'),
    object: { name: time === undefined ? undefined : room },
  }),
})
const bookAll = rooms.operation('book', {
  name: 'book_rooms',
  description: 'Submit bookings of several rooms, with the words that they were asked for in.',
  parameters: {
    rooms: S.Array(S.Struct({ room: S.String, time: S.String, words: S.optional(S.String) })),
  },
  result: Kept,
  object: 'booking',
  card: S.Struct({ time: S.String, words: S.NullOr(S.String) }),
  detail: S.Struct({ seats: S.Int, found: S.NullOr(S.String) }),
  each: 'rooms',
  component: 'rooms/booked',
  say: (_, outcome) => ({
    doing: say('submitting'),
    label: say('book'),
    outcome: outcome?.kind === 'done' ? say('version', outcome.result.revision) : refusal(outcome),
  }),
  forming: ({ rooms: asked = [] }) => ({
    doing: say('booking1'),
    names: asked.flatMap((one) => (one?.time === undefined ? [] : [one.room ?? ''])),
  }),
})
const move = rooms.operation('move', {
  name: 'move_booking',
  description: 'Submit a new time for one of my bookings, with the revision that was read.',
  parameters: { id, revision, time: S.String },
  result: Kept,
  object: 'booking',
  card: S.Struct({ from: S.String, to: S.String }),
  detail: S.Struct({ history: S.Array(S.String) }),
  component: 'rooms/moved',
  say: (given, outcome) => ({
    doing: say('submitting'),
    label: say('move'),
    outcome: refusal(outcome),
    object: { id: given.id },
  }),
})
const release = rooms.operation('release', {
  name: 'release_booking',
  description: 'Submit the cancellation of one of my bookings.',
  parameters: { id, revision },
  result: S.Struct({ id: S.String }),
  object: 'booking',
  card: S.Struct({ time: S.String }),
  facts: (card) => [{ label: say('time'), value: card.time }],
  say: (given) => ({
    doing: say('submitting'),
    label: say('release'),
    object: { id: given.id },
  }),
})
const invite = rooms.operation('invite', {
  name: 'invite_guests',
  description: 'Submit invitations to one of my bookings.',
  parameters: { id, revision, guests: S.Array(S.String).check(S.isMinLength(1)) },
  result: Kept,
  object: 'booking',
  card: S.Struct({ guests: S.Array(S.String) }),
  facts: (card) => [{ label: say('guests'), value: card.guests.join('、') }],
  say: (given) => ({
    doing: say('submitting'),
    label: say('invite'),
    object: { id: given.id },
  }),
})

const isTaken = S.is(S.Struct({ error: S.Literal('taken') }))
const isBooking = S.is(S.Struct({ room: S.String, time: S.String }))

/** a table of its own, in the scratch database, so that a rollback can be seen */
export const createBookings = runSql(sql`create table if not exists test_bookings (
  id uuid primary key default uuidv7(), tenant_id uuid not null, owner_id uuid not null,
  room text not null, time text not null, revision int not null default 1,
  guests jsonb not null default '[]')`)

/** what a suite changes to see how the platform takes it */
export const behaviour = {
  /** how many people a room takes, which nothing says a version of */
  seats: 8,
  /** happens once, while something is being looked up or worked out */
  meanwhile: undefined as Effect.Effect<void> | undefined,
  /** refuses every operation for the moment */
  busy: false,
  /** breaks after it has written */
  breaks: false,
  /** says no after it has written */
  refuses: undefined as string | undefined,
  /** and to nothing but a booking of this room */
  refusesRoom: undefined as string | undefined,
}

interface Row {
  readonly id: string
  readonly room: string
  readonly time: string
  readonly revision: number
  readonly guests: readonly string[]
}

export const roomTools = Assistant.tools(
  rooms,
  { search, read, book, bookAll, move, release, invite },
  Effect.gen(function* () {
    const withDb = yield* withDatabase
    const own = (booking: string, { principal }: ToolContext) =>
      withDb(
        runSql<Row>(sql`select id, room, time, revision, guests from test_bookings
          where tenant_id = ${principal.tenantId} and owner_id = ${principal.userId}
          and id = ${booking}`),
      ).pipe(
        Effect.flatMap(({ rows: [row] }) => (row ? Effect.succeed(row) : refused('not-found'))),
      )
    const working = Effect.suspend(() => {
      const { meanwhile = Effect.void } = behaviour
      behaviour.meanwhile = undefined
      return Effect.andThen(
        meanwhile,
        Effect.suspend(() =>
          behaviour.busy ? Effect.fail(refused('busy', { transient: true })) : Effect.void,
        ),
      )
    })
    /** what is to be changed, as long as it is still what was read */
    const current = (
      given: { readonly id: string; readonly revision: number },
      context: ToolContext,
    ) =>
      Effect.gen(function* () {
        yield* working
        const row = yield* own(given.id, context)
        if (row.revision === given.revision) return row
        return yield* refused('moved', { details: { revision: row.revision } })
      })
    const target = (row: Row, by = 0) => ({
      id: row.id,
      name: row.room,
      version: String(row.revision + by),
    })
    const write = (row: Row, set: { time?: string; guests?: readonly string[] }) =>
      withDb(
        runSql<Row>(sql`update test_bookings set revision = revision + 1,
          time = ${set.time ?? row.time}, guests = ${JSON.stringify(set.guests ?? row.guests)}::jsonb
          where id = ${row.id} and revision = ${row.revision} returning revision`),
      ).pipe(
        Effect.flatMap(({ rows: [written] }) => {
          if (behaviour.breaks) return Effect.die(new Error('the room service went away'))
          if (behaviour.refuses) return Effect.fail(refused(behaviour.refuses))
          if (!written) return Effect.fail(refused('moved'))
          return Effect.succeed({
            object: target(row, 1),
            result: { id: row.id, revision: written.revision },
          })
        }),
      )
    const insert = (room: string, time: string, { principal }: ToolContext) =>
      withDb(
        runSql<Row>(sql`insert into test_bookings (tenant_id, owner_id, room, time)
          values (${principal.tenantId}, ${principal.userId}, ${room}, ${time})
          returning id, revision`),
      ).pipe(
        Effect.flatMap(({ rows: [made] }) =>
          behaviour.refusesRoom === room
            ? Effect.fail(refused('taken'))
            : Effect.succeed({
                object: { id: made!.id, name: room, version: String(made!.revision) },
                result: { id: made!.id, revision: made!.revision },
              }),
        ),
      )
    return {
      search: ({ query }) =>
        Effect.as(working, {
          rooms: [
            { id: 'r-1', name: '二楼小会议室' },
            { id: 'r-2', name: '三楼大会议室' },
          ].filter((room) => room.name.includes(query)),
        }),
      read: ({ id }, context) => own(id, context),
      book: {
        prepare: ({ room, time }, context) =>
          Effect.gen(function* () {
            yield* working
            const { tenantId } = context.principal
            const { rows } = yield* withDb(
              runSql(sql`select 1 from test_bookings where tenant_id = ${tenantId}
                and room = ${room} and time = ${time}`),
            )
            if (rows.length) return yield* refused('taken')
            // somebody who sees only this card should know that it is not what was asked for
            const instead = context
              .earlier()
              .flatMap(({ parameters, result }) =>
                isTaken(result) && isBooking(parameters) && parameters.room === room
                  ? [parameters.time]
                  : [],
              )[0]
            return {
              object: { name: room },
              card: {
                time,
                seats: behaviour.seats,
                ...(instead === undefined ? {} : { instead }),
              },
              commit: insert(room, time, context),
            }
          }),
      },
      bookAll: {
        prepare: ({ rooms: wanted }, context) =>
          Effect.gen(function* () {
            yield* working
            // a room is only there for one of them at a time
            const { rows } = yield* withDb(
              runSql<{ room: string; time: string }>(sql`select room, time from test_bookings
                where tenant_id = ${context.principal.tenantId}`),
            )
            if (wanted.some((one) => rows.some((x) => x.room === one.room && x.time === one.time)))
              return yield* refused('taken')
            return wanted.map(({ room, time, words }) => {
              const passage = words === undefined ? undefined : context.quoted(words)
              return {
                object: { name: room },
                card: { time, words: passage?.text ?? null },
                detail: { seats: behaviour.seats, found: passage?.of?.name ?? null },
                commit: insert(room, time, context),
              }
            })
          }),
        made: (booking, { rooms: [wanted] }, context) =>
          own(booking, context).pipe(
            Effect.flatMap((row) =>
              row.room === wanted!.room
                ? Effect.succeed({
                    object: target(row),
                    result: { id: row.id, revision: row.revision },
                  })
                : refused('not-found'),
            ),
          ),
      },
      move: {
        prepare: (given, context) =>
          current(given, context).pipe(
            Effect.map((row) =>
              row.time === given.time
                ? 'unchanged'
                : {
                    object: target(row),
                    card: { from: row.time, to: given.time },
                    detail: { history: [row.time, given.time] },
                    commit: write(row, { time: given.time }),
                  },
            ),
          ),
        standing: (given, context) =>
          own(given.id, context).pipe(
            Effect.map((row) => {
              if (row.revision === given.revision) return 'applies'
              if (row.revision !== given.revision + 1 || row.time !== given.time) return 'moved'
              return { object: target(row), result: { id: row.id, revision: row.revision } }
            }),
          ),
      },
      release: {
        prepare: (given, context) =>
          current(given, context).pipe(
            Effect.map((row) => ({
              object: target(row),
              card: { time: row.time },
              commit: withDb(runSql(sql`delete from test_bookings where id = ${row.id}`)).pipe(
                Effect.as({ object: target(row), result: { id: row.id } }),
              ),
            })),
          ),
      },
      invite: {
        prepare: (given, context) =>
          current(given, context).pipe(
            Effect.map((row) => ({
              object: target(row),
              card: { guests: given.guests },
              commit: write(row, { guests: [...row.guests, ...given.guests] }),
            })),
          ),
      },
    }
  }),
)
