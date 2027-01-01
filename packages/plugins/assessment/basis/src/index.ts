import { Effect, Layer } from 'effect'
import { Api } from '@qualy/api-kit/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { Basis, News, QuestionPart } from '@qualy/plugin-assessment/plugin'
import {
  questionBasisSlot,
  questionReadingSlot,
  reviewBasisSlot,
  reviewPieceSlot,
  roundSettingFigureSlot,
  roundSettings,
  roundSettingSlot,
} from '@qualy/plugin-assessment/surfaces'
import { Db } from '@qualy/plugin-database/plugin'
import { Plugin } from '@qualy/plugin-kit'
import { Storage } from '@qualy/plugin-storage/plugin'
import { Tasks } from '@qualy/plugin-tasks/server'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { Access } from '@qualy/rbac-contract/plugin'
import { literal, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import {
  APP_SHELL,
  applicationFigure,
  AUTHENTICATED,
  navigationGroups,
  permissionOf,
  PUBLIC,
} from '@qualy/ui-contract'
import type * as M from '#messages'
import { keepingBooks } from './ability.ts'
import { basisActions } from './actions.ts'
import { basisApiGroup } from './api.ts'
import { keepingLayer } from './charters/exchanges.ts'
import { readHandler } from './charters/reading.ts'
import { drawHandler } from './charters/drawing.ts'
import {
  ClausePictures,
  OriginalFiles,
  PagePictures,
  RoundClausePictures,
} from './charters/files.ts'
import { Charters, chartersLayer } from './charters/service.ts'
import { compositeForeignKeys, entities } from './db/entities.ts'
import { drawSourceHandler } from './dictionaries/drawing.ts'
import { readSourceHandler } from './dictionaries/scanning.ts'
import { DictionaryFiles } from './dictionaries/content.ts'
import { Dictionaries, dictionariesLayer } from './dictionaries/service.ts'
import { tidyHandler } from './charters/tidying.ts'
import { finderOver, keeper } from './keeper.ts'
import { MANAGE, permissions } from './permissions.ts'
import { reviewPointsLayer } from './points/service.ts'
import { keptBasis } from './question/held.ts'
import { basisNews } from './question/news.ts'
import { takeBasis } from './question/taking.ts'
import { PART } from './question/words.ts'
import { regulationsLayer } from './reading/regulations.ts'
import { BasisReading, basisReadingLayer } from './reading/service.ts'
import { placeHandler } from './search/indexing.ts'
import { basisApiHandlers } from './server/http/index.ts'
import { helpTopics, partHelp } from './help.ts'

// What claims are judged by, besides the rule written on a question: the
// points the people who run a round agreed on, and the regulations of the
// institution, out of its own files.
//
// A file is read once, cut into the clauses people refer to, proofread and
// published; a question of a round then goes by some of them, in the words
// they had. Models help where an institution lets them, and nothing here
// needs them to.

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

/** what the reviewers of a round go by, among its settings */
const POINTS = 'assessment-basis/points'

const plugin = Plugin.define(
  '@qualy/plugin-assessment-basis',
  {
    dependsOn: [
      '@qualy/plugin-assessment',
      '@qualy/plugin-audit',
      '@qualy/plugin-auth',
      '@qualy/plugin-database',
      '@qualy/plugin-documents',
      '@qualy/plugin-llm',
      '@qualy/plugin-org',
      '@qualy/plugin-rbac',
      '@qualy/plugin-secrets',
      '@qualy/plugin-storage',
      '@qualy/plugin-tasks',
      '@qualy/plugin-ui-registry',
    ],
  },
  Db.entities([...entities], {
    compositeForeignKeys,
    // org owns the units charters belong to, storage the files they are, and
    // assessment the questions that go by them
    dependsOn: ['@qualy/plugin-org', '@qualy/plugin-storage', '@qualy/plugin-assessment'],
    baselineDir: 'db/baseline',
  }),
  Access.permissions('assessment-basis', permissions),
  Audit.actions('assessment-basis', basisActions),
  keepingBooks,
  Basis.keep(keeper),
  // it is saved with the question, and every version of the question says what it was
  QuestionPart.keep(keptBasis),
  QuestionPart.write({ key: PART, bind: takeBasis }),
  News.tell({
    key: 'assessment-basis/clauses',
    name: text(m.news_clauses),
    how: 'newer',
    part: 'basis',
    bind: basisNews('clauses'),
  }),
  News.tell({
    key: 'assessment-basis/dictionaries',
    name: text(m.news_dictionaries),
    how: 'newer',
    part: 'basis',
    bind: basisNews('dictionaries'),
  }),
  News.tell({
    key: 'assessment-basis/withdrawn-charters',
    name: text(m.news_charters),
    how: 'withdrawn',
    part: 'basis',
    bind: basisNews('charters'),
  }),
  News.tell({
    key: 'assessment-basis/withdrawn-dictionaries',
    name: text(m.news_dictionaries),
    how: 'withdrawn',
    part: 'basis',
    bind: basisNews('lists'),
  }),
  Basis.find({ bind: Effect.map(Dictionaries, finderOver) }),
  Storage.readContext(
    OriginalFiles,
    Effect.map(Charters, (charters) => ({
      authorize: ({ principal, context, attachmentIds }) =>
        Effect.map(charters.original(principal, context.charterId, context.editionId), (own) =>
          attachmentIds.filter((id) => id === own),
        ),
    })),
  ),
  Storage.readContext(
    PagePictures,
    Effect.map(Charters, (charters) => ({
      authorize: ({ principal, context, attachmentIds }) =>
        charters.pictures(principal, context.charterId, attachmentIds),
    })),
  ),
  Storage.readContext(
    DictionaryFiles,
    Effect.map(Dictionaries, (dictionaries) => ({
      authorize: ({ principal, context, attachmentIds }) =>
        dictionaries.sourcesAmong(principal, context.dictionaryId, attachmentIds),
    })),
  ),
  Storage.readContext(
    ClausePictures,
    Effect.map(BasisReading, (reading) => ({
      authorize: ({ principal, context, attachmentIds }) =>
        Effect.map(reading.pictures(principal, context.itemId, context.clauseId), (own) =>
          attachmentIds.filter((id) => own.includes(id)),
        ),
    })),
  ),
  Storage.readContext(
    RoundClausePictures,
    Effect.map(Charters, (charters) => ({
      authorize: ({ principal, context, attachmentIds }) =>
        Effect.map(charters.picturesFor(principal, context.batchId, context.clauseId), (own) =>
          attachmentIds.filter((id) => own.includes(id)),
        ),
    })),
  ),
  Ui.surfaces({
    collections: [
      {
        collection: navigationGroups,
        id: 'assessment-basis/library',
        value: {
          id: 'assessment-basis/library',
          label: text(m.navGroup_library),
          order: 20,
          parent: 'library/main',
        },
        visibility: PUBLIC,
      },
    ],
  }),
  // whoever may open the settings of a round is asked by the round itself
  Ui.surfaces({
    collections: [
      {
        collection: roundSettings,
        id: POINTS,
        value: { id: POINTS, label: text(m.points_title), order: 10 },
        visibility: AUTHENTICATED,
      },
    ],
    slots: [
      {
        key: roundSettingSlot.key,
        id: POINTS,
        component: Ui.react('./client/points/RoundPoints'),
        visibility: AUTHENTICATED,
        help: partHelp.roundPoints,
      },
      {
        key: roundSettingFigureSlot.key,
        id: POINTS,
        component: Ui.react('./client/points/RoundPointsFigure'),
        visibility: AUTHENTICATED,
      },
      {
        key: questionBasisSlot.key,
        id: 'assessment-basis/question',
        component: Ui.react('./client/question/QuestionBasis'),
        visibility: AUTHENTICATED,
        help: partHelp.questionBasis,
      },
      {
        key: questionReadingSlot.key,
        id: 'assessment-basis/question-clauses',
        component: Ui.react('./client/reading/QuestionReading'),
        visibility: AUTHENTICATED,
        help: partHelp.questionReading,
      },
      {
        key: reviewBasisSlot.key,
        id: 'assessment-basis/claim',
        component: Ui.react('./client/bench/ClaimBasis'),
        visibility: AUTHENTICATED,
        help: partHelp.claimBasis,
      },
      {
        key: reviewPieceSlot.key,
        id: 'assessment-basis/clause',
        component: Ui.react('./client/bench/ClausePiece'),
        visibility: AUTHENTICATED,
      },
    ],
  }),
  Ui.object({
    type: 'assessment-charter',
    label: text(m.object_charter),
    icon: 'scroll-text',
    version: (label) => literal(label),
    bind: Effect.map(
      Charters,
      (charters) =>
        (id, { principal }) =>
          charters.glance(principal, id),
    ),
  }),
  Ui.object({
    type: 'assessment-dictionary',
    label: text(m.object_dictionary),
    icon: 'table-2',
    bind: Effect.map(
      Dictionaries,
      (dictionaries) =>
        (id, { principal }) =>
          Effect.map(dictionaries.name(principal, id), (name) => ({ name })),
    ),
  }),
  Ui.page({
    id: 'assessment-basis/charter',
    path: '/library/charters/:charterId',
    component: Ui.react('./client/CharterPage'),
    layout: APP_SHELL,
    object: { type: 'assessment-charter', param: 'charterId' },
    title: text(m.library_title),
    visibility: permissionOf(MANAGE),
  }),
  Ui.page({
    id: 'assessment-basis/charters',
    path: '/library/charters',
    component: Ui.react('./client/ChartersPage'),
    layout: APP_SHELL,
    title: text(m.library_title),
    visibility: permissionOf(MANAGE),
    navigation: {
      label: text(m.library_title),
      icon: 'scroll-text',
      // the library opens on whichever of all its pages comes first: the formulas
      order: 40,
      group: 'assessment-basis/library',
    },
  }),
  Ui.page({
    id: 'assessment-basis/dictionary',
    path: '/library/dictionaries/:dictionaryId',
    component: Ui.react('./client/DictionaryPage'),
    layout: APP_SHELL,
    object: { type: 'assessment-dictionary', param: 'dictionaryId' },
    title: text(m.dictionaries_title),
    visibility: permissionOf(MANAGE),
  }),
  Ui.page({
    id: 'assessment-basis/dictionaries',
    path: '/library/dictionaries',
    component: Ui.react('./client/DictionariesPage'),
    layout: APP_SHELL,
    title: text(m.dictionaries_title),
    visibility: permissionOf(MANAGE),
    navigation: {
      label: text(m.dictionaries_title),
      icon: 'table-2',
      order: 50,
      group: 'assessment-basis/library',
    },
  }),
  Ui.slot({
    key: applicationFigure.key,
    id: 'assessment-basis/figures',
    component: Ui.react('./client/FrontFigures'),
    visibility: permissionOf(MANAGE),
  }),
  Plugin.layer(
    Layer.mergeAll(
      reviewPointsLayer,
      basisReadingLayer.pipe(Layer.provideMerge(dictionariesLayer)),
      regulationsLayer.pipe(Layer.provideMerge(chartersLayer)),
      keepingLayer,
      Layer.effectDiscard(
        Effect.gen(function* () {
          const tasks = yield* Tasks
          yield* tasks.handle(readHandler)
          yield* tasks.handle(drawHandler)
          yield* tasks.handle(readSourceHandler)
          yield* tasks.handle(drawSourceHandler)
          yield* tasks.handle(tidyHandler)
          yield* tasks.handle(placeHandler)
        }),
      ),
    ),
  ),
  Api.group(basisApiGroup, basisApiHandlers),
  ...helpTopics,
)

export default plugin
