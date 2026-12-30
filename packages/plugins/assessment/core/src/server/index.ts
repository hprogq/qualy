import { makeOfficeAsking } from '../office/asking.ts'
import { makeOfficeMethods, type OfficeMethods } from '../office/service.ts'
import { serviceContext, dieQuery } from './context.ts'
import { type BatchMethods, makeBatchMethods } from '../batch/service.ts'
import { makeBatchAuthority, WHOLE_READING_CODES } from '../batch/authority.ts'
import { makeBatchCards } from '../batch/cards.ts'
import { parseRange, recordConfigChange } from '../batch/detail.ts'
import { makeSettingsMethods, type SettingsMethods } from '../batch/settings.ts'
import { type ArrangingMethods, makeArrangingMethods } from '../phase/arranging.ts'
import { makeStagePeopleMethods, type StagePeopleMethods } from '../phase/people.ts'
import { type PhaseMethods, makePhaseMethods } from '../phase/service.ts'
import { type TemplateMethods, makeTemplateMethods } from '../phase/templates.ts'
import { makePhaseGates } from '../phase/gates.ts'
import { type AccessExportingMethods, makeAccessExportingMethods } from '../access/exporting.ts'
import { type AccessImportingMethods, makeAccessImportingMethods } from '../access/importing.ts'
import { type AccessMethods, makeAccessMethods } from '../access/service.ts'
import { makePendingCount } from '../access/pending.ts'
import { makeAccessReading } from '../access/reading.ts'
import { type RosterMethods, makeRosterMethods } from '../roster/service.ts'
import { type PlacementMethods, makePlacementMethods } from '../roster/placements.ts'
import { makeStatisticsMethods, type StatisticsMethods } from '../statistics/service.ts'
import { makeScoreMoveMethods, type ScoreMoveMethods } from '../standing/score-moves.ts'
import { makeRoundMethods, type RoundMethods } from '../standing/rounds.ts'
import { type StandingMethods, makeStandingMethods } from '../standing/service.ts'
import { makeWaiting } from '../standing/waiting.ts'
import { type OversightMethods, makeOversightMethods } from '../review/oversight.ts'
import { makeOverdueMethods, type OverdueMethods } from '../review/overdue.ts'
import { type PatrolMethods, makePatrolMethods } from '../review/patrol.ts'
import {
  type AdministrativeRecordMethods,
  makeAdministrativeRecordMethods,
} from '../administrative-record/service.ts'
import { Context, Effect, Layer, Option, Result } from 'effect'
import { TenantSettings } from '@qualy/settings-contract/effect'
import { authTerms } from '@qualy/auth-contract/terms'
import { supportedLocales, type SupportedLocale } from '@qualy/i18n-contract'
import { Assembled } from '@qualy/api-kit/assembled'
import { type Orm } from '@qualy/plugin-database/server'
import { Rbac } from '@qualy/rbac-contract/effect'
import { Audit } from '@qualy/audit-contract/effect'
import type { Arrivals } from '../advice/arrivals.ts'
import type { Principal } from '@qualy/rbac-contract'
import { ItemTypeCatalog, ScoringDefinitionCatalog } from '../plugin.ts'
import { makeItemMethods, type ItemMethods } from '../item/service.ts'
import {
  makeAdministrativeImportMethods,
  type AdministrativeImportMethods,
} from '../administrative-import/service.ts'

import { makeEntryMethods, type EntryMethods } from '../entry/service.ts'
import { makeReviewMethods, type ReviewMethods } from '../review/service.ts'
import { makeRoundClaimMethods, type RoundClaimMethods } from '../round-claims/service.ts'
import { makeRedetermineMethods, type RedetermineMethods } from '../entry/redetermine.ts'
import { mayReviewEntry } from '../review/reviewers-db.ts'
import { makeScoringMethods, type ScoringMethods } from '../scoring/service.ts'
import { makeStandings } from '../scoring/standings.ts'
import { makeAttachmentMethods, type AttachmentMethods } from '../attachment/service.ts'
import { Storage } from '@qualy/plugin-storage/server'
import { activeParticipantByUser } from '../roster/db.ts'

