import { Context, Effect, Fiber, Option, Schedule, Schema, Stream } from 'effect'
import { Prompt } from 'effect/ai'
import { sql } from 'kysely'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { sensitiveIn } from '@qualy/plugin-llm/server'
import { Storage } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import { render, type Text } from '@qualy/text'
import { Decided } from '../actions.ts'
import type { AbilityTools } from '../capability.ts'
import { ConversationFull, SensitiveInput } from '../errors.ts'
import { AttachmentIds, Rename, type Answer, type Permit, type Send } from '../input.ts'
import { USE } from '../permissions.ts'
import { TurnStatus, type View } from '../view.ts'
import { makeApprovals, type Decision, type Settled } from './approvals.ts'
import { changesIn } from './changes.ts'
import { recover } from './closing.ts'
import { makeCore } from './core.ts'
import { FEATURE, db, latest, owned, purge, refuse, type Conversation, type Message } from './db.ts'
import { project } from './entries.ts'
import {
  alongPart,
  begunWith,
  fileIn,
  gateOf,
  opening,
  resultPart,
  toolMessage,
  type Said,
} from './log.ts'
import { begin, open } from './store.ts'
import { shortTitle } from './title.ts'
import { REQUEST_BYTES, openedIn } from './transcript.ts'
import { makeTurns, titleSource } from './turns.ts'
import { blank, sourcesWith, summaryOf, workOf } from './work.ts'

// The conversations of one person: what they may ask of the assistant, and
// what they see of it.
//
// Everything somebody presses a button for goes through to its end once it
// has arrived, even if they close the page the moment after: otherwise a turn
// could be left behind that says it is under way and that nobody runs.

const PAGE = 'assistant.history'
const isTurnStatus = Schema.is(TurnStatus)

/** where somebody is, for a model: what the path is filled in with is for a link to it */
const whereabouts = ({ params: _, ...page }: NonNullable<Send['page']>) => page

const summary = (row: Conversation) => ({
  id: row.id,
  title: row.title,
  titleSource: titleSource(row),
  revision: row.revision,
  lastActiveAt: new Date(row.lastActiveAt).toISOString(),
})

/** a text file somebody attached, which has to be one: it goes into the conversation whole */
const fileOf = (storage: Storage['Service'], as: Principal, attachmentId: string) =>
  Effect.scoped(
    Effect.gen(function* () {
      const { meta, body } = yield* storage.read({ tenantId: as.tenantId, attachmentId }, (file) =>
        file.ownerUserId === as.userId &&
        file.status === 'staged' &&
        file.size <= BigInt(REQUEST_BYTES) &&
        file.declaredMime.startsWith('text/')
          ? Effect.void
          : Effect.fail(refuse('attachment')),
      )
      const chunks = yield* Stream.runCollect(
        Stream.fromAsyncIterable(body, () => refuse('attachment')),
      )
      const text = yield* Effect.try({
        try: () => new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(chunks)),
        catch: () => refuse('attachment'),
      })
      if (!text.trim() || text.includes('\0')) return yield* refuse('attachment')
      return {
        text,
        ref: { type: 'text', id: attachmentId, name: meta.filename, version: meta.integrityValue },
      }
    }),
  ).pipe(Effect.mapError(() => refuse('attachment')))

