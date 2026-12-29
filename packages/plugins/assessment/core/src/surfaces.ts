/**
 * Where another plugin plugs into a round: into the setting up of its
 * questions - its arithmetic into a question's editor, a way of its own to
 * make questions, a change it proposes to one - and into what a reader is
 * told as they open it.
 *
 * A question's scoring is authored in this plugin's editor, but WHAT can do
 * the arithmetic is not this plugin's to enumerate: a calculator arrives as
 * a scoring driver, and its configuration is a language only its own plugin
 * speaks. So the editor offers two seats. The collection says which
 * calculators an administrator may choose between; the slot is where the
 * chosen one edits its own configuration. Assessment core never learns what
 * a formula is, and no calculator plugin has to know how a question is
 * edited around it.
 *
 * Browser-safe on purpose: this module is imported by client code on both
 * sides, and carries nothing but tokens and the shape of what passes
 * through them.
 */

import { Schema } from 'effect'
import type { ReactNode } from 'react'
import { defineUiCollection, defineUiSlot } from '@qualy/ui-contract'
import { TextSchema } from '@qualy/text'
import type { Text } from '@qualy/text'

/** one calculator an administrator may choose for a question */
export interface CalculatorAuthoringOption {
  /** the scoring driver's own reference, as the plan will freeze it */
  readonly ref: string
  /** what to call it in the chooser; the owning plugin translates it */
  readonly label: Text
  readonly order?: number
  /**
   * `itself` when choosing this calculator takes steps its own editor walks
   * through and finishes (see `CalculatorEditorContext.chooser`). The host
   * then draws no confirming button beside it: two ways to finish one choice
   * would leave the reader guessing which of them counts.
   */
  readonly confirms?: 'itself'
  /**
   * Where the choice is set up: on the `line` that chose it, for a setting
   * as small as one figure; on the `page` under that line, as wide as the
   * form, for one that is worked on together with the rest of the question.
   * Left out, it is set up in the chooser, which has a window to itself.
   */
  readonly editor?: 'line' | 'page'
}

/**
 * The calculators on offer. Every plugin that ships a scoring driver an
 * administrator may pick contributes one entry - including this one, for
 * its own built-in arithmetic: a chooser assembled from the manifest and a
 * chooser with one name hard-coded into it would drift apart the first time
 * a driver was added.
 */
export const calculatorAuthoringOptions = defineUiCollection<CalculatorAuthoringOption>({
  key: 'assessment/calculator-authoring-options',
  // decoded where it is contributed, so a malformed entry fails at the plugin
  // that wrote it, at boot - rather than reaching a chooser through the
  // manifest and failing in front of whoever opened the screen
  schema: Schema.Struct({
    ref: Schema.String.check(Schema.isMinLength(1)),
    label: TextSchema,
    order: Schema.optional(Schema.Number),
    confirms: Schema.optional(Schema.Literal('itself')),
    editor: Schema.optional(Schema.Literals(['line', 'page'])),
  }),
})

declare module '@qualy/ui-contract' {
  interface UiSlotContextTypes {
    'assessment/calculator-editor': CalculatorEditorContext
    'assessment/calculator-summary': CalculatorSummaryContext
    'assessment/question-making': QuestionMakingContext
    'assessment/question-review': QuestionReviewContext
    'assessment/question-basis': QuestionBasisContext
    'assessment/round-notice': RoundNoticeContext
    'assessment/ending-advice': EndingAdviceContext
    'assessment/stage-follower': StageFollowerContext
    'assessment/round-setting': RoundSettingContext
    'assessment/round-setting-figure': RoundSettingFigureContext
    'assessment/review-basis': ReviewBasisContext
    'assessment/review-piece': ReviewPieceContext
    'assessment/question-reading': QuestionReadingContext
  }
}

/**
 * Editing the chosen calculator's own configuration.
 *
 * Every contributor renders for its own reference and nothing for the
 * others, so the seat holds exactly one editor at a time however many
 * plugins sit in it.
 */
export const calculatorEditorSlot = defineUiSlot({
  key: 'assessment/calculator-editor',
  cardinality: 'many',
})

