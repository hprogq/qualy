import { Effect } from 'effect'
import { Regulations } from '@qualy/plugin-assessment-basis/plugin'
import type { Ask, PlaceAsk } from '@qualy/plugin-assistant/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { CLAUSES } from '../items.ts'

// What to begin with, by the page it is offered on (places.ts). Each is
// something the tools of its ability can answer: what they cannot read is not
// offered.

const m = messageRefs<typeof M>(import.meta.url)

const ask = <const Name extends string>(all: Readonly<Record<Name, Ask>>) => all

export const asks = ask({
  // ---- the questions of a round
  clauses: {
    icon: 'scroll-text',
    label: text(m.ask_clauses),
    says: text(m.ask_clausesSays),
    hint: text(m.ask_clausesHint),
    material: { from: CLAUSES, act: text(m.ask_clausesAct) },
  },
  paste: {
    icon: 'clipboard-list',
    label: text(m.ask_paste),
    hint: text(m.ask_pasteHint),
    fill: text(m.ask_pasteFill),
  },
  missing: {
    icon: 'search-check',
    label: text(m.ask_missing),
    says: text(m.ask_missingSays),
    hint: text(m.ask_missingHint),
  },
  explain: {
    icon: 'sigma',
    label: text(m.ask_explain),
    says: text(m.ask_explainSays),
    hint: text(m.ask_explainHint),
  },
  check: {
    icon: 'scale',
    label: text(m.ask_check),
    says: text(m.ask_checkSays),
    hint: text(m.ask_checkHint),
  },
  fields: {
    icon: 'list-checks',
    label: text(m.ask_fields),
    says: text(m.ask_fieldsSays),
    hint: text(m.ask_fieldsHint),
  },
  change: {
    icon: 'pen-line',
    label: text(m.ask_change),
    hint: text(m.ask_changeHint),
    wants: text(m.ask_changeWants),
  },
  // ---- formulas
  write: {
    icon: 'square-function',
    label: text(m.ask_write),
    hint: text(m.ask_writeHint),
    fill: text(m.ask_writeFill),
  },
  test: {
    icon: 'search-check',
    label: text(m.ask_test),
    says: text(m.ask_testSays),
    hint: text(m.ask_testHint),
  },
  tell: {
    icon: 'book-open-text',
    label: text(m.ask_tell),
    says: text(m.ask_tellSays),
    hint: text(m.ask_tellHint),
  },
  cases: {
    icon: 'list-plus',
    label: text(m.ask_cases),
    says: text(m.ask_casesSays),
    hint: text(m.ask_casesHint),
  },
  // ---- regulations
  find: {
    icon: 'book-open-text',
    label: text(m.ask_find),
    hint: text(m.ask_findHint),
    wants: text(m.ask_findWants),
  },
  sum: {
    icon: 'text-align-start',
    label: text(m.ask_sum),
    says: text(m.ask_sumSays),
    hint: text(m.ask_sumHint),
  },
  look: {
    icon: 'scan-search',
    label: text(m.ask_look),
    hint: text(m.ask_lookHint),
    wants: text(m.ask_lookWants),
  },
})

/** a clause the question on the page goes by says something else by now */
export const changed: PlaceAsk<Regulations> = {
  icon: 'git-compare-arrows',
  label: text(m.ask_changed),
  says: text(m.ask_changedSays),
  hint: text(m.ask_changedHint),
  due: Effect.map(
    Regulations,
    (regulations) =>
      ({ id }, { principal, locale }) =>
        Effect.map(regulations.ofQuestion(principal, id, locale), (clauses) =>
          clauses.some(({ since }) => since !== undefined),
        ),
  ),
}
