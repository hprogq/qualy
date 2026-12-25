import { Effect } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { Api } from '@qualy/api-kit/local'
import { cursorUnusable, pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import type { StageWindow } from '@qualy/plugin-assessment/plugin'
import { publicationApiGroup } from '../api.ts'
import type { FrozenRound } from '../content.ts'
import { mainGroups } from '../paper.ts'
import { type Standing, timingFrom, timingSaid } from '../standing.ts'
import type { AccountRow, PublicationRow } from './db.ts'
import { Publications } from './publications.ts'
import type { AccountRead, PublicationDetail } from './reading.ts'
import { rankOf } from './showing.ts'

/** how many people an answer to a check names; it says how many there are */
const MOST_NAMED = 100

const said = (at: number) => new Date(at).toISOString()
const saidOrNull = (at: number | null) => (at === null ? null : said(at))

const stageDto = ({ id, name, startsAt, endsAt }: StageWindow) => ({
  id,
  name,
  startsAt: saidOrNull(startsAt),
  endsAt: saidOrNull(endsAt),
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

const roundDto = ({ figures: _figures, items, ...round }: FrozenRound) => ({
  ...round,
  items: items.map(({ planHash: _planHash, calculator: _calculator, ...item }) => item),
})

const detailDto = ({
  publication,
  standing,
  names,
  appeals,
  replaces,
  timezone,
}: PublicationDetail) => ({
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
  round: roundDto(publication.round),
  figures: publication.round.figures,
  appeals,
  replaces,
})

const accountDto = (
  row: Omit<AccountRow, 'namesake'>,
  groups: readonly { readonly id: string }[],
) => ({
  participantId: row.participantId,
  displayName: row.displayName,
  businessNo: row.businessNo,
  units: row.units,
  total: row.total,
  rank: rankOf(row),
  groups: groups.map(({ id }) => ({ id, value: row.groups[id] ?? '0.00' })),
})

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
          : { id: claim.recognitionId, createdAt: said(claim.decidedAt) },
      worth: claim.worth,
    }
  }),
})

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

      listPublicationAccounts: Effect.fn('assessmentPublication.accounts.handler')(function* ({
        params,
        query,
      }) {
        const { reading } = yield* Publications
        const principal = yield* CurrentUser
        const { round, items, ...page } = yield* reading.accounts(
          principal.tenantId,
          params.publicationId,
          {
            page: pageNumber(query.page),
            limit: pageSize(query.limit, DEFAULT_PAGE_SIZE),
            sort: query.sort ?? 'rank',
            ...(query.q === undefined ? {} : { q: query.q }),
            ...(query.unitId === undefined ? {} : { unitId: query.unitId }),
          },
          principal,
        )
        const groups = mainGroups(round.groups)
        return { ...page, items: items.map((row) => accountDto(row, groups)) }
      }),

      getPublicationAccount: Effect.fn('assessmentPublication.account.handler')(function* ({
        params,
      }) {
        const { reading } = yield* Publications
        const principal = yield* CurrentUser
        const read = yield* reading.account(
          principal.tenantId,
          params.publicationId,
          params.participantId,
          principal,
        )
        return {
          ...accountDto(read.account, mainGroups(read.round.groups)),
          ...ledgerDto(read),
        }
      }),

      listPublicationDifferences: Effect.fn('assessmentPublication.differences.handler')(
        function* ({ params, query }) {
          const { reading } = yield* Publications
          const principal = yield* CurrentUser
          const { at, ...page } = yield* reading.differences(
            principal.tenantId,
            params.publicationId,
            query.against ?? null,
            { page: pageNumber(query.page), limit: pageSize(query.limit, DEFAULT_PAGE_SIZE) },
            principal,
          )
          return { ...page, at: said(at) }
        },
      ),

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
          publications: publications.map(({ publication: { id, name }, standing }) => ({
            id,
            name,
            state: standing.state as Exclude<Standing['state'], 'draft'>,
            opensAt: saidOrNull(standing.opensAt),
            closesAt: saidOrNull(standing.closesAt),
          })),
        }
      }),

      getMyPublication: Effect.fn('assessmentPublication.read.handler')(function* ({
        params,
        query,
      }) {
        const { showing } = yield* Publications
        const principal = yield* CurrentUser
        const { publication, standing, timezone, appeals, others, mine } = yield* showing.read(
          principal.tenantId,
          params.publicationId,
          { as: query.as ?? null },
          principal,
        )
        return {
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
          appeals,
          others,
          mine:
            mine === null
              ? null
              : {
                  displayName: mine.account.displayName,
                  businessNo: mine.account.businessNo,
                  units: mine.account.units,
                  rank: mine.rank,
                  rankWithin:
                    mine.rankWithin === null
                      ? null
                      : { id: mine.rankWithin.id, name: mine.rankWithin.name },
                  previous: mine.previous,
                  ...ledgerDto(mine),
                  since: mine.since,
                },
        }
      }),

      listPublicationPeople: Effect.fn('assessmentPublication.people.handler')(function* ({
        params,
        query,
      }) {
        const { showing } = yield* Publications
        const principal = yield* CurrentUser
        return yield* showing.people(
          principal.tenantId,
          params.publicationId,
          {
            as: query.as ?? null,
            q: query.q,
            unitId: query.unitId,
            page: pageNumber(query.page),
            limit: pageSize(query.limit, DEFAULT_PAGE_SIZE),
          },
          principal,
        )
      }),
    }),
)