export interface CalculatorEditorContext {
  /** the round being configured: a calculator may only offer what this
   *  batch's administrators are allowed to bind */
  readonly batchId: string
  /** the question, or null while it is still being composed */
  readonly itemId: string | null
  /** what is chosen now - the reference decides whose editor renders */
  readonly calculator: { readonly ref: string; readonly config: unknown }
  /**
   * Whether this arithmetic runs once per filing or once for the question.
   *
   * A scoring fact, not a question-type one: a calculator has to know which
   * it is being asked for before it can word its own controls, and every
   * calculator faces the same two cases.
   */
  readonly amountPer: 'entry' | 'item'
  /**
   * What records already stand on: for each parameter, the values some claim
   * was determined as. An editor that could take one of them away holds it
   * where it is, rather than letting it go and having the save refused.
   */
  readonly standing?: Readonly<Record<string, readonly string[]>>
  readonly disabled: boolean
  /** a change to what the question will be scored by; the editor owns the
   *  shape of `config` and nothing else reads into it */
  readonly onChange: (calculator: { readonly ref: string; readonly config: unknown }) => void
  /**
   * Set when the editor is drawn inside the chooser rather than in the page.
   *
   * The frame and the way out are the host's; everything inside is the
   * editor's, which has the whole height to lay out in. An editor that
   * declared `confirms: 'itself'` finishes with `commit`: the choice made
   * and applied in one act, and the chooser shut behind it.
   */
  readonly chooser?: {
    readonly commit: (calculator: { readonly ref: string; readonly config: unknown }) => void
    readonly close: () => void
  }
}

/**
 * Saying what the chosen calculator is, in one line, where the question
 * editor shows its scoring method. The owner of the arithmetic renders it:
 * a formula's name and version are the formula plugin's to know, and the
 * editor only offers the seat and the reference.
 */
export const calculatorSummarySlot = defineUiSlot({
  key: 'assessment/calculator-summary',
  cardinality: 'many',
})

export interface CalculatorSummaryContext {
  readonly batchId: string
  readonly itemId: string | null
  readonly calculator: { readonly ref: string; readonly config: unknown }
}

/**
 * Another way to make a round's questions than writing each by hand.
 *
 * The page says where it is offered, and draws it the way that place asks
 * for: a key on the line over the paper, or one of the ways to begin on a
 * round that has none. A contributor brings the words and what a press does,
 * and draws nothing for a reader who has no use of it.
 */
export const questionMakingSlot = defineUiSlot({
  key: 'assessment/question-making',
  cardinality: 'many',
})

/** the words are the contributor's own */
export interface QuestionMakingWay {
  /** what its key says */
  readonly action: string
  /** what one begins from, and what comes of it, where there is room to say so */
  readonly title: string
  readonly hint: string
  readonly run: () => void
}

export interface QuestionMakingContext {
  readonly batch: { readonly id: string; readonly name: string }
  readonly draw: (way: QuestionMakingWay) => ReactNode
}

/**
 * A change somebody proposes to a question, read over in its own form.
 *
 * A contributor hands over the question as it would be. The form takes it in
 * as an edit nobody has saved yet: it is held against what is saved, tried
 * out and worked on like anything typed there, and saved or let go of by the
 * same keys. The contributor is told how that ended and draws nothing.
 */
export const questionReviewSlot = defineUiSlot({
  key: 'assessment/question-review',
  cardinality: 'many',
})

/** a question as it would be stored */
export interface QuestionContent {
  readonly title: string
  readonly scoreGroupId: string
  readonly maxEntries: number | null
  readonly itemType: string
  readonly config: {
    readonly entryChannels: readonly string[]
    readonly formConfig: unknown
    readonly scoringConfig: unknown
    readonly reviewPolicy: unknown
    readonly displayConfig?: unknown
  }
}

/**
 * How reading a proposal over ended: it was saved, or let go of; the question
 * is not what it was made from any more; or the reader stayed with what they
 * had written there themselves, and nothing was decided.
 */
export type QuestionReviewEnd = 'applied' | 'declined' | 'stale' | 'left'

export interface QuestionProposal {
  /** what its changes are called where they are listed; the contributor's words */
  readonly title: string
  /** the version it was made from, which is the only one it goes in onto */
  readonly revisionId: string | null
  readonly question: QuestionContent
  readonly onEnd: (how: QuestionReviewEnd) => void
}

export interface QuestionReviewContext {
  readonly itemId: string
  /**
   * Puts a proposal into the form, in place of whichever was there. What it
   * answers with takes it out again: what the reader wrote into it by then
   * stays, as an edit of their own.
   */
  readonly propose: (proposal: QuestionProposal) => () => void
}

