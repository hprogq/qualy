import { Effect } from 'effect'
import { DEFAULT_PAGE_SIZE, encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable, pageSize } from '@qualy/api-kit/schema'
import { requestLocale } from '@qualy/api-kit/locale'
import { CurrentUser } from '@qualy/auth-contract/session'
import { renderTexts } from '@qualy/text'
import type { ItemRevisionView, ItemView } from '../../item/views.ts'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'

const itemRevisionDto = (revision: ItemRevisionView) => ({
  id: revision.id,
  revisionNo: revision.revisionNo,
  entryChannels: revision.entryChannels,
  formConfig: revision.formConfig,
  scoringConfig: revision.scoringConfig,
  reviewPolicy: revision.reviewPolicy,
  displayConfig: revision.displayConfig,
  reason: revision.reason,
  createdAt: new Date(revision.createdAt).toISOString(),
})

const itemDto = (item: ItemView) => ({
  id: item.id,
  batchId: item.batchId,
  itemType: item.itemType,
  title: item.title,
  scoreGroupId: item.scoreGroupId,
  maxEntries: item.maxEntries,
  sortOrder: item.sortOrder,
  status: item.status,
  voidReason: item.voidReason,
  currentRevision: item.currentRevision === null ? null : itemRevisionDto(item.currentRevision),
  createdAt: new Date(item.createdAt).toISOString(),
})

/** exactOptionalPropertyTypes: an absent displayConfig stays absent */
const configInput = (config: {
  entryChannels: readonly ('participant' | 'administrative')[]
  formConfig: unknown
  scoringConfig: unknown
  reviewPolicy: unknown
  displayConfig?: unknown
  parts?: Readonly<Record<string, unknown>> | undefined
}) => ({
  entryChannels: config.entryChannels,
  formConfig: config.formConfig,
  scoringConfig: config.scoringConfig,
  reviewPolicy: config.reviewPolicy,
  ...(config.displayConfig !== undefined ? { displayConfig: config.displayConfig } : {}),
  ...(config.parts !== undefined ? { parts: config.parts } : {}),
})