/** everything this domain does, for its endpoints and for the plugins beside it */
export interface AssessmentMethods
  extends
    BatchMethods,
    SettingsMethods,
    PhaseMethods,
    ArrangingMethods,
    StagePeopleMethods,
    TemplateMethods,
    AccessMethods,
    AccessImportingMethods,
    AccessExportingMethods,
    RosterMethods,
    PlacementMethods,
    ItemMethods,
    EntryMethods,
    StandingMethods,
    RoundMethods,
    ScoreMoveMethods,
    ReviewMethods,
    RoundClaimMethods,
    RedetermineMethods,
    OversightMethods,
    PatrolMethods,
    OverdueMethods,
    ScoringMethods,
    AttachmentMethods,
    AdministrativeRecordMethods,
    AdministrativeImportMethods,
    OfficeMethods,
    StatisticsMethods {}

export class Assessment extends Context.Service<Assessment, AssessmentMethods>()(
  '@qualy/plugin-assessment/Assessment',
) {}

/** a locale tag as the product speaks it; anything else reads in the default locale */
const localeOf = (tag: string): SupportedLocale =>
  (supportedLocales as readonly string[]).includes(tag) ? (tag as SupportedLocale) : 'zh-CN'

export const make = Effect.fn('Assessment.make')(function* () {
  const context = yield* serviceContext
  const { withDb, itemTypes, scoring, storage } = context
  const arrived = context.arrivals.tell

  const access = makeAccessReading(context)
  const authority = makeBatchAuthority(context, access)
  // the reading behind the page is its files' as well, and nobody else's
  const { readStaff, readActs, viewsOf, ...staffMethods } = makeAccessMethods(
    context,
    access,
    authority,
  )
  const gates = makePhaseGates(context, access)
  const cards = makeBatchCards(context)
  const { requireBatchVisible, requireRosterReach, requireAccountReach } = authority
  const {
    authorizeAction,
    authorizeActions,
    participantGates,
    phaseOpens,
    stageAnswers,
    reviewGate,
    recordGate,
  } = gates

  /** whether somebody runs the round, as an answer rather than a refusal */
  const rosterReach = (as: Principal, tenantId: string, batchId: string) =>
    Effect.map(Effect.result(requireRosterReach(as, tenantId, batchId)), Result.isSuccess)
  const holdsRecord = (tenantId: string, batchId: string, userId: string) =>
    Effect.map(access.batchAuthority(tenantId, batchId, userId), (codes) =>
      codes.has('assessment.entry.record'),
    )

  // The tenant's word for a person's identifier heads the workbook. Read
  // through the settings service when the assembly has one; the words are
  // the settings plugin's to say, so a harness without it heads the column
  // with the term's id.
  const terminology = yield* Effect.serviceOption(TenantSettings)
  const businessNoLabel = (tenantId: string, locale: string) =>
    Option.isSome(terminology)
      ? terminology.value.resolveTerm(tenantId, authTerms.businessNumber, localeOf(locale))
      : Effect.succeed(authTerms.businessNumber.id)

  const entryMethods = makeEntryMethods({
    withDb,
    authorize: authorizeAction,
    authorizeSeveral: authorizeActions,
    participantGates,
    phaseOpens,
    subjectGate: gates.subjectGate,
    stageAnswers,
    mayReviewEntry: (as, tenantId, entryId) =>
      dieQuery(withDb(mayReviewEntry({ tenantId, userId: as.userId, entryId }))),
    requireRosterReach,
    requireAccountReach,
    requireBatchVisible,
    parseRange,
    itemTypes,
    arrived,
    storage,
  })

  const reviewMethods = makeReviewMethods({
    withDb,
    authorize: authorizeAction,
    reviewGate: (tenantId, batchId) => reviewGate(tenantId, batchId, 'assessment.review.process'),
    escalateGate: (tenantId, batchId) =>
      reviewGate(tenantId, batchId, 'assessment.review.escalate'),
    phaseOpens,
    requireBatchVisible,
    rosterReach,
    parseRange,
    itemTypes,
    arrived,
    storage,
  })

  const officeAsking = makeOfficeAsking({ withDb, holdsRecord, itemTypes })

  const phaseMethods = makePhaseMethods(context, access, authority, gates)

  // what everybody on a roster comes to, kept while anybody asks for it
  const { standingsOf } = makeStandings(
    { withDb, itemTypes, catalogs: { aggregators: scoring.aggregators } },
    yield* Effect.scope,
  )

  return Assessment.of({
    ...makeBatchMethods(context, access, authority, cards),
    ...makeSettingsMethods(context, authority),
    ...phaseMethods,
    ...makeArrangingMethods(context, authority),
    ...makeStagePeopleMethods(context, authority),
    ...makeTemplateMethods(context, authority),
    ...staffMethods,
    ...makeAccessImportingMethods(
      { ...context, businessNoLabel },
      readStaff,
      staffMethods,
      authority,
    ),
    ...makeAccessExportingMethods(
      { ...context, businessNoLabel },
      { readStaff, readActs, viewsOf },
      authority,
    ),
    ...makeRosterMethods(context, authority, { standingsOf, businessNoLabel }),
    ...makePlacementMethods(context, authority),
    ...makeStatisticsMethods({ withDb, audit: context.audit, authority, standingsOf }),
    ...makeItemMethods({
      withDb,
      requireBatchVisible,
      requireRosterReach,
      recordConfigChange,
      parseRange,
      arrived,
      // the same judgment the batch capabilities and the record page use
      hasRecordAuthority: holdsRecord,
      catalogs: {
        itemTypes,
        calculators: scoring.calculators,
        aggregators: scoring.aggregators,
      },
    }),
    ...entryMethods,
    ...makeStandingMethods(context, authority, gates, entryMethods),
    ...makeRoundMethods(
      context,
      authority,
      cards,
      makeWaiting(context, access, gates, phaseMethods, makePendingCount(context, access)),
    ),
    ...makeScoreMoveMethods({ withDb, requireBatchVisible, itemTypes, catalogs: scoring }),
    ...reviewMethods,
    ...makeRoundClaimMethods({
      withDb,
      authorize: authorizeAction,
      authorizeSeveral: authorizeActions,
      requireRosterReach,
      stageAnswers,
      itemTypes,
      storage,
      audit: context.audit,
      businessNoLabel,
      intervene: entryMethods.interveneOnEntry,
      reopen: reviewMethods.reopenEntry,
      // the people whose claims somebody may read with no task in hand: all
      // of them for whoever runs the round, and otherwise the ones a reading
      // of theirs covers (ruling of 2026-09-29)
      wholeReadingOf: (tenantId, batchId, as) =>
        authority.rosterReadingOf(tenantId, batchId, as, WHOLE_READING_CODES),
    }),
    ...makeRedetermineMethods({ withDb, authorize: authorizeAction, rosterReach, parseRange }),
    ...makeOversightMethods(context, authority, entryMethods),
    ...makePatrolMethods(context),
    ...makeOverdueMethods(context),
    ...makeScoringMethods({
      withDb,
      requireBatchVisible,
      requireAccountReach,
      itemTypes,
      catalogs: { aggregators: scoring.aggregators },
    }),
    ...makeAttachmentMethods({
      withDb,
      storage,
      // who may put material in at all: an active member, or staff whose
      // accepted authority includes recording on others' behalf
      uploadStanding: (tenantId, batchId, as) =>
        Effect.gen(function* () {
          const member = yield* dieQuery(
            withDb(activeParticipantByUser(tenantId, batchId, as.userId)),
          )
          return member !== null || (yield* holdsRecord(tenantId, batchId, as.userId))
        }),
    }),
    ...makeOfficeMethods(
      {
        withDb,
        authorize: authorizeAction,
        authorizeSeveral: authorizeActions,
        requireRosterReach,
        stageAnswers,
        itemTypes,
        storage,
        audit: context.audit,
        recordGate,
        holdsRecord,
        businessNoLabel,
      },
      officeAsking,
    ),
    ...makeAdministrativeRecordMethods({
      withDb,
      recordGate,
      holdsRecord,
      asking: officeAsking,
      storage,
      itemTypes,
      parseRange,
    }),
    ...makeAdministrativeImportMethods({
      withDb,
      authorize: authorizeAction,
      recordGate,
      holdsRecord,
      storage,
      itemTypes,
      parseRange,
      businessNoLabel,
    }),
  })
})

// The scoring boot barrier is registered by the runtime provider
// (scoring/runtime-provider.ts): its hook must close over the runtime
// catalog, and only the layer constructing that catalog can hand the value
// straight into the hook's run.
export const serviceLayer: Layer.Layer<
  Assessment,
  never,
  Orm | Rbac | Audit | ItemTypeCatalog | ScoringDefinitionCatalog | Storage | Assembled | Arrivals
> = Layer.effect(Assessment, make())
