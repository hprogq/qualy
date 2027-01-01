import {
  Clock,
  Context,
  Effect,
  Fiber,
  Option,
  Queue,
  Schedule,
  Schema,
  Stream,
  type Scope,
} from 'effect'
import { Prompt } from 'effect/ai'
import { sql } from 'kysely'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { connectionLedger, DEFAULT_CONNECTION_LIMITS } from '@qualy/api-kit/live-seats'
import { cursorUnusable, likeContains, pageSize } from '@qualy/api-kit/schema'
import { isZone } from '@qualy/date-format/days'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { transaction } from '@qualy/plugin-database/server'
import { Storage } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import { UiObjects } from '@qualy/plugin-ui-registry/objects'
import { render } from '@qualy/text'
import { Decided } from '../actions.ts'
import type { AbilityTools, DeclaredAbility } from '../capability.ts'
import { AssistantFileRefused, ConversationFull, type FileRefusal } from '../errors.ts'
import { FILE_BYTES } from '@qualy/plugin-documents/document'
import type { UploadRefusedReason } from '@qualy/plugin-storage/errors'
import { AttachmentIds, Rename, type Again, type Answer, type Permit, type Send } from '../input.ts'
import { USE } from '../permissions.ts'
import { TurnStatus, type View } from '../view.ts'
import type { Heard } from '../words.ts'
import type { Doing } from './along.ts'
import { makeApprovals, type Decision, type Settled } from './approvals.ts'
import { changesIn, type ChangeRow } from './changes.ts'
import { recover } from './closing.ts'
import { makeCore } from './core.ts'
import {
  FEATURE,
  db,
  filesOf,
  latest,
  owned,
  purge,
  putFiles,
  refuse,
  type Conversation,
  type Message,
} from './db.ts'
import { filed } from './files/kept.ts'
import { makeReader } from './files/reader.ts'
import { alongOf } from './files/told.ts'
import { LAPSED, ROOM, brokenBy } from './ending.ts'
import { project } from './entries.ts'
import {
  alongPart,
  begunWith,
  fileIn,
  gateOf,
  opening,
  resultPart,
  toolMessage,
  type Page,
  type Said,
} from './log.ts'
import { nextAfter } from './offer.ts'
import { begin, open } from './store.ts'
import { shortTitle } from './title.ts'
import { REQUEST_BYTES, openedIn } from './transcript.ts'
import { makeTurns, titleSource } from './turns.ts'
import { whereabouts, type Opened } from './where.ts'
import type { Brought } from './materials.ts'
import { blank, sourcesWith, summaryOf, workOf } from './work.ts'

// The conversations of one person: what they may ask of the assistant, and
// what they see of it.
//
// Everything somebody presses a button for goes through to its end once it
// has arrived, even if they close the page the moment after: otherwise a turn
// could be left behind that says it is under way and that nobody runs.

const PAGE = 'assistant.history'
/** as long as what is written is gathered before it is told: a few frames of a screen */
const TOGETHER = '50 millis'
const isTurnStatus = Schema.is(TurnStatus)

/** a message as it is taken in: where it was written from is known by then */
export type Sent = Omit<Send, 'page' | 'materials'> & {
  readonly page?: Opened | undefined
  /** what of the product goes along, read already */
  readonly brought?: readonly Brought[] | undefined
}

/** a moment as its writer's clock and calendar have it, for a model that has neither */
const written = (at: number, zone: string) => {
  const day = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'long' }).format(at)
  const clock = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(at)
  return `${day} ${clock}, ${zone}`
}

/** a page as it is kept with a message: as its reader knows it */
const kept = ({ id, params, title, icon, object, proposed, within }: Opened): Page => ({
  id,
  params,
  title,
  icon,
  ...(object ? { object } : {}),
  ...(proposed ? { proposed } : {}),
  ...(within ? { within } : {}),
})

/** with what a change of the conversation would make, where the page shows that */
const showing = (page: Opened, changes: readonly ChangeRow[]): Opened => {
  const { change = 0, line = 0 } = page.proposal ?? {}
  const object = changes.find(({ number }) => number === change)?.lines[line - 1]?.object
  return object && object.id === undefined
    ? { ...page, proposed: { type: object.type, name: object.name, change } }
    : page
}

const summary = (row: Conversation) => ({
  id: row.id,
  title: row.title,
  titleSource: titleSource(row),
  revision: row.revision,
  lastActiveAt: new Date(row.lastActiveAt).toISOString(),
})

/** the turn before ends where it waited, since the person went on */
const conclude = (row: Conversation, turnId: string) =>
  db.query((k) =>
    k
      .updateTable('AssistantTurn')
      .set({ status: 'completed', finishedAt: new Date() })
      .where('tenantId', '=', row.tenantId)
      .where('conversationId', '=', row.id)
      .where('id', '=', turnId)
      .where('status', 'in', ['waiting', 'permission'])
      .execute(),
  )

