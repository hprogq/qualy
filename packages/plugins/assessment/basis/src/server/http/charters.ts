import { Effect } from 'effect'
import { HttpServerResponse } from 'effect/http'
import { CurrentUser } from '@qualy/auth-contract/session'
import type { ClauseRow, EditionRow } from '../../charters/db.ts'
import { Charters } from '../../charters/service.ts'
import { handlersOf } from './handler.ts'

const editionDto = (
  {
    id,
    number,
    state,
    reason,
    attachmentId,
    fileName,
    paged,
    pagesRead,
    pagesTotal,
    title,
    code,
    issuer,
    effectiveOn,
    summary,
    drafted,
    remarks,
    tidying,
    revision,
    createdAt,
    publishedAt,
  }: EditionRow,
  /** whether the reader may open the file it came as */
  opens: boolean,
) => ({
  id,
  number,
  state,
  reason,
  fileName,
  originalId: opens ? attachmentId : null,
  paged,
  pagesRead,
  pagesTotal,
  title,
  code,
  issuer,
  effectiveOn,
  summary,
  drafted,
  remarks,
  tidying,
  revision,
  createdAt: new Date(createdAt).toISOString(),
  publishedAt: publishedAt === null ? null : new Date(publishedAt).toISOString(),
})

export const clauseDto = ({
  id,
  key,
  kind,
  depth,
  label,
  path,
  seat,
  topic,
  topicDrafted,
  body,
  readBody,
  readLabel,
  lines,
  origin,
  gap,
}: ClauseRow) => ({
  id,
  key,
  kind,
  depth,
  label,
  path,
  seat,
  topic,
  topicDrafted,
  body,
  readBody,
  readLabel,
  lines,
  origin,
  gap,
})

const comparedDto = ({ label, path, seat, origin, topic, body, kind }: ClauseRow) => ({
  label,
  path,
  seat,
  origin,
  topic,
  body,
  kind,
})

const SIDE = 1_200

