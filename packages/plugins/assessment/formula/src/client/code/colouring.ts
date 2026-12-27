import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { INITIAL, type StateStack } from 'shiki/textmate'
import type { languages } from 'monaco-editor/editor'
import type { FormulaLanguageClient } from '../language/index.ts'
import { INKS, type InkOf } from './palette.ts'

// A language's words told apart in the editor, by the grammar its plugin
// brings: the same one a source is coloured by where it is only read.

/** a line that takes longer is left as far as it got */
const LINE_WITHIN_MS = 200

/** the longest name first, which is the one that says the most */
const KNOWN = INKS.toSorted(([one], [other]) => other.length - one.length)

/** what a word is drawn as, by the innermost of its scopes that is known */
export const inkFor = (scopes: readonly string[]): InkOf => {
  for (const scope of scopes.toReversed()) {
    const known = KNOWN.find(([name]) => scope === name || scope.startsWith(`${name}.`))
    if (known !== undefined) return known[1]
  }
  return 'text'
}

class LineState implements languages.IState {
  readonly stack: StateStack
  constructor(stack: StateStack) {
    this.stack = stack
  }
  clone(): LineState {
    return new LineState(this.stack)
  }
  equals(other: languages.IState): boolean {
    return other instanceof LineState && other.stack.equals(this.stack)
  }
}

export const colouringOf = async (
  client: FormulaLanguageClient,
): Promise<languages.TokensProvider> => {
  const grammar = await client.grammar()
  const shiki = await createHighlighterCore({
    langs: [grammar],
    themes: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  })
  const known = shiki.getLanguage(grammar.name)
  return {
    getInitialState: () => new LineState(INITIAL),
    tokenize: (line, state) => {
      const read = known.tokenizeLine(line, (state as LineState).stack, LINE_WITHIN_MS)
      return {
        endState: new LineState(read.ruleStack),
        tokens: read.tokens.map(({ startIndex, scopes }) => ({
          startIndex,
          scopes: inkFor(scopes),
        })),
      }
    },
  }
}