export const itemHandlers = handlersOf({
  deleteItem: Effect.fn('assessment.deleteItem.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    yield* assessment.deleteItem(principal.tenantId, params.itemId, principal)
    return {}
  }),

  setItemStatus: Effect.fn('assessment.setItemStatus.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const item = yield* assessment.setItemStatus(
      principal.tenantId,
      params.itemId,
      payload.status === 'voided'
        ? { status: 'voided', reason: payload.reason }
        : { status: 'active' },
      principal,
    )
    return { item: itemDto(item) }
  }),

  listItems: Effect.fn('assessment.listItems.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const found = yield* assessment.listItems(principal.tenantId, params.batchId, principal)
    return {
      items: found.items.map(itemDto),
      capabilities: found.capabilities,
    }
  }),

  getQuestionsStanding: Effect.fn('assessment.getQuestionsStanding.handler')(function* ({
    params,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const found = yield* assessment.questionsStanding(principal.tenantId, params.batchId, principal)
    const items = found.map(({ stopped, ...item }) => ({
      ...item,
      stopped: stopped && { ...stopped, at: new Date(stopped.at).toISOString() },
    }))
    return renderTexts({ items }, { locale: yield* requestLocale })
  }),

  listPaperChanges: Effect.fn('assessment.listPaperChanges.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { items, nextCursor } = yield* assessment.listPaperChanges(
      principal.tenantId,
      params.batchId,
      query,
      principal,
    )
    return {
      items: items.map((change) => ({ ...change, at: new Date(change.at).toISOString() })),
      nextCursor,
    }
  }),

  createItem: Effect.fn('assessment.createItem.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const item = yield* assessment.createItem(
      principal.tenantId,
      params.batchId,
      {
        itemType: payload.itemType,
        title: payload.title,
        scoreGroupId: payload.scoreGroupId,
        maxEntries: payload.maxEntries ?? null,
        ...(payload.sortOrder !== undefined ? { sortOrder: payload.sortOrder } : {}),
        ...(payload.like !== undefined ? { like: payload.like } : {}),
        config: configInput(payload.config),
      },
      principal,
    )
    return { item: itemDto(item) }
  }),

  getRecognitionContract: Effect.fn('assessment.getRecognitionContract.handler')(function* ({
    params,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const contract = yield* assessment.getRecognitionContract(
      principal.tenantId,
      params.itemId,
      principal,
    )
    return { contract }
  }),

  getItem: Effect.fn('assessment.getItem.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const item = yield* assessment.getItem(principal.tenantId, params.itemId, principal)
    return { item: itemDto(item), capabilities: { canManage: item.manageable } }
  }),

  listItemRevisions: Effect.fn('assessment.listItemRevisions.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const limit = pageSize(query.limit, DEFAULT_PAGE_SIZE)
    const fingerprint = `assessment.item-revisions:${params.itemId}`
    const key = readQueryCursor(query.cursor, fingerprint, ['text'])
    const before = key === undefined || key === null ? undefined : Number(key[0])
    if (key === null || (before !== undefined && !Number.isSafeInteger(before))) {
      return yield* cursorUnusable()
    }
    const found = yield* assessment.listItemRevisions(
      principal.tenantId,
      params.itemId,
      { before, limit: limit + 1 },
      principal,
    )
    const page = found.slice(0, limit)
    const last = page[page.length - 1]
    return {
      revisions: page.map((one) => ({
        ...itemRevisionDto(one),
        authorName: one.authorName,
        parts: one.parts,
        handled: one.handled,
      })),
      nextCursor:
        found.length > limit && last !== undefined
          ? encodeQueryCursor(fingerprint, [String(last.revisionNo)])
          : null,
    }
  }),

  updateItem: Effect.fn('assessment.updateItem.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const item = yield* assessment.updateItem(
      principal.tenantId,
      params.itemId,
      {
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.itemType !== undefined ? { itemType: payload.itemType } : {}),
        ...(payload.scoreGroupId !== undefined ? { scoreGroupId: payload.scoreGroupId } : {}),
        ...(payload.maxEntries !== undefined ? { maxEntries: payload.maxEntries } : {}),
        ...(payload.sortOrder !== undefined ? { sortOrder: payload.sortOrder } : {}),
        ...(payload.config !== undefined ? { config: configInput(payload.config) } : {}),
        ...(payload.reason !== undefined ? { reason: payload.reason } : {}),
        ...(payload.expectedRevisionId !== undefined
          ? { expectedRevisionId: payload.expectedRevisionId }
          : {}),
        ...(payload.effects !== undefined ? { effects: payload.effects } : {}),
      },
      principal,
    )
    return { item: itemDto(item) }
  }),

  previewScoring: Effect.fn('assessment.previewScoring.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.previewScoring(
      principal.tenantId,
      params.batchId,
      {
        itemType: payload.itemType,
        formConfig: payload.formConfig,
        calculator: payload.calculator,
        ...(payload.itemId !== undefined ? { itemId: payload.itemId } : {}),
      },
      principal,
    )
  }),

  checkItem: Effect.fn('assessment.checkItem.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.checkItem(
      principal.tenantId,
      params.batchId,
      {
        itemType: payload.itemType,
        scoreGroupId: payload.scoreGroupId,
        config: configInput(payload.config),
        ...(payload.itemId !== undefined ? { itemId: payload.itemId } : {}),
      },
      principal,
    )
  }),

  tryItem: Effect.fn('assessment.tryItem.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.tryItem(
      principal.tenantId,
      params.batchId,
      {
        itemType: payload.itemType,
        config: configInput(payload.config),
        records: payload.records,
        ...(payload.itemId !== undefined ? { itemId: payload.itemId } : {}),
      },
      principal,
    )
  }),

  listScoreGroups: Effect.fn('assessment.listScoreGroups.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.listScoreGroups(principal.tenantId, params.batchId, principal)
  }),

  replaceScoreGroups: Effect.fn('assessment.replaceScoreGroups.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.replaceScoreGroups(
      principal.tenantId,
      params.batchId,
      {
        groups: payload.groups.map((group) => ({
          ...(group.id !== undefined ? { id: group.id } : {}),
          parentGroupId: group.parentGroupId,
          name: group.name,
          cap: group.cap,
          floor: group.floor,
          ...(group.sortOrder !== undefined ? { sortOrder: group.sortOrder } : {}),
        })),
        expectedVersion: payload.expectedVersion,
        ...(payload.reason !== undefined ? { reason: payload.reason } : {}),
      },
      principal,
    )
  }),
})
