import { Effect } from 'effect'
import { HttpServerResponse } from 'effect/http'
import { HttpApiBuilder } from 'effect/http-api'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { Api } from '@qualy/api-kit/local'
import { cursorUnusable, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { requestLocale } from '@qualy/api-kit/locale'
import { CurrentUser } from '@qualy/auth-contract/session'
import type { StageWindow } from '@qualy/plugin-assessment/plugin'
import { amountOf } from '../amounts.ts'
import { publicationApiGroup } from '../api.ts'
import type { FrozenRound } from '../content.ts'
import { PublicationRefused } from '../errors.ts'
import { groupsAround, groupsInOrder, itemsInOrder } from '../paper.ts'
import { type Standing, timingFrom, type TimingSaid, timingSaid } from '../standing.ts'
import type { PublicationRow } from './db.ts'
import { Publications } from './publications.ts'
import type { AccountRead, PublicationDetail } from './reading.ts'
import type { PublicationSeen, Reader } from './showing.ts'

/** how many people an answer to a check names; it says how many there are */
const MOST_NAMED = 100

const said = (at: number) => new Date(at).toISOString()
const saidOrNull = (at: number | null) => (at === null ? null : said(at))
const amountOrNull = (cents: number | null) => (cents === null ? null : amountOf(cents))

const stageDto = ({ id, name, startsAt, endsAt, appeals }: StageWindow) => ({
  id,
  name,
  startsAt: saidOrNull(startsAt),
  endsAt: saidOrNull(endsAt),
  appeals,
})

const summaryDto = (publication: PublicationRow, standing: Standing) => ({
  id: publication.id,
  name: publication.name,
  state: standing.state,
  asOf: said(publication.asOf),
  people: publication.people,
  opensAt: saidOrNull(standing.opensAt),
  closesAt: saidOrNull(standing.closesAt),
  closedBy: standing.closedBy,
  timing: timingSaid(publication.timing),
  stage: standing.stage === null ? null : stageDto(standing.stage),
  audience: publication.audience,
  confirmedAt: saidOrNull(publication.confirmedAt),
})

/** what units of a kind are called; null for everybody */
const kindIn = ({ unitTypes }: Pick<FrozenRound, 'unitTypes'>, level: string) =>
  unitTypes.find(({ id }) => id === level)?.name ?? null

const detailDto = ({
  publication,
  standing,
  names,
  appeals,
  replaces,
  previous,
  timezone,
  levels,
  seen,
}: PublicationDetail) => {
  const { round } = publication
  const groups = new Map(round.groups.map((group) => [group.id, group.name]))
  return {
    ...summaryDto(publication, standing),
    notes: publication.notes,
    revision: publication.revision,
    contentHash: publication.contentHash,
    madeAt: said(publication.madeAt),
    madeBy: names.get(publication.madeBy) ?? null,
    confirmedBy:
      publication.confirmedBy === null ? null : (names.get(publication.confirmedBy) ?? null),
    endReason: publication.endReason,
    timezone,
    groups: groupsInOrder(round.groups).map((group) => ({
      id: group.id,
      name: group.name,
      inside: groupsAround(round.groups, group).map(({ name }) => name),
    })),
    items: itemsInOrder(round.groups, round.items)
      .filter(({ status }) => status === 'active')
      .map(({ id, title, groupId, channels }) => ({
        id,
        title,
        groupId,
        group: groups.get(groupId) ?? null,
        channels,
      })),
    levels: levels.map(({ id, units, least, most, same }) => ({
      id,
      name: kindIn(round, id),
      units: Math.max(1, units.length),
      least,
      most,
      same: same.flatMap((level) => kindIn(round, level) ?? []),
    })),
    appeals,
    replaces,
    previous,
    seen,
  }
}

const ledgerDto = ({ account, round, versions }: AccountRead) => ({
  account: account.account,
  items: round.items.map((item) => ({
    id: item.id,
    title: item.title,
    itemType: item.type,
    status: item.status,
    scoreGroupId: item.groupId,
    sortOrder: item.order,
    currentRevision: {
      id: item.revisionId,
      entryChannels: item.channels,
      formConfig: null,
      displayConfig: null,
      scoringConfig: null,
      ...versions.items.get(item.revisionId),
    },
  })),
  claims: account.claims.map((claim) => {
    const version = claim.revisionId === null ? undefined : versions.claims.get(claim.revisionId)
    return {
      id: claim.entryId,
      itemId: claim.itemId,
      source: claim.source,
      status: claim.status,
      createdAt: said(claim.filedAt),
      currentRevision:
        version === undefined
          ? null
          : {
              id: claim.revisionId!,
              payload: version.payload,
              createdAt: said(version.createdAt),
            },
      recognition:
        claim.recognitionId === null || claim.decidedAt === null
          ? null
          : {
              id: claim.recognitionId,
              createdAt: said(claim.decidedAt),
              values: claim.recognition ?? {},
            },
      worth: claim.worth,
    }
  }),
})

const seenDto = ({
  publication,
  standing,
  timezone,
  appeals,
  seenAt,
  listOver,
  list,
  mine,
}: PublicationSeen) => ({
  id: publication.id,
  batchId: publication.batchId,
  name: publication.name,
  notes: publication.notes,
  state: standing.state,
  timezone,
  asOf: said(publication.asOf),
  opensAt: saidOrNull(standing.opensAt),
  closesAt: saidOrNull(standing.closesAt),
  closedBy: standing.closedBy,
  endReason: publication.endReason,
  people: publication.people,
  appeals: { open: appeals.open, until: saidOrNull(appeals.until) },
  seenAt: saidOrNull(seenAt),
  list: list === null ? null : { ...list, within: list.within?.name ?? null },
  listOver,
  mine:
    mine === null
      ? null
      : {
          displayName: mine.account.displayName,
          businessNo: mine.account.businessNo,
          units: mine.account.units.map(({ id, name }) => ({ id, name })),
          places: mine.places.map((place) => ({
            ...place,
            kind: kindIn(publication.round, place.level),
          })),
          previous:
            mine.previous === null
              ? null
              : {
                  name: mine.previous.name,
                  total: mine.previous.total,
                  moves: mine.previous.moves,
                },
          ...ledgerDto(mine),
          since: mine.since,
        },
})

/** as many rows of what there is to look over as one page of it holds */
const CHECKED = 20

const OWN: Reader = { kind: 'own' }

/** a reader of their own hands over no settings that could be refused */
const asIs = <A, E, R>(read: Effect.Effect<A, E | PublicationRefused, R>) =>
  Effect.catchIf(
    read,
    (error): error is Extract<E | PublicationRefused, PublicationRefused> =>
      error instanceof PublicationRefused,
    (refused) => Effect.die(refused),
  )

/** a page of events goes on after the last one read */
const eventsOf = (id: string) => `assessment-publication-events:${id}`

/** a publication as whoever changed it reads it back */
const readBack = Effect.fnUntraced(function* (id: string) {
  const { reading } = yield* Publications
  const principal = yield* CurrentUser
  return { publication: detailDto(yield* reading.detail(principal.tenantId, id, principal)) }
})

const local = Api.local(publicationApiGroup)

export const publicationApiHandlers = HttpApiBuilder.group(
  local,
  'assessmentPublication',
  (handlers) =>
    handlers.handleAll({
      listPublications: Effect.fn('assessmentPublication.list.handler')(function* ({
        params,
        query,
      }) {
        const { reading } = yield* Publications
        const principal = yield* CurrentUser
        const { items, from, stages, ...page } = yield* reading.list(
          principal.tenantId,
          params.batchId,
          { page: pageNumber(query.page), limit: pageSize(query.limit, DEFAULT_PAGE_SIZE) },
          principal,
        )
        return {
          ...page,
          from: saidOrNull(from),
          stages: stages.map(stageDto),
          items: items.map(({ publication, standing }) => summaryDto(publication, standing)),
        }
      }),

      listFollowing: Effect.fn('assessmentPublication.following.handler')(function* ({ params }) {
        const { reading } = yield* Publications
        const principal = yield* CurrentUser
        const items = yield* reading.following(principal.tenantId, params.batchId, principal)
        return {
          items: items.map(({ publication, standing, stageId }) => ({
            id: publication.id,
            name: publication.name,
            state: standing.state,
            stageId,
          })),
        }
      }),

      makePublication: Effect.fn('assessmentPublication.make.handler')(function* ({
        params,
        payload,
      }) {
        const { making } = yield* Publications
        const principal = yield* CurrentUser
        const id = yield* making.make(
          principal.tenantId,
          params.batchId,
          {
            name: payload.name,
            asOf: payload.asOf === null ? null : Date.parse(payload.asOf),
            like: payload.like,
          },
          principal,
        )
        return yield* Effect.catchTag(readBack(id), 'ASSESSMENT_PUBLICATION_NOT_FOUND', Effect.die)
      }),

      getPublication: Effect.fn('assessmentPublication.get.handler')(function* ({ params }) {
        const { reading } = yield* Publications
        const principal = yield* CurrentUser
        const detail = yield* reading.detail(principal.tenantId, params.publicationId, principal)
        return { publication: detailDto(detail), stages: detail.stages.map(stageDto) }
      }),

      remakePublication: Effect.fn('assessmentPublication.remake.handler')(function* ({
        params,
        payload,
      }) {
        const { making } = yield* Publications
        const principal = yield* CurrentUser
        yield* making.remake(
          principal.tenantId,
          params.publicationId,
          {
            asOf: payload.asOf === null ? null : Date.parse(payload.asOf),
            contentHash: payload.contentHash,
          },
          principal,
        )
        return yield* readBack(params.publicationId)
      }),

      changePublication: Effect.fn('assessmentPublication.change.handler')(function* ({
        params,
        payload: { revision, timing, ...change },
      }) {
        const { deciding } = yield* Publications
        const principal = yield* CurrentUser
        yield* deciding.change(
          principal.tenantId,
          params.publicationId,
          revision,
          { ...change, ...(timing === undefined ? {} : { timing: timingFrom(timing) }) },
          principal,
        )
        return yield* readBack(params.publicationId)
      }),

      confirmPublication: Effect.fn('assessmentPublication.confirm.handler')(function* ({
        params,
        payload,
      }) {
        const { making } = yield* Publications
        const principal = yield* CurrentUser
        yield* making.confirm(principal.tenantId, params.publicationId, payload, principal)
        return yield* readBack(params.publicationId)
      }),

      withdrawPublication: Effect.fn('assessmentPublication.withdraw.handler')(function* ({
        params,
      }) {
        const { deciding } = yield* Publications
        const principal = yield* CurrentUser
        yield* deciding.withdraw(principal.tenantId, params.publicationId, principal)
        return yield* readBack(params.publicationId)
      }),

      endPublication: Effect.fn('assessmentPublication.end.handler')(function* ({
        params,
        payload,
      }) {
        const { deciding } = yield* Publications
        const principal = yield* CurrentUser
        yield* deciding.end(principal.tenantId, params.publicationId, payload.reason, principal)
        return yield* readBack(params.publicationId)
      }),

      deletePublication: Effect.fn('assessmentPublication.delete.handler')(function* ({ params }) {
        const { deciding } = yield* Publications
        const principal = yield* CurrentUser
        yield* deciding.remove(principal.tenantId, params.publicationId, principal)
        return { ok: true as const }
      }),

      checkPublication: Effect.fn('assessmentPublication.check.handler')(function* ({ params }) {
        const { making } = yield* Publications
        const principal = yield* CurrentUser
        const { differences, ...checked } = yield* making.check(
          principal.tenantId,
          params.publicationId,
          principal,
        )
        return {
          ...checked,
          differences: differences.length,
          people: differences.slice(0, MOST_NAMED),
        }
      }),

      getMoments: Effect.fn('assessmentPublication.moments.handler')(function* ({ params }) {
        const { choosing } = yield* Publications
        const principal = yield* CurrentUser
        const span = yield* choosing.span(principal.tenantId, params.batchId, principal)
        return {
          span:
            span === null
              ? null
              : {
                  from: said(span.from),
                  to: said(span.to),
                  timezone: span.timezone,
                  stages: span.stages.map(stageDto),
                  steps: span.steps.map(({ at, reviewing }) => ({ at: said(at), reviewing })),
                },
        }
      }),

      getMomentCounts: Effect.fn('assessmentPublication.momentCounts.handler')(function* ({
        params,
        query,
      }) {
        const { choosing } = yield* Publications
        const principal = yield* CurrentUser
        return yield* choosing.counts(
          principal.tenantId,
          params.batchId,
          query.at === undefined ? null : Date.parse(query.at),
          principal,
        )
      }),

      getMomentMoves: Effect.fn('assessmentPublication.momentMoves.handler')(function* ({
        params,
        query,
      }) {
        const { choosing } = yield* Publications
        const principal = yield* CurrentUser
        return {
          people: yield* choosing.moved(
            principal.tenantId,
            params.batchId,
            Date.parse(query.at),
            principal,
          ),
        }
      }),

      listPublicationUnits: Effect.fn('assessmentPublication.units.handler')(function* ({
        params,
        query,
      }) {
        const { reading } = yield* Publications
        const principal = yield* CurrentUser
        const { units, ...found } = yield* reading.units(
          principal.tenantId,
          params.publicationId,
          query.q,
          principal,
        )
        return { ...found, units: units.map((unit) => ({ ...unit, mean: amountOf(unit.mean) })) }
      }),

      getPublicationResults: Effect.fn('assessmentPublication.results.handler')(function* ({
        params,
        query,
      }) {
        const { reading } = yield* Publications
        const principal = yield* CurrentUser
        const { round, unit, holds, rows, ...found } = yield* reading.lies(
          principal.tenantId,
          params.publicationId,
          query.unitId,
          principal,
        )
        return {
          ...found,
          unit:
            unit === null
              ? null
              : { id: unit.id, name: unit.name, kind: kindIn(round, unit.level) },
          holds: holds.flatMap(({ level, units }) => {
            const kind = kindIn(round, level)
            return kind === null ? [] : [{ kind, units }]
          }),
          rows: rows.map(({ id, name, bins, at, beside, ...lie }) => ({
            id,
            name,
            bins,
            at,
            beside,
            mean: amountOf(lie.mean),
            median: amountOf(lie.median),
            deviation: amountOf(lie.deviation),
            lowest: amountOf(lie.lowest),
            highest: amountOf(lie.highest),
          })),
        }
      }),

      listPublicationAccounts: Effect.fn('assessmentPublication.accounts.handler')(function* ({
        params,
        query,
      }) {
        const { reading } = yield* Publications
        const principal = yield* CurrentUser
        const { round, levels, items, ...page } = yield* reading.accounts(
          principal.tenantId,
          params.publicationId,
          {
            page: pageNumber(query.page),
            limit: pageSize(query.limit, DEFAULT_PAGE_SIZE),
            sort: query.sort,
            q: query.q,
            unitId: query.unitId,
            moved: query.only === 'moved',
            unseen: query.only === 'unseen',
          },
          principal,
        )
        return {
          ...page,
          levels: levels.map((id) => ({ id, name: kindIn(round, id) })),
          items: items.map(({ total, parts, change, seenAt, ...row }) => ({
            ...row,
            total: amountOf(total),
            groups: parts.map(amountOf),
            change: amountOrNull(change),
            seenAt: saidOrNull(seenAt),
          })),
        }
      }),

      getPublicationAppeals: Effect.fn('assessmentPublication.appeals.handler')(function* ({
        params,
      }) {
        const { reading } = yield* Publications
        const principal = yield* CurrentUser
        return {
          appeals: yield* reading.contested(
            principal.tenantId,
            params.publicationId,
            params.participantId,
            principal,
          ),
        }
      }),

      getPublicationChecks: Effect.fn('assessmentPublication.checks.handler')(function* ({
        params,
      }) {
        const { checking } = yield* Publications
        const principal = yield* CurrentUser
        const { checked, ...found } = yield* checking.checks(
          principal.tenantId,
          params.publicationId,
          principal,
        )
        return {
          ...found,
          checked: checked === null ? null : { at: said(checked.at), fine: checked.fine },
        }
      }),

      getPublicationSince: Effect.fn('assessmentPublication.since.handler')(function* ({ params }) {
        const { checking } = yield* Publications
        const principal = yield* CurrentUser
        const { at, ...found } = yield* checking.since(
          principal.tenantId,
          params.publicationId,
          principal,
        )
        return { ...found, at: said(at) }
      }),

      listPublicationUncounted: Effect.fn('assessmentPublication.uncounted.handler')(function* ({
        params,
        query,
      }) {
        const { checking } = yield* Publications
        const principal = yield* CurrentUser
        const { items, ...page } = yield* checking.uncounted(
          principal.tenantId,
          params.publicationId,
          { page: pageNumber(query.page), limit: pageSize(query.limit, CHECKED) },
          principal,
        )
        return {
          ...page,
          items: items.map(({ entryId, displayName, unit, itemTitle, status, savedAt }) => ({
            entryId,
            displayName,
            unit,
            itemTitle,
            status,
            savedAt: saidOrNull(savedAt),
          })),
        }
      }),

      listPublicationTies: Effect.fn('assessmentPublication.ties.handler')(function* ({
        params,
        query,
      }) {
        const { checking } = yield* Publications
        const principal = yield* CurrentUser
        const { items, ...page } = yield* checking.ties(
          principal.tenantId,
          params.publicationId,
          { page: pageNumber(query.page), limit: pageSize(query.limit, CHECKED) },
          principal,
        )
        return { ...page, items: items.map((tie) => ({ ...tie, total: amountOf(tie.total) })) }
      }),

      listPublicationDifferences: Effect.fn('assessmentPublication.differences.handler')(
        function* ({ params, query }) {
          const { checking } = yield* Publications
          const principal = yield* CurrentUser
          const { items, titles, ...page } = yield* checking.differences(
            principal.tenantId,
            params.publicationId,
            query.against,
            { page: pageNumber(query.page), limit: pageSize(query.limit, CHECKED) },
            principal,
          )
          return {
            ...page,
            items: items.map(({ name, number, from, to, items: moved, ...row }) => ({
              ...row,
              displayName: name,
              businessNo: number,
              from: amountOrNull(from),
              to: amountOrNull(to),
              items: moved.map((item) => ({
                title: titles.get(item.itemId) ?? '',
                from: item.from,
                to: item.to,
              })),
            })),
          }
        },
      ),

      exportPublication: Effect.fn('assessmentPublication.export.handler')(function* ({
        params,
        payload,
      }) {
        const { exporting } = yield* Publications
        const principal = yield* CurrentUser
        const bytes = yield* exporting.write(
          principal.tenantId,
          params.publicationId,
          payload,
          yield* requestLocale,
          principal,
        )
        return HttpServerResponse.uint8Array(bytes, {
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          headers: { 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
        })
      }),

      listPublicationEvents: Effect.fn('assessmentPublication.events.handler')(function* ({
        params,
        query,
      }) {
        const { reading } = yield* Publications
        const principal = yield* CurrentUser
        const fingerprint = eventsOf(params.publicationId)
        const cursor = readQueryCursor(query.cursor, fingerprint, ['timestamp', 'uuid'])
        if (cursor === null) return yield* cursorUnusable()
        const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
        const rows = yield* reading.events(
          principal.tenantId,
          params.publicationId,
          {
            limit: limit + 1,
            ...(cursor === undefined ? {} : { before: { at: cursor[0]!, id: cursor[1]! } }),
          },
          principal,
        )
        const items = rows.slice(0, limit)
        const last = items.at(-1)
        return {
          items: items.map(({ id, kind, details, actorName, at }) => ({
            id,
            kind: kind as 'made',
            actorName,
            occurredAt: at,
            changes: kind === 'changed' ? details : {},
            asOf: kind === 'made' || kind === 'remade' ? String(details['asOf']) : null,
            people: kind === 'made' || kind === 'remade' ? Number(details['people']) : null,
            timing: kind === 'confirmed' ? (details['timing'] as TimingSaid) : null,
            reason: kind === 'ended' ? String(details['reason']) : null,
            check:
              kind === 'checked'
                ? {
                    intact: details['intact'] === true,
                    frame: details['frame'] === true,
                    differences: Number(details['differences']),
                  }
                : null,
          })),
          nextCursor:
            rows.length > limit && last !== undefined
              ? encodeQueryCursor(fingerprint, [last.at, last.id])
              : null,
        }
      }),

      listMyPublications: Effect.fn('assessmentPublication.mine.handler')(function* ({ params }) {
        const { showing } = yield* Publications
        const principal = yield* CurrentUser
        const { timezone, publications } = yield* showing.mine(
          principal.tenantId,
          params.batchId,
          principal,
        )
        return {
          timezone,
          publications: publications.map(
            ({ publication: { id, name }, standing, total, seenAt }) => ({
              id,
              name,
              state: standing.state as Exclude<Standing['state'], 'draft'>,
              opensAt: saidOrNull(standing.opensAt),
              closesAt: saidOrNull(standing.closesAt),
              total,
              seenAt: saidOrNull(seenAt),
            }),
          ),
        }
      }),

      getMyPublication: Effect.fn('assessmentPublication.read.handler')(function* ({ params }) {
        const { showing } = yield* Publications
        const principal = yield* CurrentUser
        return seenDto(
          yield* asIs(showing.read(principal.tenantId, params.publicationId, OWN, principal)),
        )
      }),

      seePublication: Effect.fn('assessmentPublication.see.handler')(function* ({ params }) {
        const { showing } = yield* Publications
        const principal = yield* CurrentUser
        return {
          seenAt: said(yield* showing.see(principal.tenantId, params.publicationId, principal)),
        }
      }),

      getMyStanding: Effect.fn('assessmentPublication.standing.handler')(function* ({
        params,
        query,
      }) {
        const { showing } = yield* Publications
        const principal = yield* CurrentUser
        return yield* asIs(
          showing.standing(principal.tenantId, params.publicationId, OWN, query.level, principal),
        )
      }),

      listPublicationPeople: Effect.fn('assessmentPublication.people.handler')(function* ({
        params,
        query,
      }) {
        const { showing } = yield* Publications
        const principal = yield* CurrentUser
        return yield* asIs(
          showing.people(
            principal.tenantId,
            params.publicationId,
            OWN,
            {
              level: query.level,
              q: query.q,
              unitId: query.unitId,
              order: query.order,
              page: pageNumber(query.page),
              limit: pageSize(query.limit, DEFAULT_PAGE_SIZE),
            },
            principal,
          ),
        )
      }),

      previewPublication: Effect.fn('assessmentPublication.preview.handler')(function* ({
        params,
        payload: { participantId, audience },
      }) {
        const { showing } = yield* Publications
        const principal = yield* CurrentUser
        return seenDto(
          yield* showing.read(
            principal.tenantId,
            params.publicationId,
            { kind: 'as', participantId, audience },
            principal,
          ),
        )
      }),

      previewStanding: Effect.fn('assessmentPublication.previewStanding.handler')(function* ({
        params,
        payload: { participantId, audience, level },
      }) {
        const { showing } = yield* Publications
        const principal = yield* CurrentUser
        return yield* showing.standing(
          principal.tenantId,
          params.publicationId,
          { kind: 'as', participantId, audience },
          level,
          principal,
        )
      }),

      previewPeople: Effect.fn('assessmentPublication.previewPeople.handler')(function* ({
        params,
        payload: { participantId, audience, level, q, unitId, order, page, limit },
      }) {
        const { showing } = yield* Publications
        const principal = yield* CurrentUser
        return yield* showing.people(
          principal.tenantId,
          params.publicationId,
          { kind: 'as', participantId, audience },
          {
            level,
            q,
            unitId,
            order,
            page: pageNumber(page === undefined ? undefined : String(page)),
            limit: pageSize(limit === undefined ? undefined : String(limit), DEFAULT_PAGE_SIZE),
          },
          principal,
        )
      }),
    }),
)