/** stops what nobody should have to send to a provider, and says where it is */
const inspect = (brought: readonly { readonly file: string | null; readonly text: string }[]) =>
  Effect.gen(function* () {
    const found = brought.flatMap(({ file, text }) =>
      sensitiveIn(text).map(({ kind, excerpt }) => ({ file, kind, excerpt })),
    )
    if (found.length) return yield* new SensitiveInput({ found: found.slice(0, 5) })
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
  const turns = yield* makeTurns(core, approvals)
  const storage = yield* Storage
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
    input: Send,
    locale: SupportedLocale,
  ) {
    yield* requireAccess(as)
    const requested = input.attachmentIds
    if (requested !== undefined && !Schema.is(AttachmentIds)(requested))
      return yield* refuse('attachment')
    const files = yield* Effect.forEach(
      new Set(requested?.map((one) => one.toLowerCase())),
      (one) => fileOf(storage, as, one),
    )
    if (!input.text.trim() && !files.length) return yield* refuse('invalid')
    // before anything is kept: what a person brings in is looked at here,
    // what a tool reads is its own ability's to answer for
    yield* inspect([
      { file: null, text: input.text },
      ...files.map(({ ref, text }) => ({ file: ref.name, text: ref.name + '\n' + text })),
    ])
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
        const { page, references = [] } = input
        const wanted = [
          input.ability,
          ...[page?.object, ...references].map((it) => it && catalog.objects.get(it.type)?.ability),
        ]
        for (const code of new Set(wanted)) {
          if (!code || openedIn(log.rows).includes(code)) continue
          if (!abilities.some((one) => one.code === code && one.usable)) continue
          const { prompt, artifact } = opening(log.next, code)
          yield* log.append(turn.id, { prompt, artifact })
        }
        const along = {
          ...(page ? { page: whereabouts(page) } : {}),
          ...(references.length ? { references } : {}),
          ...(files.length
            ? { files: files.map(({ ref, text }) => ({ name: ref.name, text })) }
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
                ...(files.length ? { attachments: files.map(({ ref }) => ref.name) } : {}),
                ...(page ? { page } : {}),
                ...(references.length ? { references } : {}),
              } satisfies Said)
            : null,
        })
        work = {
          ...work,
          sources: sourcesWith(work, [...references, ...files.map(({ ref }) => ref)]),
        }
        const { bytes } = yield* compose(as, log.rows, work, locale)
        if (bytes > REQUEST_BYTES) return yield* new ConversationFull()
        log.note(work)
        yield* log.save(
          row.title ||
            shortTitle(input.text) ||
            shortTitle(files[0]?.ref.name ?? '') ||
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
    yield* inspect(input.answers.map(({ text = '' }) => ({ file: null, text })))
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
                    errorCode: 'capability-unavailable',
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
    ({ status, next }: Settled) =>
      (next ? turns.launch(as, id, next, locale) : Effect.void).pipe(Effect.as({ status }))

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
    yield* turns.stop(as, id, () => {
      const deletedAt = new Date()
      return db
        .query((k) =>
          k
            .updateTable('AssistantConversation')
            .set({ deletedAt, lastActiveAt: deletedAt })
            .where('tenantId', '=', as.tenantId)
            .where('id', '=', id)
            .execute(),
        )
        .pipe(Effect.asVoid)
    })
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
    query: { readonly cursor?: string | undefined; readonly limit?: string | undefined },
  ) =>
    tx(
      as,
      Effect.gen(function* () {
        const size = pageSize(query.limit, 20)
        const cursor = readQueryCursor(query.cursor, PAGE, ['timestamp', 'uuid'])
        if (cursor === null) return yield* cursorUnusable()
        const rows = yield* db.query((k) =>
          k
            .selectFrom('AssistantConversation')
            .selectAll()
            .where('tenantId', '=', as.tenantId)
            .where('ownerId', '=', as.userId)
            .where('deletedAt', 'is', null)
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
        const items = rows.slice(0, size).map(summary)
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
  const get = (as: Principal, id: string, locale: SupportedLocale, since?: number) =>
    tx(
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
        const limit = turn?.status === 'completed-limit'
        const status = limit ? 'completed' : turn?.status
        const at = turn?.status === 'running' ? turns.underWay(turn.id) : undefined
        const { entries, overview, running } = project({
          rows,
          work,
          catalog,
          standing,
          asked: asked?.row.id ?? null,
          running: at,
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
                status: !lapsed && isTurnStatus(status) ? status : 'interrupted',
                limit,
                errorCode: lapsed ? 'capability-unavailable' : turn.errorCode,
                current: running,
              }
            : null,
          waiting,
          entries: same ? null : entries,
          overview: same ? null : overview,
        } satisfies View
      }),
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

  const abilitiesOf = Effect.fn('Assistant.abilities')(function* (
    as: Principal,
    locale: SupportedLocale,
  ) {
    yield* rbac.require(as, USE)
    const all = yield* access(as, locale)
    const say = (words: Text) => render(words, { locale })
    const offered = all.flatMap((one) => {
      const declared = one.usable ? catalog.abilities.get(one.code) : undefined
      if (!declared) return []
      const { offers, starters = [], objects } = declared
      return [
        {
          ...one,
          offers: say(offers),
          starters: starters.map(say),
          objects: Object.entries(objects).map(([type, { label, icon }]) => ({
            type,
            label: say(label),
            icon,
          })),
        },
      ]
    })
    return {
      visible: offered.length > 0,
      abilities: offered,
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

  const prepareText = Effect.fn('Assistant.prepareText')(function* (
    as: Principal,
    input: { readonly filename: string; readonly size: number },
  ) {
    yield* requireAccess(as)
    return yield* storage
      .prepareUpload({
        tenantId: as.tenantId,
        ownerUserId: as.userId,
        filename: input.filename,
        size: BigInt(input.size),
        maxFileBytes: BigInt(REQUEST_BYTES),
        declaredMime: 'text/plain',
      })
      .pipe(Effect.mapError(() => refuse('attachment')))
  })
  const completeText = Effect.fn('Assistant.completeText')(function* (
    as: Principal,
    reservationId: string,
  ) {
    yield* requireAccess(as)
    const { id } = yield* storage
      .completeUpload({ tenantId: as.tenantId, ownerUserId: as.userId, reservationId })
      .pipe(Effect.mapError(() => refuse('attachment')))
    return { id }
  })

  yield* safe(recover)
  yield* safe(purge).pipe(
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
    answer,
    permit,
    decide,
    check,
    detail: approvals.detail,
    revokeGrant: approvals.revoke,
    cancel,
    file,
    abilities: abilitiesOf,
    withhold,
    prepareText,
    completeText,
  }
})
export class Conversations extends Context.Service<
  Conversations,
  Effect.Success<ReturnType<typeof makeConversations>>
>()('@qualy/plugin-assistant/Conversations') {}
