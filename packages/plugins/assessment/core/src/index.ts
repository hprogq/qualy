import { Layer } from 'effect'
import { attachmentReadContexts } from './attachment/read-context-registration.ts'
import { People } from '@qualy/auth-contract/plugin'
import { OrgUsage } from '@qualy/org-contract/plugin'
import { batchesAtNode, batchesInMove } from './server/node-usage.ts'
import { roundsInChange } from './server/people-usage.ts'
import { ACCOUNT_ROUNDS, CLAIMS_SIDE, ROUNDS_SIDE } from './person-sides.ts'
import { Plugin } from '@qualy/plugin-kit'
import { Browser } from '@qualy/plugin-kit/browser'
import { Cli } from '@qualy/plugin-kit/cli'
import { Api } from '@qualy/api-kit/plugin'
import { Db } from '@qualy/plugin-database/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Access } from '@qualy/rbac-contract/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { assessmentActions } from './actions.ts'
import {
  ACCOUNT_SHELL,
  APP_SHELL,
  AUTHENTICATED,
  PUBLIC,
  accountAside,
  accountNavigation,
  accountNavigationFigure,
  WORKSPACE_SHELL,
  navigationGroups,
  permissionOf,
  resourceGrantPresenters,
  resourceGrantRenderer,
  personAside,
  personSection,
  personSections,
  workspaceContext,
  workspaceNavigation,
  workspaceNavigationBadge,
} from '@qualy/ui-contract'
import { compositeForeignKeys, entities } from './db/entities.ts'
import {
  calculatorAuthoringOptions,
  calculatorEditorSlot,
  roundNoticeSlot,
  stageFollowerSlot,
  roundSettingSlot,
  roundSettingFigureSlot,
  endingAdviceSlot,
  reviewBasisSlot,
  reviewPieceSlot,
  calculatorSummarySlot,
  questionMakingSlot,
  questionReviewSlot,
  questionBasisSlot,
  questionReadingSlot,
} from './surfaces.ts'
import {
  Advising,
  HoldBack,
  Basis,
  ItemTypes,
  Kept,
  Material,
  News,
  QuestionPart,
  Scoring,
} from './plugin.ts'
import { constantDriver } from './item/constant.ts'
import { declarationDriver } from './item/declaration.ts'
import { builtinAggregators, builtinCalculators } from './scoring/builtins.ts'
import { FIXED_REF } from './scoring/configuration.ts'
import { LOOKUP_REF } from './scoring/score-table.ts'
import { scoringRuntimeProvider } from './scoring/runtime-provider.ts'
import { scoringAuthoringPolicyProvider } from './scoring/authoring-policy-provider.ts'
import { permissions } from './permissions.ts'
import { assessmentApiGroup } from './api.ts'
import { AssessmentLive } from './live/service.ts'
import { configurationAccessLayer } from './server/configuration-access.ts'
import { scoringAuthoringAccessLayer } from './server/scoring-authoring-access.ts'
import { scoringUsesLayer } from './server/scoring-uses.ts'
import { itemCandidatesLayer } from './server/item-candidates.ts'
import { readingLayer, roundMakingLayer } from './server/reading.ts'
import { readersLayer } from './server/readers.ts'
import { roundHistoryLayer } from './history/service.ts'
import { claimsLayer } from './advice/reading.ts'
import { schedulerLayer } from './phase/scheduler.ts'
import { assessmentApiHandlers } from './server/http/index.ts'
import { serviceLayer } from './server/index.ts'
import { batchName, itemName } from './server/objects.ts'
import { helpTopics, partHelp } from './help.ts'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

/** every screen of a round is a part of it, and its overview is the one about it */
const ROUND = { type: 'assessment-batch', param: 'batchId' }

// The assessment bounded context: its tables, its permission codes, its api
// group, the service the batch screens talk to, the fiber that writes down
// the boundaries the clock has crossed, and the two channels other plugins
// extend it through - item types and scoring arithmetic. Core contributes
// the arithmetic every deployment starts with; the first item-type driver is
// the evidence plugin's.