const begunBy = (row: Conversation, key: string) =>
  db.query((k) =>
    k
      .selectFrom('AssistantTurn')
      .select('id')
      .where('tenantId', '=', row.tenantId)
      .where('conversationId', '=', row.id)
      .where('idempotencyKey', '=', key)
      .executeTakeFirst(),
  )

export const makeConversations = Effect.fn('Assistant.make')(function* (
  declared: readonly AbilityTools[],
) {
  const core = yield* makeCore(declared)
  const { catalog, features, rbac, audit, conditions, safe, requireAccess, tx } = core
  const { access, standingOf, compose } = core
  const approvals = makeApprovals(core)
  const storage = yield* Storage
  const reader = yield* makeReader()
  const turns = yield* makeTurns(core, approvals, reader)
  const scope = yield* Effect.scope

  const through = <A, E, R>(task: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    task.pipe(Effect.forkIn(scope), Effect.flatMap(Fiber.join))

  /** the message a turn waits on for a permission, as long as it can be given */
  const askedOn = (
    rows: readonly Message[],
    turn: { readonly id: string; readonly status: string } | undefined,
    standing: ReturnType<typeof standingOf>,
  ) => {
    if (turn?.status !== 'permission') return undefined
    const row = rows.findLast((one) => one.turnId === turn.id && gateOf(one))
    const gate = row && gateOf(row)
    if (!row || !gate || gate.decision) return undefined
    const now = standing.get(gate.requiresCapability)
    return now?.usable && now.conditions === gate.conditions ? { row, gate } : undefined
  }

  const send = Effect.fn('Assistant.send')(function* (
    as: Principal,
    id: string,
    input: Sent,
    locale: SupportedLocale,
  ) {
    yield* requireAccess(as)
    const requested = input.attachmentIds
    if (requested !== undefined && !Schema.is(AttachmentIds)(requested))
      return yield* refuse('attachment')
    const files = yield* Effect.forEach(
      new Set(requested?.map((one) => one.toLowerCase())),
      Effect.fnUntraced(function* (attachmentId) {
        const meta = yield* storage
          .metadata({ tenantId: as.tenantId, attachmentId })
          .pipe(Effect.mapError(() => refuse('file-gone')))
        if (meta.ownerUserId !== as.userId || !meta.personal) return yield* refuse('file-gone')
        const described = yield* reader
          .describe(as, attachmentId)
          .pipe(
            Effect.mapError((why) =>
              refuse(why === 'gone' ? 'file-gone' : why === 'busy' ? 'later' : 'attachment'),
            ),
          )
        return { attachmentId, name: meta.filename, size: Number(meta.size), described }
      }),
    )
    const { brought = [] } = input
    if (!input.text.trim() && !files.length && !brought.length) return yield* refuse('invalid')
    const begun = yield* tx(
      as,
      Effect.gen(function* () {
        const row = yield* owned(as, id)
        const again = yield* begunBy(row, input.key)
        if (again) return { id: again.id, first: undefined, start: false }
        if (row.revision !== input.revision) return yield* refuse('conflict')
        const before = yield* latest(row)
        if (before?.status === 'running') return yield* refuse('busy')
        const abilities = yield* access(as, locale)
        if (!abilities.some(({ usable }) => usable)) return yield* refuse('unavailable')
        const log = yield* open(row)
        const said = log.rows.filter(({ role }) => role === 'user').length
        let work = workOf(row)
        const standing = standingOf(abilities)
        yield* approvals.lapse(log, standing)
        if (before) {
          // writing is no answer: whatever was asked is set aside, not decided
          const asked = askedOn(log.rows, before, standing)
          for (const one of log.rows) {
            const gate = one.turnId === before.id ? gateOf(one) : undefined
            if (!gate || gate.decision) continue
            const decision = asked?.row.id === one.id ? 'skipped' : 'unavailable'
            yield* log.amend(one.id, { artifact: { ...gate, decision } })
          }
          if (before.status === 'waiting' && work.pending.length) {
            yield* log.append(before.id, {
              prompt: toolMessage(
                ...work.pending.map(({ callId }) =>
                  resultPart({ id: callId, name: 'ask_user' }, { skipped: true }),
                ),
              ),
            })
            work = { ...work, pending: [] }
          }
          yield* conclude(row, before.id)
        }
        const turn = yield* begin(row, input.key)
        if (!turn) return yield* refuse('conflict')
        yield* log.tell(turn.id)
        const { references = [] } = input
        const page = input.page && showing(input.page, changesIn(log.rows))
        const wanted = [
          input.ability,
          ...[page?.object, ...references].map((it) => it && catalog.objects.get(it.type)),
        ]
        for (const code of new Set(wanted)) {
          if (!code || openedIn(log.rows).includes(code)) continue
          if (!abilities.some((one) => one.code === code && one.usable)) continue
          const { prompt, artifact } = opening(log.next, code)
          yield* log.append(turn.id, { prompt, artifact })
        }
        const zone = input.zone !== undefined && isZone(input.zone) ? input.zone : undefined
        // Kept from here on: what is not used within a day is swept away, and
        // a file is used once the message that it came with is there. Both or
        // neither, so this is the transaction of the message.
        const sofar = yield* filesOf(row)
        const sentFiles = files.map((one, at) => ({
          ...one,
          number: (sofar.at(-1)?.number ?? 0) + at + 1,
          told: alongOf((sofar.at(-1)?.number ?? 0) + at + 1, one.name, one.described),
        }))
        for (const { attachmentId } of sentFiles)
          yield* storage
            .bind({ tenantId: as.tenantId, ownerUserId: as.userId, attachmentId })
            .pipe(Effect.mapError(() => refuse('file-gone')))
        yield* putFiles(
          row,
          sentFiles.map(({ number, attachmentId }) => ({ number, attachmentId })),
        )
        const along = {
          ...(zone ? { sent: written(yield* Clock.currentTimeMillis, zone) } : {}),
          ...(page ? { page: whereabouts(page) } : {}),
          ...(references.length ? { references } : {}),
          ...(files.length || brought.length
            ? {
                files: [
                  ...sentFiles.map(({ told }) => told),
                  ...brought.map(({ cite, text }) => ({ name: cite, text })),
                ],
              }
            : {}),
        }
        const more = Object.keys(along).length > 0
        yield* log.append(turn.id, {
          prompt: Prompt.fromMessages([
            Prompt.makeMessage('user', {
              content: [
                ...(input.text.trim() ? [Prompt.makePart('text', { text: input.text })] : []),
                ...(more ? [alongPart(along)] : []),
              ],
            }),
          ]),
          artifact: more
            ? ({
                text: input.text,
                ...(files.length || brought.length
                  ? {
                      attachments: [
                        ...sentFiles.map(
                          ({ number, name, size, attachmentId, described, told }) => ({
                            file: number,
                            name,
                            size,
                            attachmentId,
                            unit: described.unit,
                            total: described.total,
                            given:
                              told.text !== undefined
                                ? ('whole' as const)
                                : told.picture && described.total === 1
                                  ? ('picture' as const)
                                  : null,
                          }),
                        ),
                        ...brought.map(({ name, cite, icon, object, from, id }) => ({
                          name,
                          cite,
                          icon,
                          from,
                          id,
                          ...(object ? { object } : {}),
                        })),
                      ],
                    }
                  : {}),
                ...(page ? { page: kept(page) } : {}),
                ...(references.length ? { references } : {}),
                ...(zone ? { zone } : {}),
              } satisfies Said)
            : null,
        })
        work = {
          ...work,
          sources: sourcesWith(work, [
            ...references,
            ...files.map(({ attachmentId, name }) => ({ type: 'file', id: attachmentId, name })),
            ...brought.flatMap(({ name, object }) =>
              object ? [{ ...object, position: name }] : [],
            ),
          ]),
        }
        const { bytes } = yield* compose(as, log.rows, work, locale, yield* filed(row, log.rows))
        if (bytes > REQUEST_BYTES) return yield* new ConversationFull()
        log.note(work)
        yield* log.save(
          row.title ||
            shortTitle(input.text) ||
            shortTitle(files[0]?.name ?? brought[0]?.name ?? '') ||
            Array.from(input.text.trim()).slice(0, 16).join(''),
        )
        // Until a conversation is named it goes by its first words. A naming
        // that failed is tried once more, with the second message.
        const unnamed = said < 2 && titleSource(row) === 'fallback'
        return {
          id: turn.id,
          start: true,
          first: unnamed ? [said ? row.title : '', input.text].join('\n').trim() : undefined,
        }
      }),
    )
    if (begun.start) yield* turns.launch(as, id, begun.id, locale, begun.first)
    return { id: begun.id }
  }, through)

  const answer = Effect.fn('Assistant.answers')(function* (
    as: Principal,
    id: string,
    input: Answer,
    locale: SupportedLocale,
  ) {
    yield* requireAccess(as)
    const begun = yield* tx(
      as,
      Effect.gen(function* () {
        const row = yield* owned(as, id)
        const again = yield* begunBy(row, input.key)
        if (again) return { id: again.id, start: false }
        if (row.revision !== input.revision) return yield* refuse('conflict')
        const before = yield* latest(row)
        const work = workOf(row)
        const { pending } = work
        if (before?.status !== 'waiting' || !pending.length) return yield* refuse('conflict')
        if (input.answers.length !== pending.length) return yield* refuse('invalid')
        const replies = yield* Effect.forEach(pending, ({ callId, question, options }) => {
          const reply = input.answers.find((one) => one.callId === callId)
          const choice = reply?.option === undefined ? undefined : options[reply.option]
          const note = reply?.text?.trim() || undefined
          // an option that is not there, or nothing at all
          if (!reply || (reply.option !== undefined && !choice) || (!choice && !note))
            return refuse('invalid')
          return Effect.succeed({ callId, question, choice, note })
        })
        const log = yield* open(row)
        yield* approvals.lapse(log, standingOf(yield* access(as, locale)))
        yield* conclude(row, before.id)
        const turn = yield* begin(row, input.key)
        if (!turn) return yield* refuse('conflict')
        yield* log.append(turn.id, {
          prompt: toolMessage(
            ...replies.map(({ callId, choice = null, note = null }) =>
              resultPart({ id: callId, name: 'ask_user' }, { choice, note }),
            ),
          ),
        })
        yield* log.tell(turn.id)
        const next = {
          ...work,
          pending: [],
          decisions: [
            ...work.decisions,
            ...replies.map(({ question, choice, note }) => ({
              statement: question,
              evidence: [choice, note].filter(Boolean).join(' '),
            })),
          ],
        }
        const { bytes } = yield* compose(as, log.rows, next, locale)
        if (bytes > REQUEST_BYTES) return yield* new ConversationFull()
        log.note(next)
        yield* log.save()
        return { id: turn.id, start: true }
      }),
    )
    if (begun.start) yield* turns.launch(as, id, begun.id, locale)
    return { id: begun.id }
  }, through)

  /** what broke off, begun once more: nothing is said again, for it was said */
  const again = Effect.fn('Assistant.again')(function* (
    as: Principal,
    id: string,
    input: Again,
    locale: SupportedLocale,
  ) {
    yield* requireAccess(as)
    const begun = yield* tx(
      as,
      Effect.gen(function* () {
        const row = yield* owned(as, id)
        const same = yield* begunBy(row, input.key)
        if (same) return { id: same.id, start: false }
        if (row.revision !== input.revision) return yield* refuse('conflict')
        const before = yield* latest(row)
        if (before?.status !== 'interrupted') return yield* refuse('conflict')
        const abilities = yield* access(as, locale)
        if (!abilities.some(({ usable }) => usable)) return yield* refuse('unavailable')
        const log = yield* open(row)
        const turn = yield* begin(row, input.key)
        if (!turn) return yield* refuse('conflict')
        yield* approvals.lapse(log, standingOf(abilities))
        yield* log.tell(turn.id)
        yield* log.save()
        return { id: turn.id, start: true }
      }),
    )
    if (begun.start) yield* turns.launch(as, id, begun.id, locale)
    return { id: begun.id }
  }, through)

  /** whether an ability may be used for them, asked before its first tool runs */
  const permit = Effect.fn('Assistant.permit')(function* (
    as: Principal,
    id: string,
    { messageId, decision }: Permit,
    locale: SupportedLocale,
  ) {
    const next = yield* tx(
      as,
      Effect.gen(function* () {
        const row = yield* owned(as, id)
        const log = yield* open(row)
        const asked = log.rows.find((one) => one.id === messageId)
        const gate = asked && gateOf(asked)
        if (!asked || !gate) return yield* refuse('missing')
        if (gate.decision === decision) return undefined
        const turn = yield* latest(row)
        if (gate.decision || turn?.status !== 'permission' || asked.turnId !== turn.id)
          return yield* refuse('conflict')
        const code = gate.requiresCapability
        const ability = (yield* access(as, locale, true)).find((one) => one.code === code)
        const holds =
          !!ability?.usable &&
          gate.conditions === conditions.get(code) &&
          (decision === 'decline' || (yield* features.permit(as, FEATURE, code)))
        yield* log.amend(asked.id, {
          artifact: { ...gate, decision: holds ? decision : 'unavailable' },
        })
        yield* log.save()
        yield* db.query((k) =>
          k
            .updateTable('AssistantTurn')
            .set(
              holds
                ? { status: 'running', finishedAt: null, errorCode: null }
                : {
                    status: 'interrupted',
                    finishedAt: new Date(),
                    errorCode: LAPSED,
                  },
            )
            .where('tenantId', '=', as.tenantId)
            .where('id', '=', turn.id)
            .execute(),
        )
        if (!holds) return null
        yield* audit.record(Decided, {
          tenantId: as.tenantId,
          actor: { kind: 'user', userId: as.userId },
          target: { id },
          details: {
            ability: code,
            operation: null,
            change: null,
            object: null,
            version: null,
            by: 'card',
            scope: null,
            result: decision === 'allow' ? 'allowed' : 'declined',
          },
        })
        return turn.id
      }),
      true,
    )
    // said after it is written down, so that nobody is asked the same again
    if (next === null) return yield* refuse('unavailable')
    if (next) yield* turns.launch(as, id, next, locale)
    return { id }
  }, through)

  const goingOn =
    (as: Principal, id: string, locale: SupportedLocale) =>
    ({ status, next, why }: Settled) =>
      (next ? turns.launch(as, id, next, locale) : Effect.void).pipe(
        Effect.as(why ? { status, why: render(why, { locale }) } : { status }),
      )

  const decide = (
    as: Principal,
    id: string,
    change: number,
    decision: Decision,
    locale: SupportedLocale,
  ) =>
    through(
      approvals.decide(as, id, change, decision).pipe(Effect.flatMap(goingOn(as, id, locale))),
    )
  const check = (as: Principal, id: string, change: number, locale: SupportedLocale) =>
    through(approvals.check(as, id, change).pipe(Effect.flatMap(goingOn(as, id, locale))))
  const made = (
    as: Principal,
    id: string,
    change: number,
    thing: { readonly line: number; readonly id: string },
    locale: SupportedLocale,
  ) =>
    through(
      approvals
        .made(as, id, change, thing.line, thing.id)
        .pipe(Effect.flatMap(goingOn(as, id, locale))),
    )

  const cancel = Effect.fn('Assistant.cancel')(function* (
    as: Principal,
    id: string,
    turnId: string,
  ) {
    yield* turns.stop(as, id, (_, turn) =>
      turn === turnId ? Effect.void : Effect.fail(refuse('conflict')),
    )
    return { id }
  }, through)

  const remove = Effect.fn('Assistant.remove')(function* (as: Principal, id: string) {
    yield* turns.stop(as, id, (row) =>
      Effect.gen(function* () {
        // what was only sent here would lie in their space with nothing to say where it is from
        const files = (yield* filesOf(row)).map(({ attachmentId }) => attachmentId)
        yield* storage.release({ tenantId: as.tenantId, ownerUserId: as.userId }, files)
        yield* reader.forget(files)
        const deletedAt = new Date()
        yield* db.query((k) =>
          k
            .updateTable('AssistantConversation')
            .set({ deletedAt, lastActiveAt: deletedAt })
            .where('tenantId', '=', as.tenantId)
            .where('id', '=', id)
            .execute(),
        )
      }),
    )
    return { id }
  }, through)

  const create = (as: Principal, carryFrom?: string) =>
    tx(
      as,
      Effect.gen(function* () {
        const from = carryFrom ? yield* owned(as, carryFrom) : undefined
        const said = from && (yield* open(from)).rows
        const carried = from && said && summaryOf(workOf(from), begunWith(said), changesIn(said))
        return yield* db.query((k) =>
          k
            .insertInto('AssistantConversation')
            .values({
              tenantId: as.tenantId,
              ownerId: as.userId,
              workRecord: { ...blank, ...(carried ? { carried } : {}) },
              title: '',
              lastActiveAt: new Date(),
            })
            .returning('id')
            .executeTakeFirstOrThrow(),
        )
      }),
    )

  const rename = (as: Principal, id: string, input: Rename) =>
    tx(
      as,
      Effect.gen(function* () {
        const row = yield* owned(as, id)
        const decoded = Schema.decodeUnknownOption(Rename)(input)
        if (Option.isNone(decoded)) return yield* refuse('invalid')
        if (row.revision !== input.revision) return yield* refuse('conflict')
        const update = {
          title: decoded.value.title,
          workRecord: { ...row.workRecord, titleSource: 'user' },
          revision: row.revision + 1,
        }
        yield* db.query((k) =>
          k
            .updateTable('AssistantConversation')
            .set(update)
            .where('tenantId', '=', as.tenantId)
            .where('id', '=', id)
            .execute(),
        )
        return summary({ ...row, ...update })
      }),
    )

  const list = (
    as: Principal,
    query: {
      readonly cursor?: string | undefined
      readonly limit?: string | undefined
      /** words that stand in its title, or in what its owner wrote */
      readonly q?: string | undefined
    },
  ) =>
    tx(
      as,
      Effect.gen(function* () {
        const size = pageSize(query.limit, 20)
        const cursor = readQueryCursor(query.cursor, PAGE, ['timestamp', 'uuid'])
        if (cursor === null) return yield* cursorUnusable()
        const sought = query.q?.trim() ?? ''
        const rows = yield* db.query((k) =>
          k
            .selectFrom('AssistantConversation')
            .selectAll()
            .where('tenantId', '=', as.tenantId)
            .where('ownerId', '=', as.userId)
            .where('deletedAt', 'is', null)
            .$if(sought !== '', (q) =>
              q.where((eb) =>
                eb.or([
                  eb('title', 'ilike', likeContains(sought)),
                  eb.exists(
                    eb
                      .selectFrom('AssistantMessage as said')
                      .select('said.id')
                      .whereRef('said.tenantId', '=', 'AssistantConversation.tenantId')
                      .whereRef('said.conversationId', '=', 'AssistantConversation.id')
                      .where('said.role', '=', 'user')
                      // alone it is kept as the text itself, and beside what goes along with it
                      .where(
                        sql<boolean>`coalesce(
                          said.artifact->>'text',
                          said.parts #>> '{content,0,content}',
                          ''
                        ) ilike ${likeContains(sought)}`,
                      ),
                  ),
                ]),
              ),
            )
            .$if(cursor !== undefined, (q) =>
              q.where(
                sql<boolean>`(last_active_at,id)<(${cursor![0]}::timestamptz,${cursor![1]}::uuid)`,
              ),
            )
            .orderBy('lastActiveAt', 'desc')
            .orderBy('id', 'desc')
            .limit(size + 1)
            .execute(),
        )
        const listed = rows.slice(0, size)
        // what tells one from another: what waits in it
        const told = listed.length
          ? yield* db.query((k) =>
              k
                .selectFrom('AssistantMessage as said')
                .select([
                  'said.conversationId as id',
                  // each thing on a card counts that nobody has decided on yet
                  sql<number>`coalesce(sum((
                    select count(*) from jsonb_array_elements(said.artifact->'change'->'lines') line
                    where not line ?| array['left', 'done']
                  )) filter (where said.status = 'pending'), 0)::int`.as('waits'),
                ])
                .where('said.tenantId', '=', as.tenantId)
                .where(
                  'said.conversationId',
                  'in',
                  listed.map(({ id }) => id),
                )
                .groupBy('said.conversationId')
                .execute(),
            )
          : []
        const asking = listed.length
          ? yield* db.query((k) =>
              k
                .selectFrom('AssistantTurn')
                .select('conversationId as id')
                .where('tenantId', '=', as.tenantId)
                .where(
                  'conversationId',
                  'in',
                  listed.map(({ id }) => id),
                )
                .where('status', 'in', ['waiting', 'permission'])
                .execute(),
            )
          : []
        const items = listed.map((row) => {
          const known = told.find(({ id }) => id === row.id)
          return {
            ...summary(row),
            waits: (known?.waits ?? 0) + (asking.some(({ id }) => id === row.id) ? 1 : 0),
          }
        })
        const last = items.at(-1)
        return {
          items,
          nextCursor:
            rows.length > size && last
              ? encodeQueryCursor(PAGE, [last.lastActiveAt, last.id])
              : null,
        }
      }),
    )

  /**
   * A conversation as its reader sees it. With `since`, the revision they
   * have: what was said is left out when it is the same.
   */
  const get = Effect.fn('Assistant.get')(function* (
    as: Principal,
    id: string,
    locale: SupportedLocale,
    since?: number,
  ) {
    const { kinds } = yield* UiObjects
    return yield* tx(
      as,
      Effect.gen(function* () {
        const row = yield* owned(as, id)
        const abilities = yield* access(as, locale)
        const standing = standingOf(abilities)
        const { rows } = yield* open(row)
        const work = workOf(row)
        const turn = yield* latest(row)
        const asked = askedOn(rows, turn, standing)
        const lapsed = turn?.status === 'permission' && !asked
        const status = !lapsed && isTurnStatus(turn?.status) ? turn.status : 'interrupted'
        const at = turn?.status === 'running' ? turns.doing(turn.id) : undefined
        const { entries, overview, running } = project({
          rows,
          work,
          catalog,
          kinds,
          standing,
          asked: asked?.row.id ?? null,
          running: at,
          there: new Set(
            (yield* storage.metadataMany({
              tenantId: as.tenantId,
              attachmentIds: (yield* filesOf(row)).map(({ attachmentId }) => attachmentId),
            })).map((file) => file.id),
          ),
          locale,
        })
        const ability = abilities.find(({ code }) => code === asked?.gate.requiresCapability)
        const waiting =
          asked && ability
            ? ({ kind: 'permission', messageId: asked.row.id, ability } as const)
            : turn?.status === 'waiting' && work.pending.length
              ? ({ kind: 'questions', questions: work.pending } as const)
              : null
        const same = since === row.revision
        return {
          conversation: summary(row),
          turn: turn
            ? {
                id: turn.id,
                status,
                broken:
                  status === 'interrupted'
                    ? brokenBy(lapsed ? LAPSED : turn.errorCode)
                    : turn.errorCode === ROOM
                      ? 'full'
                      : null,
                current: running,
                writing: turn.status === 'running' ? turns.words(turn.id, rows) : null,
              }
            : null,
          waiting,
          entries: same ? null : entries,
          overview: same ? null : overview,
          next:
            status === 'completed'
              ? nextAfter(entries, changesIn(rows), catalog, standing, locale)
              : [],
        } satisfies View
      }),
    )
  })

  /**
   * What is heard of a turn while it runs, for somebody who reads the
   * conversation. Gathered for a moment before it is told, so a model that
   * writes a word at a time costs no more than one that writes a line; and
   * told by what is new since the last time, so whoever is slow to take it
   * misses nothing and holds nothing up. There is nothing to hear of a turn
   * that is over, or that another process runs.
   */
  const follow = Effect.fn('Assistant.follow')(function* (
    as: Principal,
    id: string,
    turnId: string,
    locale: SupportedLocale,
  ): Effect.fn.Return<
    { readonly sync: Heard; readonly messages: Stream.Stream<Heard> },
    never,
    UiObjects | Scope.Scope
  > {
    const { kinds } = yield* UiObjects
    const wakes = yield* Queue.sliding<void>(1)
    yield* Effect.acquireRelease(
      Effect.sync(() => turns.follow(turnId, () => Queue.offerUnsafe(wakes, undefined))),
      (release) => Effect.sync(release),
    )
    /** the conversation as it is written down, which names the things that come up */
    const read = tx(
      as,
      Effect.gen(function* () {
        const row = yield* owned(as, id)
        const { rows } = yield* open(row)
        const standing = standingOf(yield* access(as, locale))
        const turn = (yield* latest(row))?.id
        return { turn, revision: row.revision, rows, work: workOf(row), standing }
      }),
    )
    const nothing = { kind: 'sync', revision: 0, writing: null, current: null } as const
    const none = { sync: nothing, messages: Stream.empty }
    if (!turns.runs(turnId)) return none
    let kept = turns.keptOf(turnId)
    const first = yield* Effect.option(read)
    // a turn is somebody's by its conversation, and by nothing else that was said of it
    if (Option.isNone(first) || first.value.turn !== turnId) return none
    let known = first.value
    const currentOf = (running: Doing | undefined) =>
      running === undefined
        ? null
        : project({ ...known, catalog, kinds, asked: null, running, locale }).running
    /** where it is, but for a text that only grows */
    const placeOf = (doing: Doing | undefined) =>
      doing === undefined ? '' : JSON.stringify({ ...doing, text: null })
    const now = () => {
      const doing = turns.doing(turnId)
      return {
        doing,
        writing: turns.words(turnId, known.rows),
        place: placeOf(doing),
        text: doing?.text ?? '',
      }
    }
    let told = now()
    const news = Effect.gen(function* () {
      const heard: Heard[] = []
      const over = !turns.runs(turnId)
      if (turns.keptOf(turnId) !== kept || over) {
        kept = turns.keptOf(turnId)
        known = yield* Effect.orElseSucceed(read, () => known)
        heard.push({ kind: 'changed' })
      }
      const next = now()
      if (next.writing !== told.writing) {
        const [had, has] = [told.writing ?? '', next.writing ?? '']
        const at = had !== '' && has.startsWith(had) ? had.length : 0
        heard.push({ kind: 'words', at, text: has.slice(at) })
      }
      if (next.place !== told.place) heard.push({ kind: 'step', current: currentOf(next.doing) })
      else if (next.text !== told.text) {
        const at = next.text.startsWith(told.text) ? told.text.length : 0
        heard.push({ kind: 'text', at, text: next.text.slice(at) })
      }
      told = next
      return [heard, over] as const
    })
    return {
      sync: {
        kind: 'sync',
        revision: known.revision,
        writing: told.writing,
        current: currentOf(told.doing),
      },
      messages: Stream.unfold(false, (over) =>
        over
          ? Effect.succeed(undefined)
          : Queue.take(wakes).pipe(Effect.andThen(Effect.sleep(TOGETHER)), Effect.andThen(news)),
      ).pipe(Stream.flattenIterable),
    }
  })
  /** who may hear it: whoever may read the conversation */
  const hears = (as: Principal, id: string) =>
    tx(as, owned(as, id)).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => undefined),
    )

  /** a file somebody sent, to be saved again */
  const file = (as: Principal, id: string, messageId: string, index: number) =>
    tx(
      as,
      Effect.gen(function* () {
        const { rows } = yield* open(yield* owned(as, id))
        const sent = rows.find((row) => row.id === messageId && row.role === 'user')
        return (sent && fileIn(sent, index)) ?? (yield* refuse('missing'))
      }),
    )

  /** what can be used for them here and now, in the order it was declared in */
  const usable = Effect.fn('Assistant.usable')(function* (as: Principal, locale: SupportedLocale) {
    yield* rbac.require(as, USE)
    const all = yield* access(as, locale)
    return all.flatMap(
      (one) => (one.usable ? (catalog.abilities.get(one.code) ?? []) : []) as DeclaredAbility[],
    )
  })
  const abilitiesOf = Effect.fn('Assistant.abilities')(function* (
    as: Principal,
    locale: SupportedLocale,
  ) {
    const { kinds } = yield* UiObjects
    const open = yield* usable(as, locale)
    const all = yield* access(as, locale)
    return {
      visible: open.length > 0,
      open: open.map(({ code }) => code),
      kinds: [...kinds.values()].map(({ type, label, icon }) => ({
        type,
        label: render(label, { locale }),
        icon,
      })),
      allowed: all.filter((one) => one.granted),
    }
  })
  const withhold = Effect.fn('Assistant.withhold')(function* (as: Principal, code: string) {
    yield* rbac.require(as, USE)
    yield* features
      .revoke(as, FEATURE, code)
      .pipe(Effect.catchTag('LLM_TENANT_UNAVAILABLE', () => refuse('unavailable')))
    return { code }
  })

  const REFUSED: Readonly<Record<UploadRefusedReason, FileRefusal>> = {
    'file-too-large': 'too-large',
    'personal-space-full': 'space-full',
    'personal-uploads-exceeded': 'uploads-exceeded',
    'tenant-quota-exceeded': 'tenant-full',
    'owner-quota-exceeded': 'later',
    'too-many-reservations': 'later',
    'rate-limited': 'later',
  }
  const noFile = (reason: FileRefusal) => new AssistantFileRefused({ reason })
  /** room in their own space for a file they are about to upload */
  const prepareFile = Effect.fn('Assistant.prepareFile')(function* (
    as: Principal,
    input: { readonly filename: string; readonly size: number; readonly mime: string },
  ) {
    yield* requireAccess(as)
    return yield* storage
      .prepareUpload({
        tenantId: as.tenantId,
        ownerUserId: as.userId,
        filename: input.filename,
        size: BigInt(input.size),
        maxFileBytes: BigInt(FILE_BYTES),
        declaredMime: input.mime || 'application/octet-stream',
        personal: true,
      })
      .pipe(
        Effect.mapError((error) =>
          noFile(error._tag === 'STORAGE_UPLOAD_REFUSED' ? REFUSED[error.reason] : 'later'),
        ),
      )
  })
  /**
   * The upload is over: the file is opened, so that what cannot be read is
   * said while they still have it in hand, and not by an answer about it.
   */
  const completeFile = Effect.fn('Assistant.completeFile')(function* (
    as: Principal,
    reservationId: string,
  ) {
    yield* requireAccess(as)
    const { id } = yield* storage
      .completeUpload({ tenantId: as.tenantId, ownerUserId: as.userId, reservationId })
      .pipe(Effect.mapError(() => noFile('later')))
    const { unit, total } = yield* reader
      .describe(as, id)
      .pipe(Effect.mapError((why) => noFile(why === 'busy' || why === 'gone' ? 'later' : why)))
    return { id, pages: unit === 'page' ? total : null }
  })

  yield* safe(recover)
  yield* safe(transaction(purge(storage.release))).pipe(
    Effect.catchCause((cause) => Effect.logWarning('assistant retention sweep failed', cause)),
    Effect.repeat(Schedule.spaced('1 hour')),
    Effect.forkScoped,
  )
  return {
    list,
    get,
    create,
    rename,
    remove,
    send,
    again,
    answer,
    permit,
    decide,
    check,
    made,
    detail: approvals.detail,
    revokeGrant: approvals.revoke,
    cancel,
    follow,
    hears,
    /** the connections it is heard on */
    seats: connectionLedger({ ...DEFAULT_CONNECTION_LIMITS, total: 1000 }),
    file,
    abilities: abilitiesOf,
    usable,
    /** how things are done on these pages, as far as this person may do them */
    help: core.helping.topicsFor,
    withhold,
    prepareFile,
    completeFile,
  }
})
export class Conversations extends Context.Service<
  Conversations,
  Effect.Success<ReturnType<typeof makeConversations>>
>()('@qualy/plugin-assistant/Conversations') {}