/**
 * What a question is judged by besides the rule written into it, and is
 * another plugin's to keep: the clauses it goes by, say. It stands in the same
 * card, under the rule, and takes effect as it is changed there.
 *
 * A contributor draws its own rows with `row`, so that they look like the ones
 * beside them, and says what it has to say to a question that was never saved.
 */
export const questionBasisSlot = defineUiSlot({
  key: 'assessment/question-basis',
  cardinality: 'many',
})

export interface QuestionBasisRow {
  readonly label: string
  readonly children: ReactNode
}

export interface QuestionBasisContext {
  readonly batchId: string
  /** the question as it is saved; null while it never was */
  readonly item: { readonly id: string; readonly title: string } | null
  readonly editable: boolean
  readonly row: (row: QuestionBasisRow) => ReactNode
}

/**
 * The same for whoever files under the question: what of it they should know,
 * among what the question asks of them.
 *
 * A contributor draws what it has with `part`, or nothing where it has none.
 */
export const questionReadingSlot = defineUiSlot({
  key: 'assessment/question-reading',
  cardinality: 'many',
})

export interface QuestionReadingContext {
  readonly batchId: string
  readonly itemId: string
  readonly part: (part: { readonly name: string; readonly children: ReactNode }) => ReactNode
}

/**
 * And for whoever judges a claim to it, beside the claim: between the rule
 * written on the question and the limits the claim stands under.
 *
 * A contributor draws its parts with `part`, so that they look like the ones
 * around them, and may take the whole of the tab with `page` until the reader
 * goes back. What has to be read at length it opens where the papers lie, by
 * a name of its own, and draws it at the slot after this one.
 */
export const reviewBasisSlot = defineUiSlot({
  key: 'assessment/review-basis',
  cardinality: 'many',
})

/** what came of one of the things a claim was held against */
export type BasisUse = 'met' | 'unmet' | 'unclear' | 'used'

/** how it came out for this claim, and what was said of it; no words where there is nothing to say */
export interface BasisFinding {
  readonly use: BasisUse
  readonly note: string
}

/** one thing that has to hold, in a list of them */
export interface ReviewBasisPoint {
  /** what a claim is held against it by (`BasisText`) */
  readonly id: string
  readonly text: string
  /** which one it is, from 1: said where nobody has looked at the claim before */
  readonly number: number
}

export interface ReviewBasisPart {
  readonly name: string
  /** what it is marked with is from somebody who looked at the claim before */
  readonly looked?: boolean
  /** at the end of the line it is named in */
  readonly tools?: ReactNode
  readonly children: ReactNode
}

export interface ReviewBasisPage {
  readonly name: string
  /** a few words after its name */
  readonly note?: string
  readonly tools?: ReactNode
  /** what stays under the name while the rest goes by: a search, say */
  readonly head?: ReactNode
  readonly children: ReactNode
  readonly onBack: () => void
}

export interface ReviewPiece {
  /** what the contributor knows it by, begun with the contributor's own name */
  readonly key: string
  /** what its tab says */
  readonly name: string
  /** it is read at the size the reader set for the papers, as a page of one is */
  readonly sized?: boolean
}

export interface ReviewBasisContext {
  readonly instanceId: string
  readonly batchId: string
  readonly item: { readonly id: string; readonly title: string }
  /** what whoever filed the claim called it; null where they called it nothing */
  readonly called: string | null
  /** by the id of what the claim was held against (`BasisText`); empty where nobody looked */
  readonly found: ReadonlyMap<string, BasisFinding>
  /** somebody looked at the claim before: what came of it is marked, and nothing is numbered */
  readonly looked: boolean
  /** another number each time something the round is judged by was changed by somebody */
  readonly changes: number
  readonly part: (part: ReviewBasisPart) => ReactNode
  /**
   * One thing that has to hold, drawn as it is everywhere at the desk: with how
   * it came out, and pressed to see where in the material that is. Whatever a
   * claim is held against as a condition has to be drawn by it, or the reader is
   * led to something that is not there.
   */
  readonly point: (point: ReviewBasisPoint) => ReactNode
  readonly page: (page: ReviewBasisPage) => ReactNode
  /** which piece lies open now */
  readonly opened: string | null
  readonly open: (piece: ReviewPiece) => void
}

/**
 * Something to be read at length where the papers of a claim lie, or in a
 * sheet over the claim on a phone.
 *
 * Every contributor draws the pieces it opened and nothing for the others.
 * The reader sizes it as they do the papers: `--paper-zoom` says how large,
 * and what is as wide as a page carries `data-sheet`.
 */
