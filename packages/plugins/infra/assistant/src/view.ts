import { Schema as S } from 'effect'

// A conversation as its reader gets it: what is on the screen, in their
// language, and nothing behind it. No name of a tool, no parameter, no result
// and no source of anything reaches a browser this way.

/** what a thing is kept in, which the address of its page may need */
export const Place = S.Struct({ type: S.String, id: S.String })

/** something a step or a change is about */
export const Thing = S.Struct({
  type: S.String,
  /** what its kind is called */
  label: S.String,
  /** a drawing of the shared icon set, by its name */
  icon: S.String,
  /** there is none while it does not exist yet */
  id: S.NullOr(S.String),
  name: S.String,
  version: S.NullOr(S.String),
  within: S.NullOr(Place),
})
export type Thing = typeof Thing.Type

/** what became of a change that was submitted, or that it still waits */
export const ChangeStatus = S.Literals([
  'pending',
  'done',
  'failed',
  /** what it was worked out from had changed by the time somebody decided */
  'moved',
  'declined',
  'withdrawn',
  'replaced',
  /** its ability was closed, or came to have other terms */
  'expired',
])
export type ChangeStatus = typeof ChangeStatus.Type

const id = S.String
const Said = S.Struct({
  kind: S.Literal('user'),
  id,
  text: S.String,
  /** what went along: files of their own, and texts of the product's, which have a drawing and a page */
  files: S.Array(
    S.Struct({
      name: S.String,
      icon: S.NullOr(S.String),
      object: S.NullOr(Thing),
      /** a file of theirs; its id is there for as long as it can be opened */
      kept: S.NullOr(S.Struct({ id: S.NullOr(S.String), size: S.Number, pages: S.NullOr(S.Int) })),
    }),
  ),
  /** what they pointed at; where they were, if they pointed at nothing */
  on: S.Array(S.Struct({ icon: S.String, name: S.String })),
})
/** something a reply names that was found for it, by the name it has there */
export const Cited = S.Struct({
  name: S.String,
  /** what it says, in Markdown */
  text: S.String,
  object: S.NullOr(Thing),
})
export type Cited = typeof Cited.Type
/** a page a reply leads to, by the address that stands in it */
export const Linked = S.Struct({
  address: S.String,
  /** a page of the reader's own list, which has its path */
  page: S.String,
  params: S.Record(S.String, S.String),
  /** the one thing to open there */
  object: S.NullOr(Place),
})
export type Linked = typeof Linked.Type
const Written = S.Struct({
  kind: S.Literal('text'),
  id,
  text: S.String,
  cites: S.Array(Cited),
  links: S.Array(Linked),
})
const shownTotal = S.NullOr(S.Number)
const Block = S.Union([
  S.Struct({
    kind: S.Literal('figures'),
    items: S.Array(S.Struct({ label: S.String, value: S.String, note: S.NullOr(S.String) })),
  }),
  S.Struct({
    kind: S.Literal('parts'),
    items: S.Array(
      S.Struct({
        label: S.String,
        count: S.Number,
        tone: S.Literals(['done', 'going', 'ahead', 'wanting']),
      }),
    ),
  }),
  S.Struct({
    kind: S.Literal('things'),
    items: S.Array(
      S.Struct({
        name: S.String,
        about: S.NullOr(S.String),
        end: S.NullOr(S.String),
        due: S.Boolean,
        object: S.NullOr(S.Struct({ ...Place.fields, within: S.NullOr(Place) })),
      }),
    ),
    total: shownTotal,
  }),
  S.Struct({
    kind: S.Literal('table'),
    columns: S.Array(S.String),
    rows: S.Array(S.Array(S.String)),
    total: shownTotal,
  }),
])
/** what a step found, as it is looked at where a reply puts it */
export const Shown = S.Struct({
  /** what a reply calls it by */
  number: S.Int,
  title: S.String,
  note: S.NullOr(S.String),
  blocks: S.Array(Block),
  page: S.NullOr(
    S.Struct({
      id: S.String,
      object: S.NullOr(Place),
      within: S.NullOr(Place),
      view: S.NullOr(S.String),
    }),
  ),
})
export type Shown = typeof Shown.Type
const Step = S.Struct({
  kind: S.Literal('step'),
  id,
  /** `failed` was tried and refused, `refused` was not to be tried at all */
  state: S.Literals(['done', 'failed', 'refused', 'stopped']),
  label: S.String,
  outcome: S.NullOr(S.String),
  object: S.NullOr(Thing),
  /** the words it went by, where it was about no one thing */
  by: S.NullOr(S.String),
  /** what it found, for a reply to show */
  shows: S.optional(Shown),
})
export type StepEntry = typeof Step.Type
const Answered = S.Struct({
  kind: S.Literal('answers'),
  id,
  pairs: S.Array(S.Struct({ question: S.String, answer: S.String })),
})
const Permission = S.Struct({
  kind: S.Literal('permission'),
  id,
  /** the ability it is about */
  name: S.String,
  /** null while the reader is asked; `skipped` when they wrote something instead */
  decision: S.NullOr(S.Literals(['allow', 'decline', 'skipped', 'unavailable'])),
})
const Fact = S.Struct({ label: S.String, value: S.String })
/** one thing a change is about */
const Line = S.Struct({
  object: Thing,
  /** what the component of the change draws of it */
  card: S.NullOr(S.Json),
  /** or the names and values there are of it */
  facts: S.Array(Fact),
  /** how it came out, for one of several, where there is more to say than that it did or did not */
  outcome: S.NullOr(S.String),
  /**
   * How far it has come: it waits, it was done, the reader took it out, or it
   * could not be done. Null for one that came to nothing with the rest.
   */
  state: S.NullOr(S.Literals(['waiting', 'done', 'left', 'failed'])),
  /** there is more to see of it than what is on the card */
  detail: S.Boolean,
})
export type LineEntry = typeof Line.Type
const Changed = S.Struct({
  kind: S.Literal('change'),
  id,
  /** its number in this conversation, which every interface about it takes */
  change: S.Int,
  status: ChangeStatus,
  /** what is to be done, in the words of the tenant's terms */
  operation: S.String,
  /** one thing, or several that are decided on together */
  lines: S.NonEmptyArray(Line),
  /** each of several may be decided on by itself as well, while the others wait */
  apart: S.Boolean,
  /** what its keys say and what came of it, where its ability has plainer words for that */
  words: S.NullOr(
    S.Struct({
      /** for one of them, for two, and so on */
      allow: S.Array(S.String),
      decline: S.String,
      done: S.String,
      left: S.String,
    }),
  ),
  /** what the assistant says of it; all else on a card is worked out by the server */
  note: S.String,
  /** how to take it back; null where nobody can */
  undo: S.NullOr(S.String),
  /** how others notice it; null where nobody else does */
  affects: S.NullOr(S.String),
  /** what else may be allowed than this once, while it waits */
  choices: S.Array(S.Literals(['object', 'operation'])),
  /** the component that draws the contents; without one they are names and values */
  component: S.NullOr(S.TemplateLiteral([S.String, '/', S.String])),
  /** who let it through: somebody on the card, on a page, or before, for the conversation */
  by: S.NullOr(S.Literals(['card', 'grant', 'page'])),
  /** the change on whose card that was allowed before, while it still lets more go on */
  under: S.NullOr(S.Int),
  /** what its card lets the assistant go on doing, until it is taken back */
  grant: S.NullOr(S.Literals(['object', 'operation'])),
  outcome: S.NullOr(S.String),
})
export type ChangeEntry = typeof Changed.Type
/** from here on the assistant goes by notes of what stands above */
const Digested = S.Struct({ kind: S.Literal('digested'), id })
export const Entry = S.Union([Said, Written, Step, Answered, Permission, Changed, Digested])
export type Entry = typeof Entry.Type