const plugin = Plugin.define(
  '@qualy/plugin-assessment',
  {
    dependsOn: [
      '@qualy/plugin-audit',
      '@qualy/plugin-auth',
      '@qualy/plugin-database',
      '@qualy/plugin-org',
      '@qualy/plugin-rbac',
      '@qualy/plugin-settings',
      '@qualy/plugin-storage',
      '@qualy/plugin-ui-registry',
    ],
  },
  Db.entities(entities, {
    compositeForeignKeys,
    // the attachment relation table holds a real foreign key into
    // storage_attachments, which is what makes a citation enforceable
    dependsOn: [
      '@qualy/plugin-org',
      '@qualy/plugin-auth',
      '@qualy/plugin-rbac',
      '@qualy/plugin-storage',
    ],
    baselineDir: 'db/baseline',
  }),
  ItemTypes.provider,
  ...attachmentReadContexts,
  // the one kind of question core itself asks: granted, not filed
  ItemTypes.driver(constantDriver),
  ItemTypes.driver(declarationDriver),
  Scoring.definitionProvider,
  scoringRuntimeProvider,
  OrgUsage.reporter(batchesAtNode),
  OrgUsage.moveReporter(batchesInMove),
  People.changeReporter(roundsInChange),
  scoringAuthoringPolicyProvider,
  Kept.provider,
  Material.provider,
  Basis.provider,
  Basis.followerProvider,
  Basis.finderProvider,
  QuestionPart.provider,
  QuestionPart.writerProvider,
  News.provider,
  Advising.provider,
  HoldBack.provider,
  ...builtinCalculators.flatMap((calculator) => [...Scoring.calculator(calculator)]),
  ...builtinAggregators.map((aggregator) => Scoring.aggregator(aggregator)),
  Access.permissions('assessment', permissions),
  Audit.actions('assessment', assessmentActions),
  // the audit of what stands, run by an operator over the assembled services
  // and never by the serving process; its module loads only when invoked
  Cli.command({
    namespace: 'assessment',
    name: 'audit-scoring',
    summary: 'evaluate every standing determination and derived grant under its current plan',
    context: 'runtime',
    load: () => import('./cli/audit-scoring.ts'),
  }),
  // what this browser keeps of a reviewer's unsent words goes when they sign out
  Browser.module('./client/browser'),
  // the sidebar section this domain owns; its pages file under it by id
  // This plugin's own arithmetic takes a seat in the chooser like anybody
  // else's, and edits its configuration in the same slot: a built-in with a
  // private path would be a second way of doing the one thing, and the two
  // would drift the first time a calculator was added.
  Ui.surfaces({
    collections: [
      {
        collection: calculatorAuthoringOptions,
        id: 'assessment/fixed-calculator',
        value: {
          ref: FIXED_REF,
          label: text(m.items_calculatorFixed),
          says: text(m.setup_fixedSays),
          picture: 'amount',
          order: 10,
        },
        visibility: permissionOf('assessment.batch.manage'),
      },
      {
        collection: calculatorAuthoringOptions,
        id: 'assessment/table-calculator',
        value: {
          ref: LOOKUP_REF,
          label: text(m.items_calculatorTable),
          says: text(m.setup_tableSays),
          picture: 'cells',
          order: 15,
        },
        visibility: permissionOf('assessment.batch.manage'),
      },
    ],
    slots: [
      {
        key: calculatorEditorSlot.key,
        id: 'assessment/fixed-calculator-editor',
        component: Ui.react('./client/items/FixedCalculatorEditor'),
        visibility: permissionOf('assessment.batch.manage'),
        order: 10,
      },
      {
        key: calculatorEditorSlot.key,
        id: 'assessment/table-calculator-editor',
        component: Ui.react('./client/items/TableCalculatorEditor'),
        visibility: permissionOf('assessment.batch.manage'),
        order: 15,
      },
    ],
  }),
  Ui.surfaces({
    collections: [
      {
        collection: navigationGroups,
        id: 'assessment/main',
        value: {
          id: 'assessment/main',
          label: text(m.navGroup_main),
          order: 20,
          icon: 'list-checks',
        },
        visibility: PUBLIC,
      },
      // The library: what is made once and used by many rounds - formulas
      // and their templates today, policies and item types when they have a
      // page. An application with no page this viewer may open is not shown
      // (useAppNavigation), so declaring it ahead of most of its pages costs
      // nothing.
      {
        collection: navigationGroups,
        id: 'library/main',
        value: {
          id: 'library/main',
          label: text(m.navGroup_library),
          order: 30,
          icon: 'library',
          home: 'assessment/library',
        },
        visibility: PUBLIC,
      },
      // Running an assessment: the rounds themselves and the templates they
      // are built from. The other three clusters the product is heading for -
      // submissions, reviews, and what a participant sees of their own - are
      // recorded in docs/assessment-design.md and declared when they have a
      // page to lead to; an entry that leads nowhere is worse than no entry.
      // Inside one batch the rail says what can be done to it, in groups
      // that name who is doing it rather than what the software calls it:
      // taking part, handling other people's work, running the batch.
      {
        collection: navigationGroups,
        id: 'assessment/batch-personal',
        value: {
          id: 'assessment/batch-personal',
          label: text(m.navGroup_personal),
          order: 22,
        },
        visibility: PUBLIC,
      },
      {
        collection: navigationGroups,
        id: 'assessment/batch-work',
        value: {
          id: 'assessment/batch-work',
          label: text(m.navGroup_work),
          order: 26,
        },
        visibility: PUBLIC,
      },
      {
        collection: navigationGroups,
        id: 'assessment/batch-admin',
        value: {
          id: 'assessment/batch-admin',
          label: text(m.navGroup_batchAdmin),
          order: 30,
        },
        visibility: PUBLIC,
      },
    ],
  }),
  // the first page of the library on a phone: what is filed in it
  Ui.page({
    id: 'assessment/library',
    path: '/library',
    component: Ui.react('./client/LibraryFront'),
    layout: APP_SHELL,
    title: text(m.navGroup_library),
    visibility: AUTHENTICATED,
  }),
  Ui.page({
    id: 'assessment/batches',
    path: '/assessment/batches',
    component: Ui.react('./client/rounds/RoundsPage'),
    layout: APP_SHELL,
    title: text(m.batch_title),
    // the list answers "which rounds are mine", which everybody has an answer
    // to; what it contains is decided per reader, not per permission
    visibility: AUTHENTICATED,
    navigation: {
      label: text(m.navigation_batches),
      order: 10,
      group: 'assessment/main',
    },
  }),
  // One batch, and its sections. The address names the batch and which of its
  // sections is open, so a reload and a shared link both land where the
  // reader was; the batch on its own sends them to the first section.
  // Where a batch opens. Whoever takes part in one may read it; everything
  // that configures it is a section of its own behind the permission.
  Ui.object({
    type: ROUND.type,
    label: text(m.object_batch),
    icon: 'list-checks',
    bind: batchName,
  }),
  Ui.object({
    type: 'assessment-item',
    label: text(m.object_item),
    icon: 'clipboard-list',
    version: (number) => text(m.object_itemVersion, { number }),
    bind: itemName,
  }),
  Ui.page({
    id: 'assessment/batch',
    path: '/assessment/batches/:batchId',
    component: Ui.react('./client/BatchOverviewPage'),
    layout: WORKSPACE_SHELL,
    object: ROUND,
    visibility: AUTHENTICATED,
    slots: [roundNoticeSlot],
    title: text(m.navigation_overview),
  }),
  Ui.page({
    id: 'assessment/batch-phases',
    path: '/assessment/batches/:batchId/phases',
    component: Ui.react('./client/stages/StagesPage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.navigation_phases),
    visibility: AUTHENTICATED,
    slots: [stageFollowerSlot],
  }),
  Ui.page({
    id: 'assessment/batch-results',
    path: '/assessment/batches/:batchId/results',
    component: Ui.react('./client/roster/RosterPage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.participantResults_tab),
    // Two doors, decided per round rather than per tenant: administering the
    // roster, and re-determining claims in it (ruling of 2026-09-25 #33),
    // which reads the accounts its authority covers. Not the permission
    // that opens other people's PUBLISHED results: that one is about a
    // round that has published, and this is an internal provisional
    // account. The page is any signed-in reader's to open; every read
    // behind it asks one of the two doors, and the rail offers it from the
    // round's own capabilities.
    visibility: AUTHENTICATED,
    views: {
      param: 'tab',
      names: {
        people: text(m.people_title),
        moved: text(m.people_moved),
        removed: text(m.people_removed),
        changes: text(m.people_changes),
      },
    },
  }),
  Ui.page({
    id: 'assessment/batch-claims',
    path: '/assessment/batches/:batchId/claims',
    component: Ui.react('./client/round-claims/RoundClaimsPage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.records_tab),
    // the same as the results: which rounds, and whose claims in them, is
    // decided per round - administering it, viewing all claims in it or
    // re-determining over it - and every read behind the page asks
    visibility: AUTHENTICATED,
  }),
  Ui.page({
    id: 'assessment/batch-statistics',
    path: '/assessment/batches/:batchId/statistics',
    component: Ui.react('./client/statistics/StatisticsPage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.statistics_title),
    // decided per round like the two above: administering it, or having been
    // given its figures over some of its units (§32.121 ⑥)
    visibility: AUTHENTICATED,
    views: {
      param: 'tab',
      names: {
        scores: text(m.statistics_tabScores),
        items: text(m.statistics_tabItems),
        reviews: text(m.statistics_tabReviews),
      },
    },
  }),
  Ui.page({
    id: 'assessment/batch-access',
    path: '/assessment/batches/:batchId/access',
    component: Ui.react('./client/access/AccessPage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.navigation_access),
    visibility: AUTHENTICATED,
    views: {
      param: 'tab',
      names: {
        people: text(m.access_tabPeople),
        changes: text(m.access_tabChanges),
        temporary: text(m.access_tabTemporary),
        duties: text(m.access_tabDuties),
        acts: text(m.access_tabActs),
      },
    },
  }),
  Ui.page({
    id: 'assessment/batch-settings',
    path: '/assessment/batches/:batchId/settings',
    component: Ui.react('./client/BatchSettingsPage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.navigation_settings),
    visibility: AUTHENTICATED,
    views: {
      param: 'section',
      names: {
        basics: text(m.settings_basics),
        terms: text(m.settings_terms),
        reject: text(m.settings_rejectReasons),
        escalate: text(m.settings_escalateReasons),
        state: text(m.settings_lifecycle),
        changes: text(m.settings_changes),
      },
    },
    slots: [roundSettingSlot, roundSettingFigureSlot, endingAdviceSlot],
  }),
  // Taking part: one's own filings and where they stand. Anybody the round
  // admits may open these; what each contains is decided per reader.
  Ui.page({
    id: 'assessment/batch-my-entries',
    path: '/assessment/batches/:batchId/my-entries',
    component: Ui.react('./client/entry/MyEntriesPage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.entry_tab),
    visibility: AUTHENTICATED,
    slots: [questionReadingSlot],
  }),
  Ui.page({
    id: 'assessment/batch-my-result',
    path: '/assessment/batches/:batchId/my-result',
    component: Ui.react('./client/result/MyResultPage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.result_tab),
    visibility: AUTHENTICATED,
  }),
  // Handling other people's work: the queue, one submission, and recording
  // administrative facts. Who may is decided per round, by the reads behind
  // the page, and the screen of the round says so to anybody else. All pages
  // of a round are therefore anybody's to open who is signed in: a page kept
  // back by a tenant-wide permission would answer the same reader with an
  // address that is not there, beside others that say whom to ask.
  Ui.page({
    id: 'assessment/batch-reviews',
    path: '/assessment/batches/:batchId/reviews',
    component: Ui.react('./client/review/ReviewInboxPage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.review_tab),
    visibility: AUTHENTICATED,
    views: {
      param: 'view',
      names: {
        waiting: text(m.queue_waiting),
        asked: text(m.queue_asked),
        done: text(m.queue_done),
      },
    },
    slots: [reviewBasisSlot, reviewPieceSlot],
  }),
  Ui.page({
    id: 'assessment/review-instance',
    path: '/assessment/batches/:batchId/reviews/:instanceId',
    component: Ui.react('./client/review/ReviewInstancePage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.review_detailTab),
    visibility: AUTHENTICATED,
    slots: [reviewBasisSlot, reviewPieceSlot],
  }),
  Ui.page({
    id: 'assessment/batch-record',
    path: '/assessment/batches/:batchId/record',
    component: Ui.react('./client/office/OfficePage'),
    layout: WORKSPACE_SHELL,
    within: ROUND,
    title: text(m.record_tab),
    visibility: AUTHENTICATED,
  }),
  Ui.page({
    id: 'assessment/batch-items',
    path: '/assessment/batches/:batchId/items',
    component: Ui.react('./client/items/ItemSettingsPage'),
    layout: WORKSPACE_SHELL,
    title: text(m.items_tab),
    // the paper, and one question of it when the address opens one; also one
    // that somebody proposes and the round does not have yet
    object: { type: 'assessment-item', param: 'question', in: 'query', proposed: true },
    within: ROUND,
    visibility: AUTHENTICATED,
    slots: [
      calculatorEditorSlot,
      calculatorSummarySlot,
      questionMakingSlot,
      questionReviewSlot,
      questionBasisSlot,
      questionReadingSlot,
    ],
  }),
  // What the rail offers inside a batch, and the bar that says which batch it
  // is. Both are contributions to the workspace shell: it renders them and
  // knows nothing about batches, and this plugin names no shell of its own.
  Ui.surfaces({
    collections: [
      {
        // above the sections rather than in one: it is where a batch opens,
        // and it belongs to whoever opened it - a participant, a reviewer or
        // whoever runs the round
        collection: workspaceNavigation,
        id: 'assessment/batch-overview/rail',
        value: {
          id: 'assessment/batch-overview/rail',
          label: text(m.navigation_overview),
          target: { kind: 'page', pageId: 'assessment/batch' },
          icon: 'layout-dashboard',
          order: 0,
        },
        visibility: AUTHENTICATED,
      },
      {
        collection: workspaceNavigation,
        id: 'assessment/batch-my-entries/rail',
        value: {
          id: 'assessment/batch-my-entries/rail',
          label: text(m.entry_tab),
          target: { kind: 'page', pageId: 'assessment/batch-my-entries' },
          icon: 'file-text',
          capability: 'assessment/personal',
          order: 2,
          group: 'assessment/batch-personal',
        },
        visibility: AUTHENTICATED,
      },
      {
        collection: workspaceNavigation,
        id: 'assessment/batch-my-result/rail',
        value: {
          id: 'assessment/batch-my-result/rail',
          label: text(m.result_tab),
          target: { kind: 'page', pageId: 'assessment/batch-my-result' },
          icon: 'chart-column',
          capability: 'assessment/personal',
          order: 4,
          group: 'assessment/batch-personal',
        },
        visibility: AUTHENTICATED,
      },
      {
        collection: workspaceNavigation,
        id: 'assessment/batch-reviews/rail',
        value: {
          id: 'assessment/batch-reviews/rail',
          label: text(m.review_tab),
          target: { kind: 'page', pageId: 'assessment/batch-reviews' },
          icon: 'inbox',
          capability: 'assessment/review',
          order: 6,
          group: 'assessment/batch-work',
        },
        visibility: permissionOf('assessment.review.process'),
      },
      {
        collection: workspaceNavigation,
        id: 'assessment/batch-record/rail',
        value: {
          id: 'assessment/batch-record/rail',
          label: text(m.record_tab),
          target: { kind: 'page', pageId: 'assessment/batch-record' },
          icon: 'stamp',
          capability: 'assessment/record',
          order: 8,
          group: 'assessment/batch-work',
        },
        visibility: permissionOf('assessment.entry.record'),
      },
      {
        collection: workspaceNavigation,
        id: 'assessment/batch-items/rail',
        value: {
          id: 'assessment/batch-items/rail',
          label: text(m.items_tab),
          target: { kind: 'page', pageId: 'assessment/batch-items' },
          icon: 'list-checks',
          capability: 'assessment/manage',
          order: 15,
          group: 'assessment/batch-admin',
        },
        visibility: permissionOf('assessment.batch.manage'),
      },
      {
        collection: workspaceNavigation,
        id: 'assessment/batch-phases/rail',
        value: {
          id: 'assessment/batch-phases/rail',
          label: text(m.navigation_phases),
          target: { kind: 'page', pageId: 'assessment/batch-phases' },
          icon: 'calendar-clock',
          capability: 'assessment/manage',
          order: 10,
          group: 'assessment/batch-admin',
        },
        visibility: permissionOf('assessment.batch.manage'),
      },
      {
        collection: workspaceNavigation,
        id: 'assessment/batch-results/rail',
        value: {
          id: 'assessment/batch-results/rail',
          label: text(m.participantResults_tab),
          target: { kind: 'page', pageId: 'assessment/batch-results' },
          icon: 'users',
          capability: 'assessment/results',
          order: 20,
          group: 'assessment/batch-admin',
        },
        visibility: AUTHENTICATED,
      },
      {
        collection: workspaceNavigation,
        id: 'assessment/batch-claims/rail',
        value: {
          id: 'assessment/batch-claims/rail',
          label: text(m.records_tab),
          target: { kind: 'page', pageId: 'assessment/batch-claims' },
          icon: 'table-2',
          capability: 'assessment/claims',
          order: 22,
          group: 'assessment/batch-admin',
        },
        visibility: AUTHENTICATED,
      },
      {
        collection: workspaceNavigation,
        id: 'assessment/batch-statistics/rail',
        value: {
          id: 'assessment/batch-statistics/rail',
          label: text(m.statistics_title),
          target: { kind: 'page', pageId: 'assessment/batch-statistics' },
          icon: 'chart-line',
          capability: 'assessment/statistics',
          order: 24,
          group: 'assessment/batch-admin',
        },
        visibility: AUTHENTICATED,
      },
      {
        collection: workspaceNavigation,
        id: 'assessment/batch-access/rail',
        value: {
          id: 'assessment/batch-access/rail',
          label: text(m.navigation_access),
          target: { kind: 'page', pageId: 'assessment/batch-access' },
          icon: 'shield-check',
          capability: 'assessment/manage',
          order: 30,
          group: 'assessment/batch-admin',
        },
        visibility: permissionOf('assessment.batch.manage'),
      },
      {
        collection: workspaceNavigation,
        id: 'assessment/batch-settings/rail',
        value: {
          id: 'assessment/batch-settings/rail',
          label: text(m.navigation_settings),
          target: { kind: 'page', pageId: 'assessment/batch-settings' },
          icon: 'settings',
          capability: 'assessment/manage',
          order: 40,
          group: 'assessment/batch-admin',
        },
        visibility: permissionOf('assessment.batch.manage'),
      },
    ],
    slots: [
      {
        key: workspaceContext.key,
        id: 'assessment/batch-context',
        component: Ui.react('./client/batch/RoundHead'),
        visibility: AUTHENTICATED,
      },
      {
        // how many things wait on the reader, beside the page that lists
        // them all, whatever they are in the round
        key: workspaceNavigationBadge.key,
        id: 'assessment/desk-waiting',
        component: Ui.react('./client/desk/DeskBadge'),
        visibility: AUTHENTICATED,
      },
      {
        // how many are waiting, beside the rail entry that opens them: a
        // number the manifest cannot carry, because it changes while the
        // reviewer works
        key: workspaceNavigationBadge.key,
        id: 'assessment/reviews-waiting',
        component: Ui.react('./client/review/QueueBadge'),
        visibility: permissionOf('assessment.review.process'),
      },
      {
        // a dot beside the administration entries with something waiting
        // behind them, the same things the overview's desk lists (§32.97)
        key: workspaceNavigationBadge.key,
        id: 'assessment/batch-admin-alerts',
        component: Ui.react('./client/batch/AdminAlertBadge'),
        visibility: permissionOf('assessment.batch.manage'),
      },
    ],
  }),
  // What the rounds keep about one person, among the sides of them: the ones
  // they take part in and what they filed. The page of a person knows nothing
  // of rounds, and each answer is of the rounds the reader may look into.
  Ui.surfaces({
    collections: [
      {
        collection: personSections,
        id: ROUNDS_SIDE,
        value: { id: ROUNDS_SIDE, label: text(m.person_batchesTab), order: 10 },
        visibility: permissionOf('assessment.batch.manage'),
      },
      {
        collection: personSections,
        id: CLAIMS_SIDE,
        value: { id: CLAIMS_SIDE, label: text(m.person_entriesTab), order: 12 },
        visibility: permissionOf('assessment.batch.manage'),
      },
    ],
    slots: [
      {
        key: personSection.key,
        id: ROUNDS_SIDE,
        component: Ui.react('./client/person/RoundsSide'),
        visibility: permissionOf('assessment.batch.manage'),
        help: partHelp.personRounds,
      },
      {
        key: personSection.key,
        id: CLAIMS_SIDE,
        component: Ui.react('./client/person/ClaimsSide'),
        visibility: permissionOf('assessment.batch.manage'),
        help: partHelp.personClaims,
      },
      {
        key: personAside.key,
        id: ROUNDS_SIDE,
        component: Ui.react('./client/person/RoundsAside'),
        order: 10,
        visibility: permissionOf('assessment.batch.manage'),
      },
    ],
  }),
  // the rounds the reader is in, under their own account: no permission
  // beyond being signed in, since the api answers about nobody else
  Ui.slot({
    key: accountNavigationFigure.key,
    id: 'assessment/account-batches',
    component: Ui.react('./client/person/MyRoundsFigure'),
    visibility: AUTHENTICATED,
  }),
  Ui.slot({
    key: accountAside.key,
    id: 'assessment/account-batches',
    component: Ui.react('./client/person/MyRoundsAside'),
    order: 30,
    visibility: AUTHENTICATED,
  }),
  Ui.page({
    id: 'assessment/account-batches',
    path: '/account/batches',
    component: Ui.react('./client/person/MyBatchesPage'),
    layout: ACCOUNT_SHELL,
    title: text(m.person_batchesTab),
    visibility: AUTHENTICATED,
  }),
  Ui.surfaces({
    collections: [
      // a heading of its own in the reader's account: the rounds they are in
      // are not a fact about their account
      {
        collection: navigationGroups,
        id: 'assessment/account',
        value: {
          id: 'assessment/account',
          label: text(m.navGroup_userDetail),
          order: 20,
        },
        visibility: PUBLIC,
      },
      {
        collection: accountNavigation,
        id: ACCOUNT_ROUNDS,
        value: {
          id: ACCOUNT_ROUNDS,
          label: text(m.person_batchesTab),
          target: { kind: 'page', pageId: 'assessment/account-batches' },
          icon: 'graduation-cap',
          order: 10,
          group: 'assessment/account',
        },
        visibility: AUTHENTICATED,
      },
      // A grant confined to one round, explained: authorization knows it
      // names an `assessment/batch`, and this is the plugin that knows what
      // the round is called and where it is administered. Keyed by kind, so
      // the grants screen renders this one renderer for this kind and
      // nobody else's.
      {
        collection: resourceGrantPresenters,
        id: 'assessment/batch-grant',
        value: {
          id: 'assessment/batch-grant',
          namespace: 'assessment',
          type: 'batch',
          renderer: 'assessment/batch-grant',
        },
        visibility: AUTHENTICATED,
      },
    ],
    slots: [
      {
        key: resourceGrantRenderer.key,
        id: 'assessment/batch-grant',
        component: Ui.react('./client/access/BatchGrantPresenter'),
        visibility: AUTHENTICATED,
      },
    ],
  }),
  Api.group(assessmentApiGroup, assessmentApiHandlers),
  Plugin.layer(serviceLayer),
  // The narrow face other plugins consume about a round's administration.
  // An opaque layer like every service here: a consumer's opaque layer may
  // depend only on layers the descriptor `dependsOn` topology guarantees
  // are built below it, which is exactly how the formula plugin already
  // consumes rbac and the database - and how it will consume this.
  Plugin.layer(configurationAccessLayer),
  Plugin.layer(scoringAuthoringAccessLayer),
  Plugin.layer(scoringUsesLayer),
  // questions another plugin proposes, through the editor's own gauntlet;
  // it consumes the service above by declaration order
  Plugin.layer(itemCandidatesLayer),
  // who reads what another plugin keeps of a question or a claim
  Plugin.layer(readersLayer),
  // a round as its pages tell of it, for whoever tells of it in words
  Plugin.layer(readingLayer),
  Plugin.layer(roundMakingLayer),
  // a claim as it is, for whoever holds it against its material
  Plugin.layer(claimsLayer),
  // the round as it stood at a moment, for whoever publishes what it came to
  Plugin.layer(roundHistoryLayer),
  // the live bus: one LISTEN session fanned out to the open connections;
  // handlers reach it through the service graph like any other service
  Plugin.layer(AssessmentLive.layer),
  // provided the service rather than merged with it: the fibers consume the
  // service and export nothing, so they stay out of everybody else's graph.
  // The live bus arrives from the layer above by declaration order, so the
  // phase loop hears the same plan-changed announcements the browsers do
  Plugin.layer(schedulerLayer.pipe(Layer.provide(serviceLayer))),
  ...helpTopics,
)

export default plugin

// the handler layers stay named exports beside the descriptor: tests build
// single groups from them, and a value export costs nothing
export { assessmentApiHandlers as apiHandlers } from './server/http/index.ts'