export const charterHandlers = handlersOf({
  charterOverview: Effect.fn('assessmentBasis.charterOverview.handler')(function* () {
    return yield* (yield* Charters).overview(yield* CurrentUser)
  }),

  listCharters: Effect.fn('assessmentBasis.listCharters.handler')(function* ({ query }) {
    const { offered, ...asked } = query
    return yield* (yield* Charters).list(yield* CurrentUser, {
      ...asked,
      offered: offered === 'true',
    })
  }),

  listCharterImports: Effect.fn('assessmentBasis.listCharterImports.handler')(function* ({
    query,
  }) {
    return yield* (yield* Charters).imports(yield* CurrentUser, query)
  }),

  listCharterUnits: Effect.fn('assessmentBasis.listCharterUnits.handler')(function* () {
    return { units: yield* (yield* Charters).sharable(yield* CurrentUser) }
  }),

  searchCharterClauses: Effect.fn('assessmentBasis.searchCharterClauses.handler')(function* ({
    query,
  }) {
    return { clauses: yield* (yield* Charters).search(yield* CurrentUser, query.q) }
  }),

  prepareCharterUpload: Effect.fn('assessmentBasis.prepareCharterUpload.handler')(function* ({
    payload,
  }) {
    const ticket = yield* (yield* Charters).prepareUpload(yield* CurrentUser, {
      ...payload,
      size: BigInt(payload.size),
    })
    return {
      reservationId: ticket.reservationId,
      attachmentId: ticket.attachmentId,
      grant: { driver: ticket.grant.driver, payload: ticket.grant.payload as never },
      expiresAt: new Date(ticket.expiresAt).toISOString(),
    }
  }),

  importCharter: Effect.fn('assessmentBasis.importCharter.handler')(function* ({ payload }) {
    return yield* (yield* Charters).arrive(yield* CurrentUser, payload)
  }),

  getCharter: Effect.fn('assessmentBasis.getCharter.handler')(function* ({ params }) {
    const { charter, current, draft, editions, ...detail } = yield* (yield* Charters).detail(
      yield* CurrentUser,
      params.charterId,
    )
    const opens = detail.keeps || charter.openOriginal
    return {
      ...detail,
      id: charter.id,
      withdrawn: charter.withdrawnAt !== null,
      openOriginal: charter.openOriginal,
      current: current === null ? null : editionDto(current, opens),
      draft: draft === null ? null : editionDto(draft, opens),
      editions: editions.map((edition) => editionDto(edition, opens)),
    }
  }),

  importCharterEdition: Effect.fn('assessmentBasis.importCharterEdition.handler')(function* ({
    params,
    payload,
  }) {
    const charters = yield* Charters
    return yield* charters.arriveFor(yield* CurrentUser, params.charterId, payload.reservationId)
  }),

  reviseCharter: Effect.fn('assessmentBasis.reviseCharter.handler')(function* ({ params }) {
    return yield* (yield* Charters).revise(yield* CurrentUser, params.charterId)
  }),

  unlockCharter: Effect.fn('assessmentBasis.unlockCharter.handler')(function* ({
    params,
    payload,
  }) {
    yield* (yield* Charters).unlock(yield* CurrentUser, params.charterId, payload.password)
  }),

  readCharterAgain: Effect.fn('assessmentBasis.readCharterAgain.handler')(function* ({ params }) {
    yield* (yield* Charters).readAgain(yield* CurrentUser, params.charterId)
  }),

  decideCharterLikeness: Effect.fn('assessmentBasis.decideCharterLikeness.handler')(function* ({
    params,
    payload,
  }) {
    return yield* (yield* Charters).decide(yield* CurrentUser, params.charterId, payload.as)
  }),

  dropCharterDraft: Effect.fn('assessmentBasis.dropCharterDraft.handler')(function* ({ params }) {
    yield* (yield* Charters).drop(yield* CurrentUser, params.charterId)
  }),

  getCharterContent: Effect.fn('assessmentBasis.getCharterContent.handler')(function* ({ params }) {
    const { edition, clauses, doubts, pages } = yield* (yield* Charters).content(
      yield* CurrentUser,
      params.charterId,
      params.editionId,
    )
    return {
      edition: editionDto(edition, false),
      drafts: edition.drafts,
      clauses: clauses.map(({ uses, ...clause }) => ({ ...clauseDto(clause), uses })),
      doubts: doubts.map(({ position: _, ...doubt }) => doubt),
      dropped: edition.dropped,
      pages: pages.map(({ confirmedAt, ...page }) => ({
        ...page,
        confirmed: confirmedAt !== null,
      })),
    }
  }),

  getCharterPages: Effect.fn('assessmentBasis.getCharterPages.handler')(function* ({
    params,
    query,
  }) {
    const pages = yield* (yield* Charters).lines(
      yield* CurrentUser,
      params.charterId,
      params.editionId,
      query.number?.map(Number),
    )
    return {
      pages: pages.map(({ number, lines }) => ({
        number,
        // how a line is set is what its clauses were told by, and nobody's business here
        lines: lines.map(({ look: _look, column: _column, ...line }) => line),
      })),
    }
  }),

  getCharterPicture: Effect.fn('assessmentBasis.getCharterPicture.handler')(function* ({
    params,
    query,
  }) {
    const jpeg = yield* (yield* Charters).picture(
      yield* CurrentUser,
      params.charterId,
      params.editionId,
      Number(params.number),
      query.side === undefined ? SIDE : Number(query.side),
    )
    return HttpServerResponse.uint8Array(new Uint8Array(Buffer.from(jpeg, 'base64')), {
      contentType: 'image/jpeg',
      headers: {
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, max-age=604800, immutable',
      },
    })
  }),

  settleCharterDoubts: Effect.fn('assessmentBasis.settleCharterDoubts.handler')(function* ({
    params,
    payload,
  }) {
    return yield* (yield* Charters).settle(yield* CurrentUser, params.charterId, payload)
  }),

  confirmCharterPage: Effect.fn('assessmentBasis.confirmCharterPage.handler')(function* ({
    params,
    payload,
  }) {
    const charters = yield* Charters
    return yield* charters.confirm(
      yield* CurrentUser,
      params.charterId,
      Number(params.number),
      payload.confirmed,
    )
  }),

  readCharterPage: Effect.fn('assessmentBasis.readCharterPage.handler')(function* ({ params }) {
    const charters = yield* Charters
    return yield* charters.readPage(yield* CurrentUser, params.charterId, Number(params.number))
  }),

  describeCharter: Effect.fn('assessmentBasis.describeCharter.handler')(function* ({
    params,
    payload,
  }) {
    const { revision, ...input } = payload
    const charters = yield* Charters
    return yield* charters.describe(yield* CurrentUser, params.charterId, revision, input)
  }),

  changeCharterClause: Effect.fn('assessmentBasis.changeCharterClause.handler')(function* ({
    params,
    payload,
  }) {
    const charters = yield* Charters
    return yield* charters.change(
      yield* CurrentUser,
      params.charterId,
      payload.revision,
      payload.act,
    )
  }),

  tidyCharter: Effect.fn('assessmentBasis.tidyCharter.handler')(function* ({ params }) {
    yield* (yield* Charters).tidy(yield* CurrentUser, params.charterId)
  }),

  leaveCharterDrafts: Effect.fn('assessmentBasis.leaveCharterDrafts.handler')(function* ({
    params,
  }) {
    yield* (yield* Charters).leave(yield* CurrentUser, params.charterId)
  }),

  takeCharterDrafts: Effect.fn('assessmentBasis.takeCharterDrafts.handler')(function* ({
    params,
    payload,
  }) {
    const { revision, ...taken } = payload
    const charters = yield* Charters
    return yield* charters.takeDrafts(yield* CurrentUser, params.charterId, revision, taken)
  }),

  publishCharter: Effect.fn('assessmentBasis.publishCharter.handler')(function* ({
    params,
    payload,
  }) {
    const charters = yield* Charters
    return yield* charters.publish(
      yield* CurrentUser,
      params.charterId,
      payload.revision,
      payload.openOriginal,
    )
  }),

  withdrawCharter: Effect.fn('assessmentBasis.withdrawCharter.handler')(function* ({
    params,
    payload,
  }) {
    yield* (yield* Charters).withdraw(yield* CurrentUser, params.charterId, payload.withdrawn)
  }),

  openCharterOriginal: Effect.fn('assessmentBasis.openCharterOriginal.handler')(function* ({
    params,
    payload,
  }) {
    yield* (yield* Charters).openOriginal(yield* CurrentUser, params.charterId, payload.open)
  }),

  compareCharterEditions: Effect.fn('assessmentBasis.compareCharterEditions.handler')(function* ({
    params,
    query,
  }) {
    const compared = yield* (yield* Charters).compare(
      yield* CurrentUser,
      params.charterId,
      query.from,
      query.to,
    )
    return {
      changes: compared.map(({ change, uses }) => ({
        key: (change.kind === 'added' ? change.now : change.was).key,
        was: change.kind === 'added' ? null : comparedDto(change.was),
        now: change.kind === 'removed' ? null : comparedDto(change.now),
        uses,
      })),
    }
  }),

  listCharterUses: Effect.fn('assessmentBasis.listCharterUses.handler')(function* ({ params }) {
    return { uses: yield* (yield* Charters).uses(yield* CurrentUser, params.charterId) }
  }),

  getCharterSharing: Effect.fn('assessmentBasis.getCharterSharing.handler')(function* ({ params }) {
    return yield* (yield* Charters).sharing(yield* CurrentUser, params.charterId)
  }),

  putCharterSharing: Effect.fn('assessmentBasis.putCharterSharing.handler')(function* ({
    params,
    payload,
  }) {
    return yield* (yield* Charters).share(yield* CurrentUser, params.charterId, payload)
  }),
})
