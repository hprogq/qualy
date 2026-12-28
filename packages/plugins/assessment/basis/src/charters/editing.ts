import { Effect } from 'effect'
import { type Orm, transaction } from '@qualy/plugin-database/server'
import { linesIn } from '@qualy/plugin-documents/copied'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { readingsOf } from '../server/structure/markers.ts'
import { CharterChanged, CharterNotFound, CharterRefused } from '../errors.ts'
import { askingOf } from './asking.ts'
import { putRight } from './changes.ts'
import type { LibraryContext } from './context.ts'
import {
  addClauses,
  addDoubts,
  changeEdition,
  type ClauseRow,
  clausesIn,
  confirmPage,
  db,
  doubtsOf,
  dropOpenDoubts,
  type EditionRow,
  keepPage,
  markPage,
  type PageRow,
  pagesOf,
  settleDoubt,
  texts,
} from './db.ts'
import { pictureOf } from './pictures.ts'
import { COPY } from './prompts.ts'
import { aroundPages, made } from './reading.ts'
import { type ReadLine, seated, twiceRead } from './scans.ts'
import type { Dropped } from './shapes.ts'

// An edition put right before it is published.
//
// The file says what it says; what may be wrong is how it was read and how it
// was cut. So every change here is one of the two, each a small act by itself
// that says which edition it was made on, and what was read is kept beside
// what somebody made of it.

type Refusal = AccessDenied | CharterNotFound | CharterRefused | CharterChanged

/** the number an edition has after a change, for the next one to name */
export interface After {
  readonly revision: number
}

export interface EditingMethods {
  /** says what places that were read in two ways are; whether each was found in its clause */
  readonly settle: (
    as: Principal,
    charterId: string,
    input: { readonly doubtIds: readonly string[]; readonly settled: string },
  ) => Effect.Effect<After & { readonly placed: boolean }, Refusal>
  readonly confirm: (
    as: Principal,
    charterId: string,
    page: number,
    confirmed: boolean,
  ) => Effect.Effect<After, Refusal>
  /** has a page read by another model, and names what it reads differently */
  readonly readPage: (
    as: Principal,
    charterId: string,
    page: number,
  ) => Effect.Effect<After & { readonly doubts: number }, Refusal>
  readonly describe: (
    as: Principal,
    charterId: string,
    revision: number,
    input: {
      readonly title: string
      readonly code: string | null
      readonly issuer: string | null
      readonly effectiveOn: string | null
      readonly summary: string | null
    },
  ) => Effect.Effect<After, Refusal>
  readonly change: (
    as: Principal,
    charterId: string,
    revision: number,
    act: ClauseAct,
  ) => Effect.Effect<After & { readonly clauseId: string | null }, Refusal>
}

export type ClauseAct =
  | {
      readonly kind: 'write'
      readonly clauseId: string
      readonly as: 'section' | 'clause'
      readonly label: string
      readonly topic: string
      readonly body: string
    }
  /** what was read there is what it says again */
  | { readonly kind: 'restore'; readonly clauseId: string }
  /** what stands from there on is a clause of its own */
  | { readonly kind: 'split'; readonly clauseId: string; readonly at: number }
  | { readonly kind: 'merge'; readonly clauseId: string }
  | { readonly kind: 'move'; readonly clauseId: string; readonly by: 1 | -1 }
  | { readonly kind: 'remove'; readonly clauseId: string }
  /** takes in what was left out, by where it stands among it */
  | { readonly kind: 'take'; readonly dropped: number }
  /** one nobody's file has, after another or at the beginning */
  | {
      readonly kind: 'add'
      readonly after: string | null
      readonly as: 'section' | 'clause'
      readonly label: string
      readonly topic: string
      readonly body: string
    }

const DEEPEST = 12