/** the whole task at a glance, beside the conversation */
export const Overview = S.Struct({
  goal: S.String,
  results: S.Array(
    S.Struct({ operation: S.String, objects: S.NonEmptyArray(Thing), note: S.String }),
  ),
  decisions: S.Array(S.Struct({ statement: S.String, evidence: S.String })),
  sources: S.Array(S.Struct({ icon: S.String, name: S.String })),
  /** what the assistant may go on doing here without asking; for one object, or for all */
  grants: S.Array(S.Struct({ change: S.Int, operation: S.String, object: S.NullOr(S.String) })),
})
export type Overview = typeof Overview.Type

/** what an ability is, to somebody who is asked about it */
export const Ability = S.Struct({
  code: S.String,
  name: S.String,
  purpose: S.String,
  data: S.Array(S.String),
  /** `always` is asked about every single time */
  operations: S.Array(S.Struct({ label: S.String, always: S.Boolean })),
  providers: S.Array(S.Struct({ name: S.String, company: S.String, region: S.String })),
})

/** something they can have done by pressing it */
export const Offer = S.Struct({
  /** the ability it opens, if it takes one */
  ability: S.NullOr(S.String),
  icon: S.String,
  label: S.String,
  /** what is sent when it is pressed, unless there is more to be said */
  says: S.String,
  hint: S.NullOr(S.String),
  /** there is more to be said first: what the input begins with, and what it asks for while empty */
  write: S.NullOr(S.Struct({ fill: S.String, wants: S.NullOr(S.String) })),
  /** what goes along is chosen first, in the window of this item, whose key sends it */
  material: S.NullOr(
    S.Struct({ from: S.TemplateLiteral([S.String, '/', S.String]), act: S.String }),
  ),
  /** something on the page waits to be seen to */
  due: S.Boolean,
})
export type Offer = typeof Offer.Type