export const reviewPieceSlot = defineUiSlot({
  key: 'assessment/review-piece',
  cardinality: 'many',
})

export interface ReviewPieceFrame {
  readonly name: string
  /** a few words after its name */
  readonly note?: string | undefined
  /** what may be done with it, at the end of the line it is named in */
  readonly tools?: ReactNode
  readonly children: ReactNode
}

export interface ReviewPieceContext {
  readonly instanceId: string
  readonly batchId: string
  readonly itemId: string
  /** what whoever filed the claim called it; null where they called it nothing */
  readonly called: string | null
  /** the one that is open */
  readonly piece: string
  /** draws it as everything is drawn that lies there: a line that names it, and a sheet to read */
  readonly frame: (frame: ReviewPieceFrame) => ReactNode
}

/**
 * What somebody opening a round is told before anything else on its overview.
 *
 * For what is happening to the round as a whole and is another plugin's to
 * know - its results are on show, say. A contributor draws one row or none,
 * for this reader (`TaskRow` of `client/round`); it heads the things that
 * wait for them, and is one of them.
 */
export const roundNoticeSlot = defineUiSlot({
  key: 'assessment/round-notice',
  cardinality: 'many',
})

export interface RoundNoticeContext {
  readonly batchId: string
  /** the reader is one of its people, now or once */
  readonly personal: boolean
  /** the reader administers it */
  readonly manage: boolean
}

/**
 * What is worth doing before a round is ended, and is another plugin's to
 * know: whether its results were ever shown, say.
 *
 * A contributor draws one `Condition` (`client/round`) into the list of what
 * has to be true first, in the state `advised` where it is not. It never
 * stands in the way: what does is this plugin's own, and the server's to say.
 */
export const endingAdviceSlot = defineUiSlot({
  key: 'assessment/ending-advice',
  cardinality: 'many',
})

export interface EndingAdviceContext {
  readonly batchId: string
}

/**
 * What runs as long as a stage of the round does, and is another plugin's to
 * know: results that are on show while it is in force, say. It moves when the
 * stage does, so whoever arranges the stages is told of it.
 *
 * A contributor draws what it has for this one stage, or nothing.
 */
export const stageFollowerSlot = defineUiSlot({
  key: 'assessment/stage-follower',
  cardinality: 'many',
})

export interface StageFollowerContext {
  readonly batchId: string
  readonly stageId: string
  /** when the stage begins and ends as the plan stands; null while that is not settled */
  readonly from: string | null
  readonly until: string | null
  readonly shown:
    /** a line as long as the stage's bar, under it on the chart */
    | { readonly kind: 'bar' }
    /** beside the stage's own settings */
    | { readonly kind: 'card' }
    /** the stage is about to run from and until then instead */
    | { readonly kind: 'moved'; readonly from: string | null; readonly until: string | null }
    /** the stage is about to be taken away */
    | { readonly kind: 'gone' }
}

/**
 * One more part of a round's settings, kept by another plugin: a line among
 * the parts, before how the round stands. What it holds is drawn at the slot
 * below under the same id, and what the line says of it at the one after.
 */
export interface RoundSetting {
  readonly id: `${string}/${string}`
  readonly label: Text
  readonly order: number
}
export const roundSettings = defineUiCollection<RoundSetting>({
  key: 'assessment/round-settings',
  schema: Schema.Struct({
    id: Schema.TemplateLiteral([Schema.String, '/', Schema.String]),
    label: TextSchema,
    order: Schema.Number,
  }),
})
export const roundSettingSlot = defineUiSlot({
  key: 'assessment/round-setting',
  cardinality: 'many',
})

/** a part as its contributor has it; where each goes is the page's to say */
export interface RoundSettingPart {
  /** a few words after its name */
  readonly note?: string
  /** what may be done with all of it */
  readonly tools?: ReactNode
  /** it is a list that brings its own margins, and not a few things to be set */
  readonly list?: boolean
  readonly children: ReactNode
}

export interface RoundSettingContext {
  readonly batch: {
    readonly id: string
    readonly name: string
    /** how many people are in it */
    readonly people: number
  }
  /** the reader manages the round, and it is not over */
  readonly editable: boolean
  readonly draw: (part: RoundSettingPart) => ReactNode
}

/** what a line of the settings says its part holds now, in a word or two */
export const roundSettingFigureSlot = defineUiSlot({
  key: 'assessment/round-setting-figure',
  cardinality: 'many',
})

export interface RoundSettingFigureContext {
  readonly batch: { readonly id: string }
}