/** the number a text begins with, and the rest of it */
export const labelled = (text: string): { readonly label: string; readonly body: string } => {
  const first = text.trimStart()
  const marker = readingsOf(first)
    .filter(({ apart }) => apart)
    .toSorted((a, b) => b.length - a.length)[0]
  return marker === undefined
    ? { label: '', body: first.trimEnd() }
    : { label: first.slice(0, marker.length).trim(), body: first.slice(marker.length).trim() }
}

export const makeEditing = (context: LibraryContext): EditingMethods => {
  const { withDb, by, holdDraft, documents, storage, secrets, llm } = context

  /** a change of an edition as it was when whoever makes it saw it */
  const onDraft = <A extends object, E>(
    as: Principal,
    charterId: string,
    revision: number | null,
    work: (
      edition: EditionRow,
      who: { readonly at: Date; readonly userId: string },
    ) => Effect.Effect<A, E, Orm>,
  ) =>
    withDb(
      transaction(
        Effect.gen(function* () {
          const { edition } = yield* holdDraft(as, charterId)
          if (revision !== null && edition.revision !== revision) return yield* new CharterChanged()
          const who = yield* by(as)
          const done = yield* work(edition, who)
          const after = yield* changeEdition(as.tenantId, edition.id, {}, who)
          return { ...done, revision: after }
        }),
      ),
    )

  const write = (
    tenantId: string,
    clauseId: string,
    change: Partial<{
      readonly kind: string
      readonly label: string
      readonly topic: string
      readonly topicDrafted: boolean
      readonly body: string
      readonly readBody: string | null
      readonly readLabel: string | null
      readonly depth: number
      readonly position: number
      readonly lines: readonly string[]
    }>,
    who?: { readonly at: Date; readonly userId: string },
  ) => {
    const { lines, ...plain } = change
    return db.query((k) =>
      k
        .updateTable('CharterClause')
        .set({
          ...plain,
          ...(lines ? { lines: texts(lines) } : {}),
          ...(who ? { editedAt: who.at, editedBy: who.userId } : {}),
        })
        .where('tenantId', '=', tenantId)
        .where('id', '=', clauseId)
        .execute(),
    )
  }

  /** makes room for so many after a place */
  const shift = (tenantId: string, editionId: string, after: number, many: number) =>
    db.query((k) =>
      k
        .updateTable('CharterClause')
        .set((eb) => ({ position: eb('position', '+', many) }))
        .where('tenantId', '=', tenantId)
        .where('editionId', '=', editionId)
        .where('position', '>', after)
        .execute(),
    )

  const removeRow = (tenantId: string, id: string) =>
    db.query((k) =>
      k.deleteFrom('CharterClause').where('tenantId', '=', tenantId).where('id', '=', id).execute(),
    )

  /** what a clause said first, unless somebody has changed it before */
  const asRead = ({ body, label, readBody, readLabel }: ClauseRow) => ({
    readBody: readBody ?? body,
    readLabel: readLabel ?? label,
  })

  const act = Effect.fnUntraced(function* (
    tenantId: string,
    edition: EditionRow,
    who: { readonly at: Date; readonly userId: string },
    asked: ClauseAct,
  ) {
    const clauses = yield* clausesIn(tenantId, edition.id)
    const find = (id: string) => {
      const at = clauses.findIndex((clause) => clause.id === id)
      return at === -1
        ? Effect.fail(new CharterChanged())
        : Effect.succeed({ clause: clauses[at]!, at })
    }
    /** a section with everything that stands in it */
    const within = (at: number) => {
      let end = at + 1
      while (end < clauses.length && clauses[end]!.depth > clauses[at]!.depth) end += 1
      return clauses.slice(at, end)
    }

    switch (asked.kind) {
      case 'write': {
        const { clause } = yield* find(asked.clauseId)
        const section = asked.as === 'section'
        yield* write(
          tenantId,
          clause.id,
          {
            ...asRead(clause),
            kind: asked.as,
            label: asked.label.trim(),
            topic: asked.topic.trim(),
            topicDrafted: clause.topicDrafted && asked.topic.trim() === clause.topic,
            body: section ? '' : asked.body.trim(),
          },
          who,
        )
        return clause.id
      }
      case 'restore': {
        const { clause } = yield* find(asked.clauseId)
        yield* write(
          tenantId,
          clause.id,
          {
            label: clause.readLabel ?? clause.label,
            body: clause.readBody ?? clause.body,
            readBody: null,
            readLabel: null,
          },
          who,
        )
        return clause.id
      }
      case 'split': {
        const { clause } = yield* find(asked.clauseId)
        const [first, second] = [clause.body.slice(0, asked.at), clause.body.slice(asked.at)]
        if (first.trim() === '' || second.trim() === '') {
          return yield* new CharterRefused({ reason: 'nothing-before' })
        }
        const next = labelled(second)
        // a line belongs to whichever part it can still be found in
        const known = new Map(
          (yield* pagesOf(tenantId, edition.id)).flatMap(({ lines }) =>
            lines.map((line) => [line.id, line.text] as const),
          ),
        )
        const inSecond = (id: string) => {
          const start = [...(known.get(id) ?? '').replace(/\s/gu, '')].slice(0, 8).join('')
          return (
            start !== '' &&
            second.replace(/\s/gu, '').includes(start) &&
            !first.replace(/\s/gu, '').includes(start)
          )
        }
        const cut = clause.lines.findIndex(inSecond)
        yield* write(
          tenantId,
          clause.id,
          {
            ...asRead(clause),
            body: first.trim(),
            lines: cut === -1 ? clause.lines : clause.lines.slice(0, Math.max(1, cut)),
          },
          who,
        )
        yield* shift(tenantId, edition.id, clause.position, 1)
        const [id] = yield* addClauses(tenantId, edition.id, [
          {
            kind: 'clause',
            position: clause.position + 1,
            depth: clause.depth,
            ...next,
            lines: cut === -1 ? clause.lines.slice(-1) : clause.lines.slice(cut),
            origin: clause.origin,
          },
        ])
        return id ?? null
      }
      case 'merge': {
        const { clause, at } = yield* find(asked.clauseId)
        const before = clauses[at - 1]
        if (before === undefined || before.kind !== 'clause' || clause.kind !== 'clause') {
          return yield* new CharterRefused({ reason: 'nothing-before' })
        }
        const own = [clause.label, clause.body].filter((one) => one !== '').join(' ')
        yield* write(
          tenantId,
          before.id,
          {
            ...asRead(before),
            body: `${before.body}\n${own}`.trim(),
            lines: [...before.lines, ...clause.lines],
          },
          who,
        )
        yield* removeRow(tenantId, clause.id)
        return before.id
      }
      case 'move': {
        const { clause, at } = yield* find(asked.clauseId)
        const deeper = clause.depth + asked.by
        if (deeper < 0 || deeper > DEEPEST) return clause.id
        for (const one of within(at)) {
          yield* write(tenantId, one.id, { depth: one.depth + asked.by }, who)
        }
        return clause.id
      }
      case 'remove': {
        const { clause, at } = yield* find(asked.clauseId)
        const text = [clause.label, clause.topic, clause.body].filter((one) => one !== '')
        // what stood in a section stays, one step further out
        for (const one of within(at).slice(1)) {
          yield* write(tenantId, one.id, { depth: one.depth - 1 })
        }
        yield* removeRow(tenantId, clause.id)
        yield* changeEdition(tenantId, edition.id, {
          dropped: [
            ...edition.dropped,
            {
              lines: clause.lines,
              text: (clause.kind === 'section' ? text : [clause.label, clause.body])
                .join(' ')
                .trim(),
              why: 'removed',
            } satisfies Dropped,
          ],
        })
        return null
      }
      case 'take': {
        const taken = edition.dropped[asked.dropped]
        if (taken === undefined) return yield* new CharterChanged()
        // after the last clause that stands before it in the file
        const order = new Map(
          (yield* pagesOf(tenantId, edition.id))
            .flatMap(({ lines }) => lines)
            .map(({ id }, n) => [id, n] as const),
        )
        const seat = order.get(taken.lines[0] ?? '') ?? -1
        const before = clauses.findLast(({ lines }) =>
          lines.some((id) => (order.get(id) ?? Number.POSITIVE_INFINITY) < seat),
        )
        const position = before?.position ?? -1
        yield* shift(tenantId, edition.id, position, 1)
        const [id] = yield* addClauses(tenantId, edition.id, [
          {
            kind: 'clause',
            position: position + 1,
            depth: before === undefined ? 0 : before.depth + (before.kind === 'section' ? 1 : 0),
            ...labelled(taken.text),
            lines: taken.lines,
          },
        ])
        yield* changeEdition(tenantId, edition.id, {
          dropped: edition.dropped.filter((_, n) => n !== asked.dropped),
        })
        return id ?? null
      }
      case 'add': {
        const before = asked.after === null ? null : (yield* find(asked.after)).clause
        const position = before?.position ?? -1
        yield* shift(tenantId, edition.id, position, 1)
        const [id] = yield* addClauses(tenantId, edition.id, [
          {
            kind: asked.as,
            position: position + 1,
            depth: before === null ? 0 : before.depth + (before.kind === 'section' ? 1 : 0),
            label: asked.label.trim(),
            topic: asked.topic.trim(),
            body: asked.as === 'section' ? '' : asked.body.trim(),
            origin: 'written',
          },
        ])
        return id ?? null
      }
    }
  })

  /** a page nobody could read before: it has its lines now, and the clauses in them */
  const firstRead = Effect.fnUntraced(function* (
    tenantId: string,
    edition: EditionRow,
    page: PageRow,
    seen: readonly ReadLine[],
    said: string,
  ) {
    const { lines } = twiceRead(page.number, seen, [])
    const read = {
      ...page,
      lines,
      seen: { by: [{ model: 'read', prompt: COPY.id, said }], doubts: [] },
    }
    yield* keepPage(tenantId, edition.id, read)
    const order = new Map(
      (yield* pagesOf(tenantId, edition.id)).flatMap((one) =>
        one.lines.map(({ id }) => [id, one.number] as const),
      ),
    )
    const before = (yield* clausesIn(tenantId, edition.id)).findLast((clause) =>
      clause.lines.some((id) => (order.get(id) ?? Number.POSITIVE_INFINITY) < page.number),
    )
    const { clauses } = made([read])
    const position = before?.position ?? -1
    yield* shift(tenantId, edition.id, position, clauses.length)
    yield* addClauses(
      tenantId,
      edition.id,
      clauses.map((clause, at) => ({ ...clause, position: position + 1 + at })),
    )
  })

  return {
    settle: Effect.fn('Library.settle')((as, charterId, { doubtIds, settled }) =>
      onDraft(as, charterId, null, (edition, who) =>
        Effect.gen(function* () {
          const doubts = (yield* doubtsOf(as.tenantId, edition.id)).filter(({ id }) =>
            doubtIds.includes(id),
          )
          if (doubts.length < doubtIds.length) return yield* new CharterChanged()
          const clauses = yield* clausesIn(as.tenantId, edition.id)
          let placed = true
          for (const doubt of doubts) {
            const clause = clauses.find(({ lines }) => lines.includes(doubt.line))
            // a line that is in no clause has nobody to mislead
            if (clause === undefined) continue
            const now = (yield* clauseNow(as.tenantId, edition.id, clause.id)) ?? clause
            const was = doubt.settled ?? doubt.readings[0] ?? ''
            const body = putRight(now.body, { ...doubt, readings: [was] }, settled)
            if (body === null) placed = false
            else if (body !== now.body) {
              yield* write(as.tenantId, clause.id, { ...asRead(now), body }, who)
            }
          }
          yield* settleDoubt(
            as.tenantId,
            doubts.map(({ id }) => id),
            settled,
            who,
          )
          return { placed }
        }),
      ),
    ),

    confirm: Effect.fn('Library.confirm')((as, charterId, page, confirmed) =>
      onDraft(as, charterId, null, (edition, who) =>
        Effect.as(confirmPage(as.tenantId, edition.id, page, confirmed ? who : null), {}),
      ),
    ),

    readPage: Effect.fn('Library.readPage')(function* (as, charterId, number) {
      const edition = yield* withDb(
        transaction(Effect.map(holdDraft(as, charterId), (held) => held.edition)),
      )
      const [page] = yield* withDb(pagesOf(as.tenantId, edition.id, [number]))
      if (page === undefined) return yield* new CharterNotFound()
      const jpeg = yield* pictureOf(
        { storage, documents, secrets },
        { tenantId: as.tenantId, edition, page: number, side: 2_000 },
      )
      const asker = askingOf(llm, {
        tenantId: as.tenantId,
        subject: edition.id,
        waitedFor: true,
        // somebody else than whoever read it the first time
        spare: true,
      })
      const said =
        jpeg === null
          ? null
          : yield* withDb(
              asker
                .words({
                  step: 'read',
                  prompt: COPY,
                  text: COPY.text,
                  pictures: [{ of: `${edition.id}:${String(number)}`, jpeg }],
                  maxOutputTokens: 8_000,
                })
                .pipe(
                  Effect.catchTags({
                    Unasked: () => Effect.succeed(null),
                    TaskFailed: () => Effect.succeed(null),
                    TaskPostponed: () => Effect.succeed(null),
                  }),
                ),
            )
      if (said === null) return yield* new CharterRefused({ reason: 'no-model' })
      const again = linesIn(said)
      return yield* onDraft(as, charterId, null, (held) =>
        Effect.gen(function* () {
          if (page.lines.length === 0) {
            yield* firstRead(as.tenantId, held, page, again, said)
            return { doubts: 0 }
          }
          const { doubts, unclear } = twiceRead(
            number,
            page.lines.map(({ text, cells, place }) => ({
              text: cells ? cells.join(' | ') : text,
              place,
            })),
            again,
          )
          // where two of the three who read it by now say the same there is no doubt any more
          yield* dropOpenDoubts(as.tenantId, held.id, number)
          const settled = (yield* doubtsOf(as.tenantId, held.id)).filter(
            ({ page: on, settled: words }) => on === number && words !== null,
          )
          // and a place somebody has settled is not asked about once more
          const aside = aroundPages(held.dropped)
          const fresh = doubts.filter(
            ({ line, readings }) =>
              !aside.has(line) &&
              !settled.some((one) => one.line === line && readings.includes(one.settled!)),
          )
          yield* addDoubts(
            as.tenantId,
            held.id,
            seated(fresh).map((doubt) => ({ ...doubt, page: number })),
          )
          yield* markPage(as.tenantId, held.id, number, unclear)
          return { doubts: fresh.length }
        }),
      )
    }),

    describe: Effect.fn('Library.describe')((as, charterId, revision, input) =>
      onDraft(as, charterId, revision, (edition) =>
        Effect.as(
          changeEdition(as.tenantId, edition.id, {
            title: input.title.trim(),
            code: input.code?.trim() || null,
            issuer: input.issuer?.trim() || null,
            effectiveOn: input.effectiveOn,
            summary: input.summary?.trim() || null,
            // what somebody has looked over is nobody's proposal any more
            drafted: [],
          }),
          {},
        ),
      ),
    ),

    change: Effect.fn('Library.change')((as, charterId, revision, asked) =>
      onDraft(as, charterId, revision, (edition, who) =>
        Effect.map(act(as.tenantId, edition, who, asked), (clauseId) => ({ clauseId })),
      ),
    ),
  }
}

/** one of them as it is by now, after what was put right a moment ago */
const clauseNow = (tenantId: string, editionId: string, id: string) =>
  Effect.map(clausesIn(tenantId, editionId), (clauses) => clauses.find((one) => one.id === id))
