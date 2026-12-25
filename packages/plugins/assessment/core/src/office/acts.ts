import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { type BadRequest, cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { EVERY_FIELD, type FieldColumn } from '../claims-table/columns.ts'
import type { ActionAvailability } from '../entry/deps.ts'
import { identityPartsOf, type LinePart, lineOf } from '../entry/identity.ts'
import { type BatchNotFound, OfficeActNotFound } from '../errors.ts'
import type { ScoringRuntimeCatalog } from '../plugin.ts'
import { makeTableOf } from '../round-claims/asking.ts'
import { claimRowsOf, claimsPage } from '../round-claims/claims-db.ts'
import { dieQuery } from '../server/context.ts'
import {
  type OfficeActPerson,
  type OfficeActRow,
  officeActsAfter,
  officeActStands,
  peopleOfOfficeAct,
} from './acts-db.ts'
import type { OfficeAsking, OfficeDeps, OfficeScope } from './asking.ts'
import { recordFactsOf } from './facts-db.ts'
import type { OfficeActKind } from './kinds.ts'
import { officeStands } from './people-db.ts'

// What the office did in a round, one line for each time it did something.
//
// That it happened is the round's record, and everybody who may record there
// reads it, whoever did it. What it says is another matter: the words of a
// determination, the reason it was made and the name of a file name people as
// often as not, so they wait until the reader records on everybody in it.

export interface OfficeAct {
  readonly id: string
  readonly kind: OfficeActKind
  readonly at: number
  readonly byName: string | null
  readonly itemId: string
  readonly itemTitle: string
  readonly many: number
  /** how many of the records it made still stand */
  readonly left: number
  /** the reader records on everybody it was about, so that it is told in full */
  readonly whole: boolean
  /** what was recorded, in the fewest words that tell it */
  readonly name: readonly LinePart[]
  /** why it was recorded, taken back or made anew */
  readonly reason: string | null
  readonly filename: string | null
  /** one record alone: there is nothing to open but the record itself */
  readonly entryId: string | null
}

export interface OfficeActDetail extends OfficeAct {
  /** what was recorded for everybody alike, field by field; nothing where each had their own */
  readonly fields: readonly FieldColumn[]
  readonly cells: Readonly<Record<string, string>>
  readonly people: readonly OfficeActPerson[]
  /** how many of its people the reader records on */
  readonly reached: number
  readonly revoke: ActionAvailability
}

/** the acts a page tells of, and as many people of one as are listed under it */
const PAGE = 30
const LISTED = 60

const HIDDEN: ActionAvailability = { state: 'hidden', reason: null }

export interface OfficeActsMethods {
  readonly listOfficeActs: (
    tenantId: string,
    batchId: string,
    request: {
      readonly search?: string | undefined
      readonly cursor?: string | undefined
      readonly limit?: string | undefined
    },
    as: Principal,
  ) => Effect.Effect<
    { readonly items: readonly OfficeAct[]; readonly nextCursor: string | null },
    BatchNotFound | AccessDenied | BadRequest
  >
  readonly getOfficeAct: (
    tenantId: string,
    batchId: string,
    actId: string,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<
    OfficeActDetail,
    BatchNotFound | AccessDenied | OfficeActNotFound,
    ScoringRuntimeCatalog
  >
}

export const makeOfficeActs = (deps: OfficeDeps, { readerOf }: OfficeAsking): OfficeActsMethods => {
  const { withDb, recordGate } = deps
  const tableOf = makeTableOf(deps)
  const together = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    dieQuery(withDb(transaction(effect, { isolation: 'repeatable read', readOnly: true })))

  /** acts as they are told to this reader */
  const toldOf = Effect.fnUntraced(function* (scope: OfficeScope, acts: readonly OfficeActRow[]) {
    const stands = yield* officeActStands(scope, acts)
    const samples = acts.flatMap(({ sample }) => (sample === null ? [] : [sample]))
    const rows = yield* claimRowsOf(scope.tenantId, samples)
    const facts = yield* recordFactsOf(scope.tenantId, samples)
    return acts.map((act): OfficeAct & { readonly reached: number } => {
      const { left, reached } = stands.get(act.id) ?? { left: 0, reached: 0 }
      const whole = reached >= act.many
      const row = act.sample === null ? undefined : rows.get(act.sample)
      return {
        id: act.id,
        kind: act.kind,
        at: act.happenedAt,
        byName: act.byName,
        itemId: act.itemId,
        itemTitle: act.itemTitle,
        many: act.many,
        left,
        reached,
        whole,
        // a file says something else in every row
        name:
          !whole || row === undefined || act.kind === 'imported'
            ? []
            : lineOf(identityPartsOf(row)),
        reason: !whole
          ? null
          : act.kind === 'recorded'
            ? act.sample === null
              ? null
              : (facts.get(act.sample)?.basis ?? null)
            : act.reason,
        filename: whole ? act.filename : null,
        entryId: act.many === 1 && whole ? act.sample : null,
      }
    })
  })

  /** whether the reader could take back what is left of it: all of it goes, or none */
  const revokeOf = Effect.fnUntraced(function* (
    scope: OfficeScope,
    archived: boolean,
    act: OfficeAct,
    people: readonly string[],
    as: Principal,
  ) {
    if (archived || act.left === 0 || (act.kind !== 'recorded' && act.kind !== 'imported'))
      return HIDDEN
    if (!act.whole) return { state: 'blocked', reason: 'participant-out-of-scope' } as const
    const admits = yield* recordGate(as, scope.batchId, act.itemId).pipe(
      Effect.catchTag('ASSESSMENT_BATCH_NOT_FOUND', Effect.die),
    )
    for (const person of yield* officeStands(scope, act.itemId, people)) {
      if (person.userId === as.userId)
        return { state: 'blocked', reason: 'self-record-refused' } as const
      const decision = admits(person.participantId)
      if (!decision.allowed) return { state: 'blocked', reason: decision.reason } as const
    }
    return { state: 'available', reason: null } as const
  })

  return {
    listOfficeActs: Effect.fn('Assessment.listOfficeActs')(
      function* (tenantId, batchId, request, as) {
        const { scope } = yield* readerOf(tenantId, batchId, as)
        const search = request.search?.trim() ?? ''
        const fingerprint = `office-acts:${batchId}:${search}`
        const key = readQueryCursor(request.cursor, fingerprint, ['timestamp', 'uuid'])
        if (key === null) return yield* cursorUnusable()
        const limit = pageSize(request.limit, PAGE)
        return yield* together(
          Effect.gen(function* () {
            const found = yield* officeActsAfter(
              { ...scope, search },
              {
                limit: limit + 1,
                ...(key === undefined ? {} : { after: { at: key[0]!, id: key[1]! } }),
              },
            )
            const acts = found.slice(0, limit)
            const last = acts.at(-1)
            return {
              items: yield* toldOf(scope, acts),
              nextCursor:
                found.length > limit && last !== undefined
                  ? encodeQueryCursor(fingerprint, [last.at, last.id])
                  : null,
            }
          }),
        )
      },
    ),

    getOfficeAct: Effect.fn('Assessment.getOfficeAct')(
      function* (tenantId, batchId, actId, locale, as) {
        const { batch, scope } = yield* readerOf(tenantId, batchId, as)
        const [act] = yield* dieQuery(
          withDb(officeActsAfter({ ...scope, search: '' }, { only: actId, limit: 1 })),
        )
        if (act === undefined) return yield* new OfficeActNotFound()
        const { asked } = yield* tableOf(
          { ...scope, office: true },
          { itemId: act.itemId, columns: EVERY_FIELD },
          locale,
          // nothing is narrowed here, so nothing of it can be unusable
        ).pipe(Effect.catchTag('BAD_REQUEST', (error) => Effect.die(error)))
        return yield* together(
          Effect.gen(function* () {
            const [told] = yield* toldOf(scope, [act])
            const people = yield* peopleOfOfficeAct(scope, act, LISTED)
            const all =
              told!.left === 0 ? [] : yield* peopleOfOfficeAct(scope, act, Math.max(1, act.many))
            const said =
              !told!.whole || act.sample === null || act.kind === 'imported'
                ? undefined
                : (yield* claimsPage({
                    ...asked,
                    named: true,
                    only: [act.sample],
                    page: 1,
                    limit: 1,
                    focus: null,
                  })).rows[0]
            const {
              recorded: _,
              basis: __,
              worth: ___,
              state: ____,
              item: _____,
              ...cells
            } = said?.cells ?? {}
            return {
              ...told!,
              fields: said === undefined ? [] : asked.fields,
              cells,
              people,
              revoke: yield* revokeOf(
                scope,
                batch.status === 'archived',
                told!,
                all.filter(({ gone }) => !gone).map(({ participantId }) => participantId),
                as,
              ),
            }
          }),
        )
      },
    ),
  }
}
