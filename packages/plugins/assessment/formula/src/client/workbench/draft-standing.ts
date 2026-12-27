import { parameterWordIssues } from '../../parameter-words.ts'
import type { DraftContent } from '../draft/content.ts'
import { settled, type Tried } from '../language/use-outcomes.ts'
import type { Compilation } from '../language/use-compilation.ts'
import { compileStateOf, compileWords, errorsOf } from './compile-state.ts'
import type { Tone } from './workbench-parts.tsx'
import * as m from '#messages'

// Where the draft stands on its way to a publication: read once, for the line
// in the head, for the key that publishes and for the dialog behind it.

export interface Verdict {
  readonly tone: Tone
  readonly words: string
  /** what of the formula it is about, for whoever presses it */
  readonly about: 'problems' | 'examples' | 'parameters' | null
}

export interface DraftStanding {
  /** the first thing standing in the way, or that nothing does; null while nothing is written */
  readonly verdict: Verdict | null
  /** it would be refused as it stands */
  readonly blocks: boolean
  /** examples that do not come to what they should */
  readonly failing: number
  /** examples that ask or expect nothing yet, or not what the parameters take */
  readonly unfinished: number
  readonly checks: readonly StandingCheck[]
}

/** one thing a publication is held to, as the dialog that publishes lists it */
export interface StandingCheck {
  readonly key: 'compile' | 'parameters' | 'examples'
  readonly tone: Tone
  readonly words: string
}

export const examplesTally = (tried: ReadonlyMap<string, Tried>) => {
  const count = (...verdicts: readonly Tried['verdict'][]) =>
    [...tried.values()].filter(({ verdict }) => verdicts.includes(verdict)).length
  return { failing: count('failed'), unfinished: count('fix', 'unexpected') }
}

const examplesCheck = (
  { examples }: DraftContent,
  compiled: boolean,
  tried: ReadonlyMap<string, Tried>,
): StandingCheck => {
  const check = (tone: Tone, words: string): StandingCheck => ({ key: 'examples', tone, words })
  const { failing, unfinished } = examplesTally(tried)
  if (examples.length === 0) return check('warn', m.examples_empty())
  if (unfinished > 0 && failing === 0) {
    return check('warn', m.examples_unfinishedCount({ count: unfinished }))
  }
  if (!compiled) return check('quiet', m.examples_notRunAll())
  if (!settled(tried)) return check('working', m.examples_working())
  return failing > 0
    ? check('bad', m.examples_failingCount({ count: failing }))
    : check('good', m.examples_passedCount({ count: examples.length }))
}

export const standingOf = (
  content: DraftContent,
  compilation: Compilation,
  tried: ReadonlyMap<string, Tried>,
): DraftStanding => {
  const state = compileStateOf(compilation)
  const unworded = parameterWordIssues(content.parameters).length
  const errors = errorsOf(compilation)
  const compile: StandingCheck = {
    key: 'compile',
    tone: {
      blank: 'quiet',
      passed: 'good',
      failed: 'bad',
      working: 'working',
      unavailable: 'warn',
    }[state] as Tone,
    words: state === 'passed' ? m.publish_checkCompiled() : compileWords(compilation),
  }
  const parameters: StandingCheck = {
    key: 'parameters',
    tone: unworded > 0 ? 'warn' : 'good',
    words: unworded > 0 ? m.publish_checkUnworded({ count: unworded }) : m.publish_checkWorded(),
  }
  const examples = examplesCheck(content, state === 'passed', tried)
  const { failing, unfinished } = examplesTally(tried)
  const verdict = ((): Verdict | null => {
    if (state === 'blank') return null
    if (state !== 'passed') {
      return {
        tone: compile.tone,
        words: errors > 0 ? m.verdict_errors({ count: errors }) : compile.words,
        about: state === 'working' ? null : 'problems',
      }
    }
    if (unworded > 0) return { ...parameters, about: 'parameters' }
    return { ...examples, about: 'examples' }
  })()
  return {
    verdict,
    failing,
    unfinished,
    checks: [compile, parameters, examples],
    // a compiler that did not arrive says nothing about the source, and the
    // server has one of its own and tries the examples itself
    blocks:
      state === 'blank' ||
      state === 'failed' ||
      unworded > 0 ||
      content.examples.length === 0 ||
      (state !== 'unavailable' && examples.tone !== 'good'),
  }
}

/** what stands in the way of publishing the draft, in words; null where nothing does */
export const stopsOf = (
  { blocks, verdict }: DraftStanding,
  draft: {
    readonly blank: boolean
    /** it is what was published last */
    readonly unchanged: boolean
    /** it moved, or is gone, and nothing of it can be saved */
    readonly held: boolean
  },
): string | null => {
  if (draft.blank) return m.publish_blankHint()
  if (draft.held) return m.publish_heldHint()
  if (blocks) return verdict?.words ?? m.publish_blankHint()
  return draft.unchanged ? m.publish_unchangedHint() : null
}
