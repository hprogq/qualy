import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { ExportTooLarge } from '@qualy/plugin-assessment/errors'
import { identityPartsOf } from '@qualy/plugin-assessment/identity'
import {
  chunksOf,
  column,
  type ExportColumn,
  filesAtOnce,
  momentsIn,
  tooLarge,
  writeSheet,
} from '@qualy/plugin-assessment/sheets'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { makeWorkbook } from '@qualy/spreadsheet'
import { type MessageRef, render, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { PublicationExported } from '../actions.ts'
import { amountOf } from '../amounts.ts'
import { WHOLE } from '../audience.ts'
import type { FrozenAccount } from '../content.ts'
import type { PublicationNotFound } from '../errors.ts'
import { itemsInOrder, mainGroups, tiesIn } from '../paper.ts'
import type { Person } from '../sheet.ts'
import type { Services } from './common.ts'
import { claimsOf, itemAmountsOf, viewsOf } from './db.ts'
import { chosenPeople, tableLevels } from './reading.ts'

// The results of a publication as a workbook: everybody, or the people of a
// unit, or those who have not seen theirs, with as much beside their names as
// was asked for. The figures are the copy's, the same as people were shown.
//
// That a copy of them left the system is in the trail (§18); who was in it is
// not.

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

export interface ExportRequest {
  readonly unitId: string | null
  /** only those who have not seen theirs */
  readonly unseen: boolean
  readonly ranks: boolean
  readonly numbers: boolean
  readonly units: boolean
  readonly groups: boolean
  readonly items: boolean
  readonly claims: boolean
  readonly seen: boolean
  /** a sheet for each unit of this kind; null for one of everybody */
  readonly split: string | null
}

export interface Exporting {
  readonly write: (
    tenantId: string,
    id: string,
    request: ExportRequest,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<Uint8Array, PublicationNotFound | AccessDenied | ExportTooLarge>
}

const CLAIM_WORD: Readonly<Record<string, MessageRef>> = {
  approved: m.claim_passed,
  rejected: m.claim_refused,
  in_review: m.claim_reviewing,
  needs_revision: m.claim_returned,
  draft: m.claim_draft,
  voided: m.claim_gone,
}

export const exportingOf = ({
  withDb,
  history,
  audit,
  numberWord,
  requirePublisher,
  find,
  standings,
  sheetFor,
}: Services): Exporting => ({
  write: Effect.fn('Publications.export')(function* (tenantId, id, request, locale, as) {
    const publication = yield* find(tenantId, id)
    yield* requirePublisher(tenantId, publication.batchId, as)
    const { round, audience } = publication
    const { round: frame, of } = yield* standings(tenantId, publication.batchId)
    const shown = of(id).state === 'open' || of(id).state === 'ended'
    const say = (ref: MessageRef) => render(text(ref), { locale })
    const moment = momentsIn(frame.timezone)
    const called = yield* numberWord(tenantId, locale)

    return yield* filesAtOnce.withPermits(1)(
      Effect.gen(function* () {
        const sheet = yield* sheetFor(tenantId, publication)
        const views = shown ? yield* withDb(viewsOf(tenantId, id)) : null
        const ties = tiesIn(round, audience)
        const { people } = chosenPeople(
          { sheet, before: null, views, ties },
          {
            ...(request.unitId === null ? {} : { unitId: request.unitId }),
            unseen: request.unseen,
            sort: 'rank',
          },
        )
        yield* tooLarge(people.length)

        type Row = Person & {
          readonly at: number
          readonly items: Readonly<Record<string, string>>
        }
        const one = column<Row>
        const kindOf = (level: string) =>
          round.unitTypes.find(({ id: kind }) => kind === level)?.name ?? say(m.level_everybody)
        const levels = tableLevels(sheet, audience.ranks)
        const placed = levels.map((level) => ({
          level,
          places: sheet.places(level, ties),
          name: render(text(m.export_place, { kind: kindOf(level) }), { locale }),
        }))
        const unitIn = (at: number, level: string) => {
          const unit = sheet.standsIn(at, level)
          return unit == null ? null : sheet.units[unit]!.name
        }
        const who: readonly ExportColumn<Row>[] = [
          ...(request.numbers ? [one(called, 'text', 16, ({ number }) => number)] : []),
          one(say(m.export_name), 'text', 12, ({ name }) => name),
        ]
        const columns: readonly ExportColumn<Row>[] = [
          ...(request.ranks
            ? placed.map(({ name, places }) =>
                one(name, 'number', 8, ({ at }) => places[at]! || null),
              )
            : []),
          ...who,
          ...(request.units
            ? sheet.levels
                .filter(({ id: level }) => level !== WHOLE)
                .map(({ id: level }) =>
                  one(kindOf(level), 'text', 20, ({ at }) => unitIn(at, level)),
                )
            : []),
          ...(request.groups
            ? mainGroups(round.groups).map(({ name }, part) =>
                one(name, 'amount', 10, ({ parts }) => amountOf(parts[part] ?? 0)),
              )
            : []),
          ...(request.items
            ? itemsInOrder(round.groups, round.items)
                .filter(({ status }) => status === 'active')
                .map(({ id: itemId, title }) =>
                  one(title, 'amount', 10, ({ items }) => items[itemId] ?? null),
                )
            : []),
          one(say(m.export_total), 'amount', 10, ({ total }) => amountOf(total)),
          ...(request.seen && views !== null
            ? [
                one(say(m.export_seen), 'moment', 18, ({ participantId }) =>
                  moment(views.get(participantId) ?? null),
                ),
              ]
            : []),
        ]
        const read = Effect.fnUntraced(function* (some: readonly number[]) {
          const amounts = request.items
            ? yield* withDb(
                itemAmountsOf(
                  tenantId,
                  id,
                  some.map((at) => sheet.people[at]!.id),
                ),
              )
            : null
          return some.map((at): Row => {
            const person = sheet.people[at]!
            return { ...person, at, items: amounts?.get(person.id) ?? {} }
          })
        })

        const book = makeWorkbook()
        const split = request.split
        if (split === null || people.length === 0) {
          yield* writeSheet(book, publication.name, columns, people, read)
        } else {
          const units = new Map<number | null, number[]>()
          for (const at of people) {
            const unit = sheet.standsIn(at, split) ?? null
            const others = units.get(unit)
            if (others === undefined) units.set(unit, [at])
            else others.push(at)
          }
          const named = [...units].map(([unit, theirs]) => ({
            name: unit === null ? say(m.export_noUnit) : sheet.units[unit]!.name,
            theirs,
          }))
          for (const { name, theirs } of named.sort((a, b) =>
            a.name.localeCompare(b.name, 'zh-CN', { numeric: true }),
          )) {
            yield* writeSheet(book, name, columns, theirs, read)
          }
        }

        if (request.claims) {
          type Claim = FrozenAccount['claims'][number] & {
            readonly person: Row
            readonly said: string
          }
          const items = new Map(round.items.map((item) => [item.id, item]))
          const asked = (yield* history.versions(tenantId, {
            items: round.items.map(({ revisionId }) => revisionId),
            claims: [],
          })).items
          const told = column<Claim>
          const claimColumns: readonly ExportColumn<Claim>[] = [
            ...who.map(({ value, ...header }) => ({
              ...header,
              value: ({ person }: Claim) => value(person),
            })),
            told(say(m.export_item), 'text', 24, ({ itemId }) => items.get(itemId)?.title ?? null),
            told(say(m.export_claim), 'text', 30, ({ said }) => said),
            told(say(m.export_state), 'text', 10, ({ status }) => {
              const word = CLAIM_WORD[status]
              return word === undefined ? status : say(word)
            }),
            told(say(m.export_points), 'amount', 10, ({ worth }) => worth),
            told(say(m.export_decided), 'moment', 18, ({ decidedAt }) => moment(decidedAt)),
          ]
          const sheetOfClaims = book.sheet(say(m.export_claims), claimColumns)
          for (const some of chunksOf(people)) {
            const rows = yield* read(some)
            const claims = yield* withDb(
              claimsOf(
                tenantId,
                id,
                rows.map((row) => row.id),
              ),
            )
            const { claims: versions } = yield* history.versions(tenantId, {
              items: [],
              claims: [...claims.values()].flatMap((theirs) =>
                theirs.flatMap(({ revisionId }) => (revisionId === null ? [] : [revisionId])),
              ),
            })
            for (const person of rows) {
              for (const claim of claims.get(person.id) ?? []) {
                const question = asked.get(items.get(claim.itemId)?.revisionId ?? '')
                const said = identityPartsOf({
                  formConfig: question?.formConfig,
                  displayConfig: question?.displayConfig,
                  payload: versions.get(claim.revisionId ?? '')?.payload,
                })
                  .map(({ label, value }) => (label === null ? value : `${label} ${value}`))
                  .join('  ')
                const row = { ...claim, person, said }
                sheetOfClaims.row(claimColumns.map(({ value }) => value(row)))
              }
            }
            yield* Effect.promise(() => book.pause())
          }
          sheetOfClaims.close()
        }
        const bytes = yield* Effect.promise(() => book.finish())
        yield* audit.record(PublicationExported, {
          tenantId,
          actor: { kind: 'user', userId: as.userId },
          target: { id, label: publication.name },
          details: {
            batchId: publication.batchId,
            people: people.length,
            items: request.items,
            claims: request.claims,
            seen: request.seen && views !== null,
          },
        })
        return bytes
      }),
    )
  }),
})
