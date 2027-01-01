import { Effect, Schema as S } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import type { ScoringRuntimeCatalog } from '@qualy/plugin-assessment/plugin'
import { assessmentTerms } from '@qualy/plugin-assessment/terms'
import { PublicationReading } from '@qualy/plugin-assessment-publication/plugin'
import { Assistant, type ResultCard } from '@qualy/plugin-assistant/plugin'
import { text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { BATCH } from '../items.ts'
import {
  asked,
  batchId,
  clock,
  maybe,
  moment,
  page,
  PAGE,
  paged,
  pagesOf,
} from './rounds-ability.ts'

// What the assistant can say of the publications of a round: how each stands,
// and whose result is not the same in two of them. It makes, decides and ends
// none (docs/assessment-design.md, §32.141 ③).

const m = messageRefs<typeof M>(import.meta.url)

export const publications = Assistant.capability({
  code: 'assessment.publications',
  name: text(m.cap_publications),
  icon: 'file-check',
  permission: 'assistant.use',
  purpose: { id: 'assessment.publications.answers', label: text(m.cap_publicationsPurpose) },
  data: [{ id: 'assistant.publications', label: text(m.cap_publicationsData), class: 'personal' }],
  objects: [],
  operations: {},
  guide: `Tell how the publications of a batch stand and what changed between them, out of what these tools return and out of nothing else. Nothing here publishes, changes or ends one: that is done on the page of publications.
A publication is a copy of the results as of one moment. It does not change when a claim is decided afterwards: what has come to be different since is told by publication_differences with "now", and what is different from the one before it with "previous".
Asked about "the" publication, take the one that is open, and where none is, the latest; say which it is. Times are on the clock of the batch.
Asked what changed since the results were published, hold that one against "now", once. Nobody in the answer means that nothing changed: say so, and do not look the other publications through.
Say what changed and for how many people, and name only the largest few. Why somebody came to something else is told by the items, never guess beyond them.
Somebody who does not publish is told only of the publications shown to them and of what they came to themselves.`,
  terms: assessmentTerms,
  offers: text(m.cap_publicationsOffers),
})

const Amount = S.optional(S.String)
const list = publications.read({
  name: 'list_publications',
  description:
    'List the publications of the results of a batch, latest first: how each stands, which moment it has the results of, when it opens and closes, and how many people are in it. Somebody who does not publish is told only of those shown to them, with what they came to. 20 to a page.',
  parameters: { batchId, page },
  result: S.Struct({
    batchId: S.String,
    ...paged,
    /** whether the one who asks is somebody who publishes the results of this batch */
    publishes: S.Boolean,
    publications: S.Array(
      S.Struct({
        publicationId: S.String,
        name: S.String,
        state: S.Literals(['draft', 'scheduled', 'open', 'ended']),
        resultsAsOf: S.String,
        people: S.Int,
        opens: S.optional(S.String),
        closes: S.optional(S.String),
        yourTotal: S.optional(S.String),
      }),
    ),
  }),
  object: BATCH,
  say: ({ batchId }, outcome) => ({
    doing: text(m.step_listingPublications),
    label: text(m.step_listPublications),
    object: { id: batchId.toLowerCase() },
    outcome:
      outcome?.kind === 'done'
        ? text(m.step_publicationsInAll, { count: outcome.result.total })
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_listingPublications) }),
  card: ({ batchId, publications, publishes, total }): ResultCard | undefined =>
    publications.length === 0
      ? undefined
      : {
          title: text(m.card_publications),
          blocks: [
            {
              kind: 'things',
              items: publications.map(({ name, state, resultsAsOf, yourTotal }) => ({
                name,
                about: text(m.card_asOf, { at: moment(resultsAsOf) }),
                end: yourTotal ?? publicationWord[state],
              })),
              total,
            },
          ],
          page: {
            id: publishes ? 'assessment-publication/manage' : 'assessment-publication/round',
            within: { type: BATCH, id: batchId },
          },
        },
})

const publicationWord = {
  draft: text(m.card_publicationDraft),
  scheduled: text(m.card_publicationScheduled),
  open: text(m.card_publicationOpen),
  ended: text(m.card_publicationEnded),
} as const

const differences = publications.read({
  name: 'publication_differences',
  description:
    'Whose result in a publication is not the same as in the one before it, or as it is in the batch now: from what to what, in points and in place, and in which items. The largest first, 20 to a page. Only for somebody who publishes.',
  parameters: {
    publicationId: uuidInput,
    against: S.Literals(['previous', 'now']),
    page,
  },
  result: S.Struct({
    ...paged,
    people: S.Array(
      S.Struct({
        name: S.String,
        number: S.optional(S.String),
        unit: S.optional(S.String),
        what: S.Literals(['joined', 'left', 'unscored', 'changed']),
        from: Amount,
        to: Amount,
        placeFrom: S.optional(S.Int),
        placeTo: S.optional(S.Int),
        items: S.Array(S.Struct({ item: S.String, from: S.String, to: S.String })),
      }),
    ),
  }),
  say: (_, outcome) => ({
    doing: text(m.step_comparing),
    label: text(m.step_compare),
    outcome:
      outcome?.kind === 'done'
        ? text(m.step_peopleInAll, { count: outcome.result.total })
        : undefined,
  }),
  forming: () => ({ doing: text(m.step_comparing) }),
  card: ({ people, total }): ResultCard | undefined =>
    people.length === 0
      ? undefined
      : {
          title: text(m.card_differences),
          blocks: [
            {
              kind: 'table',
              columns: [text(m.card_name), text(m.card_before), text(m.card_after)],
              rows: people.map(({ name, from, to }) => [name, from ?? '', to ?? '']),
              total,
            },
          ],
        },
})

export const publicationTools = Assistant.tools(
  publications,
  { list, differences },
  Effect.gen(function* () {
    const published = yield* PublicationReading
    const late = yield* Effect.context<ScoringRuntimeCatalog>()
    const told = <A, E extends { readonly _tag: string }>(
      effect: Effect.Effect<A, E, ScoringRuntimeCatalog>,
    ) => asked(Effect.provideContext(effect, late))
    return {
      list: ({ batchId, page = 1 }, { principal }) =>
        Effect.map(
          told(published.list(batchId.toLowerCase(), { page, limit: PAGE }, principal)),
          ({ items, total, page, timezone, publishes }) => {
            const at = clock(timezone)
            return {
              batchId: batchId.toLowerCase(),
              total,
              page,
              pages: pagesOf(total, PAGE),
              publishes,
              publications: items.map((one) => ({
                publicationId: one.id,
                name: one.name,
                state: one.state,
                resultsAsOf: at(one.asOf)!,
                people: one.people,
                ...maybe('opens', at(one.opensAt)),
                ...maybe('closes', at(one.closesAt)),
                ...maybe('yourTotal', one.ownTotal),
              })),
            }
          },
        ),
      differences: ({ publicationId, against, page = 1 }, { principal }) =>
        Effect.map(
          told(
            published.differences(
              publicationId.toLowerCase(),
              against,
              { page, limit: PAGE },
              principal,
            ),
          ),
          ({ items, total, page }) => ({
            total,
            page,
            pages: pagesOf(total, PAGE),
            people: items.map((one) => ({
              name: one.name,
              ...maybe('number', one.number),
              ...maybe('unit', one.unit),
              what: one.kind,
              ...maybe('from', one.from),
              ...maybe('to', one.to),
              ...maybe('placeFrom', one.placeFrom),
              ...maybe('placeTo', one.placeTo),
              items: one.items.map(({ title, from, to }) => ({ item: title, from, to })),
            })),
          }),
        ),
    }
  }),
)
