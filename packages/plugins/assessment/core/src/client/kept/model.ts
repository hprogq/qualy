import type { ApiResult } from '@qualy/web-runtime/api'
import type { assessmentApi } from '../api.ts'
import {
  byOffice,
  type Claim,
  claimNameOf,
  claimStateOf,
  type GroupDto,
  offAccountOf,
  pathOf,
} from '../claims/model.ts'
import { offWord } from '../claims/state-words.ts'
import { type HistoryDto, latestRoundOf } from '../claims/sheet/trail.ts'
import { identityPartsOf, lineOf } from '../../entry/identity.ts'
import type { EntryDto, ItemDto } from '../entry/model.ts'
import type { Standing } from '../entry/standing.ts'
import { titleOf } from '../claims/words.ts'
import { type Statement, type StatedClaim, statementOf } from '../score/statement.ts'

// An account somebody kept - what a round came to at a moment - as its reader
// goes through it: the statement of it, and any claim in it as it stood then.
//
// What was kept says which version of a claim stood, how it was decided and
// what it was worth. Its way there is told by the claim itself, up to that
// moment and no further (history-at.ts).

/** a question in the version the account was worked out by */
export interface KeptItem {
  readonly id: string
  readonly title: string
  readonly itemType: string
  readonly status: 'active' | 'voided'
  readonly scoreGroupId: string
  readonly sortOrder: number
  readonly currentRevision: {
    readonly id: string
    readonly entryChannels: readonly ('participant' | 'administrative')[]
    readonly formConfig?: unknown
    readonly displayConfig?: unknown
    readonly scoringConfig?: unknown
  }
}

export interface KeptClaim {
  readonly id: string
  readonly itemId: string
  readonly source: string
  readonly status: string
  readonly createdAt: string
  readonly currentRevision: {
    readonly id: string
    readonly payload?: unknown
    readonly createdAt: string
  } | null
  readonly recognition: {
    readonly id: string
    readonly createdAt: string
    readonly values?: unknown
  } | null
  /** what its determination is worth by itself */
  readonly worth: string | null
}

export interface KeptAccount {
  readonly account: Pick<
    ApiResult<typeof assessmentApi, 'assessment', 'getMyResult'>,
    'total' | 'groups' | 'lines'
  >
  readonly items: readonly KeptItem[]
  readonly claims: readonly KeptClaim[]
}

const itemOf = ({ currentRevision: revision, ...item }: KeptItem): ItemDto => ({
  ...item,
  batchId: '',
  createdAt: '',
  maxEntries: null,
  voidReason: null,
  currentRevision: {
    id: revision.id,
    revisionNo: 0,
    entryChannels: revision.entryChannels,
    formConfig: revision.formConfig,
    displayConfig: revision.displayConfig,
    scoringConfig: revision.scoringConfig,
    reviewPolicy: null,
  } as ItemDto['currentRevision'],
})

/** what a kept claim is called where one name is all there is room for */
export const keptTitleOf = (claim: Pick<KeptClaim, 'currentRevision'>, item: KeptItem): string =>
  titleOf(
    lineOf(
      identityPartsOf({
        formConfig: item.currentRevision.formConfig,
        displayConfig: item.currentRevision.displayConfig,
        payload: claim.currentRevision?.payload,
      }),
    ),
    item.title,
  )

const HELD = { state: 'hidden', reason: null } as const

/** a kept claim in the shape every page draws one from, told in full where its way is known */
export const claimOf = (
  kept: KeptClaim,
  item: ItemDto,
  groups: readonly GroupDto[],
  history?: HistoryDto,
): Claim => {
  const { currentRevision: version, recognition, id, source, status, createdAt } = kept
  const revision = history?.revisions.find((one) => one.id === version?.id)
  const round = history === undefined ? undefined : latestRoundOf(history)
  // what was said as it was decided against, or sent back
  const said = round?.events.findLast(({ kind }) =>
    ['rejected', 'opinion-rejected', 'returned-for-revision'].includes(kind),
  )
  const entry: EntryDto = {
    id,
    source,
    status: status as EntryDto['status'],
    createdAt,
    batchId: '',
    itemId: item.id,
    participantId: '',
    currentRevision:
      version === null
        ? null
        : {
            id: version.id,
            revisionNo: revision?.revisionNo ?? 0,
            itemRevisionId: revision?.itemRevisionId ?? '',
            payload: version.payload,
            note: revision?.note ?? null,
            source: revision?.source ?? source,
            actorId: '',
            subjectId: '',
            attachments: revision?.attachments ?? [],
            createdAt: version.createdAt,
          },
    currentReviewInstanceId: null,
    reviseBy: null,
    supplement: null,
    refusal:
      said === undefined || (status !== 'rejected' && status !== 'needs_revision')
        ? null
        : {
            kind: said.kind,
            reason: said.reason,
            comment: said.comment,
            suggestedPayload: said.suggestedPayload,
            actorName: said.actorName,
            at: said.at,
          },
    openRound:
      round === undefined || round.completedAt !== null
        ? null
        : { origin: round.origin as 'initial' },
    recognition:
      recognition === null
        ? null
        : (history?.recognitions?.find((one) => one.id === recognition.id) ?? null),
    capabilities: { edit: HELD, submit: HELD, withdraw: HELD, appeal: HELD, abandon: HELD },
  }
  const usual = round?.steps.filter(({ route }) => route === 'normal') ?? []
  return {
    id,
    entry,
    item,
    path: pathOf(item, groups),
    state: claimStateOf(entry),
    name: claimNameOf(entry, item),
    course:
      round === undefined || usual.length === 0
        ? null
        : {
            entryId: id,
            roundNo: round.roundNo,
            origin: round.origin,
            done: usual.filter(({ state }) => state === 'done').length,
            total: usual.length,
            step: usual.find(({ state }) => state === 'current') ?? null,
            waitingSince: round.waitingSince,
            expectedAt: null,
          },
    fresh: false,
    worth: status === 'approved' ? kept.worth : null,
  }
}

const statedOf = (claim: Claim, worth: string | null, closed: boolean): StatedClaim => ({
  id: claim.id,
  itemId: claim.item.id,
  question: claim.item.title,
  state: claim.state,
  name: claim.name,
  course: claim.course,
  fresh: false,
  worth,
  office: byOffice(claim.entry),
  off: offAccountOf(claim),
  says: offWord(claim, closed),
})

/** the groups questions stand in, as a claim says where it is */
export const groupsIn = ({ account }: KeptAccount): readonly GroupDto[] =>
  account.groups.map(({ groupId, parentGroupId, name }) => ({ id: groupId, parentGroupId, name }))

export const itemsIn = ({ items }: KeptAccount): ReadonlyMap<string, ItemDto> =>
  new Map(
    [...items]
      .sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : 1))
      .map((item) => [item.id, itemOf(item)]),
  )

/** what a kept account says, line by line */
export const keptStatement = (kept: KeptAccount): Statement => {
  const items = itemsIn(kept)
  const groups = groupsIn(kept)
  /** what each claim counts for in the account, which may be less than it is worth */
  const counts = new Map(
    kept.account.lines.flatMap((line) =>
      line.kind === 'entry' && line.provenance?.entryId !== undefined
        ? [[line.provenance.entryId, line.value] as const]
        : [],
    ),
  )
  return statementOf({
    account: kept.account as Standing,
    items: [...items.values()],
    claims: kept.claims.flatMap((claim) => {
      const item = items.get(claim.itemId)
      return item === undefined
        ? []
        : [statedOf(claimOf(claim, item, groups), counts.get(claim.id) ?? null, true)]
    }),
  })
}
