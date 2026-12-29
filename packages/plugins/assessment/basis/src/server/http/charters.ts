import { Effect } from 'effect'
import { CurrentUser } from '@qualy/auth-contract/session'
import type { ClauseRow, EditionRow } from '../../charters/db.ts'
import { Charters } from '../../charters/service.ts'
import { handlersOf } from './handler.ts'

const editionDto = (
  {
    id,
    number,
    label,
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
    publishedBy,
  }: EditionRow,
  /** how large the files are that the reader may open */
  sizes: ReadonlyMap<string, number>,
  /** the names of those who publish */
  names: ReadonlyMap<string, string>,
) => ({
  id,
  number,
  label,
  state,
  reason,
  fileName,
  original: sizes.has(attachmentId) ? { id: attachmentId, size: sizes.get(attachmentId)! } : null,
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
  publishedBy: publishedBy === null ? null : (names.get(publishedBy) ?? null),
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

const comparedDto = ({
  label,
  path,
  seat,
  origin,
  topic,
  topicDrafted,
  body,
  kind,
}: ClauseRow) => ({
  label,
  path,
  seat,
  origin,
  topic,
  topicDrafted,
  body,
  kind,
})

export const charterHandlers = handlersOf({
  charterOverview: Effect.fn('assessmentBasis.charterOverview.handler')(function* () {
    return yield* (yield* Charters).overview(yield* CurrentUser)
  }),

  listCharters: Effect.fn('assessmentBasis.listCharters.handler')(function* ({ query }) {
    const { offered, ...asked } = query
    const { items, ...page } = yield* (yield* Charters).list(yield* CurrentUser, {
      ...asked,
      offered: offered === 'true',
    })
    return {
      ...page,
      items: items.map((one) => ({
        ...one,
        publishedAt: new Date(one.publishedAt).toISOString(),
      })),
    }
  }),

  searchCharters: Effect.fn('assessmentBasis.searchCharters.handler')(function* ({ query }) {
    const { offered, q, ...asked } = query
    return yield* (yield* Charters).seek(yield* CurrentUser, {
      ...asked,
      sought: q,
      offered: offered === 'true',
    })
  }),

  listPendingCharters: Effect.fn('assessmentBasis.listPendingCharters.handler')(function* ({
    query,
  }) {
    const { items, ...page } = yield* (yield* Charters).pending(yield* CurrentUser, query)
    return {
      ...page,
      items: items.map((one) => ({ ...one, broughtAt: new Date(one.broughtAt).toISOString() })),
    }
  }),

  listCharterUnits: Effect.fn('assessmentBasis.listCharterUnits.handler')(function* () {
    return { units: yield* (yield* Charters).sharable(yield* CurrentUser) }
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
    const charters = yield* Charters
    const { charter, current, draft, editions, names, sizes, ...detail } = yield* charters.detail(
      yield* CurrentUser,
      params.charterId,
    )
    return {
      ...detail,
      id: charter.id,
      withdrawn: charter.withdrawnAt !== null,
      openOriginal: charter.openOriginal,
      current: current === null ? null : editionDto(current, sizes, names),
      draft: draft === null ? null : editionDto(draft, sizes, names),
      editions: editions.map((edition) => editionDto(edition, sizes, names)),
    }
  }),

  importCharterEdition: Effect.fn('assessmentBasis.importCharterEdition.handler')(function* ({
    params,
    payload,
  }) {
    const charters = yield* Charters
    return yield* charters.arriveFor(yield* CurrentUser, params.charterId, payload.reservationId)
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
    const { edition, clauses, doubts, paragraphs, pages } = yield* (yield* Charters).content(
      yield* CurrentUser,
      params.charterId,
      params.editionId,
    )
    return {
      // its file and who published it are told with the charter
      edition: editionDto(edition, new Map(), new Map()),
      drafts: edition.drafts,
      clauses: clauses.map(({ uses, ...clause }) => ({ ...clauseDto(clause), uses })),
      doubts: doubts.map(({ position: _, ...doubt }) => doubt),
      dropped: edition.dropped,
      paragraphs,
      pages,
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

  settleCharterDoubts: Effect.fn('assessmentBasis.settleCharterDoubts.handler')(function* ({
    params,
    payload,
  }) {
    return yield* (yield* Charters).settle(yield* CurrentUser, params.charterId, payload)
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

  saveCharterText: Effect.fn('assessmentBasis.saveCharterText.handler')(function* ({
    params,
    payload,
  }) {
    const { editionId, revision, ...text } = payload
    const charters = yield* Charters
    const stand = { editionId, revision }
    return yield* charters.save(yield* CurrentUser, params.charterId, stand, text)
  }),

  copyCharter: Effect.fn('assessmentBasis.copyCharter.handler')(function* ({ params, payload }) {
    return yield* (yield* Charters).copy(yield* CurrentUser, params.charterId, payload)
  }),

  tidyCharter: Effect.fn('assessmentBasis.tidyCharter.handler')(function* ({ params }) {
    yield* (yield* Charters).tidy(yield* CurrentUser, params.charterId)
  }),

  leaveCharterDrafts: Effect.fn('assessmentBasis.leaveCharterDrafts.handler')(function* ({
    params,
  }) {
    yield* (yield* Charters).leave(yield* CurrentUser, params.charterId)
  }),

  publishCharter: Effect.fn('assessmentBasis.publishCharter.handler')(function* ({
    params,
    payload,
  }) {
    const { label, ...stand } = payload
    const charters = yield* Charters
    return yield* charters.publish(yield* CurrentUser, params.charterId, stand, label)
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
    const compared = yield* (yield* Charters).compare(yield* CurrentUser, params.charterId, {
      from: query.from,
      to: query.to,
      all: query.all === 'true',
    })
    return {
      changes: compared.map(({ change, uses }) => ({
        how: change.kind,
        key: (change.kind === 'added' ? change.now : change.was).key,
        was: change.kind === 'added' ? null : comparedDto(change.was),
        now: change.kind === 'removed' ? null : comparedDto(change.now),
        uses,
      })),
    }
  }),

  listCharterUses: Effect.fn('assessmentBasis.listCharterUses.handler')(function* ({ params }) {
    return yield* (yield* Charters).uses(yield* CurrentUser, params.charterId)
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
