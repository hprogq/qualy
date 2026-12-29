import { Effect } from 'effect'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { CharterChanged, CharterNotFound, CharterRefused } from '../errors.ts'
import type { LibraryContext } from './context.ts'
import {
  addClauses,
  changeClause,
  changeEdition,
  type ClauseRow,
  clausesIn,
  copyEdition,
  db,
  dropClauses,
  editionOf,
  type NewClause,
  nextNumber,
  pagesOf,
  placeClauses,
} from './db.ts'
import type { Dropped } from './shapes.ts'
import { settled } from './tree.ts'

// The text of an edition as somebody has it on the page, kept as a whole.
//
// Whoever puts a text right moves, joins and cuts its clauses as they like
// and may take every step of it back, so nothing is written down before they
// say so. What comes then is the text from its first clause to its last: one
// that is as it was by itself alone, every other one in its words. What was
// read in the file is kept beside what somebody made of it.

type Refusal = AccessDenied | CharterNotFound | CharterRefused | CharterChanged

/** a clause as the page has it */
export interface Written extends Pick<
  ClauseRow,
  'kind' | 'depth' | 'label' | 'topic' | 'topicDrafted' | 'body' | 'lines' | 'gap'
> {
  /** the one it is; null for one that was made on the page */
  readonly id: string | null
  /** a model drafted it out of the lines it names, and somebody took it */
  readonly drafted?: boolean | undefined
}

export interface Text {
  /** every clause in its order: one that nobody touched by its id */
  readonly clauses: readonly (Written | { readonly id: string })[]
  readonly dropped: readonly Dropped[]
  /** points a model made of it are in it: what it proposed is done with */
  readonly arranged?: boolean | undefined
}

/** which state of a charter somebody has on the page, handed back as it is saved */
export interface Stand {
  readonly editionId: string
  readonly revision: number
}

export interface WritingMethods {
  /**
   * What is on the page from now on. On the edition in force it begins the
   * next one, which nobody goes by before it is published. The ids are those
   * its clauses have from then on, in their order.
   */
  readonly save: (
    as: Principal,
    charterId: string,
    stand: Stand,
    text: Text,
  ) => Effect.Effect<Stand & { readonly ids: readonly string[] }, Refusal>
  /** a charter of its own out of an edition, with the text as it is on the page where that is another */
  readonly copy: (
    as: Principal,
    charterId: string,
    input: {
      readonly editionId: string
      readonly title: string
      readonly orgNodeId: string
      readonly text: Text | null
    },
  ) => Effect.Effect<{ readonly charterId: string; readonly editionId: string }, Refusal>
}

const isWritten = (clause: Written | { readonly id: string }): clause is Written => 'kind' in clause