/** what an empty conversation opens on, for the page somebody has open */
export const Here = S.Struct({
  /** what the reader is called */
  reader: S.String,
  /** what the page is about; its own name where it is about nothing in particular */
  about: S.NullOr(S.Struct({ icon: S.String, name: S.String })),
  /** completes “I can help you …” */
  offers: S.String,
  /** something to begin with */
  asks: S.Array(Offer),
})
export type Here = typeof Here.Type

/** what the assistant cannot go on without */
export const Waiting = S.Union([
  S.Struct({
    kind: S.Literal('questions'),
    questions: S.Array(
      S.Struct({ callId: S.String, question: S.String, options: S.Array(S.String) }),
    ),
  }),
  S.Struct({ kind: S.Literal('permission'), messageId: S.String, ability: Ability }),
])
export type Waiting = typeof Waiting.Type

/** a conversation in a list of them */
export const Summary = S.Struct({
  id: S.String,
  title: S.String,
  titleSource: S.Literals(['user', 'model', 'fallback']),
  lastActiveAt: S.String,
  /** moves on with whatever changes what a reader sees */
  revision: S.Int,
})

/** the same with what tells one from another before it is opened */
export const Listed = S.Struct({
  ...Summary.fields,
  /** how many things in it wait for the reader */
  waits: S.Int,
})

/** `waiting` for answers, or for a `permission` */
export const TurnStatus = S.Literals([
  'running',
  'waiting',
  'permission',
  'completed',
  'interrupted',
])

/** why a turn was broken off, as far as its reader can do something about it */
export const Broken = S.Literals([
  /** they stopped it themselves */
  'stopped',
  /** an ability was closed, or came to have other terms */
  'changed',
  /** nobody answers until somebody who runs it has seen to it */
  'unavailable',
  'spent',
  /** it may well work in a moment */
  'failed',
])
export type Broken = typeof Broken.Type

/** what the assistant is at, while a turn runs */
export const Current = S.Struct({
  label: S.String,
  object: S.NullOr(Thing),
  /** the words it goes by, where it is about no one thing */
  by: S.NullOr(S.String),
  /** what the card will be headed by, for a change that is being written */
  operation: S.NullOr(S.String),
  /** and what draws its contents, the `text` among them */
  component: S.NullOr(S.TemplateLiteral([S.String, '/', S.String])),
  /** a drawing of the kind of thing it is about */
  icon: S.String,
  /** of several things that it writes, the ones there are; it is at the last of them until all is written */
  names: S.Array(S.String),
  /** as much as there is of a text that it writes, such as source */
  text: S.NullOr(S.String),
  /** all of it is written, and it is being worked out or looked up */
  written: S.Boolean,
})
export type Current = typeof Current.Type

export const View = S.Struct({
  conversation: Summary,
  turn: S.NullOr(
    S.Struct({
      id: S.String,
      status: TurnStatus,
      /** what broke it off; there is none unless it was interrupted */
      broken: S.NullOr(Broken),
      /** what is under way: a call that runs, or one that is still being written */
      current: S.NullOr(Current),
      /** as much as there is of the reply that is being written */
      writing: S.NullOr(S.String),
    }),
  ),
  waiting: S.NullOr(Waiting),
  /** both are null when they are the same as at the revision that was asked from */
  entries: S.NullOr(S.Array(Entry)),
  overview: S.NullOr(Overview),
  /** what is worth doing now that something was done: two at most, and mostly none */
  next: S.Array(Offer),
})
export type View = typeof View.Type
