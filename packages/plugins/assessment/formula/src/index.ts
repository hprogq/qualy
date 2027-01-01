import { formulaReviewSlot } from './surfaces.ts'
import { Effect } from 'effect'
import { Plugin } from '@qualy/plugin-kit'
import { Browser } from '@qualy/plugin-kit/browser'
import { Db } from '@qualy/plugin-database/plugin'
import { Api } from '@qualy/api-kit/plugin'
import { Access } from '@qualy/rbac-contract/plugin'
import { Audit } from '@qualy/audit-contract/plugin'
import { Ui } from '@qualy/plugin-ui-registry/plugin'
import { News, Scoring } from '@qualy/plugin-assessment/plugin'
import {
  calculatorAuthoringOptions,
  calculatorEditorSlot,
  calculatorSummarySlot,
} from '@qualy/plugin-assessment/surfaces'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import {
  APP_SHELL,
  applicationFigure,
  PUBLIC,
  navigationGroups,
  permissionOf,
} from '@qualy/ui-contract'
import type * as M from '#messages'
import { formulaActions } from './actions.ts'
import { formulaApiGroup } from './api.ts'
import { compositeForeignKeys, entities } from './db/entities.ts'
import { Formulas } from './language/plugin.ts'
import { permissions } from './permissions.ts'
import { formulaAuthoringPolicy } from './scoring/authoring-policy.ts'
import { FORMULA_REF, formula1 } from './scoring/formula-calculator.ts'
import { BindableFormulaCatalog } from './server/binding-catalog.ts'
import { formulaApiHandlers } from './server/handlers.ts'
import { FormulaLibrary } from './server/library.ts'
import { servicesLayer } from './server/services.ts'
import { helpTopics, partHelp } from './help.ts'

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

// The formula library: scoring rules people write, compiled and frozen into
// immutable versions. This plugin owns authoring and publication, and scores
// by what was published. What formulas are written in is not its own: every
// language is a plugin beside it, and none is named here.

const plugin = Plugin.define(
  '@qualy/plugin-assessment-formula',
  {
    dependsOn: [
      '@qualy/plugin-assessment',
      '@qualy/plugin-audit',
      '@qualy/plugin-auth',
      '@qualy/plugin-database',
      '@qualy/plugin-org',
      '@qualy/plugin-rbac',
      '@qualy/plugin-sandbox',
      '@qualy/plugin-ui-registry',
    ],
  },
  Db.entities(entities, {
    compositeForeignKeys,
    // org owns the tenant these tables hang on and the units a share scope
    // points at; auth owns the people a template names as its author
    dependsOn: ['@qualy/plugin-org', '@qualy/plugin-auth'],
  }),
  // A heading of its own inside the library: the library is one application,
  // and what is filed in it is not all one kind of thing.
  Ui.surfaces({
    collections: [
      {
        collection: navigationGroups,
        id: 'assessment-formula/library',
        value: {
          id: 'assessment-formula/library',
          label: text(m.navGroup_library),
          order: 10,
          parent: 'library/main',
        },
        visibility: PUBLIC,
      },
    ],
  }),
  Access.permissions('assessment-formula', permissions),
  // what formulas are written in: each language is a plugin of its own
  Formulas.provider,
  // the arithmetic of a published formula, for a page that sets what it is told
  Browser.module('./client/browser'),
  // what a question can be scored by: one published version, by its exact id
  ...Scoring.calculator(formula1),
  Scoring.authoringPolicy(formulaAuthoringPolicy),
  // a question goes on by the version it was given, and whoever could give it
  // a later one is told that there is one
  News.tell({
    key: 'assessment-formula/later',
    name: text(m.news_formula),
    how: 'newer',
    part: 'scoring',
    bind: Effect.map(BindableFormulaCatalog, (catalog) => ({
      of: (tenantId, batchId, { userId }) =>
        Effect.map(catalog.boundIn(tenantId, batchId, userId), (bound) =>
          bound.flatMap(({ itemId, later }) => (later === null ? [] : [itemId])),
        ),
    })),
  }),
  Audit.actions('assessment-formula', formulaActions),
  Plugin.layer(servicesLayer),
  Api.group(formulaApiGroup, formulaApiHandlers),
  Ui.page({
    id: 'assessment-formula/list',
    path: '/library/formulas',
    component: Ui.react('./client/FormulaListPage'),
    layout: APP_SHELL,
    title: text(m.list_title),
    visibility: permissionOf('assessment.formula.author'),
    navigation: {
      label: text(m.navigation_formulas),
      icon: 'sigma',
      order: 20,
      group: 'assessment-formula/library',
    },
  }),
  Ui.page({
    id: 'assessment-formula/templates',
    path: '/library/formula-templates',
    component: Ui.react('./client/FormulaTemplatesPage'),
    layout: APP_SHELL,
    title: text(m.templates_title),
    // the same capability the library itself takes: the only thing to do
    // with a template is start a formula of your own from it
    visibility: permissionOf('assessment.formula.author'),
    navigation: {
      label: text(m.navigation_templates),
      icon: 'file-text',
      order: 30,
      group: 'assessment-formula/library',
    },
  }),
  Ui.slot({
    key: applicationFigure.key,
    id: 'assessment-formula/figures',
    component: Ui.react('./client/FrontFigures'),
    visibility: permissionOf('assessment.formula.author'),
  }),
  Ui.object({
    type: 'formula',
    label: text(m.object_formula),
    icon: 'square-function',
    version: (revision) => text(m.object_revision, { revision }),
    bind: Effect.map(
      FormulaLibrary,
      (library) =>
        (id, { principal }) =>
          Effect.map(
            library.getFunction(id, principal),
            ({ function: { name, draftRevision } }) => ({
              name,
              version: String(draftRevision),
            }),
          ),
    ),
  }),
  Ui.page({
    id: 'assessment-formula/editor',
    path: '/library/formulas/:functionId',
    object: { type: 'formula', param: 'functionId' },
    component: Ui.react('./client/FormulaEditorPage'),
    layout: APP_SHELL,
    title: text(m.list_title),
    visibility: permissionOf('assessment.formula.author'),
    slots: [formulaReviewSlot],
  }),
  // this plugin's arithmetic in the question editor: an option of the
  // chooser, the seat beside it, and the line a question is summed up in. The
  // components stay internal: the registry builds its import from the
  // reference here, so a package export would only widen what neighbours can
  // reach
  Ui.surfaces({
    collections: [
      {
        collection: calculatorAuthoringOptions,
        id: 'assessment-formula/calculator',
        value: {
          ref: FORMULA_REF,
          label: text(m.binding_calculator),
          says: text(m.binding_says),
          picture: 'rule',
          order: 20,
        },
        visibility: permissionOf('assessment.batch.manage'),
      },
    ],
    slots: [
      {
        key: calculatorEditorSlot.key,
        id: 'assessment-formula/calculator-editor',
        component: Ui.react('./client/CalculatorEditor'),
        visibility: permissionOf('assessment.batch.manage'),
        help: partHelp.usingOne,
        order: 20,
      },
      {
        key: calculatorSummarySlot.key,
        id: 'assessment-formula/calculator-summary',
        component: Ui.react('./client/CalculatorSummary'),
        visibility: permissionOf('assessment.batch.manage'),
        order: 20,
      },
    ],
  }),
  ...helpTopics,
)

export default plugin