export const makeWriting = ({ withDb, by, access, holdDraft }: LibraryContext): WritingMethods => {
  /** the text as it is to be, or null where it speaks of clauses there are none of */
  const wanted = (text: Text, there: readonly ClauseRow[], lines: ReadonlySet<string>) => {
    const known = new Map(there.map((clause) => [clause.id, clause]))
    const met = new Set<string>()
    const all: (Omit<ClauseRow, 'id'> & { readonly id: string | null })[] = []
    for (const one of text.clauses) {
      const was = one.id === null ? null : known.get(one.id)
      if (was === undefined || (one.id !== null && met.has(one.id))) return null
      if (one.id !== null) met.add(one.id)
      if (!isWritten(one)) {
        all.push({ ...was!, position: all.length })
        continue
      }
      const { drafted: _, ...said } = one
      const own = {
        ...said,
        label: one.label.trim(),
        topic: one.topic.trim(),
        body: one.kind === 'section' ? '' : one.body.trim(),
        lines: one.lines.filter((id) => lines.has(id)),
        position: all.length,
      }
      if (was === null) {
        all.push({
          ...own,
          key: '',
          path: '',
          seat: null,
          whole: '',
          above: '',
          readBody: null,
          readLabel: null,
          origin: one.drafted === true ? 'drafted' : own.lines.length > 0 ? 'file' : 'written',
          sources: null,
        })
        continue
      }
      const changed = was.body !== own.body || was.label !== own.label
      all.push({
        ...was,
        ...own,
        // what was read there first stays beside whatever is made of it
        readBody: changed ? (was.readBody ?? was.body) : was.readBody,
        readLabel: changed ? (was.readLabel ?? was.label) : was.readLabel,
      })
    }
    return settled(all)
  }

  const linesOf = (tenantId: string, editionId: string) =>
    Effect.map(
      pagesOf(tenantId, editionId),
      (pages) => new Set(pages.flatMap(({ lines }) => lines.map(({ id }) => id))),
    )

  /** writes a text over the one an edition has */
  const put = Effect.fnUntraced(function* (
    tenantId: string,
    editionId: string,
    text: Text,
    who: { readonly at: Date; readonly userId: string },
  ) {
    const there = yield* clausesIn(tenantId, editionId)
    const next = wanted(text, there, yield* linesOf(tenantId, editionId))
    if (next === null) return yield* new CharterChanged()
    const was = new Map(there.map((clause) => [clause.id, clause]))
    const kept = next.filter((one): one is ClauseRow => one.id !== null)
    const staying = new Set(kept.map(({ id }) => id))
    yield* dropClauses(
      tenantId,
      editionId,
      there.flatMap(({ id }) => (staying.has(id) ? [] : [id])),
    )
    yield* placeClauses(
      tenantId,
      editionId,
      kept.filter((one) => {
        const before = was.get(one.id)!
        return (
          before.position !== one.position || before.depth !== one.depth || before.kind !== one.kind
        )
      }),
    )
    for (const one of kept) {
      const before = was.get(one.id)!
      const same =
        before.label === one.label &&
        before.topic === one.topic &&
        before.topicDrafted === one.topicDrafted &&
        before.body === one.body &&
        before.gap === one.gap &&
        before.lines.join() === one.lines.join()
      if (same) continue
      yield* changeClause(
        tenantId,
        one.id,
        {
          label: one.label,
          topic: one.topic,
          topicDrafted: one.topicDrafted,
          body: one.body,
          readBody: one.readBody,
          readLabel: one.readLabel,
          gap: one.gap,
          lines: one.lines,
        },
        who,
      )
    }
    const made = yield* addClauses(
      tenantId,
      editionId,
      next
        .filter(({ id }) => id === null)
        .map(({ id: _, key: __, ...clause }): NewClause => clause),
    )
    let at = 0
    return next.map(({ id }) => id ?? made[at++]!)
  })

  /** the clauses of one edition as they are found in a copy of it */
  const copied = (text: Text, there: readonly ClauseRow[], ids: readonly string[]): Text => {
    const mine = new Map(there.map(({ id }, at) => [id, ids[at]!]))
    return {
      ...text,
      // one that is not of that edition is found missing where it is written
      clauses: text.clauses.map((clause) => ({
        ...clause,
        id: clause.id === null ? null : (mine.get(clause.id) ?? clause.id),
      })) as Text['clauses'],
    }
  }

  return {
    save: Effect.fn('Library.save')((as, charterId, stand, given) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            const charter = yield* access.hold(as, charterId)
            const who = yield* by(as)
            let editionId = charter.draftEditionId
            let text = given
            if (editionId === null) {
              const current =
                charter.currentEditionId === null
                  ? null
                  : yield* editionOf(tenantId, charter.currentEditionId, true)
              if (current === null) return yield* new CharterRefused({ reason: 'not-published' })
              if (current.id !== stand.editionId || current.revision !== stand.revision) {
                return yield* new CharterChanged()
              }
              const number = yield* nextNumber(tenantId, charterId)
              editionId = yield* copyEdition(tenantId, current.id, { charterId, number }, who)
              const there = yield* clausesIn(tenantId, current.id)
              text = copied(given, there, yield* addClauses(tenantId, editionId, there))
              yield* db.query((k) =>
                k
                  .updateTable('Charter')
                  .set({ draftEditionId: editionId, updatedAt: who.at })
                  .where('tenantId', '=', tenantId)
                  .where('id', '=', charterId)
                  .execute(),
              )
            } else {
              const { edition } = yield* holdDraft(as, charterId)
              if (edition.id !== stand.editionId || edition.revision !== stand.revision) {
                return yield* new CharterChanged()
              }
            }
            const ids = yield* put(tenantId, editionId, text, who)
            const done = { tidying: 'done', drafts: null } as const
            const revision = yield* changeEdition(
              tenantId,
              editionId,
              { dropped: text.dropped, ...(text.arranged === true ? done : {}) },
              who,
            )
            // what was proposed for the edition in force went into this one
            if (text.arranged === true && editionId !== stand.editionId) {
              yield* changeEdition(tenantId, stand.editionId, done)
            }
            return { editionId, revision, ids }
          }),
        ),
      ),
    ),

    copy: Effect.fn('Library.copy')((as, charterId, { editionId, title, orgNodeId, text }) =>
      withDb(
        transaction(
          Effect.gen(function* () {
            const { tenantId } = as
            yield* access.holdTenant(tenantId)
            yield* access.requireAt(as, orgNodeId)
            yield* access.hold(as, charterId)
            const from = yield* editionOf(tenantId, editionId)
            if (from === null || from.charterId !== charterId) return yield* new CharterNotFound()
            if (!['proofreading', 'published', 'replaced'].includes(from.state)) {
              return yield* new CharterNotFound()
            }
            const who = yield* by(as)
            const { id } = yield* db.query((k) =>
              k
                .insertInto('Charter')
                .values({
                  tenantId,
                  orgNodeId,
                  createdAt: who.at,
                  createdBy: who.userId,
                  updatedAt: who.at,
                })
                .returning('id')
                .executeTakeFirstOrThrow(),
            )
            const own = yield* copyEdition(
              tenantId,
              editionId,
              { charterId: id, number: 1, title },
              who,
            )
            // the same clauses in both, for either to be found by the other later on
            const there = yield* clausesIn(tenantId, editionId)
            const ids = yield* addClauses(tenantId, own, there)
            if (text !== null) {
              yield* put(tenantId, own, copied(text, there, ids), who)
              yield* changeEdition(tenantId, own, { dropped: text.dropped })
            }
            yield* db.query((k) =>
              k
                .updateTable('Charter')
                .set({ draftEditionId: own })
                .where('tenantId', '=', tenantId)
                .where('id', '=', id)
                .execute(),
            )
            return { charterId: id, editionId: own }
          }),
        ),
      ),
    ),
  }
}
